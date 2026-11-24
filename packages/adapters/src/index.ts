import type {
  ActivityInput,
  AthleteOverride,
  AthleteProfile,
  DietaryRestriction,
  HRZone,
  MedicalCondition,
  ReadinessState,
} from '@open-sport-fuel/core'

export type TempSensorSource = 'wrist_watch' | 'head_unit' | 'external_tempe' | 'weather_api'
export type TempReliability = 'ambient_verified' | 'wrist_sensor_biased' | 'fallback_default'

export interface AdapterContext {
  maxHrBpm?: number
  ageYears?: number
  /**
   * Verified local ambient temperature from a weather API or external sensor.
   * Strictly overrides wrist-worn watch internal sensors (which suffer +5 to +15C body-heat bias).
   */
  ambientTempC?: number
  /** Provenance of the device temperature field in the raw payload */
  tempSensorSource?: TempSensorSource
  fallbackTempC?: number
  /**
   * Choose whether elapsed time (including aid stations/transitions) or moving time drives duration.
   * Defaults to `'moving'` for backwards compatibility; use `'elapsed'` for ultra/triathlon exposure planning.
   */
  durationMode?: 'moving' | 'elapsed'
  hoursBeforeStart?: number
  hoursUntilNextSession?: number
  /**
   * Local UTC offset in minutes (e.g. +480 for Asia/Shanghai UTC+8, -420 for PDT UTC-7).
   * Required to safely convert UTC timestamps (`...Z`, `startTimeGMT`, Unix epochs) into local wall-clock time.
   */
  utcOffsetMinutes?: number
}

export type TimezoneResolutionStatus =
  | 'explicit_local'
  | 'converted_utc'
  | 'unresolved_utc'
  | 'none'

export interface ParsedTimeResult {
  localMinutes?: number
  utcIso?: string
  resolution: TimezoneResolutionStatus
}

export interface CanonicalWearableIR {
  source: WearableSource
  timezoneResolution: TimezoneResolutionStatus
  localStartMinutes?: number
  utcStartIso?: string
  utcOffsetMinutes?: number
  tempReliability: TempReliability
  deviceTempC?: number
  movingDurationMinutes?: number
  elapsedDurationMinutes?: number
  telemetryWarnings: string[]
  activity: ActivityInput
  athlete?: AthleteOverride
}

function toFiniteNumber(val: unknown): number | undefined {
  if (val === null || val === undefined || typeof val === 'boolean' || typeof val === 'object') {
    return undefined
  }
  if (typeof val === 'string' && val.trim() === '') return undefined
  const n = typeof val === 'number' ? val : Number(val)
  return Number.isFinite(n) ? n : undefined
}

