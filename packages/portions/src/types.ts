export type PortionCatalogId =
  | 'hand_portions'
  | 'chinese_daily'
  | 'convenience_store'
  | 'sports_fuel'

export type PortionRole = 'carb' | 'protein' | 'fluid' | 'sodium' | 'vegetable'
export type DigestSpeed = 'fast' | 'medium' | 'slow'

export interface PortionUnit {
  id: string
  role: PortionRole
  nameEn: string
  nameZh: string
  unitLabelEn: string
  unitLabelZh: string
  visualCueEn: string
  visualCueZh: string
  carbsG: number
  proteinG: number
  fatG?: number
  fiberG?: number
  fluidMl: number
  sodiumMg: number
  step: number
  phases: Array<'pre' | 'intra' | 'post'>
  maxQtyPerMeal?: number
  digestSpeed?: DigestSpeed
  isLiquid?: boolean
  isTrailGear?: boolean
  isPlantBased?: boolean
  isOvoLacto?: boolean
  isHighFodmap?: boolean
  hasLactose?: boolean
  hasGluten?: boolean
  estimatedCostCny?: number
  weightGrams?: number
}

export interface MappedPortionItem {
  unitId: string
  quantity: number
  label: string
  visualCue: string
  role: PortionRole
  provides: {
    carbsG: number
    proteinG: number
    fatG: number
    fiberG: number
    fluidMl: number
    sodiumMg: number
  }
}

export interface PhasePracticalPlan {
  catalogId: PortionCatalogId
  items: MappedPortionItem[]
  plainLanguage: string
  delivered: {
    carbsG: number
    proteinG: number
    fatG: number
    fiberG: number
    fluidMl: number
    sodiumMg: number
  }
  /** Explicit diagnostic fields (never silently swallow shortfalls or dropped filters!) */
  diagnostics: {
    shortfalls: { carbsG: number; proteinG: number; fluidMl: number; sodiumMg: number }
    multiMealSplitRecommended: boolean
    unmetConstraints: string[]
    effectiveConcentrationPct: number | null
  }
}

export interface PracticalFuelPlan {
  catalogsUsed: {
    pre: PortionCatalogId
    intra: PortionCatalogId
    post: PortionCatalogId
  }
  pre: PhasePracticalPlan
  intra: PhasePracticalPlan
  post: PhasePracticalPlan
  oneGlanceSummary: string
}
