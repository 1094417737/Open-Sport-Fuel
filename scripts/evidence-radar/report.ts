import { PROTOCOLS } from '@open-sport-fuel/core'
import type { ClassifiedPaper } from './classifier.js'

export interface RadarReportPayload {
  generatedAt: string
  lookbackDays: number
  totalScanned: number
  counts: {
    tier1: number
    tier2: number
    tier3: number
  }
  papers: ClassifiedPaper[]
}

/**
 * Neutralizes raw HTML tags, Markdown control chars, and newline injection in untrusted
 * external bibliography metadata fetched from PubMed.
 */
export function sanitizeMarkdownText(raw: string): string {
  return raw
    .replace(/[\r\n]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_[\]|])/g, '\\$1')
    .trim()
}

/**
 * Generates an auditable Markdown research radar report comparing newly published
 * peer-reviewed papers against Open-Sport-Fuel's current Evidence-as-Code protocols.
 */
export function buildRadarMarkdown(report: RadarReportPayload): string {
  const tier1 = report.papers.filter((p) => p.grade === 'tier1_consensus_or_meta')
  const tier2 = report.papers.filter((p) => p.grade === 'tier2_rct_or_trial')
  const tier3 = report.papers.filter((p) => p.grade === 'tier3_emerging_or_observational')

  const lines: string[] = [
    `# Open-Sport-Fuel 前沿运动科学论文雷达周报`,
    '',
    `> **生成时间**：${sanitizeMarkdownText(report.generatedAt)} ｜ **检索回溯窗口**：近 ${report.lookbackDays} 天 ｜ **共收录权威期刊论文**：${report.totalScanned} 篇`,
    `> **安全红线声明**：本机器人采用离线检索 + 人工审校模式，**绝不会在运行时自动修改 \`@open-sport-fuel/core\` 生理计算公式**。所有参数变更必须经由 PR + 单元测试 + 同行评审共识确认后，通过版本化协议（Evidence-as-Code）发布。`,
    '',
    `## 一、统计概览`,
    '',
    `| 证据层级 | 篇数 | 处理策略 |`,
    `| :--- | :---: | :--- |`,
    `| **Tier 1**（共识声明 / Meta 分析 / 系统综述） | **${tier1.length}** | 高优先人工复核，评估是否更新协议或新增循证文献 |`,
    `| **Tier 2**（随机对照 / 交叉临床试验） | **${tier2.length}** | 纳入循证观察池，等待重复验证或纳入 \`experimental\` 协议 |`,
    `| **Tier 3**（前沿初探 / 观察性研究） | **${tier3.length}** | 仅做前沿视野参考，严禁直接修改默认共识参数 |`,
    '',
    `## 二、当前 SDK 循证协议基线（对标基准）`,
    '',
    `| 协议 ID | 层级 | 肠胃碳水上限 (Low/Mod/Well) | 等渗上限 | 运动后补液系数 |`,
    `| :--- | :--- | :---: | :---: | :---: |`,
    ...Object.values(PROTOCOLS).map(
      (p) =>
        `| \`${p.id}\` | ${p.tier} | ${p.gutCarbCapGPerHour.Low} / ${p.gutCarbCapGPerHour.Moderate} / ${p.gutCarbCapGPerHour.Well} g/h | ${Math.round(p.maxIsotonicConcentration * 100)}% | ${Math.round(p.defaultPostFluidReplacementFactor * 100)}% |`
    ),
    '',
  ]

  const renderSection = (title: string, items: ClassifiedPaper[]) => {
    lines.push(`## ${title}`, '')
    if (items.length === 0) {
      lines.push('*本周期内该层级暂无新增命中文献。*', '')
      return
    }
    for (const item of items) {
      const { article } = item
      const safeTitle = sanitizeMarkdownText(article.title)
      const safeJournal = sanitizeMarkdownText(article.journal)
      const safeDate = sanitizeMarkdownText(article.pubDate)
      const safePmid = article.pmid.replace(/[^0-9]/g, '')
      const safeUrl = `https://pubmed.ncbi.nlm.nih.gov/${safePmid}/`
      const authorStr =
        article.authors.length > 0
          ? article.authors.map(sanitizeMarkdownText).join(', ')
          : 'Unknown'
      const doiLink = article.doi ? ` | DOI: \`${article.doi.replace(/[`\r\n]/g, '')}\`` : ''
      lines.push(`### ${safeTitle}`)
      lines.push(`- **期刊与日期**：*${safeJournal}* (${safeDate}) | [PubMed #${safePmid}](${safeUrl})${doiLink}`)
      lines.push(`- **作者**：${authorStr}`)
      lines.push(`- **所属主题**：${sanitizeMarkdownText(item.topicNameZh)}`)
      lines.push(`- **命中信号**：${item.detectedSignals.map(sanitizeMarkdownText).join('、')}`)
      lines.push(`- **对标当前基线**：${sanitizeMarkdownText(item.affectedBaseline)}`)
      lines.push('')
    }
  }

  renderSection('三、高优先复核（Tier 1：共识 / Meta 分析 / 系统综述）', tier1)
  renderSection('四、重点观察（Tier 2：随机对照 / 交叉试验）', tier2)
  renderSection('五、前沿动态参考（Tier 3：其他最新研究）', tier3)

  lines.push(
    `## 六、维护者人工审核 Checklist（发版前必检）`,
    '',
    `- [ ] 确认 Tier 1 论文样本人群（精英选手 vs 大众业余）与风险边界`,
    `- [ ] 若需新增/修改常量，仅在 \`packages/core/src/evidence.ts\` 中登记 DOI 并新增或更新对应协议版本`,
    `- [ ] 补充边界单元测试（如湿球温度熔断、低钠血症、高海拔、青少年护栏）并确保 \`npm test\` 100% 通过`,
    ''
  )

  return lines.join('\n')
}