function pickPositiveNumber(primary: unknown, fallback: unknown): number | undefined {
  const a = toFiniteNumber(primary)
  if (a !== undefined && a > 0) return a
  const b = toFiniteNumber(fallback)
  if (b !== undefined && b > 0) return b
  return undefined
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

function nonEmptyString(val: unknown, fallback: string): string {
  if (typeof val === 'string' && val.trim().length > 0) return val.trim()
  return fallback
}

function sanitizeDurationMinutes(secondsVal: unknown, minutesVal?: unknown): number {
  const m = toFiniteNumber(minutesVal)
  if (m !== undefined && m > 0) return clamp(Math.round(m), 5, 2880)
  const s = toFiniteNumber(secondsVal)
  if (s !== undefined && s > 0) return clamp(Math.round(s / 60), 5, 2880)
  return 60
}

function sanitizeTempC(tempVal: unknown, fallback?: number, ambientOverride?: number): number {
  const amb = toFiniteNumber(ambientOverride)
  if (amb !== undefined) return clamp(Math.round(amb * 10) / 10, -30, 55)
  const t = toFiniteNumber(tempVal)
  if (t !== undefined) return clamp(Math.round(t * 10) / 10, -30, 55)
  const fb = toFiniteNumber(fallback)
  if (fb !== undefined) return clamp(Math.round(fb * 10) / 10, -30, 55)
  return 20
}

function assessTempReliability(
  deviceTempVal: unknown,
  ctx: AdapterContext,
  _sportStr: string
): { tempReliability: TempReliability; deviceTempC?: number; warning?: string } {
  const deviceTempC = toFiniteNumber(deviceTempVal)
  if (toFiniteNumber(ctx.ambientTempC) !== undefined) {
    return { tempReliability: 'ambient_verified', deviceTempC }
  }
  if (deviceTempC === undefined) {
    return { tempReliability: 'fallback_default' }
  }
  if (
    ctx.tempSensorSource === 'weather_api' ||
    ctx.tempSensorSource === 'external_tempe' ||
    ctx.tempSensorSource === 'head_unit'
  ) {
    return { tempReliability: 'ambient_verified', deviceTempC }
  }
  // Real-world finding: wrist-worn watches (Garmin/Zepp/Apple, even while cycling) read +5 to +15C higher than ambient!
  return {
    tempReliability: 'wrist_sensor_biased',
    deviceTempC,
    warning: 'WRIST_TEMP_SENSOR_SKIN_HEAT_BIAS',
  }
}

function sanitizeDistanceKm(metersVal: unknown): number | undefined {
  const m = toFiniteNumber(metersVal)
  if (m === undefined || m < 0) return undefined
  return clamp(Math.round((m / 1000) * 100) / 100, 0, 500)
}

function sanitizeElevationM(val: unknown): number {
  const e = toFiniteNumber(val)
  if (e === undefined || e < 0) return 0
  return clamp(Math.round(e), 0, 20000)
}

function sanitizePowerWatts(val: unknown): number | undefined {
  const w = toFiniteNumber(val)
  if (w === undefined || w <= 0) return undefined
  return clamp(Math.round(w), 1, 1000)
}

function utcMsToLocalMinutes(utcMs: number, utcOffsetMinutes: number): number {
  const totalMin = Math.floor(utcMs / 60000) + Math.round(utcOffsetMinutes)
  return ((totalMin % 1440) + 1440) % 1440
}

export interface ParseTimeOptions {
  /** Force treating the input as UTC (e.g., Garmin `startTimeGMT` or Strava `start_date`) */
  isUtc?: boolean
  /** Local UTC offset in minutes used to convert UTC timestamps / Unix epochs */
  utcOffsetMinutes?: number
  /**
   * Strava's historical `start_date_local` appends a pseudo-"Z" suffix to local wall-clock time.
   * Set true ONLY for fields explicitly documented as pseudo-Z local time.
   */
  treatTrailingZAsLocal?: boolean
}

/**
 * Timezone-safe local wall-clock time resolver returning structured resolution provenance.
 *
 * Critical safety guarantees:
 * - Never silently treats UTC (`...Z` or `isUtc: true`) or Unix epoch timestamps as local wall-clock time
 *   unless `utcOffsetMinutes` is explicitly supplied — preventing inverted evening/overnight caffeine guards.
 * - Supports 12-hour AM/PM strings ("7:30 PM"), ISO strings with explicit offsets ("+08:00"),
 *   Unix epoch seconds & milliseconds, and raw minutes-from-midnight (0..1439).
 */
export function resolveLocalStartTime(
  val: unknown,
  options: ParseTimeOptions = {}
): ParsedTimeResult {
  if (val === null || val === undefined || val === '') {
    return { resolution: 'none' }
  }

  const rawOffset = toFiniteNumber(options.utcOffsetMinutes)
  const offset = rawOffset !== undefined && rawOffset >= -720 && rawOffset <= 840 ? rawOffset : undefined

  // 1. Numeric values: 0..1439 minutes from midnight OR Unix epoch (seconds / milliseconds)
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (val >= 0 && val <= 1439) {
      return { localMinutes: Math.round(val), resolution: 'explicit_local' }
    }
    if (val >= 1e9 && val < 1e12) {
      const utcMs = val * 1000
      const utcIso = new Date(utcMs).toISOString()
      if (offset !== undefined) {
        return {
          localMinutes: utcMsToLocalMinutes(utcMs, offset),
          utcIso,
          resolution: 'converted_utc',
        }
      }
      return { utcIso, resolution: 'unresolved_utc' }
    }
    if (val >= 1e12 && val < 1e15) {
      const utcIso = new Date(val).toISOString()
      if (offset !== undefined) {
        return {
          localMinutes: utcMsToLocalMinutes(val, offset),
          utcIso,
          resolution: 'converted_utc',
        }
      }
      return { utcIso, resolution: 'unresolved_utc' }
    }
    return { resolution: 'none' }
  }

  if (typeof val !== 'string' || val.trim().length === 0) {
    return { resolution: 'none' }
  }
  const trimmed = val.trim()

  // Numeric string epoch (e.g. "1732361400" or "1732361400000")
  if (/^\d{10,13}$/.test(trimmed)) {
    return resolveLocalStartTime(Number(trimmed), options)
  }

  // 2. 12-hour AM/PM format (e.g. "7:30 PM", "12:15 am")
  const ampmMatch = trimmed.match(/(?:^|\s)(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])\b/)
  if (ampmMatch) {
    let hh = Number(ampmMatch[1])
    const mm = Number(ampmMatch[2])
    const meridiem = ampmMatch[3].toUpperCase()
    if (hh >= 1 && hh <= 12 && mm >= 0 && mm <= 59) {
      if (meridiem === 'AM') {
        hh = hh === 12 ? 0 : hh
      } else {
        hh = hh === 12 ? 12 : hh + 12
      }
      return { localMinutes: hh * 60 + mm, resolution: 'explicit_local' }
    }
  }

  // 3. Explicit UTC suffix ("Z") or forced `isUtc`
  const hasTrailingZ = /Z$/i.test(trimmed)
  const explicitOffsetMatch = trimmed.match(/([+-])(\d{2}):?(\d{2})$/)

  if ((hasTrailingZ && !options.treatTrailingZAsLocal) || options.isUtc) {
    const normalizedIso =
      hasTrailingZ || explicitOffsetMatch
        ? trimmed
        : trimmed.includes('T')
          ? `${trimmed}Z`
          : `${trimmed.replace(' ', 'T')}Z`
    const parsedMs = Date.parse(normalizedIso)
    if (!Number.isFinite(parsedMs)) {
      return { resolution: 'none' }
    }
    const utcIso = new Date(parsedMs).toISOString()
    if (offset !== undefined) {
      return {
        localMinutes: utcMsToLocalMinutes(parsedMs, offset),
        utcIso,
        resolution: 'converted_utc',
      }
    }
    return { utcIso, resolution: 'unresolved_utc' }
  }

  // 4. ISO string with explicit numeric timezone offset (e.g. "2026-11-23T19:30:00+08:00")
  if (explicitOffsetMatch) {
    const parsedMs = Date.parse(trimmed)
    const utcIso = Number.isFinite(parsedMs) ? new Date(parsedMs).toISOString() : undefined
    // If caller requests conversion into a specific target offset, convert via UTC ms;
    // otherwise preserve the embedded local wall-clock time verbatim.
    if (offset !== undefined && Number.isFinite(parsedMs)) {
      return {
        localMinutes: utcMsToLocalMinutes(parsedMs, offset),
        utcIso,
        resolution: 'converted_utc',
      }
    }
    const wallMatch = trimmed.match(/(?:T|\s)(\d{1,2}):(\d{2})(?::\d{2})?/)
    if (wallMatch) {
      const hh = Number(wallMatch[1])
      const mm = Number(wallMatch[2])
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        return { localMinutes: hh * 60 + mm, utcIso, resolution: 'explicit_local' }
      }
    }
  }

  // 5. Naive local wall-clock string ("2026-11-23T19:30:00", "2026-11-23 19:30:00", "19:30", or Strava pseudo-Z)
  const stripped = options.treatTrailingZAsLocal ? trimmed.replace(/Z$/i, '') : trimmed
  const match = stripped.match(/(?:T|\s|^)(\d{1,2}):(\d{2})(?::\d{2})?/)
  if (!match) return { resolution: 'none' }
  const hh = Number(match[1])
  const mm = Number(match[2])
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return { resolution: 'none' }
  }
  return { localMinutes: hh * 60 + mm, resolution: 'explicit_local' }
}

