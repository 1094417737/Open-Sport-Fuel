import type { MetabolicArchetype, PacingPattern, WindowModel } from './schema.js'

export type { MetabolicArchetype }

export type LocomotionClass =
  | 'foot'
  | 'wheeled'
  | 'aquatic'
  | 'multi_stage'
  | 'court_field'
  | 'ring_mat'
  | 'gym'
  | 'gliding'
  | 'low_met'

/**
 * Evidence-Bounded Support Tiers (v0.3 Scope Governance):
 * - `tier1_consensus`: Backed by dedicated International Federation Nutrition Consensus (World Athletics, UCI, FINA, UEFA, ITF/WTA/ATP, ISSN, Reale Combat) + top wearable volume.
 * - `tier2_applied`: High-volume smartwatch modalities with validated biomechanical/metabolic models (hiking, rowing, general walking/fitness).
 * - `tier3_generic_met`: Out-of-scope niche activities routed cleanly to conservative 2024 Compendium MET + basic hydration with an explicit out-of-scope transparency warning.
 */
export type SportSupportTier = 'tier1_consensus' | 'tier2_applied' | 'tier3_generic_met'

export type SportTrait =
  | 'hypotonic_prone'
  | 'apnea_no_heavy_meal'
  | 'dcs_hydration_guard'
  | 'no_high_caffeine'
  | 'no_soft_flask_or_gel'
  | 'high_impact_eimd'

export interface ArchetypeMeta {
  id: MetabolicArchetype
  nameEn: string
  nameZh: string
  descriptionEn: string
  descriptionZh: string
  intraCarbThresholdMinutes: number
  defaultIntraMode: 'water_only' | 'carb_rinse_or_sip' | 'structured_endurance' | 'solid_mixed_ultra'
  postProteinGPerKg: number
}

export const ARCHETYPE_META: Readonly<Record<MetabolicArchetype, ArchetypeMeta>> = Object.freeze({
  continuous_endurance: {
    id: 'continuous_endurance',
    nameEn: 'Continuous Endurance',
    nameZh: '持续耐力型',
    descriptionEn: 'Sustained aerobic exercise (>45 min) where muscle/liver glycogen depletion and sweat loss drive performance.',
    descriptionZh: '持续有氧耐力运动（>45 分钟），核心瓶颈为糖原消耗与出汗电解质流失。',
    intraCarbThresholdMinutes: 60,
    defaultIntraMode: 'structured_endurance',
    postProteinGPerKg: 0.3,
  },
  intermittent_high_intensity: {
    id: 'intermittent_high_intensity',
    nameEn: 'Intermittent High-Intensity',
    nameZh: '间歇高强度型',
    descriptionEn: 'Team, racket, hybrid, and combat sports fueled during structured breaks (halftime, changeovers, rounds).',
    descriptionZh: '对抗球类、拍类、格斗与混合高强度间歇运动，依托中场/换边/局间窗口完成补给或漱口。',
    intraCarbThresholdMinutes: 45,
    defaultIntraMode: 'carb_rinse_or_sip',
    postProteinGPerKg: 0.35,
  },
  strength_hypertrophy: {
    id: 'strength_hypertrophy',
    nameEn: 'Strength & Conditioning',
    nameZh: '力量增肌与综合体能型',
    descriptionEn: 'Resistance training, Olympic lifting, and gym conditioning. Protein synthesis, leucine threshold & hydration lead.',
    descriptionZh: '抗阻、举重与健身房力量训练，重点为蛋白合成刺激、水合与可选肌酸/胶原康复。',
    intraCarbThresholdMinutes: 75,
    defaultIntraMode: 'water_only',
    postProteinGPerKg: 0.4,
  },
  ultra_outdoor: {
    id: 'ultra_outdoor',
    nameEn: 'Ultra-Endurance & Multi-Stage Outdoor',
    nameZh: '超长距离与多段户外耐力型',
    descriptionEn: 'Multi-hour trail running, triathlon, and mountain trekking where slope, load, GI tolerance, and staged transitions dominate.',
    descriptionZh: '多小时越野、铁人三项与山地徒步，核心挑战为坡度/负重、分段换项与肠胃耐受。',
    intraCarbThresholdMinutes: 60,
    defaultIntraMode: 'solid_mixed_ultra',
    postProteinGPerKg: 0.35,
  },
  general_met_fallback: {
    id: 'general_met_fallback',
    nameEn: 'General Low-Intensity / Out-of-Scope MET Fallback',
    nameZh: '日常低强度 / 通用 MET 兜底型',
    descriptionEn: 'Walking, mind-body, or out-of-scope niche activities using conservative 2024 Compendium MET & basic hydration without endurance carb loading.',
    descriptionZh: '日常快走、身心拉伸或超出核心循证范围的冷门运动，采用保守 MET 与基础水合，严禁套用耐力高碳负荷。',
    intraCarbThresholdMinutes: 90,
    defaultIntraMode: 'water_only',
    postProteinGPerKg: 0.25,
  },
})

