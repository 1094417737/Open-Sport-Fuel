import {
  heatCarbMultiplier,
  SWEAT_PROFILE_MULTIPLIER,
  WIND_SPEED_MPS,
  type SweatRateProfile,
  type WindLevel,
} from '../constants.js'
import type { BiologicalSex, MenstrualStatus } from '../schema.js'

export interface DiurnalThermalProfile {
  meanTempC: number
  minTempC: number
  maxTempC: number
  /** Time-averaged heat carb multiplier (integrates f(T(t)) directly -> eliminates Jensen cancellation!) */
  integratedHeatCarbMultiplier: number
  heatExposureMinutes: number
  coldExposureMinutes: number
  nightFraction: number
  /** Fraction of session occurring during solar daytime window (07:00-18:30) */
  solarDaytimeFraction: number
  crossesCircadianLow: boolean
}

export interface WetBulbAssessment {
  wetBulbC: number
  riskLevel: 'nominal' | 'elevated' | 'extreme' | 'uncompensable_abort'
}

export interface PartitionalFluidResult {
  sweatRateLPerHour: number
  respiratoryWaterLossLPerHour: number
  immersionDiuresisLPerHour: number
  totalFluidLossLPerHour: number
  evaporativeReqWPerM2: number
  wetBulb: WetBulbAssessment
  coldThermogenesisMultiplier: number
  waterHypothermiaRisk: boolean
  triggeredCitations: string[]
}

/**
 * Stull (2011) empirical wet-bulb temperature equation (accurate +/- 0.3C across RH 5-99%, T -20..50C).
 */
