import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createFuelEngine, type FuelPlanInput } from '../../packages/core/src/index.js'
import { simulateFuelTimeline } from '../../packages/core/src/sim/bms-simulation.js'
import { toCanonicalWearableIR } from '../../packages/adapters/src/index.js'

interface RealWorldCase {
  id: string
  title: string
  source: string
  input: FuelPlanInput
  observed: {
    carbsGPerHour?: number
    fluidMlPerHour?: number
    sweatRateLPerHour?: number
    sweatRateRangeLPerHour?: [number, number]
    kcalRange?: [number, number]
    sodiumMgPerHour?: number
    notes: string
  }
}

const REAL_WORLD_CASES: RealWorldCase[] = [
  {
    id: 'pfh_chicago_marathon_ant_gritton',
    title: 'Chicago Marathon (2h41m, 42.2km — Ant Gritton)',
    source: 'Precision Fuel & Hydration Public Case Study',
    input: {
      athlete: { weightKg: 68, fitnessTier: 'elite', giTraining: 'Well', sweatRateProfile: 'Normal', sweatSodiumProfile: 'normal' },
      activity: { sport: 'road_running', sessionIntent: 'a_race', durationMinutes: 161, distanceKm: 42.2, elevationGainM: 80, hrZone: '80-90', tempC: 14, humidityPct: 60 },
      protocol: 'modern-endurance-2024',
      lang: 'en',
    },
    observed: {
      carbsGPerHour: 86,
      fluidMlPerHour: 445,
      notes: 'Sub-2:45 marathoner in cool autumn conditions; sustained 86 g/h carbs with modest fluid volume (445 ml/h).',
    },
  },
  {
    id: 'pfh_utmb_caleb',
    title: 'UTMB 171km Mountain Ultra (18h47m, +10000m — Caleb)',
    source: 'Precision Fuel & Hydration Public Case Study',
    input: {
      athlete: { weightKg: 68, fitnessTier: 'elite', giTraining: 'Well', sweatRateProfile: 'Normal', sweatSodiumProfile: 'normal' },
      activity: {
        sport: 'trail_running',
        sessionIntent: 'a_race',
        durationMinutes: 1127,
        distanceKm: 171,
        elevationGainM: 10000,
        elevationLossM: 10000,
        altitudeM: 2100,
        hrZone: '60-70',
        tempC: 15,
        tempRangeC: { low: 4, high: 24 },
        startTimeMinutes: 18 * 60,
        isOvernightEvent: true,
      },
      protocol: 'modern-endurance-2024',
      lang: 'en',
    },
    observed: {
      carbsGPerHour: 87,
      fluidMlPerHour: 675,
      sodiumMgPerHour: 441,
      notes: 'Actual UTMB intake: ~87 g/h (1,635g total), ~675 ml/h (12.7L total), ~441 mg/h Na (653 mg/L).',
    },
  },
  {
    id: 'pfh_utmb_rachel_entrekin',
    title: 'UTMB 171km Female Ultra (25h, +10000m — Rachel Entrekin)',
    source: 'Precision Fuel & Hydration Public Case Study',
    input: {
      athlete: { weightKg: 57, sex: 'female', fitnessTier: 'trained', giTraining: 'Moderate', sweatRateProfile: 'Low', sweatSodiumProfile: 'heavy' },
      activity: {
        sport: 'trail_running',
        sessionIntent: 'a_race',
        durationMinutes: 1500,
        distanceKm: 171,
        elevationGainM: 10000,
        elevationLossM: 10000,
        altitudeM: 2100,
        hrZone: '60-70',
        tempC: 14,
        tempRangeC: { low: 3, high: 23 },
        startTimeMinutes: 18 * 60,
        isOvernightEvent: true,
      },
      protocol: 'consensus-acsm-2016',
      lang: 'en',
    },
    observed: {
      carbsGPerHour: 52,
      fluidMlPerHour: 469,
      notes: 'Actual UTMB intake: ~52 g/h carbs, ~469 ml/h fluid, high relative sodium concentration (~948 mg/L).',
    },
  },
  {
    id: 'pfh_ironman_703_worlds_ant',
    title: 'IRONMAN 70.3 World Championship (4h33m — Ant Gritton)',
    source: 'Precision Fuel & Hydration Public Case Study',
    input: {
      athlete: { weightKg: 68, fitnessTier: 'elite', giTraining: 'Well', sweatRateProfile: 'Normal', sweatSodiumProfile: 'normal' },
      activity: { sport: 'triathlon', sessionIntent: 'a_race', durationMinutes: 273, distanceKm: 113, hrZone: '70-80', tempC: 25, humidityPct: 60 },
      protocol: 'experimental-elite-2026',
      lang: 'en',
    },
    observed: {
      carbsGPerHour: 115,
      fluidMlPerHour: 767,
      notes: 'Elite 70.3 execution: ~115 g/h average (front-loaded heavily on bike leg) and ~767 ml/h fluids.',
    },
  },
  {
    id: 'pfh_ironman_kona_kellie',
    title: 'IRONMAN World Championship (10h52m, Female — Kellie Branagan)',
    source: 'Precision Fuel & Hydration Public Case Study',
    input: {
      athlete: { weightKg: 60, sex: 'female', fitnessTier: 'trained', giTraining: 'Well', sweatRateProfile: 'High', sweatSodiumProfile: 'normal', heatAcclimated: true },
      activity: { sport: 'triathlon', sessionIntent: 'a_race', durationMinutes: 652, distanceKm: 226, hrZone: '60-70', tempC: 30, humidityPct: 72 },
      protocol: 'modern-endurance-2024',
      lang: 'en',
    },
    observed: {
      carbsGPerHour: 81,
      fluidMlPerHour: 1083,
      notes: 'Hot/humid full IRONMAN: ~81 g/h carbs and ~1,083 ml/h fluid intake.',
    },
  },
  {
    id: 'macaluso_2011_swim_5km_27c',
    title: 'Competitive 5km Pool Swim at 27°C Water (Macaluso et al. 2011)',
    source: 'Macaluso et al. (2011) Published Field Study',
    input: {
      athlete: { weightKg: 75, sex: 'male', fitnessTier: 'trained', giTraining: 'Moderate', sweatRateProfile: 'Normal' },
      activity: { sport: 'swimming', durationMinutes: 75, distanceKm: 5.0, hrZone: '70-80', tempC: 27, waterTempC: 27, humidityPct: 75, isIndoor: true },
      lang: 'en',
    },
    observed: {
      sweatRateLPerHour: 0.76,
      sweatRateRangeLPerHour: [0.40, 1.12],
      notes: 'Measured mean sweat rate 0.76 ± 0.36 L/h at 27°C water (vs 0.48 L/h at 23°C, 1.25 L/h at 32°C).',
    },
  },
  {
    id: 'tarnowski_2022_female_pro_soccer',
    title: 'Elite Female Professional Soccer Match (Tarnowski et al. 2022)',
    source: 'Tarnowski et al. (2022) Nutrients / GSSI Cohort',
    input: {
      athlete: { weightKg: 62, sex: 'female', fitnessTier: 'elite', giTraining: 'Moderate', sweatRateProfile: 'Normal' },
      activity: { sport: 'soccer', durationMinutes: 90, hrZone: '80-90', tempC: 24, humidityPct: 60 },
      lang: 'en',
    },
    observed: {
      sweatRateLPerHour: 0.98,
      sweatRateRangeLPerHour: [0.64, 1.32],
      fluidMlPerHour: 710,
      notes: 'Match sweat rate 0.98 ± 0.34 L/h; ad-libitum fluid 710 ml/h, ad-libitum CHO only 2 g/h (severe under-fueling gap).',
    },
  },
  {
    id: 'rollo_2021_male_pro_soccer_hot',
    title: 'Elite Male Professional Soccer Hot High-Intensity (Rollo / Tarnowski 2021)',
    source: 'FC Barcelona / English Championship Cohort (Nutrients)',
    input: {
      athlete: { weightKg: 76, sex: 'male', fitnessTier: 'elite', giTraining: 'Moderate', sweatRateProfile: 'Normal' },
      activity: { sport: 'soccer', durationMinutes: 90, hrZone: '80-90', tempC: 30, humidityPct: 65 },
      lang: 'en',
    },
    observed: {
      sweatRateLPerHour: 1.43,
      sweatRateRangeLPerHour: [1.20, 1.66],
      notes: 'Hot high-intensity session sweat rate 1.43 ± 0.23 L/h (vs cool high-intensity 0.98 ± 0.21 L/h).',
    },
  },
  {
    id: 'gssi_wta_hot_tennis_30c',
    title: 'Pro Female Outdoor Hard-Court Tennis at 30.3°C (GSSI / WTA Study)',
    source: 'GSSI / WTA Tournament Heat Study',
    input: {
      athlete: { weightKg: 64, sex: 'female', fitnessTier: 'elite', giTraining: 'Moderate', sweatRateProfile: 'High', heatAcclimated: true },
      activity: { sport: 'tennis', durationMinutes: 120, hrZone: '70-80', tempC: 30.3, humidityPct: 55 },
      lang: 'en',
    },
    observed: {
      sweatRateLPerHour: 2.0,
      sweatRateRangeLPerHour: [1.5, 2.5],
      fluidMlPerHour: 1500,
      notes: 'Published outdoor hot hard-court sweat rate 2.0 ± 0.5 L/h (radiant court heat) with 1.5 ± 0.5 L/h changeover fluid.',
    },
  },
  {
    id: 'hagerman_rowing_60m_200w',
    title: '60-Min Steady-State Indoor Rowing Ergometer at 200W (Hagerman / World Rowing)',
    source: 'Published Concept2 Rowing Ergometry Physiology',
    input: {
      athlete: { weightKg: 78, sex: 'male', fitnessTier: 'trained', giTraining: 'Moderate', sweatRateProfile: 'Normal' },
      activity: { sport: 'rowing', durationMinutes: 60, powerWatts: 200, hrZone: '70-80', tempC: 22, humidityPct: 55, isIndoor: true },
      lang: 'en',
    },
    observed: {
      kcalRange: [750, 1100],
      sweatRateRangeLPerHour: [0.8, 1.5],
      notes: '60m erg at 200W (~18% GE) burns ~850-1000 kcal/h with 0.8-1.5 L/h indoor sweat rate.',
    },
  },
]

