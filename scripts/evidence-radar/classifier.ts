import type { PubMedArticle } from './pubmed.js'
import type { RadarTopic } from './topics.js'

export type EvidenceGrade = 'tier1_consensus_or_meta' | 'tier2_rct_or_trial' | 'tier3_emerging_or_observational'

export interface ClassifiedPaper {
  article: PubMedArticle
  topicId: string
  topicNameZh: string
  grade: EvidenceGrade
  gradeLabelZh: string
  reviewAction: 'priority_human_review' | 'monitor_watchlist' | 'reference_only'
  detectedSignals: string[]
  affectedBaseline: string
}

/**
 * Deterministic evidence-tier classifier & protocol impact detector.
 *
 * Strictly forbids auto-mutating core formulas: only flags papers and grades their
 * methodological strength for maintainer / sports-scientist review.
 */
export function classifyPaper(article: PubMedArticle, topic: RadarTopic): ClassifiedPaper {
  const titleLower = article.title.toLowerCase()
  const pubTypesLower = article.pubTypes.map((p) => p.toLowerCase()).join(' ')
  const combined = `${titleLower} ${pubTypesLower}`

  let grade: EvidenceGrade = 'tier3_emerging_or_observational'
  let gradeLabelZh = 'Tier 3 · 前沿初探 / 观察性（仅供观察，禁改公式）'
  let reviewAction: ClassifiedPaper['reviewAction'] = 'reference_only'

  const isTier1 =
    combined.includes('position stand') ||
    combined.includes('consensus') ||
    combined.includes('meta-analysis') ||
    combined.includes('systematic review') ||
    combined.includes('practice guideline')

  const isNonRandomized = /\b(?:non[- ]?randomi[sz]ed|not\s+randomi[sz]ed)\b/.test(combined)
  const isTier2 =
    !isNonRandomized &&
    (combined.includes('randomized controlled trial') ||
      /\brandomi[sz]ed\b/.test(combined) ||
      combined.includes('double-blind') ||
      combined.includes('crossover') ||
      combined.includes('clinical trial'))

  if (isTier1) {
    grade = 'tier1_consensus_or_meta'
    gradeLabelZh = 'Tier 1 · 共识声明 / 系统综述 / Meta 分析（高优先人工复核）'
    reviewAction = 'priority_human_review'
  } else if (isTier2) {
    grade = 'tier2_rct_or_trial'
    gradeLabelZh = 'Tier 2 · 随机对照 / 交叉试验（纳入循证观察列表）'
    reviewAction = 'monitor_watchlist'
  }

  const detectedSignals: string[] = []
  if (/120\s*g|high[- ]carb|fructose|glucose|hydrogel|gut training/.test(titleLower)) {
    detectedSignals.push('碳水上限 / 双通道比例 / 肠胃训练')
  }
  if (/sodium|hyponatremia|electrolyte|sweat|rehydrat|dehydrat/.test(titleLower)) {
    detectedSignals.push('补水 / 汗钠 / 低钠血症阈值')
  }
  if (/protein|leucine|creatine|glycogen resynthesis|recovery/.test(titleLower)) {
    detectedSignals.push('运动后恢复 / 蛋白质与肌酸')
  }
  if (/caffeine|bicarbonate|nitrate|beetroot|mouth rinse/.test(titleLower)) {
    detectedSignals.push('运动增补剂 / 碳水漱口')
  }
  if (/altitude|hypoxi|heat|cold|thermoregul/.test(titleLower)) {
    detectedSignals.push('极端环境（高温/寒冷/高海拔）')
  }
  if (detectedSignals.length === 0) {
    detectedSignals.push('综合运动营养参考')
  }

  return {
    article,
    topicId: topic.id,
    topicNameZh: topic.nameZh,
    grade,
    gradeLabelZh,
    reviewAction,
    detectedSignals,
    affectedBaseline: topic.baselineReference,
  }
}
