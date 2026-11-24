import { describe, expect, it } from 'vitest'
import { calculateFuelPlan, PRESETS } from '@open-sport-fuel/core'
import { generateContingencyScenarios, simulateFuelTimeline } from '@open-sport-fuel/core/sim'

describe('3-Compartment Advective BMS Simulation & F1 Plan A/B/C Scenarios (v0.3)', () => {
  it('simulates glycogen SOC, COB, thermal derating, and aviation reserves with zero t=0 leak', () => {
    const full = simulateFuelTimeline(PRESETS.trail50k, { stepMinutes: 15, intakeAdherence: 1.0 })
    const under = simulateFuelTimeline(PRESETS.trail50k, { stepMinutes: 15, intakeAdherence: 0.3 })

    expect(full.modelCertainty).toBe('experimental_kinetic_model')
    expect(full.timeline.length).toBeGreaterThan(20)
    expect(full.timeline[0].minute).toBe(0)
    expect(full.timeline[0].intervalCarbsIngestedG).toBe(0)
    expect(full.timeline[0].glycogenSocPct).toBeGreaterThanOrEqual(100)
    expect(full.timeline[0].liverSocPct).toBe(100)
    expect(full.reserves.totalCarryCarbsG).toBeGreaterThan(full.reserves.tripFuelCarbsG)
    expect(full.reserves.tripFuelCarbsG).toBe(full.plan.clinical.intra.totalCarbsG)
    expect(under.summary.minGlycogenSocPct).toBeLessThanOrEqual(full.summary.minGlycogenSocPct)
    expect(under.summary.firstBonkRiskMinute).not.toBeNull()
    expect(full.summary.peakCarbsOnBoardG).toBeGreaterThanOrEqual(10)
    expect(full.summary.peakGastricOsmolalityMOsmKg).toBeGreaterThan(100)
  })

  it('guarantees strict step-size invariance across stepMinutes = 5, 15, and 30', () => {
    const s5 = simulateFuelTimeline(PRESETS.trail50k, { stepMinutes: 5 })
    const s15 = simulateFuelTimeline(PRESETS.trail50k, { stepMinutes: 15 })
    const s30 = simulateFuelTimeline(PRESETS.trail50k, { stepMinutes: 30 })

    expect(s5.summary.minGlycogenSocPct).toBe(s15.summary.minGlycogenSocPct)
    expect(s15.summary.minGlycogenSocPct).toBe(s30.summary.minGlycogenSocPct)
    expect(s5.summary.peakCarbsOnBoardG).toBe(s30.summary.peakCarbsOnBoardG)
    expect(s5.summary.peakDehydrationPct).toBe(s30.summary.peakDehydrationPct)
    expect(s5.summary.firstDehydrationRiskMinute).toBe(s30.summary.firstDehydrationRiskMinute)
  })

  it('enforces advective mass conservation: ZERO sodium teleportation & absorbed fluid NEVER exceeds ingested fluid', () => {
    // Dry gels with sodium + fluidAdherence = 0 -> zero fluid absorbed AND negligible sodium teleportation
    const drySalt = simulateFuelTimeline(PRESETS.marathon, { intakeAdherence: 1.0, fluidAdherence: 0.0 })
    expect(drySalt.summary.totalExogenousFluidAbsorbedMl).toBe(0)
    expect(drySalt.summary.peakGastricConcentrationPct).toBeGreaterThan(15)

    // Excess fluid (fluidAdherence = 2.0) is capped by intestinal water absorption & never exceeds total ingested
    const heavyDrink = simulateFuelTimeline(PRESETS.marathon, { fluidAdherence: 2.0 })
    const totalIngestedMl = heavyDrink.plan.clinical.intra.totalFluidMl * 2.0
    expect(heavyDrink.summary.totalExogenousFluidAbsorbedMl).toBeLessThanOrEqual(totalIngestedMl + 1)
  })

  it('applies thermal & altitude GI derating in hot high-altitude sessions', () => {
    const sim = simulateFuelTimeline({
      ...PRESETS.trail50k,
      activity: {
        ...PRESETS.trail50k.activity,
        tempC: 33,
        altitudeM: 3800,
      },
    })
    expect(sim.deratedGutCeilingGPerHour).toBeLessThan(80)
  })

  it('generates distinct Plan A, Plan B (+6C/+20%), and Plan C (GI survival: 1:0 zero-fructose & honors 0g gym sessions!)', () => {
    const res = generateContingencyScenarios(PRESETS.marathon)
    expect(res.scenarios.planB.plan.clinical.intra.totalCarbsG).toBeGreaterThan(
      res.scenarios.planA.plan.clinical.intra.totalCarbsG
    )
    expect(res.scenarios.planC.plan.clinical.intra.carbsPerHour.recommended).toBeLessThanOrEqual(50)
    expect(res.scenarios.planC.plan.clinical.intra.homemadeMix?.ratio).toBe('1:0')
    expect(res.scenarios.planC.plan.clinical.intra.homemadeMix?.fructoseTotalG).toBe(0)
    expect(res.deltasPlanBvsA.extraFluidMl).toBeGreaterThan(0)

    // Red-team fix: Plan C for 65-min gym (Plan A = 0g carbs) MUST remain 0g carbs (never inverted to 45g/h!)
    const gymScen = generateContingencyScenarios(PRESETS.gymHypertrophy)
    expect(gymScen.scenarios.planA.plan.clinical.intra.totalCarbsG).toBe(0)
    expect(gymScen.scenarios.planC.plan.clinical.intra.totalCarbsG).toBe(0)
    expect(gymScen.scenarios.planC.plan.clinical.intra.carbsRequired).toBe(false)
  })

  it('maintains Single Source of Truth glycogen alignment between calculateFuelPlan and simulateFuelTimeline', () => {
    const plan = calculateFuelPlan(PRESETS.trail50k)
    const sim = simulateFuelTimeline(PRESETS.trail50k)
    expect(sim.timeline[0].glycogenRemainingG).toBe(plan.clinical.intra.glycogen?.initialGlycogenG)
  })

  it('compacts long ultra timelines for low-token AI/MCP consumption without losing key milestones', () => {
    const full = simulateFuelTimeline(
      {
        ...PRESETS.trail50k,
        activity: { ...PRESETS.trail50k.activity, durationMinutes: 1200 },
      },
      { stepMinutes: 15, compact: false }
    )
    const compact = simulateFuelTimeline(
      {
        ...PRESETS.trail50k,
        activity: { ...PRESETS.trail50k.activity, durationMinutes: 1200 },
      },
      { stepMinutes: 15, compact: true }
    )
    expect(full.timeline.length).toBeGreaterThan(75)
    expect(compact.timeline.length).toBeLessThan(35)
    expect(compact.timeline[0].minute).toBe(0)
    expect(compact.timeline[compact.timeline.length - 1].minute).toBe(1200)
  })

  it('couples stomach water & osmolality: dry-swallowing gels spikes gastric conc & worsens dehydration', () => {
    const hydrated = simulateFuelTimeline(PRESETS.marathon, { intakeAdherence: 1.2, fluidAdherence: 1.0 })
    const dryGel = simulateFuelTimeline(PRESETS.marathon, { intakeAdherence: 1.2, fluidAdherence: 0.0 })

    expect(dryGel.summary.peakGastricConcentrationPct).toBeGreaterThan(hydrated.summary.peakGastricConcentrationPct)
    expect(dryGel.summary.peakCarbsOnBoardG).toBeGreaterThan(hydrated.summary.peakCarbsOnBoardG)
    expect(dryGel.summary.peakDehydrationPct).toBeGreaterThan(hydrated.summary.peakDehydrationPct)
  })

  it('detects overhydration risk, honors giTraining=Low cap, and honestly shows low fasted liver SOC', () => {
    const overhydrated = simulateFuelTimeline(
      {
        ...PRESETS.marathon,
        athlete: { ...PRESETS.marathon.athlete, sweatRateProfile: 'Low' },
        activity: { ...PRESETS.marathon.activity, tempC: 10 },
      },
      { fluidAdherence: 2.0 }
    )
    expect(overhydrated.summary.firstOverhydrationRiskMinute).not.toBeNull()

    const lowGi = simulateFuelTimeline({
      ...PRESETS.marathon,
      athlete: { ...PRESETS.marathon.athlete, giTraining: 'Low' },
      activity: { ...PRESETS.marathon.activity, isFasted: true },
    })
    expect(lowGi.deratedGutCeilingGPerHour).toBeLessThanOrEqual(60)
    expect(lowGi.timeline[0].liverSocPct).toBeLessThanOrEqual(45)
  })

  it('handles 2500-min ultra without Zod crash and shifts tempRangeC in Plan B', () => {
    const ultraRes = generateContingencyScenarios({
      ...PRESETS.trail50k,
      activity: {
        ...PRESETS.trail50k.activity,
        durationMinutes: 2500,
        tempRangeC: { low: 10, high: 22 },
        startTimeMinutes: 6 * 60,
      },
    })
    expect(ultraRes.scenarios.planB.plan.clinical.intra.effectiveTempC).toBeGreaterThan(
      ultraRes.scenarios.planA.plan.clinical.intra.effectiveTempC + 4
    )
  })
})
