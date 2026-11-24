import { describe, expect, it } from 'vitest'
import {
  calculateFuelPlan,
  createFuelEngine,
  parseGpxTrack,
  planCourseCheckpoints,
  planMultiDaySchedule,
} from '@open-sport-fuel/core'

const SAMPLE_GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk>
    <name>Alpine 45K</name>
    <trkseg>
      <trkpt lat="30.000" lon="120.000"><ele>200</ele></trkpt>
      <trkpt lat="30.001" lon="120.000"><ele>201</ele></trkpt>
      <trkpt lat="30.002" lon="120.000"><ele>200</ele></trkpt>
      <trkpt lat="30.055" lon="120.000"><ele>700</ele></trkpt>
      <trkpt lat="30.110" lon="120.000"><ele>1350</ele></trkpt>
      <trkpt lat="30.165" lon="120.000"><ele>800</ele></trkpt>
      <trkpt lat="30.220" lon="120.000"><ele>1500</ele></trkpt>
      <trkpt lat="30.275" lon="120.000"><ele>900</ele></trkpt>
      <trkpt lat="30.330" lon="120.000"><ele>250</ele></trkpt>
    </trkseg>
  </trk>
</gpx>`

describe('P1 Features: GPX Course Planner, Multi-Day Rolling State & Niche Exclusion Guard (v0.4)', () => {
  it('parses GPX XML accurately with 3m deadband smoothing (filters 1m vertical jitter)', () => {
    const track = parseGpxTrack(SAMPLE_GPX)
    expect(track.name).toBe('Alpine 45K')
    expect(track.pointCount).toBe(9)
    expect(track.totalDistanceKm).toBeGreaterThan(34)
    expect(track.totalDistanceKm).toBeLessThan(40)
    // True vertical gain: (1350-200) + (1500-800) = 1850m (1m jitter filtered out!)
    expect(track.totalElevationGainM).toBe(1850)
    expect(track.totalElevationLossM).toBe(1800)
  })

  it('distributes GPX aid-station carbs/fluid/sodium with exact mass conservation, diurnal temp shift, and youth caffeine safety', () => {
    const engine = createFuelEngine()
    const course = engine.planCourse({
      planInput: {
        athlete: { weightKg: 66, giTraining: 'Well', sweatRateProfile: 'Normal' },
        activity: {
          sport: 'trail_running',
          sessionIntent: 'a_race',
          durationMinutes: 600,
          tempC: 18,
          tempRangeC: { low: 4, high: 32 },
          startTimeMinutes: 22 * 60, // Overnight start at 22:00!
          isOvernightEvent: true,
        },
        lang: 'zh',
      },
      gpxXml: SAMPLE_GPX,
      checkpoints: [
        { km: 12, name: 'CP1 Pass' },
        { km: 24, name: 'CP2 Ridge', hasHotFood: true },
      ],
    })

    expect(course.segments.length).toBe(3)
    // Exact conservation: sum(segments) === overallPlan.clinical.intra totals
    expect(course.totalsCheck.carbsG).toBe(course.overallPlan.clinical.intra.totalCarbsG)
    expect(course.totalsCheck.fluidMl).toBe(course.overallPlan.clinical.intra.totalFluidMl)
    expect(course.totalsCheck.sodiumMg).toBe(course.overallPlan.clinical.intra.totalSodiumMg)
    expect(course.segments.reduce((s, x) => s + x.estimatedDurationMinutes, 0)).toBe(600)

    // Overnight crossing triggers circadian caffeine window & cold layer alerts
    expect(course.segments.some((s) => s.suggestedCarry.caffeineDoseMg > 0)).toBe(true)
    expect(course.segments.some((s) => s.segmentAlerts.includes('CIRCADIAN_CAFFEINE_WINDOW'))).toBe(true)

    // Adolescent safety gatekeeper extends strictly into course caffeine packing!
    const youthCourse = planCourseCheckpoints({
      planInput: {
        athlete: { weightKg: 52, ageYears: 15, caffeineHabitual: true },
        activity: { sport: 'road_running', durationMinutes: 210, startTimeMinutes: 6 * 60 },
      },
      segments: [
        { name: 'Halfway', distanceKm: 15, elevationGainM: 100, elevationLossM: 100 },
        { name: 'Finish', distanceKm: 15, elevationGainM: 100, elevationLossM: 100 },
      ],
    })
    expect(youthCourse.segments.every((s) => s.suggestedCarry.caffeineDoseMg === 0)).toBe(true)

    // P0 REGRESSION FIX: Parton-Logan diurnal afternoon peak MUST reach >= 30C (not 8.8C hour/min bug!)
    const daytimeHeatCourse = planCourseCheckpoints({
      planInput: {
        athlete: { weightKg: 68, giTraining: 'Well' },
        activity: {
          sport: 'trail_running',
          durationMinutes: 600,
          tempC: 20,
          tempRangeC: { low: 4, high: 36 },
          startTimeMinutes: 6 * 60, // 06:00 -> 16:00 spanning 15:00 peak!
        },
      },
      segments: [
        { name: 'Morning', distanceKm: 15, elevationGainM: 300, elevationLossM: 300 },
        { name: 'Midday', distanceKm: 15, elevationGainM: 300, elevationLossM: 300 },
        { name: 'Afternoon Peak', distanceKm: 15, elevationGainM: 300, elevationLossM: 300 },
      ],
    })
    expect(daytimeHeatCourse.segments[0].segmentTempC).toBeLessThan(20)
    expect(daytimeHeatCourse.segments[2].segmentTempC).toBeGreaterThanOrEqual(30)
    expect(daytimeHeatCourse.segments[2].segmentAlerts).toContain('HEAT_SPIKE_COOLING_PRIORITY')

    // Pure-SDK honesty: omitting gel/flask/salt specs MUST return null carry counts (no hidden 25g assumption!)
    expect(daytimeHeatCourse.segments[0].suggestedCarry.gelsCount).toBeNull()
    expect(daytimeHeatCourse.segments[0].suggestedCarry.flasksCount).toBeNull()
    expect(daytimeHeatCourse.segments[0].suggestedCarry.saltCapsCount).toBeNull()

    // Passing explicit caller product specs (e.g. 40g gel, 750ml flask, 300mg salt cap) computes exact counts!
    const customUnitCourse = planCourseCheckpoints({
      planInput: {
        athlete: { weightKg: 68, giTraining: 'Well' },
        activity: { sport: 'trail_running', durationMinutes: 240, tempC: 24 },
      },
      segments: [
        { name: 'CP1', distanceKm: 12, elevationGainM: 400, elevationLossM: 200 },
        { name: 'Finish', distanceKm: 12, elevationGainM: 200, elevationLossM: 400 },
      ],
      gelCarbsG: 40,
      flaskVolumeMl: 750,
      saltCapSodiumMg: 300,
    })
    expect(customUnitCourse.segments[0].suggestedCarry.gelCarbsGUsed).toBe(40)
    expect(customUnitCourse.segments[0].suggestedCarry.flaskVolumeMlUsed).toBe(750)
    expect(customUnitCourse.segments[0].suggestedCarry.saltCapSodiumMgUsed).toBe(300)
    expect(customUnitCourse.segments[0].suggestedCarry.gelsCount).toBeGreaterThan(0)
    expect(customUnitCourse.segments[0].suggestedCarry.flasksCount).toBeGreaterThan(0)
    expect(customUnitCourse.segments[0].suggestedCarry.saltCapsCount).toBeGreaterThanOrEqual(1)
  })

  it('tracks 48h-7d rolling glycogen depletion, EIMD impairment, fluid carryover, twice-a-day transitions, and REDs EA < 30', () => {
    // 1. Weekend back-to-back with under-carb recovery -> Day 2 gets injected depleted & fatigued flags!
    const b2b = planMultiDaySchedule({
      athlete: { weightKg: 68, sex: 'male', giTraining: 'Moderate' },
      sessions: [
        {
          id: 'Sat 34K',
          dayIndex: 1,
          startHourLocal: 7,
          activity: { sport: 'road_running', durationMinutes: 185, distanceKm: 34, tempC: 26 },
          actualRecoveryCarbsG: 90, // Severe under-refuel after 34km!
          actualRecoveryFluidMl: 800,
        },
        {
          id: 'Sun 18K',
          dayIndex: 2,
          startHourLocal: 7,
          activity: { sport: 'road_running', durationMinutes: 95, distanceKm: 18, tempC: 24 },
        },
      ],
      dailyIntakes: [
        { dayIndex: 1, totalIntakeKcal: 2100 }, // Exercise ~2300 kcal -> EA < 0 (critical REDs!)
      ],
    })

    expect(b2b.sessions.length).toBe(2)
    expect(b2b.sessions[1].enteringState.glycogenPct).toBeLessThan(72)
    expect(b2b.sessions[1].enteringState.injectedDepletedFlag).toBe(true)
    expect(b2b.sessions[1].enteringState.eimdIndex).toBeGreaterThan(0.2)
    expect(b2b.dailySummaries[0].redsRiskLevel).toBe('critical_low_ea')
    expect(b2b.scheduleAlerts).toContain('REDS_LOW_ENERGY_AVAILABILITY_RISK')

    // 2. Same-day twice-a-day tournament (4h turnaround) -> auto-computes transition_refuel!
    const twice = planMultiDaySchedule({
      athlete: { weightKg: 70 },
      sessions: [
        { id: 'AM Match', dayIndex: 1, startHourLocal: 9, activity: { sport: 'soccer', durationMinutes: 90, tempC: 27 } },
        { id: 'PM Match', dayIndex: 1, startHourLocal: 14.5, activity: { sport: 'soccer', durationMinutes: 90, tempC: 29 } },
      ],
    })
    expect(twice.sessions[0].hoursUntilNextSession).toBe(4)
    expect(twice.sessions[0].plan.clinical.post.urgency).toBe('transition_refuel')
    expect(twice.dailySummaries[0].alerts).toContain('TWICE_A_DAY_RAPID_REFUEL_PRIORITY')
  })

  it('strictly excludes niche/marginal sports (equestrian, skiing, dance, golf, climbing, surfing, archery) into honest Tier-3 fallback', () => {
    const excludedNicheSports = [
      'equestrian', '马术', 'alpine_skiing', '滑雪', 'dance', '舞蹈', 'ballet',
      'golf', '高尔夫', 'climbing', 'bouldering', '攀岩', 'surfing', '冲浪', 'archery', '射箭',
    ]

    for (const niche of excludedNicheSports) {
      const plan = calculateFuelPlan({
        athlete: { weightKg: 68 },
        activity: { sport: niche, durationMinutes: 90, tempC: 20, sessionIntent: 'a_race' },
      })
      expect(plan.meta.sport.supportTier).toBe('tier3_generic_met')
      expect(plan.meta.archetype.id).toBe('general_met_fallback')
      expect(plan.clinical.pre.carbLoading.recommended).toBe(false)
      expect(plan.warnings.some((w) => w.code === 'OUT_OF_SCOPE_GENERIC_MET_FALLBACK')).toBe(true)
    }
  })
})
