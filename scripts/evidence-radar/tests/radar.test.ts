import { describe, expect, it } from 'vitest'
import { classifyPaper } from '../classifier.js'
import { buildRadarMarkdown } from '../report.js'
import { RADAR_TOPICS } from '../topics.js'

describe('evidence-radar classifier & report builder', () => {
  it('grades consensus/meta-analysis as Tier 1 and RCT as Tier 2', () => {
    const topic = RADAR_TOPICS[0]
    const meta = classifyPaper(
      {
        pmid: '99900001',
        title: 'High-dose 120 g/h glucose-fructose carbohydrate oxidation in marathoners: A systematic review and meta-analysis',
        authors: ['Smith J', 'Lee K'],
        journal: 'Sports Medicine',
        pubDate: '2026 Jan',
        doi: '10.1007/s40279-026-00001-x',
        url: 'https://pubmed.ncbi.nlm.nih.gov/99900001/',
        pubTypes: ['Meta-Analysis', 'Systematic Review'],
      },
      topic
    )
    expect(meta.grade).toBe('tier1_consensus_or_meta')
    expect(meta.reviewAction).toBe('priority_human_review')
    expect(meta.detectedSignals.some((s) => s.includes('碳水'))).toBe(true)

    const rct = classifyPaper(
      {
        pmid: '99900002',
        title: 'Effects of sweat sodium replacement on cramping in heat: a randomized crossover trial',
        authors: ['Chen W'],
        journal: 'Med Sci Sports Exerc',
        pubDate: '2026 Feb',
        url: 'https://pubmed.ncbi.nlm.nih.gov/99900002/',
        pubTypes: ['Randomized Controlled Trial'],
      },
      RADAR_TOPICS[1]
    )
    expect(rct.grade).toBe('tier2_rct_or_trial')
    expect(rct.reviewAction).toBe('monitor_watchlist')

    const md = buildRadarMarkdown({
      generatedAt: '2026-11-23T10:00:00.000Z',
      lookbackDays: 30,
      totalScanned: 2,
      counts: { tier1: 1, tier2: 1, tier3: 0 },
      papers: [meta, rct],
    })
    expect(md).toContain('安全红线声明')
    expect(md).toContain('Tier 1')
    expect(md).toContain('consensus-acsm-2016')
  })
})
