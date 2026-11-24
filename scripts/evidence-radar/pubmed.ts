import { TOP_JOURNALS_FILTER } from './topics.js'

export interface PubMedArticle {
  pmid: string
  title: string
  authors: string[]
  journal: string
  pubDate: string
  doi?: string
  url: string
  pubTypes: string[]
}

const PUBMED_BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils'
const USER_AGENT = 'Open-Sport-Fuel-Evidence-Radar/0.4.0 (https://github.com/open-sport-fuel)'
const REQUEST_TIMEOUT_MS = 15000
const MAX_RETRIES = 3
const MAX_RETRY_AFTER_SEC = 15

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchWithTimeoutAndRetry(url: string): Promise<Response> {
  let lastError: unknown
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
        if (attempt < MAX_RETRIES) {
          const retryAfterSec = Number(res.headers.get('retry-after'))
          const backoffMs =
            Number.isFinite(retryAfterSec) && retryAfterSec > 0
              ? Math.min(MAX_RETRY_AFTER_SEC, retryAfterSec) * 1000
              : 600 * Math.pow(2, attempt)
          await sleep(backoffMs)
          continue
        }
      }
      return res
    } catch (err) {
      lastError = err
      if (attempt < MAX_RETRIES) {
        await sleep(500 * Math.pow(2, attempt))
        continue
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

interface ESearchResponse {
  esearchresult?: {
    idlist?: string[]
  }
}

interface ESummaryItem {
  uid?: string
  title?: string
  authors?: Array<{ name?: string }>
  fulljournalname?: string
  source?: string
  pubdate?: string
  pubtype?: string[]
  articleids?: Array<{ idtype?: string; value?: string }>
}

interface ESummaryResponse {
  result?: Record<string, ESummaryItem> & { uids?: string[] }
}

/**
 * Queries official NCBI PubMed E-utilities API (free, <=3 req/sec without API key)
 * with AbortSignal timeout and exponential backoff on 429/5xx.
 */
export async function searchPubMedTopic(
  topicQuery: string,
  options: { lookbackDays: number; maxResults: number; strictJournals?: boolean }
): Promise<PubMedArticle[]> {
  const { lookbackDays, maxResults, strictJournals = true } = options
  const fullQuery = strictJournals ? `${topicQuery} AND ${TOP_JOURNALS_FILTER}` : topicQuery

  const searchUrl = new URL(`${PUBMED_BASE}/esearch.fcgi`)
  searchUrl.searchParams.set('db', 'pubmed')
  searchUrl.searchParams.set('retmode', 'json')
  searchUrl.searchParams.set('sort', 'pub_date')
  searchUrl.searchParams.set('reldate', String(lookbackDays))
  searchUrl.searchParams.set('datetype', 'pdat')
  searchUrl.searchParams.set('retmax', String(maxResults))
  searchUrl.searchParams.set('term', fullQuery)

  const searchRes = await fetchWithTimeoutAndRetry(searchUrl.toString())
  if (!searchRes.ok) {
    throw new Error(`PubMed esearch failed (${searchRes.status}): ${searchRes.statusText}`)
  }

  const searchData = (await searchRes.json()) as ESearchResponse
  const pmids = searchData.esearchresult?.idlist ?? []
  if (pmids.length === 0) {
    return []
  }

  // Respect NCBI rate limit (<=3 requests/sec without API key)
  await sleep(420)

  const summaryUrl = new URL(`${PUBMED_BASE}/esummary.fcgi`)
  summaryUrl.searchParams.set('db', 'pubmed')
  summaryUrl.searchParams.set('retmode', 'json')
  summaryUrl.searchParams.set('id', pmids.join(','))

  const summaryRes = await fetchWithTimeoutAndRetry(summaryUrl.toString())
  if (!summaryRes.ok) {
    throw new Error(`PubMed esummary failed (${summaryRes.status}): ${summaryRes.statusText}`)
  }

  const summaryData = (await summaryRes.json()) as ESummaryResponse
  const resultMap = summaryData.result ?? {}

  const articles: PubMedArticle[] = []
  for (const pmid of pmids) {
    const item = resultMap[pmid]
    if (!item || !item.title) continue

    const doiObj = item.articleids?.find((a) => a.idtype === 'doi')
    articles.push({
      pmid,
      title: item.title.replace(/\.$/, '').trim(),
      authors: (item.authors ?? [])
        .map((a) => a.name ?? '')
        .filter(Boolean)
        .slice(0, 4),
      journal: item.fulljournalname ?? item.source ?? 'Unknown Journal',
      pubDate: item.pubdate ?? 'Unknown Date',
      doi: doiObj?.value,
      url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
      pubTypes: item.pubtype ?? [],
    })
  }

  return articles
}
