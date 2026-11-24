import type { SportDefinition } from '../archetypes.js'
import type { PacingPattern } from '../schema.js'

export type EventStage = 'swim' | 'bike' | 'run' | 'work' | 'break' | 'surface'
export type FlavorProfile = 'sweet' | 'savory' | 'neutral'

/**
 * Canonical Single-Source-of-Truth Ingestion Event (v0.3).
 *
 * IRON CONSERVATION LAW:
 * - intra.totalCarbsG === sum(events.carbsG)
 * - intra.totalFluidMl === sum(events.fluidMl)
 * - intra.totalSodiumMg === sum(events.sodiumMg)
 * - Mouth-rinse events (`action === 'rinse'`) strictly contribute 0 to totals.
 * - Ultra sessions (>= 8h) include savory protein/fat & delayed nocturnal caffeine slots (Tiller 2019).
 */
export interface IngestionEvent {
  minuteOffset: number
  timeLabel: string
  stage: EventStage
  action: 'ingest' | 'rinse'
  carbsG: number
  proteinG: number
  fatG: number
  fluidMl: number
  sodiumMg: number
  caffeineMg: number
  flavorProfile: FlavorProfile
  concentrationPct?: number
  ruleCode: string
}

export interface EventStreamResult {
  events: IngestionEvent[]
  totals: {
    carbsG: number
    proteinG: number
    fatG: number
    fluidMl: number
    sodiumMg: number
    caffeineMg: number
  }
  /** Effective reconciled hourly carb rate after enforcing physiological concentration/window caps */
  effectiveCarbsGPerHour: number
  stageBoundaries?: {
    swimEndMin: number
    bikeEndMin: number
  }
  citationIds: string[]
}

