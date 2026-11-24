import { describe, expect, it } from 'vitest'
import { calculateFuelPlan } from '@open-sport-fuel/core'
import {
  fromOpenWearablesBundle,
  normalizeWearableActivity,
  parseStartTimeMinutes,
  resolveLocalStartTime,
  toCanonicalWearableIR,
} from '@open-sport-fuel/adapters'

describe('@open-sport-fuel/adapters (v0.3 Timezone-Safe IR)', () => {
  it('enforces strict timezone safety: rejects ambiguous UTC without offset, converts UTC/Unix epochs with offset, supports AM/PM & Strava pseudo-Z', () => {
    expect(parseStartTimeMinutes('2026-11-23T19:30:00')).toBe(19 * 60 + 30)
    expect(parseStartTimeMinutes('2026-11-23 06:15:00')).toBe(6 * 60 + 15)
    // 12-hour AM/PM support
    expect(parseStartTimeMinutes('7:30 PM')).toBe(19 * 60 + 30)
    expect(parseStartTimeMinutes('12:15 AM')).toBe(15)
    expect(parseStartTimeMinutes('12:00 PM')).toBe(720)

    // Unresolved UTC ("...Z") without utcOffsetMinutes MUST return undefined (never invert sleep/overnight guards!)
    const unresolved = resolveLocalStartTime('2026-11-23T14:00:00Z')
    expect(unresolved.localMinutes).toBeUndefined()
    expect(unresolved.resolution).toBe('unresolved_utc')

    // With explicit utcOffsetMinutes = +480 (UTC+8 Shanghai), 14:00Z -> 22:00 local!
    const converted = resolveLocalStartTime('2026-11-23T14:00:00Z', { utcOffsetMinutes: 480 })
    expect(converted.localMinutes).toBe(22 * 60)
    expect(converted.resolution).toBe('converted_utc')

    // Unix epoch seconds & milliseconds with utcOffsetMinutes = +480
    const epochSec = Math.floor(Date.parse('2026-11-23T11:30:00Z') / 1000)
    expect(parseStartTimeMinutes(epochSec)).toBeUndefined()
    expect(parseStartTimeMinutes(epochSec, { utcOffsetMinutes: 480 })).toBe(19 * 60 + 30)
    expect(parseStartTimeMinutes(epochSec * 1000, { utcOffsetMinutes: 480 })).toBe(19 * 60 + 30)

    // Garmin startTimeGMT without offset -> unresolved_utc; with +480 -> converted_utc
    const garminGmtUnresolved = toCanonicalWearableIR('garmin', {
      activityType: { typeKey: 'running' },
      startTimeGMT: '2026-11-23 13:00:00',
      movingDuration: 3600,
    })
    expect(garminGmtUnresolved.timezoneResolution).toBe('unresolved_utc')
    expect(garminGmtUnresolved.activity.startTimeMinutes).toBeUndefined()

    const garminGmtResolved = toCanonicalWearableIR(
      'garmin',
      {
        activityType: { typeKey: 'running' },
        startTimeGMT: '2026-11-23 13:00:00',
        movingDuration: 3600,
      },
      { utcOffsetMinutes: 480 }
    )
    expect(garminGmtResolved.timezoneResolution).toBe('converted_utc')
    expect(garminGmtResolved.activity.startTimeMinutes).toBe(21 * 60)

    // Strava historical quirk: start_date_local ends with pseudo-"Z" yet represents local time
    const stravaLocal = toCanonicalWearableIR('strava', {
      sport_type: 'Run',
      start_date_local: '2026-11-23T18:45:00Z',
      moving_time: 3600,
    })
    expect(stravaLocal.timezoneResolution).toBe('explicit_local')
    expect(stravaLocal.activity.startTimeMinutes).toBe(18 * 60 + 45)
  })

  it('normalizes Open Wearables payload & bundle into fatigued evening FuelPlan using Martin cycling model', () => {
    const activity = normalizeWearableActivity(
      'open-wearables',
      {
        type: 'trail_running',
        start_time: '2026-11-23T06:30:00',
        duration_seconds: 10800,
        distance_meters: 28000,
        elevation_gain_meters: 1450,
        avg_heart_rate: 148,
        temperature_celsius: 26,
        humidity_pct: 72,
      },
      { maxHrBpm: 190 }
    )
    expect(activity.durationMinutes).toBe(180)
    expect(activity.distanceKm).toBe(28)
    expect(activity.hrZone).toBe('70-80')
    expect(activity.startTimeMinutes).toBe(390)

    const bundled = fromOpenWearablesBundle({
      profile: {
        weight_kg: 64,
        height_cm: 168,
        age_years: 34,
        sex: 'female',
        target_bedtime: '22:30',
        dietary_restrictions: ['lactose_free'],
      },
      recovery: { sleep_score: 42, hrv_rmssd_ms: 38, hrv_baseline_ms: 56 },
      workout: {
        type: 'indoor_cycling',
        start_time: '2026-11-23T18:30:00',
        duration_seconds: 4800,
        distance_meters: 36000,
        avg_heart_rate: 150,
        temperature_celsius: 23,
      },
    })

    expect(bundled.athlete.weightKg).toBe(64)
    expect(bundled.athlete.heightCm).toBe(168)
    expect(bundled.athlete.sex).toBe('female')
    expect(bundled.athlete.readiness).toBe('fatigued')
    expect(bundled.athlete.dietaryRestrictions).toEqual(['lactose_free'])
    expect(bundled.activity.isIndoor).toBe(true)
    expect(bundled.activity.startTimeMinutes).toBe(18 * 60 + 30)

    const plan = calculateFuelPlan({
      athlete: bundled.athlete,
      activity: bundled.activity,
    })
    expect(plan.clinical.pre.caffeineMg.recommended).toBe(0)
    expect(plan.warnings.some((w) => w.code === 'EVENING_CAFFEINE_SLEEP_GUARD')).toBe(true)
    expect(plan.warnings.some((w) => w.code === 'FATIGUED_READINESS_GUARD')).toBe(true)
    expect(plan.expenditure.energyModelUsed).toBe('wheeled_martin_newton')
  })

  it('sanitizes dirty wearable payloads (nulls, strings, glitches) so Core never throws ZodError', () => {
    const dirtyGarmin = normalizeWearableActivity(
      'garmin',
      {
        activityType: { typeKey: '' },
        movingDuration: 999999,
        distance: null,
        elevationGain: -50,
        averageHR: '155',
        minTemperature: null,
        maxTemperature: null,
      },
      { maxHrBpm: 0 }
    )
    expect(dirtyGarmin.durationMinutes).toBe(2880)
    expect(dirtyGarmin.tempC).toBe(20)
    expect(dirtyGarmin.distanceKm).toBeUndefined()

    const plan = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: dirtyGarmin,
    })
    expect(plan.expenditure.estimatedKcalTotal).toBeGreaterThan(0)
  })

  it('flags Garmin wrist-watch temperature skin-heat bias & elapsed-vs-moving gaps and honors ambientTempC override', () => {
    const rawTrailGarmin = {
      activityType: { typeKey: 'trail_running' },
      startTimeLocal: '2026-11-24 06:30:00',
      movingDuration: 18000,
      duration: 21600,
      distance: 42000,
      elevationGain: 2100,
      avgTemperature: 18,
    }

    const biased = toCanonicalWearableIR('garmin', rawTrailGarmin)
    expect(biased.tempReliability).toBe('wrist_sensor_biased')
    expect(biased.telemetryWarnings).toContain('WRIST_TEMP_SENSOR_SKIN_HEAT_BIAS')
    expect(biased.telemetryWarnings).toContain('ELAPSED_EXCEEDS_MOVING_BY_10PCT')
    expect(biased.activity.durationMinutes).toBe(300)

    const corrected = toCanonicalWearableIR('garmin', rawTrailGarmin, {
      ambientTempC: 5,
      durationMode: 'elapsed',
    })
    expect(corrected.tempReliability).toBe('ambient_verified')
    expect(corrected.telemetryWarnings).toEqual([])
    expect(corrected.activity.tempC).toBe(5)
    expect(corrected.activity.durationMinutes).toBe(360)
  })
})