/**
 * Extracts local start time in minutes from midnight (0-1439).
 * Returns `undefined` when given an unconvertible UTC timestamp without `utcOffsetMinutes`.
 */
export function parseStartTimeMinutes(
  val: unknown,
  options: ParseTimeOptions = {}
): number | undefined {
  return resolveLocalStartTime(val, options).localMinutes
}

export function inferHrZone(avgHrBpm?: unknown, ctx: AdapterContext = {}): HRZone {
  const hr = toFiniteNumber(avgHrBpm)
  if (hr === undefined || hr <= 0) return '70-80'

  const rawMaxHr = toFiniteNumber(ctx.maxHrBpm)
  const rawAge = toFiniteNumber(ctx.ageYears)
  const maxHr =
    rawMaxHr !== undefined && rawMaxHr >= 100 && rawMaxHr <= 230
      ? rawMaxHr
      : rawAge !== undefined && rawAge >= 10 && rawAge <= 100
        ? Math.max(120, Math.round(208 - 0.7 * rawAge))
        : 190

  const pct = (hr / maxHr) * 100
  if (pct < 60) return '50-60'
  if (pct < 70) return '60-70'
  if (pct < 80) return '70-80'
  if (pct < 90) return '80-90'
  return '90-100'
}

export interface OpenWearablesActivityPayload {
  type?: string | null
  sport?: string | null
  start_time?: string | number | null
  start_time_local?: string | null
  start_datetime?: string | null
  utc_offset_minutes?: number | string | null
  duration_seconds?: number | string | null
  durationMinutes?: number | string | null
  distance_meters?: number | string | null
  elevation_gain_meters?: number | string | null
  elevation_loss_meters?: number | string | null
  avg_heart_rate?: number | string | null
  average_heart_rate_bpm?: number | string | null
  avg_watts?: number | string | null
  temperature_celsius?: number | string | null
  water_temp_c?: number | string | null
  humidity_pct?: number | string | null
  altitude_meters?: number | string | null
  is_indoor?: boolean | null
}

