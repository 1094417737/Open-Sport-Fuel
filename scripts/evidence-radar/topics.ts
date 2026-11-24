import type { MetabolicArchetype } from '@open-sport-fuel/core'

export interface RadarTopic {
  id: string
  nameEn: string
  nameZh: string
  archetypes: MetabolicArchetype[]
  /** PubMed boolean query targeting peer-reviewed sports science literature */
  pubmedQuery: string
  /** Existing SDK parameters/constants that findings in this topic may challenge or refine */
  baselineReference: string
}

/**
 * Curated top-tier sports science journals filter to keep signal-to-noise high.
 */
export const TOP_JOURNALS_FILTER =
  '("Sports Med"[Journal] OR "Med Sci Sports Exerc"[Journal] OR "J Int Soc Sports Nutr"[Journal] OR "Int J Sport Nutr Exerc Metab"[Journal] OR "Br J Sports Med"[Journal] OR "J Appl Physiol (1985)"[Journal] OR "Eur J Sport Sci"[Journal] OR "Nutrients"[Journal])'

export const RADAR_TOPICS: RadarTopic[] = [
  {
    id: 'endurance_carbs_gut',
    nameEn: 'Endurance Carbohydrate Oxidation & Gut Training',
    nameZh: '耐力碳水氧化与肠胃训练（90-120 g/h 前沿）',
    archetypes: ['continuous_endurance', 'ultra_outdoor'],
    pubmedQuery:
      '(("carbohydrate"[Title/Abstract] AND ("endurance"[Title/Abstract] OR "marathon"[Title/Abstract] OR "cycling"[Title/Abstract] OR "ultra"[Title/Abstract])) AND ("oxidation"[Title/Abstract] OR "fructose"[Title/Abstract] OR "gastrointestinal"[Title/Abstract] OR "gut training"[Title/Abstract]))',
    baselineReference:
      'consensus-acsm-2016 gutCarbCap (60/75/90 g/h), modern-endurance-2024 (105 g/h), 8% isotonic cap',
  },
  {
    id: 'hydration_sodium_heat',
    nameEn: 'Sweat Rate, Sodium Replacement & Heat Stress',
    nameZh: '出汗率、汗钠补充与高温/低钠血症防线',
    archetypes: ['continuous_endurance', 'intermittent_high_intensity', 'ultra_outdoor'],
    pubmedQuery:
      '(("sweat sodium"[Title/Abstract] OR "hyponatremia"[Title/Abstract] OR "fluid replacement"[Title/Abstract] OR "rehydration"[Title/Abstract]) AND ("exercise"[Title/Abstract] OR "athletes"[Title/Abstract] OR "heat"[Title/Abstract]))',
    baselineReference:
      '70% sweat sodium replacement (200-1500 mg/h), HIGH_FLUID_WARN >= 800 ml/h, 125-150% post fluid recovery',
  },
  {
    id: 'recovery_protein_strength',
    nameEn: 'Post-Exercise Recovery, Protein Synthesis & Creatine',
    nameZh: '运动后恢复、蛋白质合成与肌酸研究',
    archetypes: ['strength_hypertrophy', 'intermittent_high_intensity', 'continuous_endurance'],
    pubmedQuery:
      '(("muscle protein synthesis"[Title/Abstract] OR "glycogen resynthesis"[Title/Abstract] OR "creatine supplementation"[Title/Abstract]) AND ("exercise"[Title/Abstract] OR "resistance training"[Title/Abstract] OR "recovery"[Title/Abstract]))',
    baselineReference:
      'postProteinGPerKg (0.30-0.60 g/kg, cap 75g; Moore >=60y ramp; Tipton immobilization 2.0-2.5 g/kg/d), rapid glycogen resynthesis (1.1 g/kg/h), creatine 3-5 g/day (adult only)',
  },
  {
    id: 'intermittent_team_ergogenics',
    nameEn: 'Intermittent / Court / Combat Fueling & Ergogenics',
    nameZh: '球类/间歇高强度补给与运动营养增补剂',
    archetypes: ['intermittent_high_intensity'],
    pubmedQuery:
      '(("carbohydrate mouth rinse"[Title/Abstract] OR "team sport"[Title/Abstract] OR "intermittent exercise"[Title/Abstract] OR "caffeine"[Title/Abstract]) AND ("nutrition"[Title/Abstract] OR "fueling"[Title/Abstract] OR "performance"[Title/Abstract]))',
    baselineReference:
      'Intermittent cap 60 g/h, short high-intensity carb sip/rinse (25 g/h), caffeine 3-6 mg/kg (cap 400 mg)',
  },
  {
    id: 'altitude_cold_ultra',
    nameEn: 'Altitude, Cold Environment & Ultra-Endurance Physiology',
    nameZh: '高海拔、寒冷环境与超长耐力/户外代谢',
    archetypes: ['ultra_outdoor', 'continuous_endurance'],
    pubmedQuery:
      '(("high altitude"[Title/Abstract] OR "hypoxia"[Title/Abstract] OR "cold exposure"[Title/Abstract] OR "trail running"[Title/Abstract]) AND ("carbohydrate"[Title/Abstract] OR "energy expenditure"[Title/Abstract] OR "nutrition"[Title/Abstract]))',
    baselineReference:
      'Altitude carb boost >2000m (+10-20%), >4000m GI cap 60 g/h, Minetti slope energy cost',
  },
]
