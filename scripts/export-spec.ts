import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ARCHETYPE_META,
  CITATIONS,
  createFuelEngine,
  PROTOCOLS,
  SDK_VERSION,
  type FuelingManifestItem,
  type FuelPlanInput,
} from '../packages/core/src/index.js'

interface ConformanceVector {
  id: string
  description: string
  input: FuelPlanInput
  expected: {
    applicability: string
    sportId: string
    supportTier: string
    energyModelUsed?: string
    provenanceHash: string
    kcalRange: [number, number]
    sweatRateRangeLPerHour: [number, number]
    preCaffeineMaxMg?: number
    intraMaxConcentrationPct: number
    postImmediateFluidMl: number
    requiredWarningCodes: string[]
    forbiddenWarningCodes?: string[]
  }
  manifestChecks?: Array<{
    label: string
    items: FuelingManifestItem[]
    expectedPass: boolean
    requiredViolationCodes: string[]
  }>
}

function buildConformanceVectors(): ConformanceVector[] {
  const engine = createFuelEngine()

  const specs: Array<{
    id: string
    description: string
    input: FuelPlanInput
    requiredWarningCodes: string[]
    forbiddenWarningCodes?: string[]
    manifestChecks?: Array<{
      label: string
      items: FuelingManifestItem[]
      expectedPass: boolean
      requiredViolationCodes: string[]
    }>
  }> = [
    {
      id: 'marathon_road_3h30',
      description: '3.5h road marathon at 22C with 1:0.8 dual-transport carbs (World Athletics 2019)',
      input: {
        athlete: { weightKg: 68, giTraining: 'Moderate', sweatRateProfile: 'Normal', sweatSodiumProfile: 'normal' },
        activity: {
          sport: 'running',
          sessionIntent: 'a_race',
          durationMinutes: 210,
          distanceKm: 42.2,
          elevationGainM: 120,
          hrZone: '70-80',
          tempC: 22,
          hoursBeforeStart: 3,
          homemadeRatio: '1:0.8',
        },
        protocol: 'consensus-acsm-2016',
        lang: 'en',
      },
      requiredWarningCodes: [],
    },
    {
      id: 'trail_50k_altitude',
      description: '7h 50km trail ultra with +2800m vertical and 2600m altitude (Minetti + Wehrlin-Hallen)',
      input: {
        athlete: { weightKg: 65, giTraining: 'Well', sweatRateProfile: 'High', sweatSodiumProfile: 'heavy' },
        activity: {
          sport: 'trail_running',
          sessionIntent: 'a_race',
          durationMinutes: 420,
          distanceKm: 50,
          elevationGainM: 2800,
          elevationLossM: 2800,
          altitudeM: 2600,
          hrZone: '70-80',
          tempC: 27,
          humidityPct: 75,
          hoursBeforeStart: 3,
        },
        protocol: 'modern-endurance-2024',
        lang: 'en',
      },
      requiredWarningCodes: ['EIMD_GLYCOGEN_IMPAIRMENT_48H'],
    },
    {
      id: 'cycling_alpine_3000m_climb',
      description: '4h 100km cycling with 3000m climb — Martin (1998) Newtonian model without double-counting',
      input: {
        athlete: { weightKg: 70, giTraining: 'Well' },
        activity: {
          sport: 'cycling',
          durationMinutes: 240,
          distanceKm: 100,
          elevationGainM: 3000,
          hrZone: '70-80',
          tempC: 20,
        },
        lang: 'en',
      },
      requiredWarningCodes: [],
    },
    {
      id: 'rowing_erg_150w_delta_eff',
      description: '60m indoor rowing at 150W — sport-specific ~18% gross efficiency (higher kcal than cycling)',
      input: {
        athlete: { weightKg: 75 },
        activity: {
          sport: 'rowing',
          durationMinutes: 60,
          powerWatts: 150,
          isIndoor: true,
          hrZone: '70-80',
          tempC: 22,
        },
        lang: 'en',
      },
      requiredWarningCodes: [],
    },
    {
      id: 'swimming_2h30_hypotonic_cap',
      description: '2.5h endurance swimming — enforces <=6% hypotonic cap and verifies 11.4% hypertonic rejection',
      input: {
        athlete: { weightKg: 68, giTraining: 'Moderate' },
        activity: {
          sport: 'swimming',
          durationMinutes: 150,
          distanceKm: 6,
          hrZone: '70-80',
          tempC: 27,
          waterTempC: 27,
        },
        lang: 'en',
      },
      requiredWarningCodes: ['ISOTONIC_SWIM_CAP_6PCT'],
      manifestChecks: [
        {
          label: 'Rejects 11.4% hypertonic swim bottle',
          items: [
            { phase: 'intra', name: 'Over-concentrated drink', carbsG: 114, fluidMl: 1000, sodiumMg: 600 },
          ],
          expectedPass: false,
          requiredViolationCodes: ['INTRA_CONCENTRATION_EXCEEDS_CAP'],
        },
        {
          label: 'Passes 5.5% hypotonic swim bottle',
          items: [
            { phase: 'intra', name: 'Hypotonic swim bottle', carbsG: 28, glucoseG: 20, fructoseG: 8, fluidMl: 510, sodiumMg: 500 },
          ],
          expectedPass: true,
          requiredViolationCodes: [],
        },
      ],
    },
    {
      id: 'pediatric_youth_soccer_safety',
      description: '12-year-old soccer athlete — hard 0mg caffeine & no creatine clinical gatekeeper',
      input: {
        athlete: { weightKg: 42, ageYears: 12, caffeineHabitual: true },
        activity: {
          sport: 'soccer',
          durationMinutes: 75,
          hrZone: '70-80',
          tempC: 24,
        },
        lang: 'en',
      },
      requiredWarningCodes: ['ADOLESCENT_SAFETY_GUARD'],
      manifestChecks: [
        {
          label: 'Rejects caffeinated pre-workout for 12-year-old',
          items: [
            { phase: 'pre', name: 'Energy Drink', carbsG: 30, fluidMl: 300, caffeineMg: 120, digestSpeed: 'fast' },
          ],
          expectedPass: false,
          requiredViolationCodes: ['PRE_CAFFEINE_EXCEEDS_CEILING'],
        },
      ],
    },
    {
      id: 'wetbulb_uncompensable_heat_abort',
      description: '35C + 90% RH (Twb ~33.5C) — triggers critical Vecellio/Stull wet-bulb abort warning',
      input: {
        athlete: { weightKg: 70 },
        activity: {
          sport: 'road_running',
          durationMinutes: 90,
          distanceKm: 15,
          hrZone: '70-80',
          tempC: 35,
          humidityPct: 90,
        },
        lang: 'en',
      },
      requiredWarningCodes: ['CRITICAL_UNCOMPENSABLE_HEAT_ABORT'],
    },
    {
      id: 'combat_weigh_in_rehydration_ors',
      description: 'Combat athlete with 3000ml weigh-in deficit — verifies safe ORS bounds & rejects 4500mg/L brine',
      input: {
        athlete: { weightKg: 70 },
        activity: {
          sport: 'combat_sports',
          durationMinutes: 60,
          baselineFluidDeficitMl: 3000,
          hrZone: '80-90',
          tempC: 24,
          hoursUntilNextSession: 3,
        },
        lang: 'en',
      },
      requiredWarningCodes: ['WEIGHT_CUT_OR_MULTIDAY_DEFICIT_ACTIVE'],
      manifestChecks: [
        {
          label: 'Rejects 4500 mg/L hypertonic brine',
          items: [
            { phase: 'post', name: 'Hypertonic Brine', carbsG: 60, proteinG: 25, fluidMl: 800, sodiumMg: 3600 },
          ],
          expectedPass: false,
          requiredViolationCodes: ['POST_ORS_HYPERTONIC_BRINE_RISK'],
        },
      ],
    },
    {
      id: 'tournament_racket_4h_transition',
      description: 'Racket sports tournament with 4h until next match — triggers rapid transition refuel (1.1 g/kg/h * 4h)',
      input: {
        athlete: { weightKg: 70 },
        activity: {
          sport: 'tennis',
          durationMinutes: 120,
          hrZone: '70-80',
          tempC: 28,
          hoursUntilNextSession: 4,
        },
        lang: 'en',
      },
      requiredWarningCodes: [],
    },
    {
      id: 'rehab_bone_stress_overrides_fat_loss',
      description: 'Bone stress injury with fat_loss + fasted intent — clinical gatekeeper forces REDs override',
      input: {
        athlete: { weightKg: 58, sex: 'female', goal: 'fat_loss' },
        activity: {
          sport: 'road_running',
          durationMinutes: 60,
          isFasted: true,
          rehabTarget: 'bone_stress',
          hrZone: '60-70',
          tempC: 20,
        },
        lang: 'en',
      },
      requiredWarningCodes: ['REHAB_ENERGY_DEFICIT_CONFLICT', 'REHAB_BONE_STRESS_CALCIUM'],
    },
    {
      id: 'diurnal_24h_ultra_heat_and_cold',
      description: '24h trail ultra spanning 4C to 36C — Parton-Logan thermal integration fires BOTH heat and cold alerts',
      input: {
        athlete: { weightKg: 66, giTraining: 'Well' },
        activity: {
          sport: 'trail_running',
          durationMinutes: 1440,
          distanceKm: 100,
          elevationGainM: 5000,
          elevationLossM: 5000,
          tempC: 20,
          tempRangeC: { low: 4, high: 36 },
          startTimeMinutes: 360,
          isOvernightEvent: true,
          hrZone: '60-70',
        },
        lang: 'en',
      },
      requiredWarningCodes: ['UNACCLIMATED_HEAT_STRESS', 'COLD_WEATHER_ENERGY_AND_FLUID_GUARD'],
    },
    {
      id: 'out_of_scope_tier3_honest_fallback',
      description: 'Unmodeled niche sport ("paragliding") — honest Tier-3 generic MET fallback with explicit warning',
      input: {
        athlete: { weightKg: 70 },
        activity: {
          sport: 'paragliding',
          durationMinutes: 90,
          hrZone: '50-60',
          tempC: 18,
        },
        lang: 'en',
      },
      requiredWarningCodes: ['OUT_OF_SCOPE_GENERIC_MET_FALLBACK'],
    },
    {
      id: 'medical_exclusion_chronic_diabetes_refusal',
      description: 'Chronic medical condition (diabetes_t1) — hard medical exclusion refusal (zero dosing & verifier reject)',
      input: {
        athlete: { weightKg: 68, medicalConditions: ['diabetes_t1'] },
        activity: {
          sport: 'road_running',
          sessionIntent: 'a_race',
          durationMinutes: 150,
          tempC: 20,
        },
        lang: 'en',
      },
      requiredWarningCodes: ['MEDICAL_EXCLUSION_DO_NOT_USE'],
      forbiddenWarningCodes: ['TRAIN_LOW_PROTOCOL_ACTIVE'],
      manifestChecks: [
        {
          label: 'Rejects any self-directed manifest when medically excluded',
          items: [
            { phase: 'intra', name: 'Sports drink', carbsG: 30, fluidMl: 500, sodiumMg: 300 },
          ],
          expectedPass: false,
          requiredViolationCodes: ['MEDICAL_EXCLUSION_DO_NOT_USE'],
        },
      ],
    },
  ]

  return specs.map((spec) => {
    const plan = engine.plan(spec.input)
    const warningCodes = new Set(plan.warnings.map((w) => w.code))
    for (const code of spec.requiredWarningCodes) {
      if (!warningCodes.has(code)) {
        throw new Error(
          `[export-spec] Conformance vector "${spec.id}" expected warning "${code}" but got [${[...warningCodes].join(', ')}]`
        )
      }
    }
    for (const forbidden of spec.forbiddenWarningCodes ?? []) {
      if (warningCodes.has(forbidden)) {
        throw new Error(
          `[export-spec] Conformance vector "${spec.id}" forbade warning "${forbidden}" but it was emitted!`
        )
      }
    }
    if (spec.manifestChecks) {
      for (const chk of spec.manifestChecks) {
        const v = engine.verify(plan, chk.items)
        if (v.pass !== chk.expectedPass) {
          throw new Error(
            `[export-spec] Manifest check "${chk.label}" in "${spec.id}" expected pass=${chk.expectedPass} but got ${v.pass}`
          )
        }
        const vCodes = new Set(v.violations.map((x) => x.code))
        for (const reqCode of chk.requiredViolationCodes) {
          if (!vCodes.has(reqCode)) {
            throw new Error(
              `[export-spec] Manifest check "${chk.label}" expected violation "${reqCode}" but got [${[...vCodes].join(', ')}]`
            )
          }
        }
      }
    }

    return {
      id: spec.id,
      description: spec.description,
      input: spec.input,
      expected: {
        applicability: plan.meta.applicability,
        sportId: plan.meta.sport.id,
        supportTier: plan.meta.sport.supportTier,
        energyModelUsed: plan.expenditure.energyModelUsed,
        provenanceHash: plan.meta.provenanceHash,
        kcalRange: [
          Math.round(plan.expenditure.estimatedKcalTotal * 0.9),
          Math.round(plan.expenditure.estimatedKcalTotal * 1.1),
        ],
        sweatRateRangeLPerHour:
          plan.meta.applicability === 'not_applicable_medical_referral'
            ? [0, 0]
            : [
                Math.round(Math.max(0.1, plan.expenditure.estimatedSweatRateLPerHour * 0.85) * 100) / 100,
                Math.round(plan.expenditure.estimatedSweatRateLPerHour * 1.15 * 100) / 100,
              ],
        preCaffeineMaxMg: plan.envelope.pre.caffeineCeilingMg,
        intraMaxConcentrationPct: plan.envelope.intra.maxConcentrationPct,
        postImmediateFluidMl: plan.clinical.post.immediateFluidMl,
        requiredWarningCodes: spec.requiredWarningCodes,
        ...(spec.forbiddenWarningCodes ? { forbiddenWarningCodes: spec.forbiddenWarningCodes } : {}),
      },
      ...(spec.manifestChecks ? { manifestChecks: spec.manifestChecks } : {}),
    }
  })
}