export interface OpenWearablesRecoveryPayload {
  sleep_score?: number | string | null
  recovery_score?: number | string | null
  body_battery?: number | string | null
  readiness_score?: number | string | null
  hrv_rmssd_ms?: number | string | null
  hrv_baseline_ms?: number | string | null
  sleep_duration_hours?: number | string | null
}

export interface OpenWearablesProfilePayload {
  weight_kg?: number | string | null
  height_cm?: number | string | null
  body_fat_pct?: number | string | null
  vo2max?: number | string | null
  age_years?: number | string | null
  sex?: string | null
  max_hr_bpm?: number | string | null
  target_bedtime?: string | number | null
  heat_acclimated?: boolean | null
  dietary_restrictions?: string[] | null
  medical_conditions?: string[] | null
}

export interface OpenWearablesBundle {
  workout: OpenWearablesActivityPayload
  recovery?: OpenWearablesRecoveryPayload
  profile?: OpenWearablesProfilePayload
}

const VALID_DIETARY_RESTRICTIONS = new Set<DietaryRestriction>([
  'vegan',
  'vegetarian',
  'low_fodmap',
  'gluten_free',
  'lactose_free',
])

const VALID_MEDICAL_CONDITIONS = new Set<MedicalCondition>([
  'diabetes_t1',
  'diabetes_t2',
  'ckd',
  'hypertension',
  'ed_history',
])

/**
 * Infers physiological readiness ('fresh' | 'normal' | 'fatigued') from wearable sleep/HRV/recovery telemetry.
 */
export function inferReadiness(recovery?: OpenWearablesRecoveryPayload): ReadinessState {
  if (!recovery) return 'normal'
  const score =
    toFiniteNumber(recovery.readiness_score) ??
    toFiniteNumber(recovery.recovery_score) ??
    toFiniteNumber(recovery.body_battery) ??
    toFiniteNumber(recovery.sleep_score)

  const sleepHours = toFiniteNumber(recovery.sleep_duration_hours)
  const hrv = toFiniteNumber(recovery.hrv_rmssd_ms)
  const hrvBase = toFiniteNumber(recovery.hrv_baseline_ms)

  if ((score !== undefined && score < 50) || (sleepHours !== undefined && sleepHours < 5.5)) {
    return 'fatigued'
  }
  if (hrv !== undefined && hrvBase !== undefined && hrvBase > 0 && hrv < hrvBase * 0.82) {
    return 'fatigued'
  }
  if (score !== undefined && score >= 82 && (sleepHours === undefined || sleepHours >= 7)) {
    return 'fresh'
  }
  return 'normal'
}

function buildOpenWearablesTime(
  safe: OpenWearablesActivityPayload,
  ctx: AdapterContext
): ParsedTimeResult {
  const offset = toFiniteNumber(safe.utc_offset_minutes) ?? ctx.utcOffsetMinutes
  if (safe.start_time_local) {
    const localRes = resolveLocalStartTime(safe.start_time_local, { utcOffsetMinutes: offset })
    if (localRes.resolution !== 'none') return localRes
  }
  return resolveLocalStartTime(safe.start_time ?? safe.start_datetime, {
    utcOffsetMinutes: offset,
  })
}

/**
 * Normalizes a workout payload from the-momentum/open-wearables unified REST/MCP API.
 */