export interface SportDefinition {
  id: string
  nameEn: string
  nameZh: string
  supportTier: SportSupportTier
  /** Governing federation / primary consensus citation IDs backing this sport */
  consensusCitationIds?: string[]
  archetype: MetabolicArchetype
  locomotion: LocomotionClass
  windowModel: WindowModel
  defaultPacing: PacingPattern
  defaultMet: number
  compendiumCode?: string
  sweatFactor: number
  isRunningImpact: boolean
  /** True for sports predominantly performed indoors (prevents false outdoor solar-heat load when isIndoor is omitted) */
  defaultIsIndoor?: boolean
  traits?: SportTrait[]
  maxIntraConcentrationPct?: number
  aliases: string[]
}

/**
 * 12 Bounded, High-Volume, Evidence-Backed Core Sports (v0.3 Scope Governance):
 * - 9 Tier-1 International Federation Consensus Sports (covering ~90% of endurance/strength/team/racket/combat nutrition science)
 * - 3 Tier-2 High-Volume Wearable Modalities (hiking, rowing, general walking/fitness — #2 on Strava!)
 * - Everything outside these 12 routes honestly to `tier3_generic_met` with `OUT_OF_SCOPE_GENERIC_MET_FALLBACK` warning
 *   (or can be injected per-tenant via `createFuelEngine({ sports })`).
 */
