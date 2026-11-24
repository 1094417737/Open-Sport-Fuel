import {
  buildSportCatalog,
  resolveSport,
  validateSportDefinition,
  type MetabolicArchetype,
  type SportDefinition,
} from '../archetypes.js'
import { PROTOCOLS, type EvidenceProtocol } from '../evidence.js'
import {
  FuelPlanInputSchema,
  type AthleteProfile,
  type CalibrationState,
  type FuelingManifestItem,
  type FuelPlanInput,
  type Language,
  type SessionFeedback,
} from '../schema.js'
import {
  updateCalibrationState,
  type CalibrationUpdateResult,
} from './calibration.js'
import {
  planCourseCheckpoints,
  type CourseFuelPlanResult,
  type CoursePlanInput,
} from './course-planner.js'
import {
  planMultiDaySchedule,
  type MultiDayScheduleInput,
  type MultiDayScheduleResult,
} from './multi-day.js'
import {
  calculateFuelPlan,
  type FuelEngineRuntimeConfig,
  type FuelPlanPlugin,
  type FuelPlanResult,
} from './plan.js'
import {
  verifyFuelingManifest,
  type ManifestVerificationResult,
} from './verifier.js'

export interface FuelEngineConfig {
  /** Tenant-isolated custom sport definitions (ZERO global mutable state!) */
  sports?: readonly SportDefinition[]
  /** Optional custom or overridden protocol packs */
  protocols?: Record<string, EvidenceProtocol>
  /** Optional declarative guardrail plugins */
  plugins?: readonly FuelPlanPlugin[]
}

export interface EngineCalibrateInput {
  previousState?: Partial<CalibrationState>
  feedback: SessionFeedback
  athlete?: Pick<AthleteProfile, 'giTraining' | 'sweatSodiumProfile'> &
    Partial<Pick<AthleteProfile, 'heatAcclimated'>>
  protocol?: string
  lang?: Language
  nowIso?: string
}

export interface FuelValidationIssue {
  path: string
  message: string
}

export type SafeFuelPlanResult =
  | { success: true; data: FuelPlanResult }
  | {
      success: false
      error: {
        code: 'INVALID_INPUT'
        message: string
        issues: FuelValidationIssue[]
      }
    }

export interface FuelEngine {
  readonly sports: readonly SportDefinition[]
  readonly protocols: Readonly<Record<string, EvidenceProtocol>>
  readonly runtimeConfig: FuelEngineRuntimeConfig
  plan(input: FuelPlanInput): FuelPlanResult
  /** Non-throwing validation + planning wrapper for UI forms & HTTP APIs */
  safePlan(input: unknown): SafeFuelPlanResult
  planCourse(input: CoursePlanInput): CourseFuelPlanResult
  planMultiDay(input: MultiDayScheduleInput): MultiDayScheduleResult
  verify(plan: FuelPlanResult, items: readonly FuelingManifestItem[]): ManifestVerificationResult
  /** Updates personal calibration while honoring custom engine `sports` and `protocols` */
  calibrate(input: EngineCalibrateInput): CalibrationUpdateResult
  resolveSport(sportInput: string, archetypeOverride?: MetabolicArchetype, customMet?: number): SportDefinition
  listSports(): SportDefinition[]
}

/**
 * Paradigm 5: Immutable, Multi-Tenant Pure Functional Engine Factory.
 *
 * Eliminates process-global mutable sport registries (`customSportRegistry`), preventing
 * cross-tenant security poisoning and parallel test contamination.
 */
export function createFuelEngine(config: FuelEngineConfig = {}): FuelEngine {
  const validatedCustom = (config.sports ?? []).map(validateSportDefinition)
  const mergedProtocols: Record<string, EvidenceProtocol> = {
    ...PROTOCOLS,
    ...(config.protocols ?? {}),
  }
  const plugins = config.plugins ? [...config.plugins] : []
  const frozenCatalog = Object.freeze(buildSportCatalog(validatedCustom))
  const runtimeConfig: FuelEngineRuntimeConfig = Object.freeze({
    sports: validatedCustom,
    protocols: mergedProtocols,
    plugins,
  })

  return Object.freeze({
    sports: frozenCatalog,
    protocols: Object.freeze(mergedProtocols),
    runtimeConfig,
    plan(input: FuelPlanInput): FuelPlanResult {
      return calculateFuelPlan(input, runtimeConfig)
    },
    safePlan(input: unknown): SafeFuelPlanResult {
      const parsed = FuelPlanInputSchema.safeParse(input)
      if (!parsed.success) {
        const issues: FuelValidationIssue[] = parsed.error.issues.map((iss) => ({
          path: iss.path.join('.') || '<root>',
          message: iss.message,
        }))
        return {
          success: false,
          error: {
            code: 'INVALID_INPUT',
            message: issues.map((i) => `${i.path}: ${i.message}`).join('; '),
            issues,
          },
        }
      }
      return {
        success: true,
        data: calculateFuelPlan(parsed.data, runtimeConfig),
      }
    },
    planCourse(input: CoursePlanInput): CourseFuelPlanResult {
      return planCourseCheckpoints(input, runtimeConfig)
    },
    planMultiDay(input: MultiDayScheduleInput): MultiDayScheduleResult {
      return planMultiDaySchedule(input, runtimeConfig)
    },
    verify(plan: FuelPlanResult, items: readonly FuelingManifestItem[]): ManifestVerificationResult {
      return verifyFuelingManifest(plan, items)
    },
    calibrate(input: EngineCalibrateInput): CalibrationUpdateResult {
      return updateCalibrationState(
        input.previousState,
        input.feedback,
        input.athlete,
        input.protocol ?? 'consensus-acsm-2016',
        input.lang ?? 'zh',
        input.nowIso,
        runtimeConfig
      )
    },
    resolveSport(sportInput: string, archetypeOverride?: MetabolicArchetype, customMet?: number): SportDefinition {
      return resolveSport(sportInput, archetypeOverride, customMet, validatedCustom)
    },
    listSports(): SportDefinition[] {
      return [...frozenCatalog]
    },
  })
}
