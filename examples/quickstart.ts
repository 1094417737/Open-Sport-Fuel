import { createFuelEngine } from '@open-sport-fuel/core'

const engine = createFuelEngine()

console.log('=== 1. Pure Headless SDK Plan (Grams / mL / mg + Safety Envelope) ===')
const res = engine.safePlan({
  athlete: {
    weightKg: 68,
    ageYears: 32,
    giTraining: 'Moderate',
    sweatRateProfile: 'Normal',
    sweatSodiumProfile: 'normal',
  },
  activity: {
    sport: 'road_running',
    sessionIntent: 'a_race',
    durationMinutes: 210,
    distanceKm: 42.2,
    elevationGainM: 120,
    hrZone: '70-80',
    tempC: 22,
    humidityPct: 60,
    hoursBeforeStart: 3,
  },
  lang: 'en',
})

if (!res.success) {
  throw new Error(res.error.message)
}

const plan = res.data
console.log({
  applicability: plan.meta.applicability,
  estimatedKcal: plan.expenditure.estimatedKcalTotal,
  sweatRateLPerHour: plan.expenditure.estimatedSweatRateLPerHour,
  pre: {
    carbsG: plan.clinical.pre.carbsG.recommended,
    fluidMl: plan.clinical.pre.fluidMl.recommended,
    caffeineMg: plan.clinical.pre.caffeineMg.recommended,
  },
  intra: {
    carbsPerHour: plan.clinical.intra.carbsPerHour.recommended,
    fluidPerHour: plan.clinical.intra.fluidPerHour.recommended,
    sodiumPerHour: plan.clinical.intra.sodiumPerHour.recommended,
    totalCarbsG: plan.clinical.intra.totalCarbsG,
    totalFluidMl: plan.clinical.intra.totalFluidMl,
  },
  post: {
    carbsG: plan.clinical.post.carbsG.recommended,
    proteinG: plan.clinical.post.proteinG.recommended,
    immediateFluidMl: plan.clinical.post.immediateFluidMl,
  },
})

console.log('\n=== 2. Custom Gel / Flask Specs on Course Checkpoints (Zero Brand Lock-In) ===')
const course = engine.planCourse({
  planInput: {
    athlete: { weightKg: 68, giTraining: 'Well' },
    activity: { sport: 'trail_running', sessionIntent: 'a_race', durationMinutes: 300, tempC: 20 },
    lang: 'en',
  },
  segments: [
    { name: 'CP1 (15km)', distanceKm: 15, elevationGainM: 800, elevationLossM: 300 },
    { name: 'Finish (30km)', distanceKm: 15, elevationGainM: 400, elevationLossM: 900 },
  ],
  gelCarbsG: 40,
  flaskVolumeMl: 500,
})
console.log(
  course.segments.map((s) => ({
    segment: `${s.fromLabel} -> ${s.toLabel}`,
    carbsG: s.carbsG,
    fluidMl: s.fluidMl,
    custom40gGels: s.suggestedCarry.gelsCount,
    custom500mlFlasks: s.suggestedCarry.flasksCount,
  }))
)

console.log('\n=== 3. Verify Caller-Supplied Manifest & Post-Session Calibration ===')
const audit = engine.verify(plan, [
  {
    phase: 'intra',
    name: 'User Custom 40g Gel x6 + Water',
    carbsG: plan.clinical.intra.totalCarbsG,
    fluidMl: plan.clinical.intra.totalFluidMl,
    sodiumMg: plan.clinical.intra.totalSodiumMg,
  },
])
console.log('Manifest audit:', { pass: audit.pass, score: audit.score, violations: audit.violations.length })

const cal = engine.calibrate({
  feedback: {
    sport: 'road_running',
    durationMinutes: 120,
    tempC: 24,
    preWeightKg: 68.0,
    postWeightKg: 66.6,
    fluidConsumedMl: 900,
    actualCarbsGPerHour: 65,
    giDiscomfort: 0,
  },
  lang: 'en',
})
console.log('Calibrated 20C baseline sweat rate (L/h):', cal.nextState.sweatRateLPerHour)