export function computeWetBulbC(tempC: number, humidityPct: number): number {
  const rh = Math.min(100, Math.max(5, humidityPct))
  const t = tempC
  const tw =
    t * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(t + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
    4.686035
  return Math.round(tw * 10) / 10
}

/**
 * PSU HEAT Project (Vecellio et al. 2022) uncompensable wet-bulb + extreme dry-heat + E_req/E_max classifier.
 */
export function assessWetBulbRisk(
  tempC: number,
  humidityPct?: number,
  uncompensableRatio?: number
): WetBulbAssessment {
  const rh = humidityPct ?? 50
  const wetBulbC = computeWetBulbC(tempC, rh)
  if (
    wetBulbC >= 30.5 ||
    tempC >= 42 ||
    (tempC >= 34 && uncompensableRatio !== undefined && uncompensableRatio >= 1.25)
  ) {
    return { wetBulbC, riskLevel: 'uncompensable_abort' }
  }
  if (
    wetBulbC >= 28.0 ||
    tempC >= 37 ||
    (tempC >= 30 && uncompensableRatio !== undefined && uncompensableRatio >= 1.05)
  ) {
    return { wetBulbC, riskLevel: 'extreme' }
  }
  if (wetBulbC >= 24.5 || tempC >= 32) {
    return { wetBulbC, riskLevel: 'elevated' }
  }
  return { wetBulbC, riskLevel: 'nominal' }
}

/**
 * Parton & Logan (1981) asymmetric diurnal temperature model:
 * - Minimum at sunrise (~06:00 = 360 min)
 * - Peak at ~15:00 (900 min) via half-sine rise
 * - Exponential nocturnal cooling from 15:00 to 06:00
 */
export function samplePartonLoganTempC(
  minuteOfDay: number,
  low: number,
  high: number
): number {
  const m = ((minuteOfDay % 1440) + 1440) % 1440
  const SUNRISE = 6 * 60
  const PEAK = 15 * 60
  const amp = high - low
  if (amp <= 0) return low

  if (m >= SUNRISE && m <= PEAK) {
    const frac = (m - SUNRISE) / (PEAK - SUNRISE)
    return low + amp * Math.sin((frac * Math.PI) / 2)
  }
  const elapsedNight = m > PEAK ? m - PEAK : m + (1440 - PEAK)
  const nightSpan = 1440 - (PEAK - SUNRISE) // 900 min
  const decay = (Math.exp((-2.4 * elapsedNight) / nightSpan) - Math.exp(-2.4)) / (1 - Math.exp(-2.4))
  return low + amp * Math.max(0, decay)
}

/**
 * Integrates temperature, heat carb shift, and peak/trough exposure over 15-min slices.
 * Eliminates Jensen's inequality cancellation on 24h ultras (4C night + 36C day).
 */
export function computeDiurnalThermalProfile(
  baseTempC: number,
  tempRangeC?: { low: number; high: number },
  startTimeMinutes?: number,
  durationMinutes = 60
): DiurnalThermalProfile {
  const safeDur = Math.max(5, durationMinutes)
  const hasRange = Boolean(tempRangeC && tempRangeC.high > tempRangeC.low)

  let sumT = 0
  let sumHeatMul = 0
  let minT = Infinity
  let maxT = -Infinity
  let heatMin = 0
  let coldMin = 0
  let nightMin = 0
  let daytimeMin = 0
  let crossesCircadianLow = false
  let count = 0

  const step = 15
  const start = startTimeMinutes ?? 9 * 60
  const end = start + safeDur

  for (let t = start; t < end; t += step) {
    const sliceDur = Math.min(step, end - t)
    const midMod = (((t + sliceDur / 2) % 1440) + 1440) % 1440
    const sampleT = hasRange
      ? samplePartonLoganTempC(midMod, tempRangeC!.low, tempRangeC!.high)
      : baseTempC

    sumT += sampleT * sliceDur
    sumHeatMul += heatCarbMultiplier(sampleT) * sliceDur
    if (sampleT < minT) minT = sampleT
    if (sampleT > maxT) maxT = sampleT
    if (sampleT >= 27) heatMin += sliceDur
    if (sampleT <= 5) coldMin += sliceDur
    if (midMod >= 7 * 60 && midMod < 18.5 * 60) {
      daytimeMin += sliceDur
    }
    if (startTimeMinutes !== undefined) {
      if (midMod >= 22 * 60 || midMod < 6 * 60) nightMin += sliceDur
      if (midMod >= 2 * 60 && midMod < 5 * 60) crossesCircadianLow = true
    }
    count += sliceDur
  }

  const meanTempC = count > 0 ? Math.round((sumT / count) * 10) / 10 : baseTempC
  const integratedHeatCarbMultiplier =
    count > 0 ? Math.round((sumHeatMul / count) * 1000) / 1000 : heatCarbMultiplier(baseTempC)

  return {
    meanTempC,
    minTempC: Number.isFinite(minT) ? Math.round(minT * 10) / 10 : baseTempC,
    maxTempC: Number.isFinite(maxT) ? Math.round(maxT * 10) / 10 : baseTempC,
    integratedHeatCarbMultiplier,
    heatExposureMinutes: Math.round(heatMin),
    coldExposureMinutes: Math.round(coldMin),
    nightFraction: count > 0 ? Math.round((nightMin / count) * 100) / 100 : 0,
    solarDaytimeFraction:
      startTimeMinutes === undefined
        ? 0.7
        : count > 0
          ? Math.round((daytimeMin / count) * 100) / 100
          : 0,
    crossesCircadianLow,
  }
}

export interface PartitionalFluidParams {
  weightKg: number
  heightCm?: number
  sex: BiologicalSex
  ageYears?: number
  menstrualStatus?: MenstrualStatus
  heatAcclimated?: boolean
  sweatRateProfile: SweatRateProfile
  metabolicKcalPerHour: number
  mechanicalEfficiency?: number
  /** Optional thermal profile; when omitted, a flat constant-temperature profile at `meanTempC` is constructed */
  thermalProfile?: DiurnalThermalProfile
  /** Direct fallback ambient temperature (C) if `thermalProfile` is omitted */
  meanTempC?: number
  humidityPct?: number
  wind?: WindLevel
  altitudeM?: number
  isIndoor?: boolean
  waterTempC?: number
  sportSweatFactor: number
  isAquaticImmersion?: boolean
  isScuba?: boolean
  loadSweatMultiplier?: number
}

/**
 * Biophysical Partitional Calorimetry Fluid-Loss Engine (Cramer & Jay 2016; Vecellio 2022;
 * Gagnon & Kenny 2012; Kenney & Munce 2003; Castellani 2006; Pendergast 2009).
 *
 * Key physical laws enforced:
 * 1. Sweat rate scales directly with metabolic heat production H_prod = M - W (fixes 70-100% HRmax flat bug).
 * 2. Wind COOLS skin when T_a < 34C and HEATS when T_a > 34C (fixes inverted WIND_FLUID_MOD).
 * 3. Female sweat attenuation applies ONLY at high evaporative requirement E_req >= 300 W/m^2 (Gagnon & Kenny 2012).
 * 4. Age >= 65y reduces max sweat gland output by 20-30% (Kenney & Munce 2003).
 * 5. Includes cold/altitude respiratory water loss, cold-water hypothermia/shivering, and scuba immersion diuresis.
 */
export function computePartitionalFluidLoss(params: PartitionalFluidParams): PartitionalFluidResult {
  const {
    weightKg,
    heightCm = 172,
    sex,
    ageYears,
    heatAcclimated,
    sweatRateProfile,
    metabolicKcalPerHour,
    mechanicalEfficiency = 0.20,
    thermalProfile: rawThermalProfile,
    meanTempC: fallbackMeanTempC,
    humidityPct = 50,
    wind = 'calm',
    altitudeM = 0,
    isIndoor = false,
    waterTempC,
    sportSweatFactor,
    isAquaticImmersion = false,
    isScuba = false,
    loadSweatMultiplier = 1.0,
  } = params

  const thermalProfile: DiurnalThermalProfile = rawThermalProfile ?? {
    meanTempC: fallbackMeanTempC ?? 20,
    minTempC: fallbackMeanTempC ?? 20,
    maxTempC: fallbackMeanTempC ?? 20,
    integratedHeatCarbMultiplier: heatCarbMultiplier(fallbackMeanTempC ?? 20),
    heatExposureMinutes: 0,
    coldExposureMinutes: 0,
    nightFraction: 0,
    solarDaytimeFraction: 0.7,
    crossesCircadianLow: false,
  }

  const triggeredCitations: string[] = ['CRAMER_JAY_2016_THERMAL']

  // DuBois Body Surface Area (m^2)
  const bsaM2 = Math.max(1.1, Math.min(2.6, 0.007184 * Math.pow(weightKg, 0.425) * Math.pow(heightCm, 0.725)))

  // Metabolic heat production H_prod (W): 1 kcal/h = 1.163 W
  const metabolicW = Math.max(60, metabolicKcalPerHour * 1.163)
  const hProdW = metabolicW * (1 - Math.min(0.26, Math.max(0, mechanicalEfficiency)))

  // Dry convective + radiative heat loss C + R (W) + daytime outdoor solar radiant load R_solar (Cramer & Jay 2016)
  // Plus Nadel (1974) aquatic conductive-convective water cooling & ISO 9920 clothing insulation I_cl
  const tAir = thermalProfile.meanTempC
  const effectiveWaterT = isAquaticImmersion ? (waterTempC ?? tAir) : undefined
  const waterHypothermiaRisk = effectiveWaterT !== undefined && effectiveWaterT < 18

  const tSkin = Math.min(35.8, Math.max(29.0, 31.5 + 0.12 * tAir))
  const airSpeed = isIndoor ? 0.4 : (WIND_SPEED_MPS[wind] ?? 0.5) + 1.2
  const hc = 8.3 * Math.pow(airSpeed, 0.6) // W / (m^2 * C)
  const hr = 4.7 // Long-wave radiative heat transfer coeff

  // ISO 9920 / Parsons (2014) behavioral clothing insulation I_cl (m^2*C/W):
  // Scales with both ambient temperature and metabolic heat density:
  // - Intense racers (>=380 W/m^2) wear light singlets (~0.30 clo) even at 10-14C to maximize convective cooling
  // - Low-intensity walkers/hikers (<=220 W/m^2) wear casual clothes (~0.60 clo at 20C) and fleece/shells (~1.1 clo at 12C)
  const metDensityWPerM2 = metabolicW / bsaM2
  const layeringScale = Math.min(1.0, Math.max(0.0, (380 - metDensityWPerM2) / 160))
  const mildKitIcl = 0.048 + layeringScale * 0.045 // 0.048 (racing singlet) -> 0.093 (casual walking kit)
  const clothingInsulationIcl =
    tAir >= 34
      ? 0.035
      : tAir >= 26
        ? 0.055
        : tAir >= 22
          ? 0.055 + ((26 - tAir) / 4) * Math.max(0, mildKitIcl - 0.055)
          : mildKitIcl + Math.min(0.18, (22 - tAir) * 0.010 * layeringScale)
  const fCl = 1 / (1 + (hc + hr) * clothingInsulationIcl)

  // When tAir < tSkin, dryHeatLoss > 0 (wind COOLS!); when tAir > tSkin, dryHeatLoss < 0 (wind HEATS!)
  const airDryHeatLossW = (hc + hr) * (tSkin - tAir) * bsaM2 * fCl

  // Short-wave solar radiant heat gain during warm outdoor solar daytime exposure (07:00-18:30; 0 indoors/evening/night)
  const daytimeFrac = Math.max(0, Math.min(1, thermalProfile.solarDaytimeFraction))
  const solarRadiantGainW =
    !isIndoor && !isAquaticImmersion && tAir > 18
      ? Math.min(125, (tAir - 18) * 9.0) * bsaM2 * 0.52 * daytimeFrac
      : 0

  // Aquatic immersion (Nadel 1974; Macaluso 2011; Maughan 2009):
  // Water conducts heat ~25x faster than air; heat flux governed by peripheral tissue conductance U_water (~31 W/m^2/C)
  // across (T_core - T_water) over ~90% immersed BSA.
  const waterConductiveLossW =
    isAquaticImmersion && effectiveWaterT !== undefined
      ? 31 * Math.max(0, 38.0 - effectiveWaterT) * bsaM2 * 0.90
      : 0

  // Required evaporative cooling E_req (W) and physical maximum evaporative capacity E_max (W)
  const eReqW = isAquaticImmersion
    ? Math.max(30, hProdW - waterConductiveLossW)
    : Math.max(30, hProdW + solarRadiantGainW - airDryHeatLossW)
  const eReqWPerM2 = Math.round(eReqW / bsaM2)
  const pSatSkin = 4.58 * Math.exp((17.27 * tSkin) / (tSkin + 237.3)) // mmHg
  const pSatAirAtPeak = 4.58 * Math.exp((17.27 * thermalProfile.maxTempC) / (thermalProfile.maxTempC + 237.3))
  const pAirPeak = pSatAirAtPeak * (humidityPct / 100)
  // Lewis relation he = 16.5 * hc (W/m^2/kPa); 1 kPa = 7.5006 mmHg -> ~2.2 * hc per mmHg
  const eMaxW = Math.max(80, 2.2 * hc * Math.max(1, pSatSkin - pAirPeak) * bsaM2 * 0.85)
  const uncompensableRatio = !isAquaticImmersion ? eReqW / eMaxW : undefined

  const wetBulb = assessWetBulbRisk(thermalProfile.maxTempC, humidityPct, uncompensableRatio)
  if (wetBulb.riskLevel === 'uncompensable_abort' || wetBulb.riskLevel === 'extreme') {
    triggeredCitations.push('VECELLIO_2022_WETBULB')
  }

  // Latent heat of vaporization = 2426 J/g = 674 W*h/L -> raw sweat L/h = eReqW / 674
  let sweatRate: number
  if (isAquaticImmersion) {
    // Water immersion sweat is governed by residual heat storage after conductive water cooling
    // times 0.85 wetted-skin hidromeiosis factor (not air RH or dry sportSweatFactor!)
    sweatRate = (eReqW / 674) * 0.85
    sweatRate *= (SWEAT_PROFILE_MULTIPLIER[sweatRateProfile] ?? 1.0) * loadSweatMultiplier
    if (waterHypothermiaRisk) {
      sweatRate = Math.min(sweatRate, 0.20)
    }
  } else {
    // Candas (1979) / Cramer & Jay (2016) dripping sweat inefficiency under high RH, high Twb, or T_air > T_skin
    const rhPenalty = humidityPct > 65 && tAir >= 18 ? ((humidityPct - 65) / 35) * 0.25 : 0
    const wettedness = Math.min(1.2, eReqW / eMaxW)
    const thermalDripPenalty =
      tAir >= 30 || wetBulb.wetBulbC >= 25.5
        ? Math.min(
            1.45,
            Math.max(
              0,
              Math.max(0, wetBulb.wetBulbC - 25.0) * 0.10 +
                Math.max(0, tAir - tSkin) * 0.34 +
                Math.max(0, wettedness - 0.65) * 0.25
            )
          )
        : 0
    const evapInefficiencyMul = 1 + Math.max(rhPenalty, thermalDripPenalty)
    sweatRate = (eReqW / 674) * evapInefficiencyMul

    // Scale by individual phenotype, sport microenvironment, and pack trapping
    sweatRate *= (SWEAT_PROFILE_MULTIPLIER[sweatRateProfile] ?? 1.0) * sportSweatFactor * loadSweatMultiplier

    if (isIndoor) {
      sweatRate *= 1.18
    }
  }

  // Pediatric/adolescent eccrine sweat gland maturity attenuation (<17y; Bar-Or 1989; Rowland 2008)
  if (ageYears !== undefined && ageYears < 17) {
    const youthSweatFactor = Math.max(0.75, 1 - (17 - ageYears) * 0.035)
    sweatRate *= youthSweatFactor
  }

  if (sex === 'female' && eReqWPerM2 >= 300) {
    sweatRate *= 0.90
    triggeredCitations.push('GAGNON_KENNY_2012')
  }

  if (heatAcclimated === true && thermalProfile.maxTempC >= 25) {
    sweatRate *= 1.12
    triggeredCitations.push('PERIARD_2015')
  }

  // Smooth Kenney & Munce (2003) decline starting gently at 60y (eliminates 64->65y cliff!)
  if (ageYears !== undefined && ageYears > 60) {
    const ageSweatFactor = Math.max(0.70, 1 - (ageYears - 60) * 0.012)
    sweatRate *= ageSweatFactor
    triggeredCitations.push('KENNEY_MUNCE_2003')
  }

  sweatRate = Math.min(3.2, Math.max(0.15, Math.round(sweatRate * 100) / 100))

  // Respiratory water vapor loss (Mitchell 1972; Baker 2017; Hoyt & Honig 1996 at altitude)
  // Minute ventilation scales with VO2 (~metabolicW / 348 L O2/min * 25 L VE/L O2) + hypoxic hyperventilation
  const vo2LPerMin = metabolicW / 348
  const altitudeHvrMul = altitudeM > 2000 ? 1 + Math.min(1.4, ((altitudeM - 2000) / 3500) * 1.1) : 1.0
  const veLPerMin = vo2LPerMin * 25 * altitudeHvrMul
  // Saturation vapor pressure of air (mmHg, Magnus formula)
  const pSatAir = 4.58 * Math.exp((17.27 * tAir) / (tAir + 237.3))
  const pAir = pSatAir * (humidityPct / 100)
  const pAlveolar = 47.0
  // ~0.00075 g H2O per L ventilation per mmHg gradient (converted to L/h)
  const respWaterLPerHour = Math.max(
    0.02,
    Math.min(0.35, Math.round((veLPerMin * Math.max(10, pAlveolar - pAir) * 0.00075 * 60) / 1000 * 100) / 100)
  )

  // Scuba / aquatic immersion diuresis (Pendergast & Lundgren 2009: 200-350 ml/h in immersion)
  const immersionDiuresisLPerHour = isScuba ? 0.25 : 0
  if (isScuba) triggeredCitations.push('PENDERGAST_2009_DIVING')

  // Cold thermogenesis assessment
  let coldThermogenesisMultiplier = 1.0
  if (waterHypothermiaRisk) {
    // Cold water conducts heat 25x faster than air (Pendergast 2009; Tipton 1999)
    coldThermogenesisMultiplier = Math.min(1.45, Math.round((1 + (18 - effectiveWaterT!) * 0.035) * 100) / 100)
    triggeredCitations.push('PENDERGAST_2009_DIVING', 'CASTELLANI_2006_COLD')
  } else if (thermalProfile.minTempC < 5) {
    // Cold air + heavy winter kit/thermoregulatory cost (+5% to +20%, Castellani 2006)
    coldThermogenesisMultiplier = Math.min(1.20, Math.round((1 + (5 - thermalProfile.minTempC) * 0.008) * 100) / 100)
    triggeredCitations.push('CASTELLANI_2006_COLD')
  }

  const totalFluidLossLPerHour = Math.round((sweatRate + respWaterLPerHour + immersionDiuresisLPerHour) * 100) / 100

  return {
    sweatRateLPerHour: sweatRate,
    respiratoryWaterLossLPerHour: respWaterLPerHour,
    immersionDiuresisLPerHour,
    totalFluidLossLPerHour,
    evaporativeReqWPerM2: eReqWPerM2,
    wetBulb,
    coldThermogenesisMultiplier,
    waterHypothermiaRisk,
    triggeredCitations,
  }
}