export function fromOpenWearables(
  payload: OpenWearablesActivityPayload,
  ctx: AdapterContext = {}
): ActivityInput {
  const safe = payload ?? {}
  const humidity = toFiniteNumber(safe.humidity_pct)
  const altitude = toFiniteNumber(safe.altitude_meters)
  const elevLoss = toFiniteNumber(safe.elevation_loss_meters)
  const waterTemp = toFiniteNumber(safe.water_temp_c)
  const timeRes = buildOpenWearablesTime(safe, ctx)
  const sportStr = nonEmptyString(safe.type, nonEmptyString(safe.sport, 'general_activity'))
  const isIndoor =
    typeof safe.is_indoor === 'boolean'
      ? safe.is_indoor
      : /indoor|treadmill|erg|spinning/i.test(sportStr)

  return {
    sport: sportStr,
    durationMinutes: sanitizeDurationMinutes(safe.duration_seconds, safe.durationMinutes),
    hrZone: inferHrZone(safe.avg_heart_rate ?? safe.average_heart_rate_bpm, ctx),
    sessionIntent: 'training',
    rehabTarget: 'none',
    baselineFluidDeficitMl: 0,
    baselineGlycogenDepleted: false,
    tempC: sanitizeTempC(safe.temperature_celsius, ctx.fallbackTempC, ctx.ambientTempC),
    ...(waterTemp !== undefined ? { waterTempC: clamp(Math.round(waterTemp * 10) / 10, 0, 40) } : {}),
    startTimeMinutes: timeRes.localMinutes,
    isIndoor,
    humidityPct: humidity !== undefined ? clamp(Math.round(humidity), 0, 100) : undefined,
    elevationGainM: sanitizeElevationM(safe.elevation_gain_meters),
    elevationLossM: elevLoss !== undefined && elevLoss >= 0 ? clamp(Math.round(elevLoss), 0, 20000) : undefined,
    altitudeM: altitude !== undefined ? clamp(Math.round(altitude), -500, 8850) : undefined,
    packWeightKg: 0,
    distanceKm: sanitizeDistanceKm(safe.distance_meters),
    powerWatts: sanitizePowerWatts(safe.avg_watts),
    hoursBeforeStart: clamp(toFiniteNumber(ctx.hoursBeforeStart) ?? 2.5, 0.25, 48),
    hoursUntilNextSession: clamp(toFiniteNumber(ctx.hoursUntilNextSession) ?? 24, 1, 72),
    isFasted: false,
  }
}

/**
 * End-to-End Open Wearables Bundle Adapter:
 * Converts `{ workout, recovery, profile }` directly into `{ athlete, activity }` ready for `calculateFuelPlan`.
 */
export function fromOpenWearablesBundle(
  bundle: OpenWearablesBundle,
  ctx: AdapterContext = {}
): { athlete: AthleteOverride & { weightKg: number }; activity: ActivityInput } {
  const prof = bundle.profile ?? {}
  const weightKg = clamp(toFiniteNumber(prof.weight_kg) ?? 70, 30, 200)
  const heightCmRaw = toFiniteNumber(prof.height_cm)
  const bodyFatRaw = toFiniteNumber(prof.body_fat_pct)
  const vo2maxRaw = toFiniteNumber(prof.vo2max)
  const ageYearsRaw = toFiniteNumber(prof.age_years) ?? ctx.ageYears
  const ageYears = ageYearsRaw !== undefined ? clamp(Math.round(ageYearsRaw), 12, 100) : undefined
  const maxHrBpm = toFiniteNumber(prof.max_hr_bpm) ?? ctx.maxHrBpm
  const rawSex = typeof prof.sex === 'string' ? prof.sex.trim().toLowerCase() : ''
  const sex: AthleteProfile['sex'] | undefined =
    rawSex === 'female' || rawSex === 'f'
      ? 'female'
      : rawSex === 'male' || rawSex === 'm'
        ? 'male'
        : rawSex.length > 0
          ? 'unspecified'
          : undefined
  const parsedBedtime = parseStartTimeMinutes(prof.target_bedtime)
  const readiness = bundle.recovery ? inferReadiness(bundle.recovery) : undefined

  const dietaryRestrictions = Array.isArray(prof.dietary_restrictions)
    ? prof.dietary_restrictions
        .map((r) => (typeof r === 'string' ? r.trim().toLowerCase() : ''))
        .filter((r): r is DietaryRestriction => VALID_DIETARY_RESTRICTIONS.has(r as DietaryRestriction))
    : undefined

  const medicalConditions = Array.isArray(prof.medical_conditions)
    ? prof.medical_conditions
        .map((c) => (typeof c === 'string' ? c.trim().toLowerCase() : ''))
        .filter((c): c is MedicalCondition => VALID_MEDICAL_CONDITIONS.has(c as MedicalCondition))
    : undefined

  const activity = fromOpenWearables(bundle.workout, {
    ...ctx,
    maxHrBpm,
    ageYears,
  })

  return {
    athlete: {
      weightKg,
      ...(heightCmRaw !== undefined ? { heightCm: clamp(Math.round(heightCmRaw), 120, 230) } : {}),
      ...(bodyFatRaw !== undefined ? { bodyFatPct: clamp(Math.round(bodyFatRaw * 10) / 10, 3, 60) } : {}),
      ...(vo2maxRaw !== undefined ? { vo2maxMlKgMin: clamp(Math.round(vo2maxRaw * 10) / 10, 18, 95) } : {}),
      ...(sex !== undefined ? { sex } : {}),
      ...(ageYears !== undefined ? { ageYears } : {}),
      ...(typeof prof.heat_acclimated === 'boolean' ? { heatAcclimated: prof.heat_acclimated } : {}),
      ...(readiness !== undefined ? { readiness } : {}),
      ...(parsedBedtime !== undefined ? { targetBedtimeMinutes: parsedBedtime } : {}),
      ...(dietaryRestrictions && dietaryRestrictions.length > 0 ? { dietaryRestrictions } : {}),
      ...(medicalConditions && medicalConditions.length > 0 ? { medicalConditions } : {}),
    },
    activity,
  }
}