export const CORE_SPORT_CATALOG: readonly SportDefinition[] = Object.freeze([
  // ==================== TIER 1: INTERNATIONAL FEDERATION CONSENSUS (9) ====================
  {
    id: 'road_running',
    nameEn: 'Road Running / Marathon',
    nameZh: '路跑 / 马拉松',
    supportTier: 'tier1_consensus',
    consensusCitationIds: ['WORLD_ATHLETICS_2019', 'ACSM_2016', 'MINETTI_2002'],
    archetype: 'continuous_endurance',
    locomotion: 'foot',
    windowModel: 'continuous',
    defaultPacing: 'steady',
    defaultMet: 9.8,
    compendiumCode: '12050',
    sweatFactor: 1.0,
    isRunningImpact: true,
    traits: ['high_impact_eimd'],
    aliases: ['running', 'run', 'road_run', 'marathon', 'half_marathon', 'jogging', 'treadmill', 'treadmill_running', 'track_running', '跑步', '路跑', '马拉松', '半马', '慢跑', '跑步机'],
  },
  {
    id: 'trail_running',
    nameEn: 'Trail Running / Ultramarathon',
    nameZh: '越野跑 / 超马',
    supportTier: 'tier1_consensus',
    consensusCitationIds: ['WORLD_ATHLETICS_2019', 'TILLER_2019_ULTRA', 'MINETTI_2002', 'PANDOLF_1977'],
    archetype: 'ultra_outdoor',
    locomotion: 'foot',
    windowModel: 'continuous',
    defaultPacing: 'steady',
    defaultMet: 10.0,
    compendiumCode: '12050',
    sweatFactor: 1.05,
    isRunningImpact: true,
    traits: ['high_impact_eimd'],
    aliases: ['trail_run', 'ultra_running', 'ultra_trail', 'mountain_running', '越野', '越野跑', '百公里', '超级马拉松'],
  },
  {
    id: 'cycling',
    nameEn: 'Cycling (Road & Indoor)',
    nameZh: '骑行（公路车 / 室内骑行台）',
    supportTier: 'tier1_consensus',
    consensusCitationIds: ['UCI_2026_CYCLING', 'MARTIN_1998_CYCLING', 'BLOCKEN_2018'],
    archetype: 'continuous_endurance',
    locomotion: 'wheeled',
    windowModel: 'continuous',
    defaultPacing: 'steady',
    defaultMet: 8.5,
    compendiumCode: '01040',
    sweatFactor: 0.9,
    isRunningImpact: false,
    aliases: ['bike', 'biking', 'road_cycling', 'indoor_cycling', 'spinning', 'ride', '骑行', '公路车', '骑行台', '动感单车'],
  },
  {
    id: 'swimming',
    nameEn: 'Swimming (Pool & Open Water)',
    nameZh: '游泳（泳池 / 公开水域）',
    supportTier: 'tier1_consensus',
    consensusCitationIds: ['FINA_2014'],
    archetype: 'continuous_endurance',
    locomotion: 'aquatic',
    windowModel: 'windowed',
    defaultPacing: 'pool_sets',
    defaultMet: 8.3,
    compendiumCode: '18240',
    sweatFactor: 0.55,
    isRunningImpact: false,
    traits: ['hypotonic_prone', 'no_soft_flask_or_gel'],
    maxIntraConcentrationPct: 6,
    aliases: ['swim', 'pool_swimming', 'open_water_swimming', 'lap_swimming', '游泳', '公开水域游泳'],
  },
  {
    id: 'triathlon',
    nameEn: 'Triathlon',
    nameZh: '铁人三项',
    supportTier: 'tier1_consensus',
    consensusCitationIds: ['JEUKENDRUP_2011_TRI', 'UCI_2026_CYCLING', 'FINA_2014'],
    archetype: 'ultra_outdoor',
    locomotion: 'multi_stage',
    windowModel: 'staged',
    defaultPacing: 'triathlon_staged',
    defaultMet: 9.5,
    compendiumCode: '12150',
    sweatFactor: 1.0,
    isRunningImpact: false,
    traits: ['high_impact_eimd'],
    aliases: ['tri', 'ironman', '70.3', 'olympic_triathlon', '铁三', '铁人三项'],
  },
  {
    id: 'team_intermittent',
    nameEn: 'Team Field & Court Sports (Soccer / Basketball / Rugby)',
    nameZh: '同场对抗球类（足球 / 篮球 / 橄榄球）',
    supportTier: 'tier1_consensus',
    consensusCitationIds: ['UEFA_2021'],
    archetype: 'intermittent_high_intensity',
    locomotion: 'court_field',
    windowModel: 'windowed',
    defaultPacing: 'match_halves',
    defaultMet: 8.0,
    compendiumCode: '15610',
    sweatFactor: 1.0,
    isRunningImpact: true,
    traits: ['high_impact_eimd', 'no_soft_flask_or_gel'],
    aliases: ['soccer', 'football', 'basketball', 'rugby', 'hockey', 'volleyball', 'futsal', '足球', '篮球', '橄榄球', '冰球', '排球'],
  },
  {
    id: 'racket_sports',
    nameEn: 'Racket Sports (Tennis / Badminton / Padel / Pickleball)',
    nameZh: '隔网拍类运动（网球 / 羽毛球 / 板式网球 / 匹克球）',
    supportTier: 'tier1_consensus',
    consensusCitationIds: ['ITF_WTA_ATP_2025'],
    archetype: 'intermittent_high_intensity',
    locomotion: 'court_field',
    windowModel: 'windowed',
    defaultPacing: 'match_quarters',
    defaultMet: 7.5,
    compendiumCode: '15675',
    sweatFactor: 0.95,
    isRunningImpact: true,
    traits: ['high_impact_eimd', 'no_soft_flask_or_gel'],
    aliases: ['tennis', 'badminton', 'padel', 'pickleball', 'squash', 'table_tennis', 'racquetball', '网球', '羽毛球', '板式网球', '匹克球', '壁球', '乒乓球'],
  },
  {
    id: 'strength_hypertrophy',
    nameEn: 'Strength & Conditioning (Gym / Weightlifting / CrossFit)',
    nameZh: '力量增肌与体能（健身房 / 举重 / CrossFit）',
    supportTier: 'tier1_consensus',
    consensusCitationIds: ['ISSN_PROTEIN_2017', 'ISSN_CREATINE_2017', 'ISSN_TIMING_2017'],
    archetype: 'strength_hypertrophy',
    locomotion: 'gym',
    windowModel: 'windowed',
    defaultPacing: 'strength_sets',
    defaultMet: 6.0,
    compendiumCode: '02050',
    sweatFactor: 0.7,
    isRunningImpact: false,
    defaultIsIndoor: true,
    traits: ['high_impact_eimd', 'no_soft_flask_or_gel'],
    aliases: ['strength_training', 'strength', 'gym', 'weightlifting', 'powerlifting', 'bodybuilding', 'resistance_training', 'crossfit', 'hiit', 'hyrox', 'functional_fitness', 'calisthenics', '力量训练', '撸铁', '健身', '健身房', '举重'],
  },
  {
    id: 'combat_sports',
    nameEn: 'Combat Sports (Boxing / MMA / Wrestling / BJJ)',
    nameZh: '格斗对抗（拳击 / 综合格斗 / 摔跤 / 柔术）',
    supportTier: 'tier1_consensus',
    consensusCitationIds: ['REALE_2017_COMBAT', 'CARTER_2004_RINSE'],
    archetype: 'intermittent_high_intensity',
    locomotion: 'ring_mat',
    windowModel: 'windowed',
    defaultPacing: 'combat_rounds',
    defaultMet: 9.0,
    compendiumCode: '15100',
    sweatFactor: 1.15,
    isRunningImpact: false,
    traits: ['high_impact_eimd', 'no_soft_flask_or_gel'],
    aliases: ['boxing', 'mma', 'kickboxing', 'muay_thai', 'wrestling', 'bjj', 'judo', 'taekwondo', 'karate', '拳击', '综合格斗', '泰拳', '摔跤', '柔术', '柔道', '散打', '搏击'],
  },

  // ==================== TIER 2: HIGH-VOLUME WEARABLE APPLIED MODALITIES (3) ====================
  {
    id: 'hiking',
    nameEn: 'Hiking / Trekking / Mountaineering',
    nameZh: '徒步 / 登山 / 重装穿越',
    supportTier: 'tier2_applied',
    consensusCitationIds: ['PANDOLF_1977', 'MINETTI_2002', 'CASTELLANI_2006_COLD'],
    archetype: 'ultra_outdoor',
    locomotion: 'foot',
    windowModel: 'continuous',
    defaultPacing: 'steady',
    defaultMet: 6.0,
    compendiumCode: '17080',
    sweatFactor: 0.85,
    isRunningImpact: false,
    aliases: ['hike', 'trekking', 'mountaineering', 'backpacking', '徒步', '登山', '重装徒步'],
  },
  {
    id: 'rowing',
    nameEn: 'Rowing / Indoor Erg / Paddling',
    nameZh: '赛艇 / 划船机 / 皮划艇',
    supportTier: 'tier2_applied',
    consensusCitationIds: ['ACSM_2016'],
    archetype: 'continuous_endurance',
    locomotion: 'aquatic',
    windowModel: 'continuous',
    defaultPacing: 'steady',
    defaultMet: 8.5,
    compendiumCode: '18150',
    sweatFactor: 0.9,
    isRunningImpact: false,
    aliases: ['row', 'indoor_rowing', 'erg', 'kayaking', 'canoeing', '划船', '划船机', '赛艇', '皮划艇'],
  },
  {
    id: 'general_walking_fitness',
    nameEn: 'Walking / Yoga / Pilates / General Low-Intensity',
    nameZh: '健走 / 瑜伽 / 普拉提 / 日常低强度健身',
    supportTier: 'tier2_applied',
    consensusCitationIds: ['COMPENDIUM_2024', 'SAWKA_2007'],
    archetype: 'general_met_fallback',
    locomotion: 'low_met',
    windowModel: 'continuous',
    defaultPacing: 'steady',
    defaultMet: 4.5,
    compendiumCode: '17190',
    sweatFactor: 0.85,
    isRunningImpact: false,
    traits: ['no_soft_flask_or_gel'],
    aliases: ['walking', 'walk', 'brisk_walking', 'yoga', 'pilates', 'stretching', 'mobility', 'elliptical', '散步', '快走', '健走', '瑜伽', '普拉提', '拉伸'],
  },
])

