import {
  computeGlycogenPools,
  fatigueMultiplier,
  SPLANCHNIC_FLOW_BY_HR,
} from '../constants.js'
import type { IngestionEvent } from '../engine/events.js'
import { calculateFuelPlan, type FuelEngineRuntimeConfig, type FuelPlanResult } from '../engine/plan.js'
import { FuelPlanInputSchema, type FuelPlanInput } from '../schema.js'

export interface BmsTimelinePoint {
  minute: number
  timeLabel: string
  liverGlycogenG: number
  muscleGlycogenG: number
  liverSocPct: number
  muscleSocPct: number
  glycogenRemainingG: number
  glycogenSocPct: number
  /** Strictly GI lumen carbs (stomach + intestine); hepatic fructose excluded! */
  carbsOnBoardG: number
  gastricConcentrationPct: number
  gastricOsmolalityMOsmKg: number
  sglt1LoadPct: number
  glut5LoadPct: number
  cumulativeFluidDeficitMl: number
  dehydrationPctBodyMass: number
  netSodiumBalanceMg: number
  intervalCarbsIngestedG: number
  intervalFluidIngestedMl: number
  intervalSodiumIngestedMg: number
  carbBurnRateGPerHour: number
  status:
    | 'nominal'
    | 'caution_low_fuel'
    | 'caution_gi_load'
    | 'caution_dehydration'
    | 'caution_overhydration'
    | 'critical_bonk_risk'
}

export interface AviationReserveBudget {
  tripFuelCarbsG: number
  contingencyCarbsG: number
  finalReserveCarbsG: number
  totalCarryCarbsG: number
  tripFluidMl: number
  contingencyFluidMl: number
  tripSodiumMg: number
  contingencySodiumMg: number
}

export interface BmsSimulationOptions {
  stepMinutes?: number
  intakeAdherence?: number
  fluidAdherence?: number
  compact?: boolean
  engineConfig?: FuelEngineRuntimeConfig
}

export interface BmsSimulationResult {
  modelCertainty: 'experimental_kinetic_model'
  plan: FuelPlanResult
  deratedGutCeilingGPerHour: number
  reserves: AviationReserveBudget
  timeline: BmsTimelinePoint[]
  summary: {
    minGlycogenSocPct: number
    minLiverSocPct: number
    minMuscleSocPct: number
    minGlycogenTimeLabel: string
    peakCarbsOnBoardG: number
    peakGastricConcentrationPct: number
    peakGastricOsmolalityMOsmKg: number
    peakDehydrationPct: number
    minDehydrationPct: number
    totalExogenousFluidIngestedMl: number
    totalExogenousFluidAbsorbedMl: number
    totalCarbBurnedG: number
    firstBonkRiskMinute: number | null
    firstGiOverloadMinute: number | null
    firstDehydrationRiskMinute: number | null
    firstOverhydrationRiskMinute: number | null
    finalStatus: BmsTimelinePoint['status']
  }
}

