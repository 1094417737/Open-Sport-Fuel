import { computeGlycogenPools, estimateFfmKg } from '../constants.js'
import type { ProtocolId } from '../evidence.js'
import {
  AthleteProfileSchema,
  type FuelPlanInput,
  type Language,
} from '../schema.js'
import {
  calculateFuelPlan,
  type FuelEngineRuntimeConfig,
  type FuelPlanResult,
} from './plan.js'

export interface MultiDaySessionInput {
  id?: string
  /** 1-based day index (e.g., 1..7) */
  dayIndex: number
  /** Local start hour in [0, 24), e.g., 7.5 for 07:30 (defaults to 8.0) */
  startHourLocal?: number
  activity: FuelPlanInput['activity']
  /** Optional actual carbs eaten between THIS session and the next (defaults to normal balanced refuel) */
  actualRecoveryCarbsG?: number
  /** Optional actual fluid replaced after THIS session in ml (defaults to recommended rehydration) */
  actualRecoveryFluidMl?: number
}

export interface MultiDayDailyIntake {
  dayIndex: number
  totalIntakeKcal: number
}

export interface MultiDayScheduleInput {
  athlete: FuelPlanInput['athlete']
  sessions: MultiDaySessionInput[]
  /** Optional daily dietary energy intake records for IOC REDs Energy Availability (EA) screening */
  dailyIntakes?: MultiDayDailyIntake[]
  protocol?: ProtocolId
  lang?: Language
}

export interface MultiDaySessionOutcome {
  id: string
  dayIndex: number
  startHourLocal: number
  hoursSincePreviousSession: number | null
  hoursUntilNextSession: number
  enteringState: {
    glycogenPct: number
    eimdIndex: number
    carriedFluidDeficitMl: number
    injectedDepletedFlag: boolean
    injectedFatiguedReadiness: boolean
  }
  plan: FuelPlanResult
  exitingState: {
    glycogenPct: number
    eimdIndex: number
    netFluidDeficitMl: number
  }
}

export interface DailySummaryReport {
  dayIndex: number
  sessionCount: number
  totalExerciseKcal: number
  recommendedMinDailyKcalForEa45: number
  recommendedDailyCarbsG: number
  recommendedDailyProteinG: number
  reportedIntakeKcal?: number
  estimatedEnergyAvailabilityKcalPerKgFfm?: number
  redsRiskLevel: 'optimal' | 'suboptimal' | 'critical_low_ea' | 'unassessed'
  alerts: string[]
}

export interface MultiDayScheduleResult {
  ffmKg: number
  sessionCount: number
  daySpan: number
  sessions: MultiDaySessionOutcome[]
  dailySummaries: DailySummaryReport[]
  scheduleAlerts: string[]
}

/**
 * P1-5: 48h–7-Day Rolling Physiological State & Periodization Engine.
 *
 * Propagates real cross-session physiological carryover:
 * - Glycogen resynthesis kinetics (~5-7%/h with optimal refuel, impaired ~30% for 24-48h under high EIMD per Costill 1990).
 * - Exponential EIMD decay (~36-48h time constant) across consecutive hard/downhill days.
 * - Unreplaced post-session fluid deficits rolling into next session's `baselineFluidDeficitMl`.
 * - Daily IOC REDs (2023) Energy Availability screening: `EA = (Intake - ExerciseKcal) / FFM` (<30 kcal/kg FFM/d critical).
 */