export interface GarminActivityPayload {
  activityType?: { typeKey?: string | null } | string | null
  sportType?: string | null
  startTimeLocal?: string | null
  startTimeGMT?: string | null
  duration?: number | string | null
  movingDuration?: number | string | null
  distance?: number | string | null
  elevationGain?: number | string | null
  elevationLoss?: number | string | null
  averageHR?: number | string | null
  avgPower?: number | string | null
  averagePower?: number | string | null
  minTemperature?: number | string | null
  maxTemperature?: number | string | null
  avgTemperature?: number | string | null
}

function buildGarminTime(safe: GarminActivityPayload, ctx: AdapterContext): ParsedTimeResult {
  if (safe.startTimeLocal) {
    const localRes = resolveLocalStartTime(safe.startTimeLocal)
    if (localRes.resolution !== 'none') return localRes
  }
  if (safe.startTimeGMT) {
    return resolveLocalStartTime(safe.startTimeGMT, {
      isUtc: true,
      utcOffsetMinutes: ctx.utcOffsetMinutes,
    })
  }
  return { resolution: 'none' }
}

export function fromGarmin(payload: GarminActivityPayload, ctx: AdapterContext = {}): ActivityInput {
  const safe = payload ?? {}
  const sportRaw =
    typeof safe.activityType === 'string'
      ? nonEmptyString(safe.activityType, 'running')
      : nonEmptyString(safe.activityType?.typeKey, nonEmptyString(safe.sportType, 'running'))

  const avgT = toFiniteNumber(safe.avgTemperature)
  const minT = toFiniteNumber(safe.minTemperature)
  const maxT = toFiniteNumber(safe.maxTemperature)
  const derivedTemp =
    avgT ?? (minT !== undefined && maxT !== undefined ? (minT + maxT) / 2 : undefined)
  const elevLoss = toFiniteNumber(safe.elevationLoss)
  const timeRes = buildGarminTime(safe, ctx)

  const selectedDurationSec =
    ctx.durationMode === 'elapsed'
      ? pickPositiveNumber(safe.duration, safe.movingDuration)
      : pickPositiveNumber(safe.movingDuration, safe.duration)

  return {
    sport: sportRaw,
    durationMinutes: sanitizeDurationMinutes(selectedDurationSec),
    hrZone: inferHrZone(safe.averageHR, ctx),
    sessionIntent: 'training',
    rehabTarget: 'none',
    baselineFluidDeficitMl: 0,
    baselineGlycogenDepleted: false,
    tempC: sanitizeTempC(derivedTemp, ctx.fallbackTempC, ctx.ambientTempC),
    startTimeMinutes: timeRes.localMinutes,
    isIndoor: /indoor|treadmill|virtual/i.test(sportRaw),
    elevationGainM: sanitizeElevationM(safe.elevationGain),
    elevationLossM: elevLoss !== undefined && elevLoss >= 0 ? clamp(Math.round(elevLoss), 0, 20000) : undefined,
    packWeightKg: 0,
    distanceKm: sanitizeDistanceKm(safe.distance),
    powerWatts: sanitizePowerWatts(safe.avgPower ?? safe.averagePower),
    hoursBeforeStart: clamp(toFiniteNumber(ctx.hoursBeforeStart) ?? 2.5, 0.25, 48),
    hoursUntilNextSession: clamp(toFiniteNumber(ctx.hoursUntilNextSession) ?? 24, 1, 72),
    isFasted: false,
  }
}

export interface StravaActivityPayload {
  sport_type?: string | null
  type?: string | null
  /** Strava historical quirk: ends with "Z" despite representing local wall-clock time */
  start_date_local?: string | null
  /** True UTC ISO timestamp */
  start_date?: string | null
  utc_offset?: number | string | null
  trainer?: boolean | null
  moving_time?: number | string | null
  elapsed_time?: number | string | null
  distance?: number | string | null
  total_elevation_gain?: number | string | null
  average_heartrate?: number | string | null
  average_watts?: number | string | null
  average_temp?: number | string | null
}