/** Readonly view of the 12 bounded core sports. Use `createFuelEngine({ sports })` for custom vertical sports. */
export const SPORT_CATALOG: readonly SportDefinition[] = CORE_SPORT_CATALOG

export function normalizeSportKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
}

export function validateSportDefinition(spec: SportDefinition): SportDefinition {
  const id = normalizeSportKey(spec.id)
  if (!id) throw new Error('Sport id must be a non-empty string')
  if (!Number.isFinite(spec.defaultMet) || spec.defaultMet < 1.2 || spec.defaultMet > 25) {
    throw new Error(`Invalid defaultMet for sport "${id}": ${spec.defaultMet}`)
  }
  if (!Number.isFinite(spec.sweatFactor) || spec.sweatFactor < 0.1 || spec.sweatFactor > 3.0) {
    throw new Error(`Invalid sweatFactor for sport "${id}": ${spec.sweatFactor}`)
  }
  return {
    ...spec,
    id,
    supportTier: spec.supportTier ?? 'tier2_applied',
    aliases: Array.isArray(spec.aliases) ? spec.aliases.filter((a) => typeof a === 'string' && a.trim().length > 0) : [],
    traits: Array.isArray(spec.traits) ? [...spec.traits] : [],
  }
}

/**
 * Pure immutable catalog builder (custom sports strictly take precedence over built-in sports).
 */