export function planMultiDaySchedule(
  input: MultiDayScheduleInput,
  engineConfig?: FuelEngineRuntimeConfig
): MultiDayScheduleResult {
  if (!input.sessions || input.sessions.length === 0) {
    throw new Error('planMultiDaySchedule() requires at least 1 session.')
  }
  if (input.sessions.length > 64) {
    throw new Error('planMultiDaySchedule() supports at most 64 sessions.')
  }

  const parsedAthlete = AthleteProfileSchema.parse(input.athlete)
  const ffmKg = estimateFfmKg(parsedAthlete.weightKg, {
    bodyFatPct: parsedAthlete.bodyFatPct,
    heightCm: parsedAthlete.heightCm,
    sex: parsedAthlete.sex,
    ageYears: parsedAthlete.ageYears,
  })
  const basePools = computeGlycogenPools(parsedAthlete.weightKg, {
    carbLoaded: false,
    isFasted: false,
    sex: parsedAthlete.sex,
    bodyFatPct: parsedAthlete.bodyFatPct,
    heightCm: parsedAthlete.heightCm,
    ageYears: parsedAthlete.ageYears,
  })
  const refGlycogenG = Math.max(250, basePools.referenceTotalG)

  // Validate session time bounds & sort chronologically by (dayIndex, startHourLocal)
  const ordered = input.sessions
    .map((s, idx) => {
      if (!Number.isInteger(s.dayIndex) || s.dayIndex < 1) {
        throw new Error(`Session #${idx + 1} dayIndex must be a positive integer (>= 1).`)
      }
      const startHourLocal =
        s.startHourLocal ?? (s.activity.startTimeMinutes !== undefined ? s.activity.startTimeMinutes / 60 : 8)
      if (!Number.isFinite(startHourLocal) || startHourLocal < 0 || startHourLocal >= 24) {
        throw new Error(`Session #${idx + 1} startHourLocal must be finite in [0, 24).`)
      }
      if (s.actualRecoveryCarbsG !== undefined && (!Number.isFinite(s.actualRecoveryCarbsG) || s.actualRecoveryCarbsG < 0)) {
        throw new Error(`Session #${idx + 1} actualRecoveryCarbsG must be a non-negative finite number.`)
      }
      if (s.actualRecoveryFluidMl !== undefined && (!Number.isFinite(s.actualRecoveryFluidMl) || s.actualRecoveryFluidMl < 0)) {
        throw new Error(`Session #${idx + 1} actualRecoveryFluidMl must be a non-negative finite number.`)
      }
      return {
        ...s,
        id: s.id ?? `day${s.dayIndex}_session${idx + 1}`,
        startHourLocal,
      }
    })
    .sort((a, b) => a.dayIndex * 24 + a.startHourLocal - (b.dayIndex * 24 + b.startHourLocal))

  const minDay = Math.min(...ordered.map((s) => s.dayIndex))
  const maxDay = Math.max(...ordered.map((s) => s.dayIndex))
  if (maxDay - minDay > 30) {
    throw new Error('planMultiDaySchedule() supports a maximum span of 31 days (maxDay - minDay <= 30).')
  }

  let rollingGlycogenG = refGlycogenG
  let rollingEimd = 0
  let rollingFluidDeficitMl = 0
  let prevEndAbsHours: number | null = null
  let prevSessionSpec: (typeof ordered)[number] | null = null
  let prevPlan: FuelPlanResult | null = null

  const sessionOutcomes: MultiDaySessionOutcome[] = []
  const scheduleAlerts = new Set<string>()

  for (let i = 0; i < ordered.length; i++) {
    const s = ordered[i]
    const startAbsHours = (s.dayIndex - 1) * 24 + s.startHourLocal
    const endAbsHours = startAbsHours + s.activity.durationMinutes / 60

    // Look ahead to next session to populate realistic `hoursUntilNextSession`
    let hoursUntilNext = s.activity.hoursUntilNextSession ?? 24
    if (i < ordered.length - 1) {
      const next = ordered[i + 1]
      const nextStartAbsHours = (next.dayIndex - 1) * 24 + next.startHourLocal
      const gapNext = Math.max(1, Math.min(72, Math.round((nextStartAbsHours - endAbsHours) * 10) / 10))
      hoursUntilNext = s.activity.hoursUntilNextSession ?? gapNext
    }

    // Apply inter-session recovery physics from previous session -> current session
    let hoursSincePrev: number | null = null
    if (prevEndAbsHours !== null && prevSessionSpec && prevPlan && prevPlan.meta.applicability !== 'not_applicable_medical_referral') {
      const rawGapHours = startAbsHours - prevEndAbsHours
      if (rawGapHours < 0) {
        scheduleAlerts.add('OVERLAPPING_SESSIONS_DETECTED')
      }
      const gapHours = Math.max(0, rawGapHours)
      hoursSincePrev = Math.round(gapHours * 10) / 10

      if (gapHours > 0) {
        // 1. EIMD inflammation decays exponentially (~42h time constant; Costill 1990 24-48h window)
        const eimdImpairmentFactor = rollingEimd >= 0.5 ? 0.72 : rollingEimd >= 0.3 ? 0.86 : 1.0
        rollingEimd = Math.round(rollingEimd * Math.exp(-gapHours / 42) * 100) / 100

        // 2. Glycogen resynthesis during recovery gap (accounts for ~3.5 g/h basal obligate brain/CNS glucose oxidation!)
        const maxPhysioRateGPerHour = parsedAthlete.weightKg * 1.0 * eimdImpairmentFactor
        const basalGlucoseUseG = gapHours * 3.5
        let resynthesizedG: number
        if (prevSessionSpec.actualRecoveryCarbsG !== undefined) {
          const netSurplusCarbsG = prevSessionSpec.actualRecoveryCarbsG - basalGlucoseUseG
          if (netSurplusCarbsG >= 0) {
            resynthesizedG = Math.min(
              netSurplusCarbsG * 0.75 * eimdImpairmentFactor,
              maxPhysioRateGPerHour * gapHours
            )
          } else {
            // Severe inter-session carb starvation draws hepatic glycogen further down
            resynthesizedG = Math.max(-refGlycogenG * 0.2, netSurplusCarbsG * 0.5)
          }
        } else {
          const effectiveEatingHours = Math.min(gapHours, Math.max(1, gapHours * 0.65))
          resynthesizedG = Math.min(
            parsedAthlete.weightKg * 0.45 * effectiveEatingHours * eimdImpairmentFactor,
            maxPhysioRateGPerHour * gapHours
          )
        }
        rollingGlycogenG = Math.max(refGlycogenG * 0.08, Math.min(refGlycogenG, rollingGlycogenG + resynthesizedG))

        // 3. Fluid deficit recovery carryover (Shirreffs & Maughan ~70% retention efficiency)
        if (prevSessionSpec.actualRecoveryFluidMl !== undefined) {
          const netRetainedMl = prevSessionSpec.actualRecoveryFluidMl * 0.72
          rollingFluidDeficitMl = Math.max(0, Math.round(rollingFluidDeficitMl - netRetainedMl))
        } else {
          const recoveryFrac = gapHours >= 12 ? 0.92 : gapHours >= 6 ? 0.78 : 0.60
          rollingFluidDeficitMl = Math.max(0, Math.round(rollingFluidDeficitMl * (1 - recoveryFrac)))
        }
      }
    }

    const enteringGlycogenPct = Math.round((rollingGlycogenG / refGlycogenG) * 100)
    const enteringEimd = rollingEimd
    const rawEnteringFluidMl = Math.max(s.activity.baselineFluidDeficitMl ?? 0, rollingFluidDeficitMl)
    const enteringCarriedFluidMl = Math.min(8000, Math.max(0, rawEnteringFluidMl))
    if (rawEnteringFluidMl > 8000) {
      scheduleAlerts.add('CRITICAL_MULTIDAY_DEHYDRATION_CAP')
    }
    const injectedDepletedFlag = Boolean(s.activity.baselineGlycogenDepleted) || enteringGlycogenPct < 72
    const injectedFatiguedReadiness =
      parsedAthlete.readiness === 'fatigued' || enteringGlycogenPct < 60 || enteringEimd >= 0.65

    if (enteringGlycogenPct < 65) {
      scheduleAlerts.add('CUMULATIVE_GLYCOGEN_DEPLETION_CARRYOVER')
    }
    if (enteringEimd >= 0.65) {
      scheduleAlerts.add('CUMULATIVE_EIMD_RECOVERY_IMPAIRMENT')
    }
    if (enteringCarriedFluidMl >= 600) {
      scheduleAlerts.add('CARRIED_HYPOHYDRATION_DEFICIT')
    }

    const sessionPlan = calculateFuelPlan(
      {
        athlete: {
          ...input.athlete,
          ...(injectedFatiguedReadiness ? { readiness: 'fatigued' as const } : {}),
        },
        activity: {
          ...s.activity,
          startTimeMinutes: s.activity.startTimeMinutes ?? Math.round(s.startHourLocal * 60) % 1440,
          hoursUntilNextSession: hoursUntilNext,
          baselineGlycogenDepleted: injectedDepletedFlag,
          baselineFluidDeficitMl: enteringCarriedFluidMl,
        },
        protocol: input.protocol ?? 'consensus-acsm-2016',
        lang: input.lang ?? 'zh',
      },
      engineConfig
    )

    if (sessionPlan.meta.applicability === 'not_applicable_medical_referral') {
      scheduleAlerts.add('MEDICAL_EXCLUSION_DO_NOT_USE')
    } else {
      // Update exiting physiological state
      const burnedCarbsG = Math.round(sessionPlan.clinical.intra.estimatedCarbKcalTotal / 4.1)
      const exoOxidizedG = Math.min(burnedCarbsG * 0.7, sessionPlan.clinical.intra.totalCarbsG * 0.85)
      const endogenousDrawG = Math.max(0, burnedCarbsG - exoOxidizedG)
      rollingGlycogenG = Math.max(refGlycogenG * 0.08, rollingGlycogenG - endogenousDrawG)
      // Monotonic probabilistic EIMD accumulation (never artificially lowers existing severe DOMS during an easy jog!)
      const sessionDurH = s.activity.durationMinutes / 60
      const decayedEimd = enteringEimd * Math.exp(-sessionDurH / 42)
      rollingEimd = Math.min(
        1.0,
        Math.round((1 - (1 - decayedEimd) * (1 - sessionPlan.clinical.post.eimdIndex)) * 100) / 100
      )
      rollingFluidDeficitMl = Math.max(0, sessionPlan.clinical.post.estimatedNetFluidDeficitMl)
    }

    sessionOutcomes.push({
      id: s.id,
      dayIndex: s.dayIndex,
      startHourLocal: s.startHourLocal,
      hoursSincePreviousSession: hoursSincePrev,
      hoursUntilNextSession: hoursUntilNext,
      enteringState: {
        glycogenPct: enteringGlycogenPct,
        eimdIndex: enteringEimd,
        carriedFluidDeficitMl: enteringCarriedFluidMl,
        injectedDepletedFlag,
        injectedFatiguedReadiness,
      },
      plan: sessionPlan,
      exitingState: {
        glycogenPct: Math.round((rollingGlycogenG / refGlycogenG) * 100),
        eimdIndex: rollingEimd,
        netFluidDeficitMl: rollingFluidDeficitMl,
      },
    })

    prevEndAbsHours = prevEndAbsHours === null ? endAbsHours : Math.max(prevEndAbsHours, endAbsHours)
    prevSessionSpec = s
    prevPlan = sessionPlan
  }

  // Daily rollups + IOC REDs (2023) Energy Availability screening (strictly using Net EEE = gross - BMR!)
  const intakeMap = new Map<number, number>()
  for (const d of input.dailyIntakes ?? []) {
    if (Number.isInteger(d.dayIndex) && Number.isFinite(d.totalIntakeKcal) && d.totalIntakeKcal >= 0) {
      intakeMap.set(d.dayIndex, d.totalIntakeKcal)
    }
  }

  const dailySummaries: DailySummaryReport[] = []
  const isMedicalExcluded = sessionOutcomes.some(
    (o) => o.plan.meta.applicability === 'not_applicable_medical_referral'
  )

  for (let day = minDay; day <= maxDay; day++) {
    const daySessions = sessionOutcomes.filter((o) => o.dayIndex === day)
    // Net Exercise Energy Expenditure (EEE = gross exercise kcal - resting BMR during exercise, IOC REDs 2023!)
    const totalExerciseKcal = daySessions.reduce(
      (sum, o) => sum + Math.max(0, o.plan.expenditure.estimatedKcalTotal - o.plan.expenditure.bmrKcalTotal),
      0
    )
    // Optimal EA >= 45 kcal / kg FFM / day (IOC REDs 2023)
    const recommendedMinDailyKcalForEa45 = isMedicalExcluded ? 0 : Math.round(ffmKg * 45 + totalExerciseKcal)

    // Daily carbohydrate target scales with daily exercise load (ACSM 2016: 3-10 g/kg/d)
    const totalExerciseHours = daySessions.reduce((sum, o) => sum + o.plan.meta.durationMinutes / 60, 0)
    const carbGPerKgDay =
      totalExerciseHours >= 4 ? 9.0 : totalExerciseHours >= 2.5 ? 7.5 : totalExerciseHours >= 1 ? 5.5 : 4.0
    const recommendedDailyCarbsG = isMedicalExcluded ? 0 : Math.round(parsedAthlete.weightKg * carbGPerKgDay)

    const maxDailyProteinG = isMedicalExcluded
      ? 0
      : daySessions.length > 0
        ? Math.max(...daySessions.map((o) => o.plan.clinical.post.dailyProteinTargetG.recommended))
        : Math.round(parsedAthlete.weightKg * 1.4)

    const reportedIntakeKcal = intakeMap.get(day)
    let ea: number | undefined
    let redsRiskLevel: DailySummaryReport['redsRiskLevel'] = 'unassessed'
    const alerts: string[] = []
    if (isMedicalExcluded) alerts.push('MEDICAL_EXCLUSION_DO_NOT_USE')

    if (!isMedicalExcluded && reportedIntakeKcal !== undefined) {
      ea = Math.round(((reportedIntakeKcal - totalExerciseKcal) / Math.max(25, ffmKg)) * 10) / 10
      if (ea < 30) {
        redsRiskLevel = 'critical_low_ea'
        alerts.push('REDS_LOW_ENERGY_AVAILABILITY_RISK')
        scheduleAlerts.add('REDS_LOW_ENERGY_AVAILABILITY_RISK')
      } else if (ea < 45) {
        redsRiskLevel = 'suboptimal'
        alerts.push('SUBOPTIMAL_ENERGY_AVAILABILITY')
      } else {
        redsRiskLevel = 'optimal'
      }
    }

    if (!isMedicalExcluded && daySessions.length >= 2) {
      alerts.push('TWICE_A_DAY_RAPID_REFUEL_PRIORITY')
    }

    dailySummaries.push({
      dayIndex: day,
      sessionCount: daySessions.length,
      totalExerciseKcal,
      recommendedMinDailyKcalForEa45,
      recommendedDailyCarbsG,
      recommendedDailyProteinG: maxDailyProteinG,
      ...(reportedIntakeKcal !== undefined ? { reportedIntakeKcal } : {}),
      ...(ea !== undefined ? { estimatedEnergyAvailabilityKcalPerKgFfm: ea } : {}),
      redsRiskLevel,
      alerts,
    })
  }

  return {
    ffmKg: Math.round(ffmKg * 10) / 10,
    sessionCount: sessionOutcomes.length,
    daySpan: maxDay - minDay + 1,
    sessions: sessionOutcomes,
    dailySummaries,
    scheduleAlerts: Array.from(scheduleAlerts),
  }
}