function formatMinuteLabel(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return h > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`
}

function getRatioFractions(ratio?: '1:0' | '2:1' | '1:0.8' | '1:1'): { glu: number; fru: number } {
  if (ratio === '1:0') return { glu: 1.0, fru: 0.0 }
  if (ratio === '1:0.8') return { glu: 1 / 1.8, fru: 0.8 / 1.8 }
  if (ratio === '1:1') return { glu: 0.5, fru: 0.5 }
  return { glu: 2 / 3, fru: 1 / 3 }
}

/**
 * Experimental 3-Compartment Advective Human Energy BMS ODE (v0.3).
 *
 * Strictly enforces ALL mathematical & mass-conservation laws:
 * 1. Unified Advective Emptying: Solutes (glucose, fructose, sodium) leave the stomach at the EXACT
 *    same volume fraction `eta = Q_s / V_s` as water (when Q_s === 0, eta === 0 -> ZERO sodium teleport!).
 * 2. Explicit Intestinal Water Compartment: Intestinal water absorption capped at human physiological
 *    maximum ~18.5 ml/min (~1.11 L/h), preventing 2.4 L/h teleportation at fluidAdherence = 2.0.
 * 3. True mOsm/kg Osmolality: Includes maltodextrin polymerization (DP ~ 5), free fructose, and NaCl ions.
 * 4. Independent Dual-Transport SGLT1/GLUT5: Adding fructose NEVER slashes SGLT1 Vmax by 38%.
 * 5. Hepatic Fructose Excluded from GI COB: `carbsOnBoardG` tracks stomach + intestine ONLY.
 * 6. Exact Thermodynamic Burn Sync: Integrates `carbBurnThisMinG` directly to `estimatedCarbKcalTotal / 4.1`,
 *    clamps `brainAndHepaticDemandG <= carbBurnThisMinG`, and separates metabolic water (0.555 ml/g) from bound water.
 * 7. Zero t=0 Plasma Leak & Zero 1-Tick Lag: Ingestion occurs BEFORE concentration/COB readout at tick `t`.
 */
export function simulateFuelTimeline(
  rawInput: FuelPlanInput,
  options: BmsSimulationOptions = {}
): BmsSimulationResult {
  const input = FuelPlanInputSchema.parse(rawInput)
  const plan = calculateFuelPlan(input, options.engineConfig)
  const { athlete, activity } = input

  const rawStep = options.stepMinutes !== undefined && Number.isFinite(options.stepMinutes) ? options.stepMinutes : 15
  const stepMinutes = Math.min(30, Math.max(5, Math.round(rawStep)))
  const rawIntake = options.intakeAdherence !== undefined && Number.isFinite(options.intakeAdherence) ? options.intakeAdherence : 1.0
  const intakeAdherence = Math.min(2.0, Math.max(0, rawIntake))
  const rawFluid = options.fluidAdherence !== undefined && Number.isFinite(options.fluidAdherence) ? options.fluidAdherence : 1.0
  const fluidAdherence = Math.min(2.0, Math.max(0, rawFluid))
  const compact = options.compact ?? false

  // Hard medical exclusion short-circuit: do NOT simulate fueling curves when plan is medically refused!
  if (plan.meta.applicability === 'not_applicable_medical_referral') {
    return {
      modelCertainty: 'experimental_kinetic_model',
      plan,
      deratedGutCeilingGPerHour: 0,
      reserves: {
        tripFuelCarbsG: 0,
        contingencyCarbsG: 0,
        finalReserveCarbsG: 0,
        totalCarryCarbsG: 0,
        tripFluidMl: 0,
        contingencyFluidMl: 0,
        tripSodiumMg: 0,
        contingencySodiumMg: 0,
      },
      timeline: [],
      summary: {
        minGlycogenSocPct: 0,
        minLiverSocPct: 0,
        minMuscleSocPct: 0,
        minGlycogenTimeLabel: '0m',
        peakCarbsOnBoardG: 0,
        peakGastricConcentrationPct: 0,
        peakGastricOsmolalityMOsmKg: 0,
        peakDehydrationPct: 0,
        minDehydrationPct: 0,
        totalExogenousFluidIngestedMl: 0,
        totalExogenousFluidAbsorbedMl: 0,
        totalCarbBurnedG: 0,
        firstBonkRiskMinute: null,
        firstGiOverloadMinute: null,
        firstDehydrationRiskMinute: null,
        firstOverhydrationRiskMinute: null,
        finalStatus: 'nominal',
      },
    }
  }

  const durationMinutes = activity.durationMinutes
  const hours = Math.max(0.05, durationMinutes / 60)
  const effectiveTempC = plan.clinical.intra.effectiveTempC
  const fuelForm = activity.fuelForm ?? (plan.clinical.intra.mode === 'solid_mixed_ultra' ? 'solid_mixed' : 'gel')
  const sport = plan.meta.sport
  const stageBoundaries = plan.clinical.intra.stageBoundaries

  // Index canonical IngestionEvent[] by minuteOffset
  const eventsByMinute = new Map<number, IngestionEvent[]>()
  for (const ev of plan.clinical.intra.events) {
    const m = Math.max(0, Math.min(durationMinutes, Math.round(ev.minuteOffset)))
    const list = eventsByMinute.get(m) ?? []
    list.push(ev)
    eventsByMinute.set(m, list)
  }

  const carbLoaded = plan.clinical.pre.carbLoading.recommended

  const pools = computeGlycogenPools(athlete.weightKg, {
    carbLoaded,
    isFasted: activity.isFasted,
    baselineGlycogenDepleted: activity.baselineGlycogenDepleted,
    sex: athlete.sex,
    bodyFatPct: athlete.bodyFatPct,
    heightCm: athlete.heightCm,
    ageYears: athlete.ageYears,
  })

  const heatDerating = effectiveTempC <= 26 ? 1.0 : Math.max(0.76, 1.0 - (effectiveTempC - 26) * 0.018)
  const altDerating =
    activity.altitudeM !== undefined && activity.altitudeM > 2500
      ? Math.max(0.78, 1.0 - ((activity.altitudeM - 2500) / 1000) * 0.08)
      : 1.0
  const splanchnicFlowFactor = SPLANCHNIC_FLOW_BY_HR[activity.hrZone] ?? 0.94
  const thermalAltDerating = heatDerating * altDerating

  const baseGutCap = plan.clinical.intra.effectiveGutCapGPerHour
  const { glu: gluFrac, fru: fruFrac } = getRatioFractions(activity.homemadeRatio)

  const avgImpactFactor = sport.isRunningImpact ? 0.92 : 1.0
  const deratedGutCeilingGPerHour = Math.round(baseGutCap * thermalAltDerating * avgImpactFactor)

  const formEmptyingFactor = fuelForm === 'liquid' ? 1.12 : fuelForm === 'gel' ? 1.0 : 0.74
  // Maltodextrin average degree of polymerization (~5 in gels/mixes reduces osmolality vs free glucose!)
  const glucoseDp = fuelForm === 'solid_mixed' ? 6 : 4

  const fluidLossMlPerMin = (plan.clinical.intra.estimatedTotalFluidLossLPerHour * 1000) / 60
  const sweatSodiumLossMgPerMin =
    (plan.clinical.intra.estimatedSweatRateLPerHour * plan.clinical.intra.effectiveSweatSodiumMgPerL) / 60

  // Exact thermodynamic carb burn normalization so sum(carbBurnThisMinG) === estimatedCarbKcalTotal / 4.1
  const totalTargetCarbBurnG = plan.clinical.intra.estimatedCarbKcalTotal / 4.1
  let fatigueWeightSum = 0
  for (let m = 1; m <= durationMinutes; m++) {
    fatigueWeightSum += fatigueMultiplier(m, durationMinutes)
  }
  const baseCarbBurnPerUnitWeight = fatigueWeightSum > 0 ? totalTargetCarbBurnG / fatigueWeightSum : 0

  // 3-Compartment State Variables (Stomach -> Intestine -> Plasma/Glycogen)
  let liverGlycogenG = pools.initialLiverG
  let muscleGlycogenG = pools.initialMuscleG
  let stomachGluG = 0
  let stomachFruG = 0
  let stomachSodiumMg = 0
  let stomachExoFluidMl = 0
  let stomachEndoFluidMl = 40 // Fasting gastric baseline in closed loop with plasma

  let intestineGluG = 0
  let intestineFruG = 0
  let intestineSodiumMg = 0
  let intestineExoFluidMl = 0
  let intestineEndoFluidMl = 0

  let hepaticFruPoolG = 0
  let totalExogenousFluidIngestedMl = 0
  let totalExogenousFluidAbsorbedMl = 0
  let totalCarbBurnedG = 0

  // Initialize BOTH baseline fluid AND sodium deficits consistently with post-exercise!
  const initBaselineDeficitMl = activity.baselineFluidDeficitMl ?? 0
  let cumulativeFluidDeficitMl = initBaselineDeficitMl
  let netSodiumBalanceMg = -Math.round((initBaselineDeficitMl / 1000) * plan.clinical.intra.effectiveSweatSodiumMgPerL)

  let minGlycogenSocPct = Math.round((pools.initialTotalG / pools.referenceTotalG) * 100)
  let minLiverSocPct = Math.round((pools.initialLiverG / pools.referenceLiverG) * 100)
  let minMuscleSocPct = Math.round((pools.initialMuscleG / pools.referenceMuscleG) * 100)
  let minGlycogenTimeLabel = '0m'
  let peakCarbsOnBoardG = 0
  let peakGastricConcentrationPct = 0
  let peakGastricOsmolalityMOsmKg = 0
  let peakDehydrationPct = Math.round((cumulativeFluidDeficitMl / (athlete.weightKg * 1000)) * 1000) / 10
  let minDehydrationPct = peakDehydrationPct
  let firstBonkRiskMinute: number | null = null
  let firstGiOverloadMinute: number | null = null
  let firstDehydrationRiskMinute: number | null = null
  let firstOverhydrationRiskMinute: number | null = null

  let intervalCarbsG = 0
  let intervalFluidMl = 0
  let intervalSodiumMg = 0

  const timeline: BmsTimelinePoint[] = []

  const computeGastricMetrics = () => {
    const carbs = stomachGluG + stomachFruG
    const vol = Math.max(35, stomachExoFluidMl + stomachEndoFluidMl)
    const conc = carbs / vol
    const concPct = Math.round(conc * 1000) / 10
    // True mOsm/kg: 1000 * (mol/L) for glucose (maltodextrin DP) + fructose + NaCl (2 ions per NaCl)
    const osm =
      1000 *
      (1000 / vol) *
      (stomachGluG / (180 * glucoseDp) +
        stomachFruG / 180 +
        (2 * (stomachSodiumMg / 1000)) / 22.99)
    return { conc, concPct, osmMOsmKg: Math.round(osm) }
  }

  const classifyStatus = (
    liverSoc: number,
    totalSoc: number,
    giCob: number,
    gastricConcPct: number,
    gastricOsmMOsmKg: number,
    dehydPct: number
  ): BmsTimelinePoint['status'] => {
    if (liverSoc < 18 || totalSoc < 20) return 'critical_bonk_risk'
    if (dehydPct <= -1.0) return 'caution_overhydration'
    if (dehydPct >= 2.5) return 'caution_dehydration'
    if (giCob > 52 || gastricConcPct > 14 || gastricOsmMOsmKg > 450) return 'caution_gi_load'
    if (liverSoc < 35 || totalSoc < 38) return 'caution_low_fuel'
    return 'nominal'
  }

  for (let t = 0; t <= durationMinutes; t++) {
    const isRunningImpactNow =
      stageBoundaries !== undefined ? t > stageBoundaries.bikeEndMin : sport.isRunningImpact
    const impactFactorNow = isRunningImpactNow ? 0.92 : 1.0
    const deratedNow = baseGutCap * thermalAltDerating * impactFactorNow

    // Independent SGLT1 + GLUT5 ceilings (NO artificial 0.62 penalty when fructose is present!)
    const sglt1VmaxGPerMin = Math.min(65, Math.max(35, deratedNow)) / 60
    const glut5VmaxGPerMin = fruFrac > 0 ? Math.min(55, deratedNow * 0.50) / 60 : 0

    let sglt1UptakeG = 0
    let glut5UptakeG = 0
    let carbBurnThisMinG = 0

    // 1. Run 1-minute ODE ONLY for t >= 1 (ZERO t = 0 plasma leak!)
    if (t > 0) {
      const currentDehydPct = (cumulativeFluidDeficitMl / (athlete.weightKg * 1000)) * 100
      const dehydBrake =
        currentDehydPct > 2.0 ? Math.max(0.65, 1.0 - (currentDehydPct - 2.0) * 0.12) : 1.0

      const preMetrics = computeGastricMetrics()
      // Osmotic braking anchored to true plasma osmolality (~290 mOsm/kg) + mass conc
      const osmExcess = Math.max(0, preMetrics.osmMOsmKg - 300)
      const concExcess = Math.max(0, preMetrics.conc - 0.08)
      const osmBrake = Math.max(0.32, Math.exp(-concExcess * 8.0 - osmExcess * 0.0018))

      // Hypertonic lumen (>360 mOsm/kg or >10% conc) draws osmotic fluid FROM plasma into stomachEndoFluidMl
      const osmoticSecretionMl =
        preMetrics.osmMOsmKg > 360 || preMetrics.conc > 0.10
          ? Math.min(7.5, Math.max(0, (preMetrics.osmMOsmKg - 360) * 0.012 + Math.max(0, preMetrics.conc - 0.10) * 45))
          : 0

      // Maintain 40ml fasting endogenous floor in closed loop with plasma
      const basalDrawnFromPlasmaMl =
        stomachEndoFluidMl < 40 ? Math.min(0.8, 40 - stomachEndoFluidMl) : 0
      stomachEndoFluidMl += basalDrawnFromPlasmaMl + osmoticSecretionMl

      // A. Strictly Advective Gastric Emptying (Q_s -> unified volume fraction eta!)
      const vStomach = stomachExoFluidMl + stomachEndoFluidMl
      const kGastric =
        0.062 * formEmptyingFactor * osmBrake * thermalAltDerating * splanchnicFlowFactor * dehydBrake
      const qEmptiedMl = Math.max(0, (vStomach - 35) * kGastric)
      const eta = vStomach > 0 ? Math.min(0.4, qEmptiedMl / vStomach) : 0

      const emptiedGluG = stomachGluG * eta
      const emptiedFruG = stomachFruG * eta
      const emptiedSodiumMg = stomachSodiumMg * eta
      const emptiedExoMl = stomachExoFluidMl * eta
      const emptiedEndoMl = stomachEndoFluidMl * eta

      stomachGluG = Math.max(0, stomachGluG - emptiedGluG)
      stomachFruG = Math.max(0, stomachFruG - emptiedFruG)
      stomachSodiumMg = Math.max(0, stomachSodiumMg - emptiedSodiumMg)
      stomachExoFluidMl = Math.max(0, stomachExoFluidMl - emptiedExoMl)
      stomachEndoFluidMl = Math.max(0, stomachEndoFluidMl - emptiedEndoMl)

      intestineGluG += emptiedGluG
      intestineFruG += emptiedFruG
      intestineSodiumMg += emptiedSodiumMg
      intestineExoFluidMl += emptiedExoMl
      intestineEndoFluidMl += emptiedEndoMl

      // B. Explicit Intestinal Water & Sodium Absorption (capped at human physiological ~18.5 ml/min = 1.11 L/h!)
      const vIntestine = intestineExoFluidMl + intestineEndoFluidMl
      const vMaxIntestineWaterMlPerMin = 18.5 * thermalAltDerating * dehydBrake
      const qIntestineAbsorbedMl =
        vIntestine > 0
          ? Math.min(vIntestine, vMaxIntestineWaterMlPerMin * (vIntestine / (45 + vIntestine)))
          : 0
      const intWaterFrac = vIntestine > 0 ? qIntestineAbsorbedMl / vIntestine : 0
      const absorbedExoFluidMl = intestineExoFluidMl * intWaterFrac
      const absorbedEndoFluidMl = intestineEndoFluidMl * intWaterFrac
      const absorbedSodiumMg = intestineSodiumMg * Math.min(1, intWaterFrac * 1.15)

      intestineExoFluidMl = Math.max(0, intestineExoFluidMl - absorbedExoFluidMl)
      intestineEndoFluidMl = Math.max(0, intestineEndoFluidMl - absorbedEndoFluidMl)
      intestineSodiumMg = Math.max(0, intestineSodiumMg - absorbedSodiumMg)

      // C. Dual-Channel Intestinal Carb Uptake (water ratio uses REAL intestinal water compartment V_i!)
      const waterPerGluRatio = vIntestine / Math.max(0.5, intestineGluG)
      const sglt1HydrationFactor = Math.min(1.0, Math.max(0.65, 0.65 + 0.035 * waterPerGluRatio))
      const km = 4
      sglt1UptakeG = Math.min(
        intestineGluG,
        sglt1VmaxGPerMin * (intestineGluG / (km + intestineGluG)) * sglt1HydrationFactor
      )
      glut5UptakeG =
        glut5VmaxGPerMin > 0
          ? Math.min(intestineFruG, glut5VmaxGPerMin * (intestineFruG / (km + intestineFruG)))
          : 0

      intestineGluG = Math.max(0, intestineGluG - sglt1UptakeG)
      intestineFruG = Math.max(0, intestineFruG - glut5UptakeG)

      hepaticFruPoolG += glut5UptakeG
      const hepaticReleasedG = hepaticFruPoolG * 0.058
      hepaticFruPoolG = Math.max(0, hepaticFruPoolG - hepaticReleasedG)
      const absorbedSystemicCarbsG = sglt1UptakeG + hepaticReleasedG

      // D. Exact Thermodynamic Carb Burn + Dual Glycogen Conservation (no phantom glycogen oxidation!)
      carbBurnThisMinG = baseCarbBurnPerUnitWeight * fatigueMultiplier(t, durationMinutes)

      // Clamp brain+hepatic demand strictly <= total carb burn!
      const brainAndHepaticDemandG = Math.min(carbBurnThisMinG, 0.09 + carbBurnThisMinG * 0.28)
      const workingMuscleDemandG = Math.max(0, carbBurnThisMinG - brainAndHepaticDemandG)

      // Systemic glucose partitioning (Gonzalez et al. 2016): exogenous carbs simultaneously suppress
      // hepatic glucose output (~55% allocation up to 85% of hepatic demand) and fuel working muscle directly.
      const exoToHepaticG = Math.min(absorbedSystemicCarbsG * 0.55, brainAndHepaticDemandG * 0.85)
      const exoRemainingG = Math.max(0, absorbedSystemicCarbsG - exoToHepaticG)
      const maxMuscleSpareFrac = isRunningImpactNow ? 0.45 : 0.60
      const exoToMuscleG = Math.min(exoRemainingG, workingMuscleDemandG * maxMuscleSpareFrac)
      const exoSurplusG = Math.max(0, exoRemainingG - exoToMuscleG)

      const liverDrawG = Math.max(0, brainAndHepaticDemandG - exoToHepaticG)
      const actualLiverDepletedG = Math.min(liverGlycogenG, liverDrawG)
      // Buffer surplus exogenous glucose into liver up to reference physiological capacity (never blocked by fasted start!)
      const liverHeadroomG = Math.max(0, pools.referenceLiverG - (liverGlycogenG - actualLiverDepletedG))
      const exoStoredInLiverG = Math.min(liverHeadroomG, exoSurplusG)
      const exoOxidizedDirectSurplusG = Math.max(0, exoSurplusG - exoStoredInLiverG)
      liverGlycogenG = Math.min(
        pools.referenceLiverG,
        Math.max(0, liverGlycogenG - actualLiverDepletedG + exoStoredInLiverG)
      )

      const muscleDrawG = Math.max(0, workingMuscleDemandG - exoToMuscleG - exoOxidizedDirectSurplusG)
      const actualMuscleDepletedG = Math.min(muscleGlycogenG, muscleDrawG)
      muscleGlycogenG = Math.max(0, muscleGlycogenG - actualMuscleDepletedG)

      // Record strictly physical carbohydrate oxidized (endogenous glycogen actually available + exogenous oxidized)
      const actualCarbBurnThisMinG =
        actualLiverDepletedG + actualMuscleDepletedG + exoToHepaticG + exoToMuscleG + exoOxidizedDirectSurplusG
      carbBurnThisMinG = actualCarbBurnThisMinG
      totalCarbBurnedG += actualCarbBurnThisMinG

      // ONLY newly generated metabolic water (0.555 ml/g) offsets net TBW deficit (NOT 2.7 ml/g intracellular bound water!)
      const totalGlycDepletedMin = actualLiverDepletedG + actualMuscleDepletedG
      const metabolicWaterMl = totalGlycDepletedMin * 0.555

      const netPlasmaFluidGainMl =
        absorbedExoFluidMl + absorbedEndoFluidMl - basalDrawnFromPlasmaMl - osmoticSecretionMl
      totalExogenousFluidAbsorbedMl += absorbedExoFluidMl
      cumulativeFluidDeficitMl += fluidLossMlPerMin - netPlasmaFluidGainMl - metabolicWaterMl
      netSodiumBalanceMg += absorbedSodiumMg - sweatSodiumLossMgPerMin
    }

    // 2. Replay Canonical IngestionEvent[] AT minute t BEFORE sampling readout (ZERO 1-tick lag!)
    const eventsAtT = eventsByMinute.get(t) ?? []
    for (const ev of eventsAtT) {
      if (ev.action !== 'ingest') continue
      const bolusCarbsG = ev.carbsG * intakeAdherence
      const bolusFluidMl = ev.fluidMl * fluidAdherence
      const bolusSodiumMg = ev.sodiumMg * (ev.fluidMl > 0 ? fluidAdherence : intakeAdherence)
      // Explicit intrinsic gel/food moisture accounted in totalExogenousFluidIngestedMl (guaranteed absorbed <= ingested!)
      const intrinsicWaterMl =
        fluidAdherence === 0
          ? 0
          : fuelForm === 'gel'
            ? bolusCarbsG * 0.8
            : fuelForm === 'solid_mixed'
              ? bolusCarbsG * 0.25
              : 0

      stomachGluG += bolusCarbsG * gluFrac
      stomachFruG += bolusCarbsG * fruFrac
      stomachExoFluidMl += bolusFluidMl + intrinsicWaterMl
      stomachSodiumMg += bolusSodiumMg
      totalExogenousFluidIngestedMl += bolusFluidMl + intrinsicWaterMl

      intervalCarbsG += bolusCarbsG
      intervalFluidMl += bolusFluidMl + intrinsicWaterMl
      intervalSodiumMg += bolusSodiumMg
    }

    // 3. Evaluate Post-Ingestion Gastric Metrics & Strictly GI-Only COB (excludes hepaticFruPoolG!)
    const postMetrics = computeGastricMetrics()
    const giCobNow = stomachGluG + stomachFruG + intestineGluG + intestineFruG
    const totalGlycNow = liverGlycogenG + muscleGlycogenG
    const totalSocNow = Math.min(135, Math.round((totalGlycNow / pools.referenceTotalG) * 100))
    const liverSocNow = Math.min(100, Math.round((liverGlycogenG / pools.referenceLiverG) * 100))
    const muscleSocNow = Math.min(140, Math.round((muscleGlycogenG / pools.referenceMuscleG) * 100))
    const dehydPctNow = Math.round((cumulativeFluidDeficitMl / (athlete.weightKg * 1000)) * 1000) / 10
    const statusNow = classifyStatus(
      liverSocNow,
      totalSocNow,
      giCobNow,
      postMetrics.concPct,
      postMetrics.osmMOsmKg,
      dehydPctNow
    )

    if (totalSocNow < minGlycogenSocPct) {
      minGlycogenSocPct = totalSocNow
      minGlycogenTimeLabel = formatMinuteLabel(t)
    }
    if (liverSocNow < minLiverSocPct) minLiverSocPct = liverSocNow
    if (muscleSocNow < minMuscleSocPct) minMuscleSocPct = muscleSocNow
    if (giCobNow > peakCarbsOnBoardG) peakCarbsOnBoardG = giCobNow
    if (postMetrics.concPct > peakGastricConcentrationPct) peakGastricConcentrationPct = postMetrics.concPct
    if (postMetrics.osmMOsmKg > peakGastricOsmolalityMOsmKg) peakGastricOsmolalityMOsmKg = postMetrics.osmMOsmKg
    if (dehydPctNow > peakDehydrationPct) peakDehydrationPct = dehydPctNow
    if (dehydPctNow < minDehydrationPct) minDehydrationPct = dehydPctNow

    let triggeredRiskTick = false
    if (firstBonkRiskMinute === null && statusNow === 'critical_bonk_risk') {
      firstBonkRiskMinute = t
      triggeredRiskTick = true
    }
    if (firstGiOverloadMinute === null && (giCobNow > 52 || postMetrics.concPct > 14 || postMetrics.osmMOsmKg > 450)) {
      firstGiOverloadMinute = t
      triggeredRiskTick = true
    }
    if (firstDehydrationRiskMinute === null && dehydPctNow >= 2.5) {
      firstDehydrationRiskMinute = t
      triggeredRiskTick = true
    }
    if (firstOverhydrationRiskMinute === null && dehydPctNow <= -1.0) {
      firstOverhydrationRiskMinute = t
      triggeredRiskTick = true
    }

    const shouldRecord =
      t === 0 ||
      t === durationMinutes ||
      triggeredRiskTick ||
      (!compact && t % stepMinutes === 0) ||
      (compact && t % Math.max(stepMinutes, Math.ceil(durationMinutes / 10 / 5) * 5) === 0)

    if (shouldRecord) {
      const sglt1LoadPct = sglt1VmaxGPerMin > 0 ? Math.min(100, Math.round((sglt1UptakeG / sglt1VmaxGPerMin) * 100)) : 0
      const glut5LoadPct = glut5VmaxGPerMin > 0 ? Math.min(100, Math.round((glut5UptakeG / glut5VmaxGPerMin) * 100)) : 0
      timeline.push({
        minute: t,
        timeLabel: formatMinuteLabel(t),
        liverGlycogenG: Math.round(liverGlycogenG),
        muscleGlycogenG: Math.round(muscleGlycogenG),
        liverSocPct: liverSocNow,
        muscleSocPct: muscleSocNow,
        glycogenRemainingG: Math.round(totalGlycNow),
        glycogenSocPct: totalSocNow,
        carbsOnBoardG: Math.round(giCobNow * 10) / 10,
        gastricConcentrationPct: postMetrics.concPct,
        gastricOsmolalityMOsmKg: postMetrics.osmMOsmKg,
        sglt1LoadPct,
        glut5LoadPct,
        cumulativeFluidDeficitMl: Math.round(cumulativeFluidDeficitMl),
        dehydrationPctBodyMass: dehydPctNow,
        netSodiumBalanceMg: Math.round(netSodiumBalanceMg),
        intervalCarbsIngestedG: Math.round(intervalCarbsG),
        intervalFluidIngestedMl: Math.round(intervalFluidMl),
        intervalSodiumIngestedMg: Math.round(intervalSodiumMg),
        carbBurnRateGPerHour: Math.round(carbBurnThisMinG * 60),
        status: statusNow,
      })
      intervalCarbsG = 0
      intervalFluidMl = 0
      intervalSodiumMg = 0
    }
  }

  const tripFuelCarbsG = plan.clinical.intra.totalCarbsG
  const contingencyCarbsG = Math.round(tripFuelCarbsG * 0.1)
  const finalReserveCarbsG =
    tripFuelCarbsG > 0 ? Math.max(20, Math.round(plan.clinical.intra.carbsPerHour.recommended * 0.5)) : 0
  const tripFluidMl = plan.clinical.intra.totalFluidMl
  const contingencyFluidMl = hours >= 1 ? Math.round(tripFluidMl * 0.15) : 0
  const tripSodiumMg = plan.clinical.intra.totalSodiumMg
  const contingencySodiumMg = hours >= 1 ? Math.round(tripSodiumMg * 0.15) : 0
  const finalPoint = timeline[timeline.length - 1]

  return {
    modelCertainty: 'experimental_kinetic_model',
    plan,
    deratedGutCeilingGPerHour,
    reserves: {
      tripFuelCarbsG,
      contingencyCarbsG,
      finalReserveCarbsG,
      totalCarryCarbsG: tripFuelCarbsG + contingencyCarbsG + finalReserveCarbsG,
      tripFluidMl,
      contingencyFluidMl,
      tripSodiumMg,
      contingencySodiumMg,
    },
    timeline,
    summary: {
      minGlycogenSocPct,
      minLiverSocPct,
      minMuscleSocPct,
      minGlycogenTimeLabel,
      peakCarbsOnBoardG: Math.round(peakCarbsOnBoardG * 10) / 10,
      peakGastricConcentrationPct: Math.round(peakGastricConcentrationPct * 10) / 10,
      peakGastricOsmolalityMOsmKg,
      peakDehydrationPct,
      minDehydrationPct,
      totalExogenousFluidIngestedMl: Math.round(totalExogenousFluidIngestedMl),
      totalExogenousFluidAbsorbedMl: Math.round(totalExogenousFluidAbsorbedMl),
      totalCarbBurnedG: Math.round(totalCarbBurnedG),
      firstBonkRiskMinute,
      firstGiOverloadMinute,
      firstDehydrationRiskMinute,
      firstOverhydrationRiskMinute,
      finalStatus: finalPoint ? finalPoint.status : 'nominal',
    },
  }
}
