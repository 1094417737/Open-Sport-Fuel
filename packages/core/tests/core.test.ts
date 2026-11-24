import { describe, expect, it } from 'vitest'
import {
  calculateFuelPlan,
  CITATIONS,
  createFuelEngine,
  heatCarbMultiplier,
  PRESETS,
  resolveSport,
  updateCalibrationState,
} from '@open-sport-fuel/core'
import { formatWarningMessage } from '@open-sport-fuel/core/i18n'

describe('@open-sport-fuel/core (v0.3)', () => {
  it('routes bounded Tier-1/2 sports accurately and honestly falls back Tier-3 niche sports', () => {
    expect(resolveSport('越野跑').archetype).toBe('ultra_outdoor')
    expect(resolveSport('越野跑').supportTier).toBe('tier1_consensus')
    expect(resolveSport('越野跑').locomotion).toBe('foot')
    expect(resolveSport('马拉松').archetype).toBe('continuous_endurance')
    expect(resolveSport('cycling').locomotion).toBe('wheeled')
    expect(resolveSport('swimming').locomotion).toBe('aquatic')
    expect(resolveSport('badminton').id).toBe('racket_sports')
    expect(resolveSport('撸铁').archetype).toBe('strength_hypertrophy')
    expect(resolveSport('重装徒步').id).toBe('hiking')
    expect(resolveSport('重装徒步').supportTier).toBe('tier2_applied')

    // Out-of-scope niche sport honestly routes to tier3_generic_met
    const golf = resolveSport('golf')
    expect(golf.archetype).toBe('general_met_fallback')
    expect(golf.supportTier).toBe('tier3_generic_met')
  })

  it('keeps heatCarbMultiplier strictly monotonic across all temperatures', () => {
    expect(heatCarbMultiplier(20)).toBe(1)
    expect(heatCarbMultiplier(28)).toBeCloseTo(1.1, 4)
    expect(heatCarbMultiplier(34.9)).toBeLessThan(heatCarbMultiplier(35.1))
    expect(heatCarbMultiplier(35)).toBeCloseTo(1.31, 4)
    expect(heatCarbMultiplier(40)).toBeGreaterThan(heatCarbMultiplier(35))
  })

  it('produces validated A-race endurance fueling with envelope, uncertainty bounds, and i18n formatting', () => {
    const res = calculateFuelPlan(PRESETS.marathon)
    expect(res.meta.sdkVersion).toBe('0.4.0')
    expect(res.meta.applicability).toBe('applicable_healthy_adult')
    expect(res.meta.provenanceHash.startsWith('osf4_')).toBe(true)
    expect(res.meta.archetype.id).toBe('continuous_endurance')
    expect(res.clinical.pre.carbLoading.recommended).toBe(true)
    expect(res.clinical.intra.carbsRequired).toBe(true)
    expect(res.clinical.intra.carbsPerHour.recommended).toBeGreaterThanOrEqual(45)
    expect(res.clinical.intra.carbsPerHour.recommended).toBeLessThanOrEqual(75)
    expect(res.clinical.intra.homemadeMix).toBeDefined()
    expect(res.clinical.intra.homemadeMix!.concentrationPct).toBeLessThanOrEqual(8)
    expect(res.clinical.post.proteinG.recommended).toBeGreaterThanOrEqual(20)
    expect(res.citations.length).toBeGreaterThanOrEqual(4)

    // Paradigm 1 & 4 contracts (synced strictly with protocol.maxIsotonicConcentration * 100 = 8%)
    expect(res.envelope.intra.maxConcentrationPct).toBe(8)
    expect(res.expenditure.uncertainty.kcalTotal.interval[0]).toBeLessThan(
      res.expenditure.uncertainty.kcalTotal.interval[1]
    )
    expect(res.expenditure.uncertainty.sweatRateLPerHour.confidence).toBeGreaterThan(0)

    // Decoupled i18n module works independently
    const msgEn = formatWarningMessage('HIGH_ALTITUDE_GI_CAP', { altitudeM: 4500 }, 'en')
    expect(msgEn).toContain('4500m')
  })

  it('enforces guardrail: disables intra-session carb gels for 65-min gym hypertrophy and adds adult creatine guidance', () => {
    const res = calculateFuelPlan(PRESETS.gymHypertrophy)
    expect(res.meta.archetype.id).toBe('strength_hypertrophy')
    expect(res.clinical.intra.carbsRequired).toBe(false)
    expect(res.clinical.intra.totalCarbsG).toBe(0)
    expect(res.clinical.pre.carbLoading.recommended).toBe(false)
    expect(res.clinical.post.proteinG.recommended).toBeGreaterThanOrEqual(28)
    expect(res.clinical.post.creatineSuggestion?.recommended).toBe(true)
    expect(res.clinical.post.creatineSuggestion?.dailyGrams).toBe(5)
    expect(res.reasoning.some((r) => r.rule === 'No-Unnecessary-Intra-Carbs-Guardrail')).toBe(true)
  })

  it('triggers cold weather warning for sessions <= 5C', () => {
    const res = calculateFuelPlan({
      ...PRESETS.multiDayHike,
      activity: {
        ...PRESETS.multiDayHike.activity,
        tempC: 2,
      },
    })
    expect(res.meta.archetype.id).toBe('ultra_outdoor')
    expect(res.warnings.some((w) => w.code === 'COLD_WEATHER_ENERGY_AND_FLUID_GUARD')).toBe(true)
  })

  it('applies high-altitude (>4000m) GI safety ceiling of 60g/h', () => {
    const res = calculateFuelPlan({
      ...PRESETS.trail50k,
      activity: {
        ...PRESETS.trail50k.activity,
        altitudeM: 4300,
      },
    })
    expect(res.clinical.intra.carbsPerHour.recommended).toBeLessThanOrEqual(60)
    expect(res.warnings.some((w) => w.code === 'HIGH_ALTITUDE_GI_CAP')).toBe(true)
  })

  it('calibrates environment-bucketed sweat rate (isolated indoor/outdoor), RQ-exact non-sweat loss, and GI cap', () => {
    const update1 = updateCalibrationState(
      undefined,
      {
        durationMinutes: 120,
        tempC: 28,
        humidityPct: 70,
        environment: 'hot',
        preWeightKg: 70.0,
        postWeightKg: 68.4,
        fluidConsumedMl: 1000,
        solidFoodConsumedG: 100,
        urineOutputMl: 0,
        actualCarbsGPerHour: 80,
        giDiscomfort: 2,
        visibleSaltCrusting: true,
      },
      { giTraining: 'Well', sweatSodiumProfile: 'normal' },
      'consensus-acsm-2016',
      'zh'
    )

    expect(update1.deltas.nonSweatMassLossCreditG).toBeGreaterThan(80)
    expect(update1.deltas.nonSweatMassLossCreditG).toBeLessThan(230)
    expect(update1.deltas.environmentBucket).toBe('hot')
    expect(update1.nextState.sweatRateByEnv?.hot).toBeGreaterThan(0.7)
    expect(update1.nextState.gutCarbCapGPerHour).toBe(70)
    expect(update1.nextState.sweatSodiumMgPerL).toBeGreaterThan(500)
    expect(update1.nextState.sampleCount).toBe(1)
    expect(update1.nextState.sampleCounts?.sweatHot).toBe(1)
    expect(update1.nextState.sampleCounts?.gut).toBe(1)
    expect(update1.warnings.some((w) => w.code === 'GI_DISTRESS_STEPDOWN')).toBe(true)

    const calibratedPlan = calculateFuelPlan({
      ...PRESETS.trail50k,
      athlete: {
        ...PRESETS.trail50k.athlete,
        calibration: update1.nextState,
      },
    })
    expect(calibratedPlan.meta.calibratedFields).toContain('gutCarbCapGPerHour')
    expect(calibratedPlan.meta.calibratedFields).toContain('sweatRateByEnv.hot')
    expect(calibratedPlan.clinical.intra.carbsPerHour.recommended).toBeLessThanOrEqual(70)
    expect(calibratedPlan.expenditure.uncertainty.sweatRateLPerHour.provenance).toBe('calibrated')

    const update2 = updateCalibrationState(update1.nextState, {
      durationMinutes: 90,
      tempC: 18,
      environment: 'indoor',
      preWeightKg: 70.0,
      postWeightKg: 70.5,
      fluidConsumedMl: 1400,
      urineOutputMl: 0,
    })
    expect(update2.warnings.some((w) => w.code === 'OVERHYDRATION_DETECTED')).toBe(true)
  })

  it('accounts for nighttime circadian trough, Parton-Logan diurnal temperature, and Pandolf load carriage', () => {
    const unloadedDay = calculateFuelPlan({
      ...PRESETS.multiDayHike,
      activity: {
        ...PRESETS.multiDayHike.activity,
        tempC: 18,
        packWeightKg: 0,
        startTimeMinutes: 9 * 60,
      },
    })

    const heavyNight = calculateFuelPlan({
      ...PRESETS.multiDayHike,
      activity: {
        ...PRESETS.multiDayHike.activity,
        tempC: 18,
        tempRangeC: { low: 4, high: 20 },
        packWeightKg: 14,
        startTimeMinutes: 22 * 60,
      },
    })

    expect(heavyNight.expenditure.estimatedKcalTotal).toBeGreaterThan(unloadedDay.expenditure.estimatedKcalTotal)
    expect(heavyNight.clinical.intra.nightFraction).toBeGreaterThan(0.9)
    expect(heavyNight.clinical.intra.effectiveTempC).toBeLessThan(15)
    expect(heavyNight.warnings.some((w) => w.code === 'CIRCADIAN_TROUGH_NIGHT_SESSION')).toBe(true)
    expect(heavyNight.reasoning.some((r) => r.rule === 'Pandolf-1977-Load-Carriage')).toBe(true)
  })

  it('handles sex (REDs guardrail), age >=60 smooth anabolic ramp, heat acclimation, and fatigued readiness', () => {
    const youngMale = calculateFuelPlan({
      ...PRESETS.marathon,
      athlete: {
        ...PRESETS.marathon.athlete,
        sex: 'male',
        ageYears: 28,
        heatAcclimated: true,
        readiness: 'fresh',
      },
      activity: { ...PRESETS.marathon.activity, tempC: 30 },
    })

    const olderFemaleFatigued = calculateFuelPlan({
      ...PRESETS.marathon,
      athlete: {
        ...PRESETS.marathon.athlete,
        sex: 'female',
        ageYears: 68,
        menstrualStatus: 'postmenopausal',
        heatAcclimated: false,
        readiness: 'fatigued',
      },
      activity: { ...PRESETS.marathon.activity, tempC: 30, isFasted: true },
    })

    expect(olderFemaleFatigued.clinical.post.proteinG.recommended).toBeGreaterThan(
      youngMale.clinical.post.proteinG.recommended
    )
    expect(olderFemaleFatigued.clinical.pre.caffeineMg.recommended).toBeLessThan(
      youngMale.clinical.pre.caffeineMg.recommended
    )
    expect(olderFemaleFatigued.warnings.some((w) => w.code === 'FEMALE_FASTED_REDS_GUARD')).toBe(true)
    expect(olderFemaleFatigued.warnings.some((w) => w.code === 'UNACCLIMATED_HEAT_STRESS')).toBe(true)
    expect(olderFemaleFatigued.warnings.some((w) => w.code === 'BLUNTED_THIRST_OLDER_ATHLETE')).toBe(true)
    expect(olderFemaleFatigued.warnings.some((w) => w.code === 'FATIGUED_READINESS_GUARD')).toBe(true)
  })

  it('prevents alias hijacking and excludes gravel/MTB off-road cycling cleanly to tier3', () => {
    expect(resolveSport('road_cycling').id).toBe('cycling')
    expect(resolveSport('gravel_cycling').supportTier).toBe('tier3_generic_met')
    expect(resolveSport('mountain_biking').supportTier).toBe('tier3_generic_met')
    expect(resolveSport('trail_biking').supportTier).toBe('tier3_generic_met')
    expect(resolveSport('trail_biking').id).not.toBe('trail_running')
    expect(resolveSport('road-running').id).toBe('road_running')
    expect(resolveSport('ultra_trail_run_50k').id).toBe('trail_running')
    expect(resolveSport('trunk_stability').archetype).toBe('general_met_fallback')
    expect(resolveSport('trunk_stability').supportTier).toBe('tier3_generic_met')
    expect(resolveSport('trunk_stability').locomotion).toBe('low_met')
  })

  it('aligns power-meter cycling carbs with mechanical expenditure and respects customCarbTarget = 0', () => {
    const lowPower = calculateFuelPlan({
      ...PRESETS.cyclingCentury,
      activity: {
        ...PRESETS.cyclingCentury.activity,
        hrZone: '70-80',
        powerWatts: 150,
        durationMinutes: 180,
      },
    })
    const highPower = calculateFuelPlan({
      ...PRESETS.cyclingCentury,
      activity: {
        ...PRESETS.cyclingCentury.activity,
        hrZone: '70-80',
        powerWatts: 300,
        durationMinutes: 180,
      },
    })
    expect(highPower.clinical.intra.carbsPerHour.recommended).toBeGreaterThan(
      lowPower.clinical.intra.carbsPerHour.recommended + 15
    )
    expect(highPower.clinical.intra.carbsPerHour.recommended).toBeGreaterThanOrEqual(75)

    const zeroCarb = calculateFuelPlan({
      ...PRESETS.marathon,
      activity: { ...PRESETS.marathon.activity, customCarbTargetGPerHour: 0 },
    })
    expect(zeroCarb.clinical.intra.carbsRequired).toBe(false)
    expect(zeroCarb.clinical.intra.carbsPerHour.recommended).toBe(0)
    expect(zeroCarb.clinical.intra.totalCarbsG).toBe(0)
  })

  it('enforces audited citations (zero hallucinated AIZAWA_2009), EIMD, EAMC non-sodium cramp, and range invariants', () => {
    expect('AIZAWA_2009' in CITATIONS).toBe(false)
    expect(CITATIONS.MAUGHAN_2012.journal).toContain('Proc Nutr Soc')

    const downhillTrail = calculateFuelPlan({
      ...PRESETS.trail50k,
      activity: { ...PRESETS.trail50k.activity, elevationLossM: 2500 },
    })
    expect(downhillTrail.clinical.post.eimdIndex).toBeGreaterThanOrEqual(0.5)
    expect(downhillTrail.warnings.some((w) => w.code === 'EIMD_GLYCOGEN_IMPAIRMENT_48H')).toBe(true)

    const localCramp = updateCalibrationState(undefined, {
      durationMinutes: 120,
      tempC: 20,
      muscleCramping: 'localized_fatigue',
      visibleSaltCrusting: false,
    })
    expect(localCramp.nextState.sweatSodiumMgPerL).toBeUndefined()
    expect(localCramp.nextState.sampleCount).toBe(0)

    const tiny = calculateFuelPlan({
      athlete: { weightKg: 30, goal: 'fat_loss' },
      activity: { sport: 'strength_training', durationMinutes: 50, hoursBeforeStart: 0.5 },
    })
    expect(tiny.clinical.pre.fluidMl.low).toBeLessThanOrEqual(tiny.clinical.pre.fluidMl.recommended)
    expect(tiny.clinical.pre.fluidMl.recommended).toBeLessThanOrEqual(tiny.clinical.pre.fluidMl.high)
    expect(tiny.clinical.post.carbsG.low).toBeLessThanOrEqual(tiny.clinical.post.carbsG.recommended)
    expect(tiny.clinical.post.carbsG.recommended).toBeLessThanOrEqual(tiny.clinical.post.carbsG.high)
    expect(tiny.clinical.pre.fluidMl.recommended).toBeLessThanOrEqual(300)
  })

  it('supports float ageYears, conservative caffeineHabitual=false default, safePlan, and custom-sport engine.calibrate', () => {
    // 1. Float ages work smoothly & 17.9y strictly preserves <18y zero-caffeine guard
    const adultFloat = calculateFuelPlan({
      athlete: { weightKg: 70, ageYears: 32.4 },
      activity: { sport: 'road_running', durationMinutes: 120, tempC: 20 },
    })
    expect(adultFloat.envelope.pre.caffeineCeilingMg).toBe(200)
    expect(adultFloat.clinical.pre.caffeineMg.high).toBeLessThanOrEqual(200)

    const youthFloat = calculateFuelPlan({
      athlete: { weightKg: 55, ageYears: 17.9, caffeineHabitual: true },
      activity: { sport: 'road_running', durationMinutes: 90, tempC: 20 },
    })
    expect(youthFloat.meta.applicability).toBe('youth_educational_guardrails_only')
    expect(youthFloat.clinical.pre.caffeineMg.recommended).toBe(0)

    // 2. Non-throwing safePlan & tenant-isolated engine.calibrate
    const customEngine = createFuelEngine({
      sports: [
        {
          id: 'gravel_power',
          nameEn: 'Gravel Race (Custom)',
          nameZh: '自定义砾石赛',
          supportTier: 'tier2_applied',
          archetype: 'continuous_endurance',
          locomotion: 'wheeled',
          windowModel: 'continuous',
          defaultPacing: 'steady',
          defaultMet: 9.5,
          sweatFactor: 1.25,
          isRunningImpact: false,
          aliases: [],
        },
      ],
    })

    const bad = customEngine.safePlan({ athlete: { weightKg: 10 }, activity: { sport: 'road_running', durationMinutes: 2 } })
    expect(bad.success).toBe(false)
    if (!bad.success) {
      expect(bad.error.code).toBe('INVALID_INPUT')
      expect(bad.error.issues.length).toBeGreaterThanOrEqual(2)
    }

    const ok = customEngine.safePlan({
      athlete: { weightKg: 70, ageYears: 29.6 },
      activity: { sport: 'gravel_power', durationMinutes: 180, powerWatts: 220, tempC: 24 },
      lang: 'en',
    })
    expect(ok.success).toBe(true)

    const calCustom = customEngine.calibrate({
      feedback: {
        sport: 'gravel_power',
        durationMinutes: 120,
        tempC: 20,
        preWeightKg: 70,
        postWeightKg: 68.0,
        fluidConsumedMl: 1000,
      },
      lang: 'en',
    })
    const calDefault = updateCalibrationState(undefined, {
      sport: 'gravel_power',
      durationMinutes: 120,
      tempC: 20,
      preWeightKg: 70,
      postWeightKg: 68.0,
      fluidConsumedMl: 1000,
    })
    // Custom sweatFactor (1.25 vs fallback 0.65) yields a distinct normalized baseline!
    expect(calCustom.deltas.normalizedSweatRate20CLPerHour).toBeLessThan(
      calDefault.deltas.normalizedSweatRate20CLPerHour!
    )
  })
})