export function buildSportCatalog(customSports: readonly SportDefinition[] = []): SportDefinition[] {
  const validatedCustom = customSports.map(validateSportDefinition)
  const customIds = new Set(validatedCustom.map((s) => s.id))
  const mergedCore = CORE_SPORT_CATALOG.filter((s) => !customIds.has(s.id))
  return [...validatedCustom, ...mergedCore]
}

const QUARTER_TEAM_TOKENS = ['basketball', 'hockey', 'volleyball', '篮球', '冰球', '排球']
const HIGH_MET_HYBRID_TOKENS = ['crossfit', 'hiit', 'hyrox']
const INDOOR_HINT_TOKENS = [
  'treadmill', 'indoor', 'spinning', 'erg', 'badminton', 'table_tennis', 'squash', 'yoga', 'pilates', 'elliptical',
  '跑步机', '室内', '骑行台', '动感单车', '划船机', '羽毛球', '乒乓球', '壁球', '瑜伽', '普拉提',
]
/** Explicitly excluded marginal/niche keywords that must NEVER hijack Tier-1/2 sports via substring matching */
const EXCLUDED_NICHE_PREFIXES = [
  'gravel', 'mtb', 'mountain_bik', 'trail_bik',
  'motor', 'ebike', 'e_bike', 'kart', 'horse', 'equestrian', 'ski', 'snowboard', 'dance', 'ballet',
  'golf', 'climb', 'boulder', 'surf', 'scuba', 'freediv', 'archery', 'paragliding',
  '砾石', '山地车', '山地骑行',
  '马术', '滑雪', '舞蹈', '高尔夫', '攀岩', '冲浪', '潜水', '射箭', '滑翔伞', '摩托', '赛车',
]

/**
 * Pure, deterministic sport resolver (ZERO global mutable state!).
 * Sports outside the 12 Tier-1/Tier-2 validated sports honestly fall back to `tier3_generic_met`.
 */
