import { createFuelEngine, updateCalibrationState } from '@open-sport-fuel/core'
import { fromOpenWearablesBundle } from '@open-sport-fuel/adapters'
import { mapFuelPlanToPractical } from '@open-sport-fuel/portions'

/**
 * End-to-End AI Agent Loop (v0.3.0):
 * 1) Ingest Open Wearables { workout, recovery, profile } bundle (timezone-safe local start & HRV readiness)
 * 2) Compute deterministic Pre / Intra / Post clinical plan + ClinicalEnvelope via immutable `createFuelEngine()`
 * 3) Paradigm 1 Self-Correction Loop: audit an LLM-proposed manifest via `engine.verify()` -> catch & fix violations!
 * 4) Apply covariate-inverting, indoor/outdoor-isolated calibration from real-world session feedback
 * 5) Re-run next session with personally calibrated sweat rate & GI cap + reference Chinese meal mapping
 */

const engine = createFuelEngine()

const bundled = fromOpenWearablesBundle({
  profile: { weight_kg: 68, height_cm: 176, age_years: 32, sex: 'male', max_hr_bpm: 192 },
  recovery: { sleep_score: 78, hrv_rmssd_ms: 62, hrv_baseline_ms: 60 },
  workout: {
    type: 'running',
    start_time: '2026-11-23T07:00:00',
    duration_seconds: 9000, // 2.5h long run
    distance_meters: 26000,
    elevation_gain_meters: 320,
    avg_heart_rate: 151,
    temperature_celsius: 28,
    humidity_pct: 75,
  },
})

const baseAthlete = {
  ...bundled.athlete,
  giTraining: 'Moderate' as const,
  sweatRateProfile: 'Normal' as const,
  sweatSodiumProfile: 'normal' as const,
  caffeineHabitual: true,
  goal: 'performance' as const,
}

const session1Plan = engine.plan({
  athlete: baseAthlete,
  activity: { ...bundled.activity, sessionIntent: 'a_race', hoursBeforeStart: 0.75 },
  protocol: 'consensus-acsm-2016',
  lang: 'zh',
})

console.log('--- Session 1 (Uncalibrated + Provenance + Uncertainty) ---')
console.log('Provenance Hash:', session1Plan.meta.provenanceHash)
console.log('Energy Model:', session1Plan.expenditure.energyModelUsed, '| Total kcal:', session1Plan.expenditure.uncertainty.kcalTotal)
console.log('Intra Events:', session1Plan.clinical.intra.events.length, '| Total Carbs:', session1Plan.clinical.intra.totalCarbsG)

// Paradigm 1: LLM generates a creative pre/intra draft -> deterministic verifier catches slow fat & hypertonic gel mix!
console.log('\n--- Paradigm 1: Deterministic LLM Manifest Verification Loop ---')
const llmDraftAttempt1 = engine.verify(session1Plan, [
  { phase: 'pre', name: 'Fried Steak Bento', carbsG: 50, proteinG: 30, fatG: 28, fiberG: 8, fluidMl: 200, digestSpeed: 'slow' },
  { phase: 'intra', name: 'Over-concentrated Gel Bottle (15%)', carbsG: 150, fluidMl: 1000, sodiumMg: 800 },
])
console.log('Attempt 1 -> pass:', llmDraftAttempt1.pass, '| score:', llmDraftAttempt1.score)
console.log('Violations:', llmDraftAttempt1.violations.map((v) => `${v.code} (${v.severity})`))

// LLM self-corrects using envelope bounds
const llmDraftAttempt2 = engine.verify(session1Plan, [
  { phase: 'pre', name: 'Ripe Banana + Toast + Water', carbsG: 45, proteinG: 4, fatG: 2, fiberG: 2, fluidMl: 280, digestSpeed: 'fast' },
  { phase: 'intra', name: 'Balanced Dual-Transport Mix (6.8%)', carbsG: 150, glucoseG: 90, fructoseG: 60, fluidMl: 2200, sodiumMg: 1400 },
])
console.log('Attempt 2 -> pass:', llmDraftAttempt2.pass, '| score:', llmDraftAttempt2.score)

// Bidirectional covariate-inverting calibration from session feedback
const calibrationUpdate = updateCalibrationState(
  undefined,
  {
    durationMinutes: 150,
    tempC: 28,
    humidityPct: 75,
    environment: 'hot',
    preWeightKg: 68.0,
    postWeightKg: 66.2,
    fluidConsumedMl: 1200,
    solidFoodConsumedG: 120,
    urineOutputMl: 0,
    actualCarbsGPerHour: 75,
    giDiscomfort: 2,
    visibleSaltCrusting: true,
  },
  baseAthlete,
  'consensus-acsm-2016',
  'zh'
)

console.log('\n--- Calibration State Machine Update ---')
console.log('Next Calibration State:', calibrationUpdate.nextState)
console.log('Applied Rules:', calibrationUpdate.appliedRules)

const session2Plan = engine.plan({
  athlete: {
    ...baseAthlete,
    calibration: calibrationUpdate.nextState,
  },
  activity: { ...bundled.activity, sessionIntent: 'a_race' },
  protocol: 'consensus-acsm-2016',
  lang: 'zh',
})

const session2Practical = mapFuelPlanToPractical(session2Plan, {
  mealCatalog: 'chinese_daily',
  lang: 'zh',
})

console.log('\n--- Session 2 (Personally Calibrated) ---')
console.log('Applied Calibrated Fields:', session2Plan.meta.calibratedFields)
console.log('Adjusted Intra Carbs (g/h):', session2Plan.clinical.intra.carbsPerHour.recommended)
console.log('Adjusted Intra Fluid (ml/h):', session2Plan.clinical.intra.fluidPerHour.recommended)
console.log('\n[Session 2 人话版方案]\n' + session2Practical.oneGlanceSummary)
