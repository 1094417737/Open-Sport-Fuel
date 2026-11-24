import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { classifyPaper, type ClassifiedPaper } from './classifier.js'
import { searchPubMedTopic, sleep } from './pubmed.js'
import { buildRadarMarkdown, type RadarReportPayload } from './report.js'
import { RADAR_TOPICS } from './topics.js'

function parseArg(prefix: string, fallback: number): number {
  const found = process.argv.find((a) => a.startsWith(prefix))
  if (!found) return fallback
  const n = Number(found.slice(prefix.length))
  return Number.isFinite(n) && n > 0 ? n : fallback
}

async function runRadar() {
  const lookbackDays = parseArg('--days=', 180)
  const maxPerTopic = parseArg('--max=', 4)
  const __dirname = path.dirname(fileURLToPath(import.meta.url))
  const outDir = path.resolve(__dirname, '../../docs/research-radar')
  fs.mkdirSync(outDir, { recursive: true })

  console.log(`[evidence-radar] Scanning PubMed (last ${lookbackDays} days, up to ${maxPerTopic} papers/topic)...`)

  const seenPmids = new Set<string>()
  const collected: ClassifiedPaper[] = []
  let succeededTopics = 0

  for (let i = 0; i < RADAR_TOPICS.length; i++) {
    const topic = RADAR_TOPICS[i]
    if (i > 0) {
      // Inter-topic NCBI rate-limit spacing (<=3 req/s without API key)
      await sleep(420)
    }
    try {
      let articles = await searchPubMedTopic(topic.pubmedQuery, {
        lookbackDays,
        maxResults: maxPerTopic,
        strictJournals: true,
      })

      // If strict top-journal filter yields 0 hits in a short window, broaden once safely
      if (articles.length === 0) {
        await sleep(420)
        articles = await searchPubMedTopic(topic.pubmedQuery, {
          lookbackDays,
          maxResults: Math.min(2, maxPerTopic),
          strictJournals: false,
        })
      }

      succeededTopics++
      console.log(`  - [${topic.id}] fetched ${articles.length} articles`)
      for (const article of articles) {
        if (seenPmids.has(article.pmid)) continue
        seenPmids.add(article.pmid)
        collected.push(classifyPaper(article, topic))
      }
    } catch (err) {
      console.warn(`  ! [${topic.id}] skipped due to fetch error:`, (err as Error).message)
    }
  }

  if (succeededTopics === 0) {
    console.error('[evidence-radar] All PubMed topic queries failed; refusing to overwrite existing report.')
    process.exit(1)
  }

  // Sort by evidence tier priority (Tier 1 -> Tier 2 -> Tier 3)
  const rank: Record<ClassifiedPaper['grade'], number> = {
    tier1_consensus_or_meta: 1,
    tier2_rct_or_trial: 2,
    tier3_emerging_or_observational: 3,
  }
  collected.sort((a, b) => rank[a.grade] - rank[b.grade])

  const payload: RadarReportPayload = {
    generatedAt: new Date().toISOString(),
    lookbackDays,
    totalScanned: collected.length,
    counts: {
      tier1: collected.filter((p) => p.grade === 'tier1_consensus_or_meta').length,
      tier2: collected.filter((p) => p.grade === 'tier2_rct_or_trial').length,
      tier3: collected.filter((p) => p.grade === 'tier3_emerging_or_observational').length,
    },
    papers: collected,
  }

  const jsonPath = path.join(outDir, 'latest.json')
  const mdPath = path.join(outDir, 'latest-report.md')
  fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf-8')
  fs.writeFileSync(mdPath, buildRadarMarkdown(payload), 'utf-8')

  console.log(`[evidence-radar] Done! Total: ${payload.totalScanned} (Tier1: ${payload.counts.tier1}, Tier2: ${payload.counts.tier2}, Tier3: ${payload.counts.tier3})`)
  console.log(`[evidence-radar] Saved report to:\n  - ${mdPath}\n  - ${jsonPath}`)
}

runRadar().catch((err) => {
  console.error('[evidence-radar] Fatal error:', err)
  process.exit(1)
})