function main() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url))
  const specDir = path.resolve(__dirname, '../spec')
  fs.mkdirSync(specDir, { recursive: true })

  const engine = createFuelEngine()
  const sports = engine.listSports()

  const specDoc = {
    specVersion: SDK_VERSION,
    generatedAt: new Date().toISOString(),
    scopeGovernance: {
      policy: 'bounded_evidence_x_wearable_intersection',
      medicalExclusionPolicy:
        'Chronic medical conditions (diabetes_t1, diabetes_t2, ckd, hypertension, ed_history) and pregnancy strictly short-circuit to not_applicable_medical_referral with zero quantitative dosing.',
      tier1ConsensusSports: sports.filter((s) => s.supportTier === 'tier1_consensus').map((s) => s.id),
      tier2AppliedCoreSports: sports.filter((s) => s.supportTier === 'tier2_applied').map((s) => s.id),
      tier3FallbackBehavior:
        'Unrecognized sports resolve honestly to tier3_generic_met with OUT_OF_SCOPE_GENERIC_MET_FALLBACK warning; tenants may inject custom sports via immutable createFuelEngine({ sports }).',
    },
    archetypes: Object.values(ARCHETYPE_META),
    sports,
    protocols: Object.values(PROTOCOLS),
    citations: Object.values(CITATIONS),
    envelopeContract: {
      pre: ['allowedDigestSpeeds', 'maxFatG', 'maxFiberG', 'caffeineCeilingMg', 'carbsBoundsG', 'proteinBoundsG', 'fluidBoundsMl'],
      intra: ['maxConcentrationPct', 'sglt1CapGPerHour', 'glut5CapGPerHour', 'excludeTrailGear', 'carbsTotalBoundsG', 'fluidTotalBoundsMl', 'sodiumTotalBoundsMg', 'requiresSavoryProteinFat'],
      post: ['orsSodiumRangeMgPerL', 'immediateFluidMaxMl', 'maxHourlyFluidRateMl', 'carbsBoundsG', 'proteinBoundsG', 'avoidHeavyRawFiber', 'isOverhydratedTriage'],
    },
    uncertainQuantityContract: ['point', 'interval', 'unit', 'provenance', 'confidence'],
  }

  const vectors = buildConformanceVectors()
  const vectorsDoc = {
    specVersion: SDK_VERSION,
    generatedAt: new Date().toISOString(),
    vectorCount: vectors.length,
    vectors,
  }

  const specPath = path.join(specDir, 'open-sport-fuel.spec.json')
  const vectorsPath = path.join(specDir, 'conformance-vectors.json')

  const isCheckMode = process.argv.includes('--check')
  if (isCheckMode) {
    if (!fs.existsSync(specPath) || !fs.existsSync(vectorsPath)) {
      console.error('[export-spec] Missing spec artifacts! Run `npm run spec:export`.')
      process.exit(1)
    }
    const existingVectors = JSON.parse(fs.readFileSync(vectorsPath, 'utf-8'))
    const existingSports = JSON.parse(fs.readFileSync(specPath, 'utf-8'))
    const stripMeta = (obj: Record<string, unknown>) => {
      const { generatedAt: _g, ...rest } = obj
      return JSON.stringify(rest)
    }
    if (stripMeta(existingVectors) !== stripMeta(vectorsDoc) || stripMeta(existingSports) !== stripMeta(specDoc)) {
      console.error('[export-spec] Spec drift detected! Run `npm run spec:export` and commit updated spec/ files.')
      process.exit(1)
    }
    console.log(`[export-spec] Drift check PASSED (${sports.length} sports, ${vectors.length} golden vectors in sync).`)
    return
  }

  fs.writeFileSync(specPath, JSON.stringify(specDoc, null, 2), 'utf-8')
  fs.writeFileSync(vectorsPath, JSON.stringify(vectorsDoc, null, 2), 'utf-8')

  console.log(`[export-spec] Exported ${sports.length} bounded sports, ${Object.keys(CITATIONS).length} citations, and ${vectors.length} conformance vectors:`)
  console.log(`  - ${specPath}`)
  console.log(`  - ${vectorsPath}`)
}

main()
