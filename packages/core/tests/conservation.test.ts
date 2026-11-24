import { describe, expect, it } from 'vitest'
import {
  calculateFuelPlan,
  CITATIONS,
  computePartitionalFluidLoss,
  computeWetBulbC,
  updateCalibrationState,
  verifyFuelingManifest,
} from '@open-sport-fuel/core'
import { simulateFuelTimeline } from '@open-sport-fuel/core/sim'
import { mapFuelPlanToPractical, solvePortionStrategies } from '@open-sport-fuel/portions'

/**
 * Red-Team Adversarial Falsification & Physical Conservation Property Test Suite (v0.3).
 *
 * Permanently locks down every single P0/P1 counterexample uncovered across ALL 4 red-team
 * adversarial batches (Bioenergetics, GI Kinetics, Clinical Rehab, Software Architecture).
 */
describe('Physical Conservation Laws & 4-Batch Red-Team Regression Invariants (v0.3)', () => {
  // ---------------------------------------------------------------------------
  // Batch 1: First-Principles Locomotion & Thermal Physics
  // ---------------------------------------------------------------------------
  it('B1-1: Martin (1998) cycling avoids 3000m climb double-counting; rowing 150W > cycling 150W; 6km/8h hike > BMR', () => {
    const cycling3000m = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'cycling', durationMinutes: 240, distanceKm: 100, elevationGainM: 3000, hrZone: '70-80', tempC: 20 },
    })
    expect(cycling3000m.expenditure.energyModelUsed).toBe('wheeled_martin_newton')
    // 100km + 3000m climb in 4h = ~261W sustained climb power (~3800-4150 kcal); NEVER double-counted 4822 kcal!
    expect(cycling3000m.expenditure.estimatedKcalTotal).toBeGreaterThan(3300)
    expect(cycling3000m.expenditure.estimatedKcalTotal).toBeLessThan(4300)

    const rowing150W = calculateFuelPlan({
      athlete: { weightKg: 75 },
      activity: { sport: 'rowing', durationMinutes: 60, powerWatts: 150, hrZone: '70-80', tempC: 20 },
    })
    const cycling150W = calculateFuelPlan({
      athlete: { weightKg: 75 },
      activity: { sport: 'cycling', durationMinutes: 60, powerWatts: 150, hrZone: '70-80', tempC: 20 },
    })
    expect(rowing150W.expenditure.energyModelUsed).toBe('power_delta_efficiency')
    // Rowing gross efficiency (~18%) burns substantially more metabolic kcal per Watt than cycling (~24%)
    expect(rowing150W.expenditure.estimatedKcalTotal).toBeGreaterThan(cycling150W.expenditure.estimatedKcalTotal + 100)

    // 6 km leisurely hike over 8 hours MUST NEVER drop below BMR (~550+ kcal)
    const slowHike = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'hiking', durationMinutes: 480, distanceKm: 6, hrZone: '50-60', tempC: 18 },
    })
    expect(slowHike.expenditure.estimatedKcalTotal).toBeGreaterThan(650)

    // 3 km swim uses hydrodynamic model, not Margaria running
    const swim3k = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'swimming', durationMinutes: 60, distanceKm: 3, hrZone: '70-80', tempC: 24 },
    })
    expect(swim3k.expenditure.energyModelUsed).toBe('aquatic_hydrodynamic')
    expect(swim3k.expenditure.estimatedKcalTotal).toBeGreaterThan(480)
    expect(swim3k.expenditure.estimatedKcalTotal).toBeLessThan(1100)
  })

  it('B1-2: Stull wet-bulb abort (>=30.5C), cold-water hypothermia (<18C), wind convective sign inversion, and 24h dual heat+cold alerts', () => {
    const twb = computeWetBulbC(35, 90)
    expect(twb).toBeGreaterThan(32.5)

    const deadlyHeat = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'road_running', durationMinutes: 90, tempC: 35, humidityPct: 90 },
    })
    expect(deadlyHeat.warnings.some((w) => w.code === 'CRITICAL_UNCOMPENSABLE_HEAT_ABORT')).toBe(true)

    const coldWater = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'swimming', durationMinutes: 60, tempC: 18, waterTempC: 14 },
    })
    expect(coldWater.warnings.some((w) => w.code === 'COLD_WATER_HYPOTHERMIA_RISK')).toBe(true)

    // Cramer-Jay convective wind sign: at 22C (< Tskin 35C), wind cools & lowers sweat; at 42C (> Tskin), wind adds heat!
    const coolCalm = computePartitionalFluidLoss({
      weightKg: 70, sex: 'male', sweatRateProfile: 'Normal', heatAcclimated: false,
      meanTempC: 22, humidityPct: 50, isIndoor: false, wind: 'calm',
      metabolicKcalPerHour: 520, mechanicalEfficiency: 0.2, sportSweatFactor: 1.0,
    })
    const coolWind = computePartitionalFluidLoss({
      weightKg: 70, sex: 'male', sweatRateProfile: 'Normal', heatAcclimated: false,
      meanTempC: 22, humidityPct: 50, isIndoor: false, wind: 'strong',
      metabolicKcalPerHour: 520, mechanicalEfficiency: 0.2, sportSweatFactor: 1.0,
    })
    expect(coolWind.sweatRateLPerHour).toBeLessThanOrEqual(coolCalm.sweatRateLPerHour)

    const ovenCalm = computePartitionalFluidLoss({
      weightKg: 70, sex: 'male', sweatRateProfile: 'Normal', heatAcclimated: false,
      meanTempC: 42, humidityPct: 30, isIndoor: false, wind: 'calm',
      metabolicKcalPerHour: 520, mechanicalEfficiency: 0.2, sportSweatFactor: 1.0,
    })
    const ovenWind = computePartitionalFluidLoss({
      weightKg: 70, sex: 'male', sweatRateProfile: 'Normal', heatAcclimated: false,
      meanTempC: 42, humidityPct: 30, isIndoor: false, wind: 'strong',
      metabolicKcalPerHour: 520, mechanicalEfficiency: 0.2, sportSweatFactor: 1.0,
    })
    expect(ovenWind.sweatRateLPerHour).toBeGreaterThan(ovenCalm.sweatRateLPerHour)

    // 24h ultra 4C..36C MUST fire BOTH peak heat and peak cold alerts (zero Jensen cancellation!)
    const desertUltra = calculateFuelPlan({
      athlete: { weightKg: 66, giTraining: 'Well' },
      activity: {
        sport: 'trail_running',
        durationMinutes: 1440,
        distanceKm: 100,
        elevationGainM: 4500,
        tempC: 20,
        tempRangeC: { low: 4, high: 36 },
        startTimeMinutes: 360,
        isOvernightEvent: true,
      },
    })
    expect(desertUltra.warnings.some((w) => w.code === 'UNACCLIMATED_HEAT_STRESS')).toBe(true)
    expect(desertUltra.warnings.some((w) => w.code === 'COLD_WEATHER_ENERGY_AND_FLUID_GUARD')).toBe(true)
  })

  // ---------------------------------------------------------------------------
  // Batch 2: GI Kinetics, Exact-Quota Events, Edelman & Bidirectional Calibration
  // ---------------------------------------------------------------------------
  it('B2-1: Triathlon swim leg has ZERO underwater ingestion; 90m vs 91m event quota has no discontinuity; swim <=6% reconciled', () => {
    const tri40 = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'triathlon', durationMinutes: 40, tempC: 22 },
    })
    expect(tri40.clinical.intra.stageBoundaries!.bikeEndMin).toBeLessThan(40)

    const tri300 = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'triathlon', durationMinutes: 300, tempC: 24, sessionIntent: 'a_race' },
    })
    const swimEnd = tri300.clinical.intra.stageBoundaries!.swimEndMin
    expect(tri300.clinical.intra.events.every((e) => e.minuteOffset >= swimEnd)).toBe(true)

    const bms = simulateFuelTimeline(
      { athlete: { weightKg: 70 }, activity: { sport: 'triathlon', durationMinutes: 300, tempC: 24, sessionIntent: 'a_race' } },
      { stepMinutes: 10 }
    )
    for (const pt of bms.timeline.filter((p) => p.minute < swimEnd)) {
      expect(pt.intervalCarbsIngestedG).toBe(0)
      expect(pt.intervalFluidIngestedMl).toBe(0)
    }

    // Swimming <=6% reconciled across carbsPerHour, events, AND homemadeMix
    const swim = calculateFuelPlan({
      athlete: { weightKg: 72, giTraining: 'Well' },
      activity: { sport: 'swimming', durationMinutes: 95, hrZone: '80-90', tempC: 26, homemadeRatio: '2:1' },
    })
    for (const ev of swim.clinical.intra.events) {
      if (ev.concentrationPct !== undefined) expect(ev.concentrationPct).toBeLessThanOrEqual(6.0)
    }
    expect(swim.clinical.intra.homemadeMix!.concentrationPct).toBeLessThanOrEqual(6.0)

    // CARB_TARGET_EXCEEDS_RATIO_CEILING fires truthfully when user requests 85g/h on 1:0 ratio!
    const singleTransportWarn = calculateFuelPlan({
      athlete: { weightKg: 70, giTraining: 'Well' },
      activity: {
        sport: 'cycling',
        durationMinutes: 180,
        customCarbTargetGPerHour: 85,
        homemadeRatio: '1:0',
      },
    })
    expect(singleTransportWarn.warnings.some((w) => w.code === 'CARB_TARGET_EXCEEDS_RATIO_CEILING')).toBe(true)
  })

  it('B2-2: Edelman post-exercise ORS safety, proportional immediateSodiumMg, and Overhydrated EAH Triage (0ml fluid)', () => {
    // Combat weigh-in 4500ml deficit -> proportional immediateSodiumMg (<= 1500 mg/L, NOT 4500 mg/L brine!)
    const weighIn = calculateFuelPlan({
      athlete: { weightKg: 75 },
      activity: {
        sport: 'boxing',
        durationMinutes: 30,
        baselineFluidDeficitMl: 4500,
        hoursUntilNextSession: 6,
      },
    })
    expect(weighIn.clinical.post.estimatedNetFluidDeficitMl).toBeGreaterThanOrEqual(4500)
    expect(weighIn.clinical.post.sodiumMg.recommended).toBeGreaterThan(2000)
    const immConcMgPerL =
      (weighIn.clinical.post.immediateSodiumMg / Math.max(1, weighIn.clinical.post.immediateFluidMl)) * 1000
    expect(immConcMgPerL).toBeLessThanOrEqual(1550)
    expect(weighIn.clinical.post.projectedSerumSodiumMmolL).toBeGreaterThanOrEqual(135)
    expect(weighIn.clinical.post.projectedSerumSodiumMmolL).toBeLessThanOrEqual(146)

    // BMS zero phantom water & liver non-supercompensation
    const noFluidBms = simulateFuelTimeline(
      { athlete: { weightKg: 70 }, activity: { sport: 'road_running', durationMinutes: 180, tempC: 24, customCarbTargetGPerHour: 0 } },
      { intakeAdherence: 0, fluidAdherence: 0 }
    )
    expect(noFluidBms.summary.totalExogenousFluidAbsorbedMl).toBe(0)

    const highCarbBms = simulateFuelTimeline(
      { athlete: { weightKg: 70, giTraining: 'Well' }, activity: { sport: 'cycling', durationMinutes: 180, hrZone: '50-60', tempC: 18, customCarbTargetGPerHour: 90 } },
      { stepMinutes: 10, intakeAdherence: 1.5 }
    )
    const initialLiver = highCarbBms.timeline[0].liverGlycogenG
    for (const pt of highCarbBms.timeline) {
      expect(pt.liverGlycogenG).toBeLessThanOrEqual(initialLiver)
    }
  })

  it('B2-3: Calibration isolates indoor sweat from outdoor baseline, protects lab sodium, and never bumps GI above baseline on low intake', () => {
    // Indoor session NEVER writes outdoor `sweatRateLPerHour`
    const indoorOnly = updateCalibrationState(undefined, {
      durationMinutes: 60,
      tempC: 24,
      environment: 'indoor',
      preWeightKg: 70,
      postWeightKg: 68.8,
      fluidConsumedMl: 500,
    })
    expect(indoorOnly.nextState.sweatRateByEnv?.indoor).toBeGreaterThan(1.0)
    expect(indoorOnly.nextState.sweatRateLPerHour).toBeUndefined()

    // GI distress at 38g/h NEVER bumps cap upward to 45g/h!
    const lowGiStepDown = updateCalibrationState(
      { gutCarbCapGPerHour: 40 },
      { durationMinutes: 90, tempC: 20, actualCarbsGPerHour: 38, giDiscomfort: 3 }
    )
    expect(lowGiStepDown.nextState.gutCarbCapGPerHour).toBeLessThanOrEqual(38)

    // Lab-measured sweat sodium is protected from subjective salt-crusting heuristic
    const labCal = updateCalibrationState(undefined, {
      durationMinutes: 90,
      tempC: 25,
      measuredLabSweatSodiumMgPerL: 920,
    })
    expect(labCal.nextState.sweatSodiumMgPerL).toBe(920)
    expect(labCal.nextState.sweatSodiumLabMeasured).toBe(true)

    const heuristicAfterLab = updateCalibrationState(labCal.nextState, {
      durationMinutes: 90,
      tempC: 25,
      visibleSaltCrusting: true,
    })
    expect(heuristicAfterLab.nextState.sweatSodiumMgPerL).toBe(920)

    // Non-lab sweat sodium relaxes downward cleanly on repeated normal sessions (bidirectional!)
    const highNa = updateCalibrationState(undefined, {
      durationMinutes: 90,
      tempC: 25,
      visibleSaltCrusting: true,
      muscleCramping: 'generalized_heat',
    })
    const relaxedNa = updateCalibrationState(highNa.nextState, {
      durationMinutes: 90,
      tempC: 25,
      visibleSaltCrusting: false,
      muscleCramping: 'none',
    })
    expect(relaxedNa.nextState.sweatSodiumMgPerL!).toBeLessThan(highNa.nextState.sweatSodiumMgPerL!)
  })

  // ---------------------------------------------------------------------------
  // Batch 3: Hard Medical Exclusion (Chronic Conditions / Pregnancy) & Healthy Guardrails
  // ---------------------------------------------------------------------------
  it('B3-1: Hard medical exclusion (zero dosing + referral) for pregnancy, CKD, diabetes, hypertension, ED; pediatric (<18y) & amenorrhea guardrails', () => {
    const child = calculateFuelPlan({
      athlete: { weightKg: 42, ageYears: 12, goal: 'fat_loss', caffeineHabitual: true },
      activity: { sport: 'soccer', durationMinutes: 75, isFasted: true, sessionIntent: 'train_low' },
    })
    expect(child.meta.applicability).toBe('youth_educational_guardrails_only')
    expect(child.clinical.pre.caffeineMg.recommended).toBe(0)
    expect(child.envelope.pre.caffeineCeilingMg).toBe(0)
    expect(child.clinical.intra.carbsPerHour.recommended).toBeLessThanOrEqual(60)
    expect(child.clinical.post.creatineSuggestion?.recommended).toBeFalsy()
    expect(child.warnings.some((w) => w.code === 'ADOLESCENT_SAFETY_GUARD')).toBe(true)

    // Chronic conditions & pregnancy strictly refuse heuristic dosing (major v0.4.0 clinical subtraction)
    const excludedCases = [
      {
        label: 'pregnant',
        athlete: { weightKg: 62, sex: 'female' as const, isPregnant: true, goal: 'fat_loss' as const, caffeineHabitual: true },
        activity: { sport: 'road_running', durationMinutes: 60, isFasted: true },
      },
      {
        label: 'ckd',
        athlete: { weightKg: 75, medicalConditions: ['ckd' as const], goal: 'muscle_gain' as const },
        activity: { sport: 'strength_hypertrophy', durationMinutes: 60 },
      },
      {
        label: 'diabetes_t1',
        athlete: { weightKg: 70, medicalConditions: ['diabetes_t1' as const] },
        activity: { sport: 'road_running', durationMinutes: 180, sessionIntent: 'a_race' as const, isFasted: true },
      },
      {
        label: 'hypertension',
        athlete: { weightKg: 78, medicalConditions: ['hypertension' as const] },
        activity: { sport: 'cycling', durationMinutes: 120, tempC: 28 },
      },
      {
        label: 'ed_history',
        athlete: { weightKg: 54, medicalConditions: ['ed_history' as const] },
        activity: { sport: 'road_running', durationMinutes: 90 },
      },
    ]

    for (const c of excludedCases) {
      const plan = calculateFuelPlan({ athlete: c.athlete, activity: c.activity })
      expect(plan.meta.applicability).toBe('not_applicable_medical_referral')
      expect(plan.warnings.some((w) => w.code === 'MEDICAL_EXCLUSION_DO_NOT_USE')).toBe(true)
      expect(plan.clinical.pre.carbLoading.recommended).toBe(false)
      expect(plan.clinical.pre.caffeineMg.recommended).toBe(0)
      expect(plan.clinical.intra.totalCarbsG).toBe(0)
      expect(plan.clinical.intra.totalFluidMl).toBe(0)
      expect(plan.clinical.post.proteinG.recommended).toBe(0)
      expect(plan.clinical.post.creatineSuggestion?.recommended).toBeFalsy()
      const verifyCheck = verifyFuelingManifest(plan, [
        { phase: 'intra', name: 'Sports drink', carbsG: 30, fluidMl: 500, sodiumMg: 300 },
      ])
      expect(verifyCheck.pass).toBe(false)
      expect(verifyCheck.violations.some((v) => v.code === 'MEDICAL_EXCLUSION_DO_NOT_USE')).toBe(true)
    }

    const amenorrhea = calculateFuelPlan({
      athlete: { weightKg: 54, sex: 'female', menstrualStatus: 'amenorrheic', goal: 'fat_loss' },
      activity: { sport: 'road_running', durationMinutes: 90, isFasted: true },
    })
    expect(amenorrhea.warnings.some((w) => w.code === 'AMENORRHEA_REDS_CRITICAL_FLAG')).toBe(true)
  })

  it('v0.4 Red-Team Lock: dry-heat abort, evening zero-solar, open-water steady events, calibration round-trip, prefix exclusion & solid-meal verifier', () => {
    // 1. Extreme dry heat (45C, 10% RH) MUST abort even when Stull wet-bulb is low
    const desert = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'road_running', durationMinutes: 90, tempC: 45, humidityPct: 10 },
    })
    expect(desert.warnings.some((w) => w.code === 'CRITICAL_UNCOMPENSABLE_HEAT_ABORT')).toBe(true)

    // 2. Evening 20:00-22:00 run gets 0 solar radiation (solarDaytimeFraction === 0)
    const nightRun = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'road_running', durationMinutes: 120, tempC: 26, startTimeMinutes: 20 * 60 },
    })
    expect(nightRun.clinical.intra.thermalProfile.solarDaytimeFraction).toBe(0)

    // 3. Open-water swimming (pacingPattern: 'steady') MUST emit ingestion events > 0 (not 0 events!)
    const ows = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'open_water_swimming', durationMinutes: 120, tempC: 22, waterTempC: 22 },
    })
    expect(ows.clinical.intra.pacingPattern).toBe('steady')
    expect(ows.clinical.intra.events.length).toBeGreaterThan(0)
    expect(ows.clinical.intra.totalFluidMl).toBeGreaterThan(0)

    // 4. Depleted baseline MUST prescribe >= full-glycogen exogenous carbs (no inversion!)
    const freshPlan = calculateFuelPlan({
      athlete: { weightKg: 70, giTraining: 'Well' },
      activity: { sport: 'road_running', durationMinutes: 120, distanceKm: 20, tempC: 20, baselineGlycogenDepleted: false },
    })
    const depletedPlan = calculateFuelPlan({
      athlete: { weightKg: 70, giTraining: 'Well' },
      activity: { sport: 'road_running', durationMinutes: 120, distanceKm: 20, tempC: 20, baselineGlycogenDepleted: true },
    })
    expect(depletedPlan.clinical.intra.carbsPerHour.recommended).toBeGreaterThanOrEqual(
      freshPlan.clinical.intra.carbsPerHour.recommended
    )

    // 5. Algebraic indoor calibration round-trip symmetry: predict(calibrate(obs)) === obs (+/- 0.03 L/h)
    const calIndoor = updateCalibrationState(undefined, {
      durationMinutes: 60,
      tempC: 26,
      humidityPct: 70,
      hrZone: '70-80',
      sport: 'cycling',
      environment: 'indoor',
      preWeightKg: 70,
      postWeightKg: 68.5,
      fluidConsumedMl: 0,
      solidFoodConsumedG: 0,
      urineOutputMl: 0,
      estimatedKcalBurned: 650,
    })
    const predIndoor = calculateFuelPlan({
      athlete: { weightKg: 70, calibration: calIndoor.nextState },
      activity: { sport: 'cycling', durationMinutes: 60, tempC: 26, humidityPct: 70, hrZone: '70-80', isIndoor: true },
    })
    expect(
      Math.abs(predIndoor.expenditure.estimatedSweatRateLPerHour - calIndoor.deltas.measuredSweatRateLPerHour!)
    ).toBeLessThanOrEqual(0.03)

    // 6. Prefix-hijack exclusion: motorcycling / horse_ride / e_bike MUST NOT hijack cycling
    for (const excluded of ['motorcycling', 'motorbike', 'horse_ride', 'e_bike']) {
      const p = calculateFuelPlan({
        athlete: { weightKg: 70 },
        activity: { sport: excluded, durationMinutes: 90, tempC: 20 },
      })
      expect(p.meta.sport.supportTier).toBe('tier3_generic_met')
      expect(p.warnings.some((w) => w.code === 'OUT_OF_SCOPE_GENERIC_MET_FALLBACK')).toBe(true)
    }

    // 7. Verifier: empty manifest fails, cross-phase caffeine fails, salty solid meal + water passes!
    const runPlan = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'road_running', durationMinutes: 90, distanceKm: 15, tempC: 24 },
    })
    expect(verifyFuelingManifest(runPlan, []).pass).toBe(false)
    const crossCaf = verifyFuelingManifest(runPlan, [
      { phase: 'pre', name: 'Espresso', carbsG: 10, fluidMl: 100, caffeineMg: 250, digestSpeed: 'fast' },
      { phase: 'intra', name: 'Caf Gels', carbsG: 60, fluidMl: 900, sodiumMg: 500, caffeineMg: 250 },
    ])
    expect(crossCaf.pass).toBe(false)
    expect(crossCaf.violations.some((v) => v.code === 'TOTAL_CAFFEINE_EXCEEDS_CEILING')).toBe(true)

    const saltySolidMeal = verifyFuelingManifest(runPlan, [
      { phase: 'post', name: 'Grilled Chicken Rice Bowl', carbsG: 70, proteinG: 35, fatG: 8, fiberG: 3, fluidMl: 0, sodiumMg: 1200, isLiquid: false },
      { phase: 'post', name: 'Plain Water', carbsG: 0, proteinG: 0, fluidMl: 500, sodiumMg: 50, isLiquid: true },
    ])
    expect(saltySolidMeal.pass).toBe(true)
    expect(saltySolidMeal.violations.some((v) => v.code === 'POST_ORS_HYPERTONIC_BRINE_RISK')).toBe(false)
  })

  it('B3-2: Rehab conflict arbitration (bone stress 1350mg Ca, vegan tendon aminos, post-op immobilization) & tournament 4h refuel', () => {
    const boneConflict = calculateFuelPlan({
      athlete: { weightKg: 58, sex: 'female', goal: 'fat_loss' },
      activity: { sport: 'road_running', durationMinutes: 90, isFasted: true, rehabTarget: 'bone_stress', hoursBeforeStart: 2.5 },
    })
    expect(boneConflict.warnings.some((w) => w.code === 'REHAB_ENERGY_DEFICIT_CONFLICT')).toBe(true)
    expect(boneConflict.clinical.pre.rehabProtocol?.calciumMg).toBe(1350)

    const veganTendon = calculateFuelPlan({
      athlete: { weightKg: 65, dietaryRestrictions: ['vegan'] },
      activity: { sport: 'road_running', durationMinutes: 50, rehabTarget: 'tendon_collagen', hoursBeforeStart: 0.5 },
    })
    expect(veganTendon.clinical.pre.rehabProtocol?.plantAminoAlternative).toBe(true)
    expect(veganTendon.clinical.pre.rehabProtocol?.timingMinutesBefore).toBe(60)
    expect(veganTendon.clinical.pre.rehabProtocol?.windowSufficient).toBe(false)
    expect(veganTendon.warnings.some((w) => w.code === 'REHAB_WINDOW_TOO_SHORT')).toBe(true)

    const postOp = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'general_walking_fitness', durationMinutes: 30, rehabTarget: 'post_op_immobilization' },
    })
    expect(postOp.clinical.post.dailyProteinTargetG.recommended).toBeGreaterThanOrEqual(140)
    expect(postOp.clinical.post.creatineSuggestion?.recommended).toBe(true)

    // Tournament back-to-back 4h transition: rapidRefuelTotalCarbsG ~= 1.1 * 70 * 4 = 308g
    const tournament = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'tennis', durationMinutes: 120, hoursUntilNextSession: 4, tempC: 28 },
    })
    expect(tournament.clinical.post.urgency).toBe('transition_refuel')
    expect(tournament.clinical.post.isTransitionWindow).toBe(true)
    expect(tournament.clinical.post.rapidRefuelTotalCarbsG).toBeGreaterThanOrEqual(280)
    expect(tournament.clinical.post.rapidRefuelTotalCarbsG).toBeLessThanOrEqual(330)

    // Post-bedtime midnight guard (23:30 and 00:30 both block pre-workout caffeine!)
    const postBed2330 = calculateFuelPlan({
      athlete: { weightKg: 70, targetBedtimeMinutes: 23 * 60 },
      activity: { sport: 'strength_hypertrophy', durationMinutes: 60, startTimeMinutes: 23 * 60 + 30 },
    })
    expect(postBed2330.clinical.pre.caffeineMg.recommended).toBe(0)
    expect(postBed2330.warnings.some((w) => w.code === 'EVENING_CAFFEINE_SLEEP_GUARD')).toBe(true)

    const postBed0030 = calculateFuelPlan({
      athlete: { weightKg: 70, targetBedtimeMinutes: 23 * 60 },
      activity: { sport: 'strength_hypertrophy', durationMinutes: 60, startTimeMinutes: 30 },
    })
    expect(postBed0030.clinical.pre.caffeineMg.recommended).toBe(0)
  })

  // ---------------------------------------------------------------------------
  // Paradigm 1: Deterministic Clinical Verifier (`verifyFuelingManifest`)
  // ---------------------------------------------------------------------------
  it('P1-Verifier: verifyFuelingManifest deterministically catches swim 11.4%, brine 4500mg/L, child caffeine, vegan violation, and passes valid meals', () => {
    expect('AIZAWA_2009' in CITATIONS).toBe(false)

    // 1. Swim hypertonic rejection
    const swimPlan = calculateFuelPlan({
      athlete: { weightKg: 68 },
      activity: { sport: 'swimming', durationMinutes: 150, tempC: 27 },
    })
    const badSwim = verifyFuelingManifest(swimPlan, [
      { phase: 'intra', name: 'Syrup Bottle', carbsG: 114, fluidMl: 1000, sodiumMg: 600 },
    ])
    expect(badSwim.pass).toBe(false)
    expect(badSwim.violations.some((v) => v.code === 'INTRA_CONCENTRATION_EXCEEDS_CAP')).toBe(true)

    // 2. Combat post-exercise brine rejection
    const combatPlan = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'combat_sports', durationMinutes: 60, baselineFluidDeficitMl: 3000 },
    })
    const badBrine = verifyFuelingManifest(combatPlan, [
      { phase: 'post', name: 'Hypertonic Brine', carbsG: 60, proteinG: 25, fluidMl: 800, sodiumMg: 3600 },
    ])
    expect(badBrine.pass).toBe(false)
    expect(badBrine.violations.some((v) => v.code === 'POST_ORS_HYPERTONIC_BRINE_RISK')).toBe(true)

    // 3. Adolescent caffeine + vegan + slow pre-digest violation
    const youthVeganPlan = calculateFuelPlan({
      athlete: { weightKg: 48, ageYears: 14, dietaryRestrictions: ['vegan'] },
      activity: { sport: 'soccer', durationMinutes: 75, hoursBeforeStart: 0.75 },
    })
    const badYouth = verifyFuelingManifest(youthVeganPlan, [
      {
        phase: 'pre',
        name: 'Beef + Espresso',
        carbsG: 25,
        proteinG: 20,
        fluidMl: 250,
        caffeineMg: 120,
        digestSpeed: 'slow',
        isPlantBased: false,
      },
    ])
    expect(badYouth.pass).toBe(false)
    expect(badYouth.violations.some((v) => v.code === 'PRE_CAFFEINE_EXCEEDS_CEILING')).toBe(true)
    expect(badYouth.violations.some((v) => v.code === 'DIETARY_VEGAN_VIOLATION')).toBe(true)
    expect(badYouth.violations.some((v) => v.code === 'PRE_DIGEST_SPEED_VIOLATION')).toBe(true)

    // 4. Clean manifest passes with score 100
    const goodYouth = verifyFuelingManifest(youthVeganPlan, [
      {
        phase: 'pre',
        name: 'Banana + Water',
        carbsG: 30,
        proteinG: 2,
        fatG: 1,
        fiberG: 2,
        fluidMl: 250,
        caffeineMg: 0,
        digestSpeed: 'fast',
        isPlantBased: true,
      },
    ])
    expect(goodYouth.pass).toBe(true)
    expect(goodYouth.criticalCount).toBe(0)
  })

  it('P1-Portions: 30m/1.1h pre excludes slow beef, boxer excludes soft flasks, and budget solver caps boiled eggs <= 3', () => {
    const quickPre = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'road_running', durationMinutes: 60, hoursBeforeStart: 1.1 },
    })
    const quickPractical = mapFuelPlanToPractical(quickPre, { mealCatalog: 'chinese_daily', lang: 'zh' })
    expect(quickPractical.pre.items.every((i) => i.unitId !== 'cn_lean_beef')).toBe(true)

    const boxer = calculateFuelPlan({
      athlete: { weightKg: 72 },
      activity: { sport: 'boxing', durationMinutes: 25, tempC: 24 },
    })
    const boxerPractical = mapFuelPlanToPractical(boxer, { lang: 'zh' })
    expect(boxerPractical.intra.items.every((i) => i.unitId !== 'sf_soft_flask' && i.unitId !== 'sf_gel_standard')).toBe(true)
    expect(boxerPractical.intra.plainLanguage).toContain('漱口')

    const solved = solvePortionStrategies(
      { carbsG: 80, proteinG: 45, fluidMl: 500, sodiumMg: 400 },
      { catalogs: ['chinese_daily'], phase: 'post', lang: 'zh' }
    )
    const eggItem = solved.strategies.budget.plan.items.find((i) => i.unitId === 'cn_boiled_egg')
    if (eggItem) {
      expect(eggItem.quantity).toBeLessThanOrEqual(3)
    }
  })
})