function formatMinuteLabel(min: number): string {
  const rounded = Math.max(0, Math.round(min))
  const h = Math.floor(rounded / 60)
  const m = rounded % 60
  return h > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`
}

/**
 * Largest-Remainder (Hamilton / Bresenham) integer quota distributor.
 * Guarantees sum(allocations) === Math.round(totalQuota) with ZERO rounding drift or 90->91m cliff jumps!
 */
function distributeQuotaByWeights(totalQuota: number, weights: number[]): number[] {
  const target = Math.max(0, Math.round(totalQuota))
  if (weights.length === 0 || target === 0) return weights.map(() => 0)
  const sumW = weights.reduce((a, b) => a + Math.max(0, b), 0)
  if (sumW <= 0) return weights.map(() => 0)

  const exact = weights.map((w) => (target * Math.max(0, w)) / sumW)
  const floored = exact.map((v) => Math.floor(v))
  let remainder = target - floored.reduce((a, b) => a + b, 0)

  const order = exact
    .map((v, idx) => ({ idx, frac: v - floored[idx] }))
    .sort((a, b) => b.frac - a.frac)

  for (let i = 0; i < remainder && i < order.length; i++) {
    floored[order[i].idx] += 1
  }
  return floored
}

export interface BuildEventStreamInput {
  sport: SportDefinition
  pacingPattern: PacingPattern
  durationMinutes: number
  startTimeMinutes?: number
  isOvernightEvent?: boolean
  caffeineAllowed?: boolean
  /** Remaining daily caffeine budget for intra-exercise dosing (mg, defaults to 300) */
  maxIntraCaffeineMg?: number
  carbsGPerHour: number
  fluidMlPerHour: number
  sodiumMgPerHour: number
  effectiveGutCapGPerHour: number
  carbsRequired: boolean
}

interface SlotTemplate {
  minuteOffset: number
  stage: EventStage
  action: 'ingest' | 'rinse'
  carbWeight: number
  fluidWeight: number
  sodiumWeight: number
  ruleCode: string
  maxCarbG?: number
}

/**
 * Exact-Quota Declarative 3-Model Ingestion Event Partitioner (v0.3).
 *
 * Fixes ALL v0.2 event-stream defects:
 * - Zero `90 -> 91 min` +33.3% cliff jump (Largest-Remainder exact-quota distribution!).
 * - Zero `durationMinutes = 5, 10` triathlon `bikeEndMin > durationMinutes` overflow.
 * - Triathlon bike leg strictly respects `effectiveGutCapGPerHour` and max concentration cap, plus T2 slot.
 * - `match_halves` scales beyond 100m; `match_quarters` is strictly monotonic; `scuba` 45m gets surface hydration.
 * - Swimming reconciles `effectiveCarbsGPerHour` with `<= 6%` concentration cap so `events`, `carbsPerHour`, and `homemadeMix` agree 100%.
 * - Ultra sessions >= 8h inject savory protein/fat & delayed 01:00-05:00 nocturnal caffeine doses (Tiller 2019).
 */
export function buildIngestionEventStream(input: BuildEventStreamInput): EventStreamResult {
  const {
    sport,
    pacingPattern,
    durationMinutes,
    startTimeMinutes,
    isOvernightEvent = false,
    caffeineAllowed = true,
    maxIntraCaffeineMg = 300,
    carbsGPerHour,
    fluidMlPerHour,
    sodiumMgPerHour,
    effectiveGutCapGPerHour,
    carbsRequired,
  } = input

  const hours = durationMinutes / 60
  const citationIds: string[] = []
  const slots: SlotTemplate[] = []
  let stageBoundaries: EventStreamResult['stageBoundaries']
  const maxConcPct = sport.maxIntraConcentrationPct

  // =========================================================================
  // MODEL 1: STAGED (Triathlon: Swim [0 ingest] -> T1 -> Bike -> T2 -> Run)
  // =========================================================================
  if (sport.windowModel === 'staged' || pacingPattern === 'triathlon_staged') {
    citationIds.push('JEUKENDRUP_2011_TRI')
    // Smooth interpolation from sprint (18% swim / 50% bike / 32% run) to Ironman (10% / 52% / 38%)
    const longFrac = Math.min(1, Math.max(0, (durationMinutes - 60) / 540))
    const swimFrac = 0.18 - 0.08 * longFrac
    const bikeFrac = 0.50 + 0.02 * longFrac

    const swimEndMin = Math.max(1, Math.min(durationMinutes - 2, Math.round(durationMinutes * swimFrac)))
    const bikeEndMin = Math.max(
      swimEndMin + 1,
      Math.min(durationMinutes - 1, Math.round(durationMinutes * (swimFrac + bikeFrac)))
    )
    stageBoundaries = { swimEndMin, bikeEndMin }

    if (durationMinutes >= 20) {
      // T1 transition immediately after swim exit
      slots.push({
        minuteOffset: swimEndMin,
        stage: 'bike',
        action: 'ingest',
        carbWeight: 0.7,
        fluidWeight: 0.8,
        sodiumWeight: 0.8,
        ruleCode: 'TRI_T1_BIKE_START',
      })

      // Bike segment (strictly capped at effectiveGutCapGPerHour per interval!)
      const bikeStep = durationMinutes >= 120 ? 20 : 15
      const maxBikeCarbPerStep = Math.round(effectiveGutCapGPerHour * (bikeStep / 60))
      for (let t = swimEndMin + bikeStep; t < bikeEndMin; t += bikeStep) {
        slots.push({
          minuteOffset: t,
          stage: 'bike',
          action: 'ingest',
          carbWeight: 1.12,
          fluidWeight: 1.05,
          sodiumWeight: 1.0,
          maxCarbG: maxBikeCarbPerStep,
          ruleCode: 'TRI_BIKE_HIGH_ABSORPTION',
        })
      }

      // T2 transition right before run start (eliminates 20-min post-T2 blind spot!)
      if (bikeEndMin < durationMinutes - 3 && bikeEndMin > swimEndMin + 3) {
        slots.push({
          minuteOffset: bikeEndMin,
          stage: 'run',
          action: 'ingest',
          carbWeight: 0.75,
          fluidWeight: 0.85,
          sodiumWeight: 0.85,
          ruleCode: 'TRI_T2_RUN_TRANSITION',
        })
      }

      // Run segment (impact-derated 0.85x)
      const runStep = durationMinutes >= 120 ? 20 : 15
      const runCutoff = Math.min(10, Math.max(3, Math.round(durationMinutes * 0.06)))
      for (let t = bikeEndMin + runStep; t < durationMinutes - runCutoff; t += runStep) {
        slots.push({
          minuteOffset: t,
          stage: 'run',
          action: 'ingest',
          carbWeight: 0.85,
          fluidWeight: 0.9,
          sodiumWeight: 0.95,
          ruleCode: 'TRI_RUN_IMPACT_DERATED',
        })
      }
    }
  }
  // =========================================================================
  // MODEL 2: WINDOWED (Route strictly on resolved pacingPattern so e.g. swimming+steady routes cleanly to Model 3!)
  // =========================================================================
  else if (
    pacingPattern === 'match_halves' ||
    pacingPattern === 'match_quarters' ||
    pacingPattern === 'combat_rounds' ||
    pacingPattern === 'pool_sets' ||
    pacingPattern === 'strength_sets' ||
    pacingPattern === 'surface_intervals'
  ) {
    if (pacingPattern === 'match_halves') {
      citationIds.push('UEFA_2021')
      // Scales cleanly for standard 90m matches AND tournament double-headers/extra-time (>100m)
      const halfSpan = durationMinutes <= 105 ? Math.round(durationMinutes / 2) : 45
      for (let hStart = 0; hStart < durationMinutes - 10; hStart += halfSpan) {
        const breakAt = hStart + halfSpan
        const midCool = hStart + Math.round(halfSpan * 0.5)
        if (halfSpan >= 35 && midCool < durationMinutes - 8) {
          slots.push({
            minuteOffset: midCool,
            stage: 'break',
            action: 'ingest',
            carbWeight: 0.25,
            fluidWeight: 0.4,
            sodiumWeight: 0.4,
            ruleCode: 'MATCH_COOLING_BREAK_SIP',
          })
        }
        if (breakAt < durationMinutes - 8) {
          slots.push({
            minuteOffset: breakAt,
            stage: 'break',
            action: 'ingest',
            carbWeight: 1.0,
            fluidWeight: 1.0,
            sodiumWeight: 1.0,
            maxCarbG: 45,
            ruleCode: 'MATCH_HALFTIME_BOLUS',
          })
        }
      }
    } else if (pacingPattern === 'match_quarters') {
      // Fixed 15-min step guarantees strict monotonicity across 59m -> 60m!
      const step = 15
      const cutoff = 5
      for (let t = step; t < durationMinutes - cutoff; t += step) {
        slots.push({
          minuteOffset: t,
          stage: 'break',
          action: 'ingest',
          carbWeight: 1.0,
          fluidWeight: 1.0,
          sodiumWeight: 1.0,
          ruleCode: 'QUARTER_OR_CHANGEOVER_SIP',
        })
      }
    } else if (pacingPattern === 'combat_rounds') {
      citationIds.push('CARTER_2004_RINSE')
      const roundStep = durationMinutes <= 25 ? 4 : 6
      for (let t = roundStep; t < durationMinutes - 2; t += roundStep) {
        if (durationMinutes <= 30) {
          slots.push({
            minuteOffset: t,
            stage: 'break',
            action: 'rinse',
            carbWeight: 0,
            fluidWeight: 0,
            sodiumWeight: 0,
            ruleCode: 'COMBAT_ROUND_MOUTH_RINSE',
          })
        } else {
          const isSipBreak = Math.round(t / roundStep) % 2 === 0
          slots.push({
            minuteOffset: t,
            stage: 'break',
            action: isSipBreak ? 'ingest' : 'rinse',
            carbWeight: isSipBreak ? 1.0 : 0,
            fluidWeight: isSipBreak ? 1.0 : 0,
            sodiumWeight: isSipBreak ? 1.0 : 0,
            ruleCode: isSipBreak ? 'COMBAT_SPARRING_SMALL_SIP' : 'COMBAT_ROUND_MOUTH_RINSE',
          })
        }
      }
    } else if (pacingPattern === 'pool_sets') {
      citationIds.push('FINA_2014')
      const step = 20
      const cutoff = 8
      for (let t = step; t < durationMinutes - cutoff; t += step) {
        slots.push({
          minuteOffset: t,
          stage: 'break',
          action: 'ingest',
          carbWeight: 1.0,
          fluidWeight: 1.0,
          sodiumWeight: 1.0,
          ruleCode: 'SWIM_POOL_WALL_ISOTONIC_SIP',
        })
      }
      if (slots.length === 0 && durationMinutes >= 15) {
        slots.push({
          minuteOffset: Math.round(durationMinutes / 2),
          stage: 'break',
          action: 'ingest',
          carbWeight: 1.0,
          fluidWeight: 1.0,
          sodiumWeight: 1.0,
          ruleCode: 'SWIM_POOL_WALL_ISOTONIC_SIP',
        })
      }
    } else if (pacingPattern === 'strength_sets') {
      const step = 20
      const cutoff = 8
      for (let t = step; t < durationMinutes - cutoff; t += step) {
        slots.push({
          minuteOffset: t,
          stage: 'break',
          action: 'ingest',
          carbWeight: 1.0,
          fluidWeight: 1.0,
          sodiumWeight: 1.0,
          ruleCode: 'STRENGTH_REST_BETWEEN_SETS',
        })
      }
      if (slots.length === 0 && durationMinutes >= 15) {
        slots.push({
          minuteOffset: Math.round(durationMinutes / 2),
          stage: 'break',
          action: 'ingest',
          carbWeight: 1.0,
          fluidWeight: 1.0,
          sodiumWeight: 1.0,
          ruleCode: 'STRENGTH_REST_BETWEEN_SETS',
        })
      }
    } else if (pacingPattern === 'surface_intervals') {
      citationIds.push('PENDERGAST_2009_DIVING')
      const isApnea = sport.traits?.includes('apnea_no_heavy_meal')
      // Ensure standard 45-min single-tank scuba dive receives a surface hydration slot!
      const step = isApnea ? 20 : durationMinutes <= 60 ? Math.max(15, Math.round(durationMinutes * 0.5)) : 35
      const cutoff = 5
      for (let t = step; t < durationMinutes - cutoff; t += step) {
        slots.push({
          minuteOffset: t,
          stage: 'surface',
          action: 'ingest',
          carbWeight: 0,
          fluidWeight: 1.0,
          sodiumWeight: 1.0,
          ruleCode: isApnea ? 'APNEA_SURFACE_TINY_SIP' : 'SCUBA_SURFACE_INTERVAL_HYDRATION',
        })
      }
    }
  }
  // =========================================================================
  // MODEL 3: CONTINUOUS (Exact-Quota Partitioning — ZERO 90->91m cliff jump!)
  // =========================================================================
  else {
    if (durationMinutes <= 30) {
      const mid = Math.max(1, Math.round(durationMinutes / 2))
      const rawFluid = Math.round(fluidMlPerHour * hours * 0.5)
      if (rawFluid >= 60 || (carbsRequired && carbsGPerHour > 0)) {
        slots.push({
          minuteOffset: mid,
          stage: 'work',
          action: 'ingest',
          carbWeight: carbsRequired ? 1.0 : 0,
          fluidWeight: 1.0,
          sodiumWeight: 1.0,
          ruleCode: 'SHORT_SESSION_MIDPOINT_FUEL',
        })
      }
    } else {
      const step = pacingPattern === 'intervals' ? 15 : 20
      const cutoff = Math.min(10, Math.max(4, Math.round(durationMinutes * 0.08)))
      for (let t = step; t < durationMinutes - cutoff; t += step) {
        slots.push({
          minuteOffset: t,
          stage: 'work',
          action: 'ingest',
          carbWeight: 1.0,
          fluidWeight: 1.0,
          sodiumWeight: 1.0,
          ruleCode: pacingPattern === 'intervals' ? 'INTERVAL_RECOVERY_FUEL' : 'CONTINUOUS_STEADY_FUEL',
        })
      }
      // Prevent 35-44 min hot runs from dumping an entire session's fluid into a single 700ml bolus!
      if (slots.length === 1 && durationMinutes >= 35) {
        const ruleCode = pacingPattern === 'intervals' ? 'INTERVAL_RECOVERY_FUEL' : 'CONTINUOUS_STEADY_FUEL'
        slots.length = 0
        slots.push(
          {
            minuteOffset: Math.round(durationMinutes * 0.36),
            stage: 'work',
            action: 'ingest',
            carbWeight: 1.0,
            fluidWeight: 1.0,
            sodiumWeight: 1.0,
            ruleCode,
          },
          {
            minuteOffset: Math.round(durationMinutes * 0.72),
            stage: 'work',
            action: 'ingest',
            carbWeight: 1.0,
            fluidWeight: 1.0,
            sodiumWeight: 1.0,
            ruleCode,
          }
        )
      }
    }
  }

  // Filter ingest slots & compute EXACT target quotas
  const ingestIndices = slots
    .map((s, idx) => (s.action === 'ingest' ? idx : -1))
    .filter((idx) => idx >= 0)

  // Combat sparring caps fluid conservatively to avoid heavy gastric volume before body shots
  const isCombatSparring = pacingPattern === 'combat_rounds' && durationMinutes > 30
  const isApnea = Boolean(sport.traits?.includes('apnea_no_heavy_meal'))
  const isMatchHalves = pacingPattern === 'match_halves'

  let targetFluidTotal = Math.round(fluidMlPerHour * hours)
  if (isCombatSparring) targetFluidTotal = Math.min(targetFluidTotal, Math.round(300 * hours))
  if (isApnea) targetFluidTotal = Math.min(targetFluidTotal, Math.round(150 * hours))
  if (isMatchHalves) targetFluidTotal = Math.min(targetFluidTotal, Math.round(ingestIndices.length * 320))
  if (durationMinutes <= 30 && sport.windowModel === 'continuous') {
    targetFluidTotal = Math.round(fluidMlPerHour * hours * 0.5)
  }

  let targetSodiumTotal = Math.round(sodiumMgPerHour * hours)
  if (isCombatSparring) targetSodiumTotal = Math.round(targetSodiumTotal * 0.55)
  if (isApnea) targetSodiumTotal = Math.round(targetSodiumTotal * 0.3)

  // Reconcile carb quota strictly against concentration cap (e.g. swimming <= 6% isotonic cap!)
  const maxFluidConcFraction = maxConcPct !== undefined ? maxConcPct / 100 : undefined
  let targetCarbTotal = carbsRequired ? Math.round(carbsGPerHour * hours) : 0
  if (isCombatSparring && targetCarbTotal > 0) {
    targetCarbTotal = Math.min(targetCarbTotal, Math.round(targetFluidTotal * 0.06))
  }
  if (maxFluidConcFraction !== undefined && targetFluidTotal > 0) {
    targetCarbTotal = Math.min(targetCarbTotal, Math.floor(targetFluidTotal * maxFluidConcFraction))
  }
  if (isMatchHalves && targetCarbTotal > 0) {
    // Realistic halftime + cooling break absorption ceiling (~45g per halftime)
    const halfCount = Math.max(1, Math.floor(durationMinutes / 45))
    targetCarbTotal = Math.min(targetCarbTotal, halfCount * 50)
  }

  // Distribute exact integer quotas via Largest-Remainder method
  const carbAlloc = distributeQuotaByWeights(
    targetCarbTotal,
    ingestIndices.map((idx) => slots[idx].carbWeight)
  )
  const fluidAlloc = distributeQuotaByWeights(
    targetFluidTotal,
    ingestIndices.map((idx) => slots[idx].fluidWeight)
  )
  const sodiumAlloc = distributeQuotaByWeights(
    targetSodiumTotal,
    ingestIndices.map((idx) => slots[idx].sodiumWeight)
  )

  const ingestMap = new Map<number, { carbsG: number; fluidMl: number; sodiumMg: number }>()
  ingestIndices.forEach((slotIdx, pos) => {
    const slot = slots[slotIdx]
    let c = carbAlloc[pos]
    const f = fluidAlloc[pos]
    const na = sodiumAlloc[pos]
    if (slot.maxCarbG !== undefined) c = Math.min(c, slot.maxCarbG)
    if (maxFluidConcFraction !== undefined && f > 0) {
      c = Math.min(c, Math.floor(f * maxFluidConcFraction))
    }
    ingestMap.set(slotIdx, { carbsG: c, fluidMl: f, sodiumMg: na })
  })

  // Ultra-endurance (>= 8h) savory protein/fat & delayed overnight caffeine (Tiller et al. 2019)
  const isUltraMultiHour = durationMinutes >= 480 && (sport.archetype === 'ultra_outdoor' || sport.archetype === 'continuous_endurance')
  if (isUltraMultiHour) citationIds.push('TILLER_2019_ULTRA')

  let lastSavoryMin = 0
  let lastCaffeineMin = -180
  let cumulativeCaffeineMg = 0
  const effectiveMaxIntraCaffeineMg = Math.max(0, maxIntraCaffeineMg)

  const events: IngestionEvent[] = slots.map((slot, idx) => {
    if (slot.action === 'rinse') {
      return {
        minuteOffset: slot.minuteOffset,
        timeLabel: formatMinuteLabel(slot.minuteOffset),
        stage: slot.stage,
        action: 'rinse',
        carbsG: 0,
        proteinG: 0,
        fatG: 0,
        fluidMl: 0,
        sodiumMg: 0,
        caffeineMg: 0,
        flavorProfile: 'sweet',
        ruleCode: slot.ruleCode,
      }
    }

    const alloc = ingestMap.get(idx) ?? { carbsG: 0, fluidMl: 0, sodiumMg: 0 }
    let proteinG = 0
    let fatG = 0
    let flavorProfile: FlavorProfile = alloc.carbsG > 0 ? 'sweet' : 'neutral'
    let caffeineMg = 0

    // Every ~3h in >=8h ultra: savory warm meal slot with 15g easy protein + 6g fat to prevent flavor fatigue & catabolism
    if (isUltraMultiHour && slot.minuteOffset - lastSavoryMin >= 180) {
      proteinG = 15
      fatG = 6
      flavorProfile = 'savory'
      lastSavoryMin = slot.minuteOffset
    }

    // Overnight races: deploy 50-75mg timed caffeine doses during 01:00-05:00 circadian trough (respecting daily budget!)
    if (isOvernightEvent && caffeineAllowed && startTimeMinutes !== undefined && cumulativeCaffeineMg < effectiveMaxIntraCaffeineMg) {
      const tod = (startTimeMinutes + slot.minuteOffset) % 1440
      const inTrough = tod >= 60 && tod <= 300 // 01:00 - 05:00
      if (inTrough && slot.minuteOffset - lastCaffeineMin >= 120) {
        caffeineMg = Math.min(75, effectiveMaxIntraCaffeineMg - cumulativeCaffeineMg)
        cumulativeCaffeineMg += caffeineMg
        lastCaffeineMin = slot.minuteOffset
      }
    }

    const concentrationPct =
      alloc.fluidMl > 0 ? Math.round((alloc.carbsG / alloc.fluidMl) * 1000) / 10 : undefined

    return {
      minuteOffset: slot.minuteOffset,
      timeLabel: formatMinuteLabel(slot.minuteOffset),
      stage: slot.stage,
      action: 'ingest',
      carbsG: alloc.carbsG,
      proteinG,
      fatG,
      fluidMl: alloc.fluidMl,
      sodiumMg: alloc.sodiumMg,
      caffeineMg,
      flavorProfile,
      ...(concentrationPct !== undefined ? { concentrationPct } : {}),
      ruleCode: slot.ruleCode,
    }
  })

  const totals = events.reduce(
    (acc, ev) => {
      if (ev.action === 'ingest') {
        acc.carbsG += ev.carbsG
        acc.proteinG += ev.proteinG
        acc.fatG += ev.fatG
        acc.fluidMl += ev.fluidMl
        acc.sodiumMg += ev.sodiumMg
        acc.caffeineMg += ev.caffeineMg
      }
      return acc
    },
    { carbsG: 0, proteinG: 0, fatG: 0, fluidMl: 0, sodiumMg: 0, caffeineMg: 0 }
  )

  const effectiveCarbsGPerHour = hours > 0 ? Math.round(totals.carbsG / hours) : 0

  return {
    events,
    totals,
    effectiveCarbsGPerHour,
    ...(stageBoundaries ? { stageBoundaries } : {}),
    citationIds,
  }
}