function pctDiff(pred: number, obs: number): string {
  if (obs <= 0) return 'N/A'
  const d = ((pred - obs) / obs) * 100
  return `${d >= 0 ? '+' : ''}${Math.round(d)}%`
}

function main() {
  const isCheckMode = process.argv.includes('--check')
  const engine = createFuelEngine()
  const rows: string[] = []
  let alignedCount = 0

  for (const c of REAL_WORLD_CASES) {
    const plan = engine.plan(c.input)
    const sim = simulateFuelTimeline(c.input, { stepMinutes: 30, compact: true })
    const predCarbs = plan.clinical.intra.carbsPerHour.recommended
    const predFluid = plan.clinical.intra.fluidPerHour.recommended
    const predSweat = plan.expenditure.estimatedSweatRateLPerHour
    const predKcal = plan.expenditure.estimatedKcalTotal

    let status = 'ALIGNED'
    const findings: string[] = []

    if (c.observed.sweatRateRangeLPerHour) {
      const [lo, hi] = c.observed.sweatRateRangeLPerHour
      // Honest uninflated cohort band check (no artificial +/-20% double widening!)
      const inBand = predSweat >= lo && predSweat <= hi
      findings.push(`Sweat ${predSweat} L/h vs obs ${lo}–${hi} L/h`)
      if (!inBand) status = 'CALIBRATION_GAP'
    }
    if (c.observed.carbsGPerHour !== undefined) {
      const obs = c.observed.carbsGPerHour
      const relErr = obs > 0 ? Math.abs(predCarbs - obs) / obs : 0
      findings.push(`Carbs ${predCarbs} g/h vs obs ${obs} g/h (${pctDiff(predCarbs, obs)})`)
      if (relErr > 0.35) status = 'CALIBRATION_GAP'
    }
    if (c.observed.fluidMlPerHour !== undefined) {
      const obs = c.observed.fluidMlPerHour
      const relErr = obs > 0 ? Math.abs(predFluid - obs) / obs : 0
      findings.push(`Fluid ${predFluid} ml/h vs obs ${obs} ml/h (${pctDiff(predFluid, obs)})`)
      if (relErr > 0.35) status = 'CALIBRATION_GAP'
    }
    if (c.observed.kcalRange) {
      const [lo, hi] = c.observed.kcalRange
      const inBand = predKcal >= lo && predKcal <= hi
      findings.push(`Energy ${predKcal} kcal vs obs ${lo}–${hi} kcal`)
      if (!inBand) status = 'CALIBRATION_GAP'
    }

    if (status === 'ALIGNED') alignedCount++

    rows.push(
      `| \`${c.id}\` | ${c.title} | ${plan.expenditure.energyModelUsed} (${predKcal} kcal) | ${predCarbs} g/h · ${predFluid} ml/h · ${predSweat} L/h | ${findings.join('; ')} | ${status} (BMS min SOC ${sim.summary.minGlycogenSocPct}%) |`
    )
  }

  // Case 12: Real-world Garmin wrist temperature sensor positive bias (+13C skin heat error) + elapsed vs moving gap
  const rawGarminPayload = {
    activityType: { typeKey: 'trail_running' },
    startTimeLocal: '2026-11-24 06:30:00',
    movingDuration: 18000, // 5h moving
    duration: 21600,       // 6h elapsed (aid stations + climbs)
    distance: 42000,
    elevationGain: 2100,
    averageHR: 148,
    avgTemperature: 18,    // Wrist sensor reading in actual 5C frosty morning!
  }
  const biasedIr = toCanonicalWearableIR('garmin', rawGarminPayload, { maxHrBpm: 190 })
  const correctedIr = toCanonicalWearableIR('garmin', rawGarminPayload, {
    maxHrBpm: 190,
    ambientTempC: 5,
    durationMode: 'elapsed',
  })
  const biasedPlan = engine.plan({ athlete: { weightKg: 68 }, activity: biasedIr.activity })
  const correctedPlan = engine.plan({ athlete: { weightKg: 68 }, activity: correctedIr.activity })

  const md = [
    '# Open-Sport-Fuel Real-World Shadow Test Audit (v0.4.0)',
    '',
    `> Generated on ${new Date().toISOString()} from 11 public athlete / peer-reviewed field cohort cases + 1 Garmin wrist-sensor bias stress case.`,
    '',
    '## 1. Public Athlete & Field Study Comparison Matrix',
    '',
    '| Case ID | Real-World Event / Cohort | Model & Energy | Predicted Rate | Model vs. Observed Audit | Status |',
    '| :--- | :--- | :--- | :--- | :--- | :--- |',
    ...rows,
    '',
    `**Cohort Alignment Summary**: ${alignedCount}/${REAL_WORLD_CASES.length} cases within physical/cohort envelopes.`,
    '',
    '## 2. Real-World Wearable Telemetry Trap Audit (Case 12: Garmin Wrist Sensor + Aid-Station Pause)',
    '',
    'Published Garmin/field observations confirm internal wrist temperature sensors read **+5°C to +15°C higher** than true ambient air temperature due to skin heat (~33–35°C), and ultra/trail `elapsed_time` frequently exceeds `moving_time` by 15–20%.',
    '',
    `- **Unadjusted Raw Garmin Payload**: \`tempReliability=${biasedIr.tempReliability}\`, \`telemetryWarnings=[${biasedIr.telemetryWarnings.join(', ')}]\` → planned at ${biasedIr.activity.tempC}°C / ${biasedIr.activity.durationMinutes} min → sweat \`${biasedPlan.expenditure.estimatedSweatRateLPerHour} L/h\`, cold guard fired: \`${biasedPlan.warnings.some((w) => w.code === 'COLD_WEATHER_ENERGY_AND_FLUID_GUARD')}\`.`,
    `- **Ambient-Corrected + Elapsed-Time IR**: \`tempReliability=${correctedIr.tempReliability}\`, \`telemetryWarnings=[${correctedIr.telemetryWarnings.join(', ')}]\` → planned at ${correctedIr.activity.tempC}°C / ${correctedIr.activity.durationMinutes} min → sweat \`${correctedPlan.expenditure.estimatedSweatRateLPerHour} L/h\`, cold guard fired: \`${correctedPlan.warnings.some((w) => w.code === 'COLD_WEATHER_ENERGY_AND_FLUID_GUARD')}\`.`,
    '',
    '## 3. Key Real-World Takeaways Back-Propagated into v0.4.0',
    '',
    '1. **Radiant Solar Heat vs. Individual Sweat Calibration (WTA Tennis @ 30.3°C)**: Outdoor hard-court sweat rates show huge individual spread (`1.5–2.5 L/h`), and fluid intake is capped by GI emptying (`<= 1,000–1,200 ml/h`) even when elite players drink `1,500 ml/h` during frequent changeovers. Any case outside the strict uncalibrated cohort/±35% band is reported honestly as `CALIBRATION_GAP`, reinforcing why `fuel_calibrate` is essential.',
    '2. **Elite vs. Consensus Carb Intake (PF&H 70.3 Worlds)**: Elite gut-trained athletes routinely take 90–115 g/h, matching `modern-endurance-2024` / `experimental-elite-2026`, whereas `consensus-acsm-2016` deliberately stays conservative (60–90 g/h) to protect recreational GI tracts.',
    '3. **Ad-Libitum Under-Fueling in Team Sports (Tarnowski 2022 Soccer)**: Female pros averaged only ~2 g/h ad-libitum carbs during matches despite high sweat loss (`0.98 L/h`), confirming why structured halftime/changeover reminders (`MATCH_HALFTIME_BOLUS`) are essential.',
    '4. **Wrist Sensor Skin-Heat Guard (`@open-sport-fuel/adapters`)**: Added `ambientTempC`, `tempSensorSource`, `durationMode: "elapsed"`, and automatic `WRIST_TEMP_SENSOR_SKIN_HEAT_BIAS` + `ELAPSED_EXCEEDS_MOVING_BY_10PCT` telemetry warnings.',
    '',
  ].join('\n')

  const __dirname = path.dirname(fileURLToPath(import.meta.url))
  const outPath = path.resolve(__dirname, '../../docs/SHADOW_TEST_AUDIT.md')
  if (isCheckMode) {
    console.log(`[shadow-test] Check mode: ${alignedCount}/${REAL_WORLD_CASES.length} aligned (strict uninflated bands + +/-35% intake threshold).`)
    if (alignedCount < 6) {
      console.error(`[shadow-test] Alignment dropped below minimum floor (6/${REAL_WORLD_CASES.length})!`)
      process.exit(1)
    }
    return
  }

  fs.writeFileSync(outPath, md, 'utf-8')
  console.log(`[shadow-test] Audited ${REAL_WORLD_CASES.length} real-world cases + Garmin wrist bias trap -> ${outPath}`)
  console.log(`[shadow-test] Cohort aligned: ${alignedCount}/${REAL_WORLD_CASES.length}`)
  console.log(`[shadow-test] Raw Garmin warnings:`, biasedIr.telemetryWarnings)
  console.log(`[shadow-test] Corrected cold guard:`, correctedPlan.warnings.some((w) => w.code === 'COLD_WEATHER_ENERGY_AND_FLUID_GUARD'))
}

main()