function buildStravaTime(safe: StravaActivityPayload, ctx: AdapterContext): ParsedTimeResult {
  if (safe.start_date_local) {
    const localRes = resolveLocalStartTime(safe.start_date_local, { treatTrailingZAsLocal: true })
    if (localRes.resolution !== 'none') return localRes
  }
  if (safe.start_date) {
    const stravaOffsetSec = toFiniteNumber(safe.utc_offset)
    const offsetMin =
      stravaOffsetSec !== undefined ? Math.round(stravaOffsetSec / 60) : ctx.utcOffsetMinutes
    return resolveLocalStartTime(safe.start_date, {
      isUtc: true,
      utcOffsetMinutes: offsetMin,
    })
  }
  return { resolution: 'none' }
}

export function fromStrava(payload: StravaActivityPayload, ctx: AdapterContext = {}): ActivityInput {
  const safe = payload ?? {}
  const sportStr = nonEmptyString(safe.sport_type, nonEmptyString(safe.type, 'running'))
  const timeRes = buildStravaTime(safe, ctx)

  const selectedDurationSec =
    ctx.durationMode === 'elapsed'
      ? pickPositiveNumber(safe.elapsed_time, safe.moving_time)
      : pickPositiveNumber(safe.moving_time, safe.elapsed_time)

  const trainerRaw: unknown = safe.trainer
  const isTrainer =
    trainerRaw === true ||
    trainerRaw === 1 ||
    (typeof trainerRaw === 'string' && trainerRaw.trim().toLowerCase() === 'true')

  return {
    sport: sportStr,
    durationMinutes: sanitizeDurationMinutes(selectedDurationSec),
    hrZone: inferHrZone(safe.average_heartrate, ctx),
    sessionIntent: 'training',
    rehabTarget: 'none',
    baselineFluidDeficitMl: 0,
    baselineGlycogenDepleted: false,
    tempC: sanitizeTempC(safe.average_temp, ctx.fallbackTempC, ctx.ambientTempC),
    startTimeMinutes: timeRes.localMinutes,
    isIndoor: isTrainer || /virtual|indoor|treadmill/i.test(sportStr),
    elevationGainM: sanitizeElevationM(safe.total_elevation_gain),
    packWeightKg: 0,
    distanceKm: sanitizeDistanceKm(safe.distance),
    powerWatts: sanitizePowerWatts(safe.average_watts),
    hoursBeforeStart: clamp(toFiniteNumber(ctx.hoursBeforeStart) ?? 2.5, 0.25, 48),
    hoursUntilNextSession: clamp(toFiniteNumber(ctx.hoursUntilNextSession) ?? 24, 1, 72),
    isFasted: false,
  }
}

export interface ZeppActivityPayload {
  sport_type?: string | null
  type?: string | null
  sportName?: string | null
  start_time?: string | number | null
  utc_offset_minutes?: number | string | null
  duration_sec?: number | string | null
  duration?: number | string | null
  distance_m?: number | string | null
  distance?: number | string | null
  climb_m?: number | string | null
  altitude_ascend?: number | string | null
  altitude_descend?: number | string | null
  avg_hr?: number | string | null
  avg_heart_rate?: number | string | null
  temp_c?: number | string | null
}

function buildZeppTime(safe: ZeppActivityPayload, ctx: AdapterContext): ParsedTimeResult {
  const offset = toFiniteNumber(safe.utc_offset_minutes) ?? ctx.utcOffsetMinutes
  return resolveLocalStartTime(safe.start_time, { utcOffsetMinutes: offset })
}

export function fromZepp(payload: ZeppActivityPayload, ctx: AdapterContext = {}): ActivityInput {
  const safe = payload ?? {}
  const elevLoss = toFiniteNumber(safe.altitude_descend)
  const sportStr = nonEmptyString(
    safe.sportName,
    nonEmptyString(safe.sport_type, nonEmptyString(safe.type, 'running'))
  )
  const timeRes = buildZeppTime(safe, ctx)

  return {
    sport: sportStr,
    durationMinutes: sanitizeDurationMinutes(pickPositiveNumber(safe.duration_sec, safe.duration)),
    hrZone: inferHrZone(safe.avg_hr ?? safe.avg_heart_rate, ctx),
    sessionIntent: 'training',
    rehabTarget: 'none',
    baselineFluidDeficitMl: 0,
    baselineGlycogenDepleted: false,
    tempC: sanitizeTempC(safe.temp_c, ctx.fallbackTempC, ctx.ambientTempC),
    startTimeMinutes: timeRes.localMinutes,
    isIndoor: /indoor|treadmill|室内|跑步机/i.test(sportStr),
    elevationGainM: sanitizeElevationM(safe.climb_m ?? safe.altitude_ascend),
    elevationLossM: elevLoss !== undefined && elevLoss >= 0 ? clamp(Math.round(elevLoss), 0, 20000) : undefined,
    packWeightKg: 0,
    distanceKm: sanitizeDistanceKm(safe.distance_m ?? safe.distance),
    hoursBeforeStart: clamp(toFiniteNumber(ctx.hoursBeforeStart) ?? 2.5, 0.25, 48),
    hoursUntilNextSession: clamp(toFiniteNumber(ctx.hoursUntilNextSession) ?? 24, 1, 72),
    isFasted: false,
  }
}

