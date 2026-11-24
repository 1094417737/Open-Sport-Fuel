import type { FuelEngineRuntimeConfig, FuelPlanResult } from '../engine/plan.js'
import { FuelPlanInputSchema, type FuelPlanInput } from '../schema.js'
import { simulateFuelTimeline, type BmsSimulationResult } from './bms-simulation.js'

export interface ScenarioCard {
  id: 'plan_a_baseline' | 'plan_b_heat_or_slowdown' | 'plan_c_gi_survival'
  triggerCode: string
  plan: FuelPlanResult
  bmsSummary: BmsSimulationResult['summary']
  reserves: BmsSimulationResult['reserves']
}

export interface ContingencyScenariosResult {
  scenarios: {
    planA: ScenarioCard
    planB: ScenarioCard
    planC: ScenarioCard
  }
  deltasPlanBvsA: {
    extraCarbsG: number
    extraFluidMl: number
    extraSodiumMg: number
  }
}

/**
 * F1 Race Strategy Plan A / B / C What-If Stress Testing (v0.3).
 *
 * Fixes:
 * - Plan C respects `carbsNeeded === false` -> strictly `0 g/h` (NEVER feeds 30g/h to a nauseous gym athlete!).
 * - Plan C uses `homemadeRatio: '1:0'` (zero fructose, truly low-FODMAP!) when `survivalCap <= 50 g/h`!
 */
export function generateContingencyScenarios(
  rawInput: FuelPlanInput,
  engineConfig?: FuelEngineRuntimeConfig
): ContingencyScenariosResult {
  const input = FuelPlanInputSchema.parse(rawInput)

  const bmsA = simulateFuelTimeline(input, { engineConfig })

  const stressTempC = Math.min(55, input.activity.tempC + 6)
  const stressDurationMin = Math.min(2880, Math.round(input.activity.durationMinutes * 1.2))
  const shiftedTempRangeC = input.activity.tempRangeC
    ? {
        low: Math.min(55, input.activity.tempRangeC.low + 6),
        high: Math.min(60, input.activity.tempRangeC.high + 6),
      }
    : undefined

  const planBInput: FuelPlanInput = {
    ...input,
    activity: {
      ...input.activity,
      tempC: stressTempC,
      tempRangeC: shiftedTempRangeC,
      durationMinutes: stressDurationMin,
    },
  }
  const bmsB = simulateFuelTimeline(planBInput, { engineConfig })

  const carbsNeeded = bmsA.plan.clinical.intra.carbsRequired
  const survivalCap = carbsNeeded
    ? Math.min(50, Math.max(0, bmsA.plan.clinical.intra.carbsPerHour.recommended))
    : 0
  const planCInput: FuelPlanInput = {
    ...input,
    athlete: {
      ...input.athlete,
      giTraining: 'Low',
      dietaryPreference: 'low_fodmap',
      dietaryRestrictions: Array.from(new Set([...(input.athlete.dietaryRestrictions ?? []), 'low_fodmap' as const])),
      calibration: input.athlete.calibration
        ? {
            ...input.athlete.calibration,
            gutCarbCapGPerHour: Math.min(50, input.athlete.calibration.gutCarbCapGPerHour ?? 50),
          }
        : undefined,
    },
    activity: {
      ...input.activity,
      customCarbTargetGPerHour: survivalCap,
      // Always enforce 1:0 pure glucose/maltodextrin (zero high-FODMAP fructose!) when carbs > 0 in GI survival mode
      homemadeRatio: survivalCap > 0 ? '1:0' : undefined,
      fuelForm: 'liquid',
    },
  }
  const bmsC = simulateFuelTimeline(planCInput, { engineConfig })

  const extraCarbsG = Math.max(0, bmsB.plan.clinical.intra.totalCarbsG - bmsA.plan.clinical.intra.totalCarbsG)
  const extraFluidMl = Math.max(0, bmsB.plan.clinical.intra.totalFluidMl - bmsA.plan.clinical.intra.totalFluidMl)
  const extraSodiumMg = Math.max(0, bmsB.plan.clinical.intra.totalSodiumMg - bmsA.plan.clinical.intra.totalSodiumMg)

  return {
    scenarios: {
      planA: {
        id: 'plan_a_baseline',
        triggerCode: 'NOMINAL_CONDITIONS',
        plan: bmsA.plan,
        bmsSummary: bmsA.summary,
        reserves: bmsA.reserves,
      },
      planB: {
        id: 'plan_b_heat_or_slowdown',
        triggerCode: 'HEAT_SPIKE_6C_OR_SLOWDOWN_20PCT',
        plan: bmsB.plan,
        bmsSummary: bmsB.summary,
        reserves: bmsB.reserves,
      },
      planC: {
        id: 'plan_c_gi_survival',
        triggerCode: 'GI_DISTRESS_NAUSEA_OR_SLOSHING',
        plan: bmsC.plan,
        bmsSummary: bmsC.summary,
        reserves: bmsC.reserves,
      },
    },
    deltasPlanBvsA: { extraCarbsG, extraFluidMl, extraSodiumMg },
  }
}