export function resolveSport(
  sportInput: string,
  archetypeOverride?: MetabolicArchetype,
  customMet?: number,
  customSports?: readonly SportDefinition[]
): SportDefinition {
  const norm = normalizeSportKey(sportInput)
  const rawLower = sportInput.trim().toLowerCase()
  const catalog = buildSportCatalog(customSports)
  const inputTokens = new Set(norm.split('_').filter(Boolean))

  // 1. Exact ID / name / alias match (custom tenant sports checked FIRST so users can explicitly opt-in to any niche sport!)
  let matched = catalog.find(
    (s) =>
      normalizeSportKey(s.id) === norm ||
      s.nameEn.toLowerCase() === rawLower ||
      s.nameZh === sportInput.trim() ||
      s.aliases.some((a) => normalizeSportKey(a) === norm || a.toLowerCase() === rawLower)
  )

  // Block excluded niche sports from falling through into fuzzy substring matches (e.g., motorcycling -> cycling!)
  const isExcludedNiche = !matched && EXCLUDED_NICHE_PREFIXES.some((tok) => norm.includes(tok))

  // 2. Token-boundary match scored by specificity (prevents 'motorcycling'/'gravel_cycling'/'trail_biking' hijacking!)
  if (!matched && !isExcludedNiche && norm.length >= 4) {
    let bestScore = 0
    for (const s of catalog) {
      const keys = [normalizeSportKey(s.id), ...s.aliases.map(normalizeSportKey)]
      for (const k of keys) {
        if (k.length < 4) continue
        const exactTokenHit = inputTokens.has(k)
        // Only allow compound substring match for longer multi-char tokens (>=6) to prevent 'bike'/'ride' false hits
        const compoundHit = k.length >= 6 && norm.includes(k)
        if (exactTokenHit || compoundHit) {
          const score = k.length + (exactTokenHit ? 10 : 0)
          if (score > bestScore) {
            bestScore = score
            matched = s
          }
        }
      }
    }
  }

  if (matched) {
    let archetype = archetypeOverride ?? matched.archetype
    let pacing = matched.defaultPacing
    let windowModel = matched.windowModel
    let met = customMet ?? matched.defaultMet
    let sweatFactor = matched.sweatFactor
    let isRunningImpact = matched.isRunningImpact
    let defaultIsIndoor = matched.defaultIsIndoor ?? INDOOR_HINT_TOKENS.some((t) => norm.includes(t))

    if (matched.id === 'team_intermittent') {
      if (QUARTER_TEAM_TOKENS.some((tok) => norm.includes(tok))) pacing = 'match_quarters'
      if ((norm.includes('volleyball') || norm.includes('排球')) && !customMet) met = 5.5
      if (norm.includes('hockey') || norm.includes('冰球')) isRunningImpact = false
    }
    if (matched.id === 'racket_sports') {
      if (norm.includes('table_tennis') || norm.includes('乒乓')) {
        if (!customMet) met = 4.0
        isRunningImpact = false
        sweatFactor = 0.65
      } else if ((norm.includes('pickleball') || norm.includes('匹克球')) && !customMet) {
        met = 5.5
      }
    }
    if (matched.id === 'swimming' && (norm.includes('open_water') || norm.includes('公开水域'))) {
      windowModel = 'continuous'
      pacing = 'steady'
      defaultIsIndoor = false
    }
    if (matched.id === 'rowing' && (norm.includes('kayak') || norm.includes('canoe') || norm.includes('皮划艇'))) {
      if (!customMet) met = 5.0
    }
    if (matched.id === 'strength_hypertrophy' && HIGH_MET_HYBRID_TOKENS.some((tok) => norm.includes(tok))) {
      if (!archetypeOverride) archetype = 'intermittent_high_intensity'
      if (!customMet) met = 9.0
      sweatFactor = 1.0
    }
    if (matched.id === 'general_walking_fitness') {
      if ((norm.includes('yoga') || norm.includes('pilates') || norm.includes('瑜伽') || norm.includes('普拉提')) && !customMet) {
        met = 3.3
      } else if ((norm.includes('stretch') || norm.includes('拉伸')) && !customMet) {
        met = 2.5
      } else if (norm.includes('elliptical') && !customMet) {
        met = 5.5
      } else if (
        (norm.includes('walk') || norm.includes('快走') || norm.includes('健走') || norm.includes('散步')) &&
        !customMet
      ) {
        met = 5.0
      }
    }

    return {
      ...matched,
      archetype,
      windowModel,
      defaultPacing: pacing,
      defaultMet: met,
      sweatFactor,
      isRunningImpact,
      defaultIsIndoor,
    }
  }

  // Honest Tier-3 Out-of-Scope Fallback: conservative Compendium MET + basic hydration, NEVER Margaria or marathon carb-load!
  return {
    id: norm || 'custom_activity',
    nameEn: sportInput.trim(),
    nameZh: sportInput.trim(),
    supportTier: 'tier3_generic_met',
    consensusCitationIds: ['COMPENDIUM_2024', 'SAWKA_2007'],
    archetype: archetypeOverride ?? 'general_met_fallback',
    locomotion: 'low_met',
    windowModel: 'continuous',
    defaultPacing: 'steady',
    defaultMet: customMet ?? 4.5,
    sweatFactor: 0.65,
    isRunningImpact: false,
    traits: ['no_soft_flask_or_gel'],
    aliases: [],
  }
}