export type WearableSource = 'open-wearables' | 'garmin' | 'strava' | 'zepp'

export function normalizeWearableActivity(
  source: WearableSource,
  payload: Record<string, unknown>,
  ctx: AdapterContext = {}
): ActivityInput {
  switch (source) {
    case 'open-wearables':
      return fromOpenWearables(payload as OpenWearablesActivityPayload, ctx)
    case 'garmin':
      return fromGarmin(payload as GarminActivityPayload, ctx)
    case 'strava':
      return fromStrava(payload as StravaActivityPayload, ctx)
    case 'zepp':
      return fromZepp(payload as ZeppActivityPayload, ctx)
  }
}

/**
 * Paradigm 5: Converts any supported wearable vendor payload into the explicit-timezone
 * Canonical Wearable IR, exposing `timezoneResolution` provenance for downstream audits.
 */
export function toCanonicalWearableIR(
  source: WearableSource,
  payload: Record<string, unknown>,
  ctx: AdapterContext = {}
): CanonicalWearableIR {
  let timeRes: ParsedTimeResult
  let rawDeviceTemp: unknown
  let movingSec: number | undefined
  let elapsedSec: number | undefined

  switch (source) {
    case 'open-wearables': {
      const p = payload as OpenWearablesActivityPayload
      timeRes = buildOpenWearablesTime(p, ctx)
      rawDeviceTemp = p.temperature_celsius
      movingSec = toFiniteNumber(p.duration_seconds)
      break
    }
    case 'garmin': {
      const p = payload as GarminActivityPayload
      timeRes = buildGarminTime(p, ctx)
      const avgT = toFiniteNumber(p.avgTemperature)
      const minT = toFiniteNumber(p.minTemperature)
      const maxT = toFiniteNumber(p.maxTemperature)
      rawDeviceTemp = avgT ?? (minT !== undefined && maxT !== undefined ? (minT + maxT) / 2 : undefined)
      movingSec = toFiniteNumber(p.movingDuration)
      elapsedSec = toFiniteNumber(p.duration)
      break
    }
    case 'strava': {
      const p = payload as StravaActivityPayload
      timeRes = buildStravaTime(p, ctx)
      rawDeviceTemp = p.average_temp
      movingSec = toFiniteNumber(p.moving_time)
      elapsedSec = toFiniteNumber(p.elapsed_time)
      break
    }
    case 'zepp': {
      const p = payload as ZeppActivityPayload
      timeRes = buildZeppTime(p, ctx)
      rawDeviceTemp = p.temp_c
      movingSec = toFiniteNumber(p.duration_sec ?? p.duration)
      break
    }
  }

  const activity = normalizeWearableActivity(source, payload, ctx)
  const tempAssess = assessTempReliability(rawDeviceTemp, ctx, activity.sport)
  const telemetryWarnings: string[] = []
  if (tempAssess.warning) telemetryWarnings.push(tempAssess.warning)
  if (timeRes.resolution === 'unresolved_utc') {
    telemetryWarnings.push('UNRESOLVED_UTC_START_TIME')
  }

  const movingDurationMinutes = movingSec !== undefined && movingSec > 0 ? Math.round(movingSec / 60) : undefined
  const elapsedDurationMinutes = elapsedSec !== undefined && elapsedSec > 0 ? Math.round(elapsedSec / 60) : undefined
  if (
    movingDurationMinutes !== undefined &&
    elapsedDurationMinutes !== undefined &&
    elapsedDurationMinutes > movingDurationMinutes * 1.1 &&
    ctx.durationMode !== 'elapsed'
  ) {
    telemetryWarnings.push('ELAPSED_EXCEEDS_MOVING_BY_10PCT')
  }

  return {
    source,
    timezoneResolution: timeRes.resolution,
    localStartMinutes: timeRes.localMinutes,
    utcStartIso: timeRes.utcIso,
    utcOffsetMinutes: ctx.utcOffsetMinutes,
    tempReliability: tempAssess.tempReliability,
    deviceTempC: tempAssess.deviceTempC,
    movingDurationMinutes,
    elapsedDurationMinutes,
    telemetryWarnings,
    activity,
  }
}
