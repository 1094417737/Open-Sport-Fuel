import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  ActivityInputSchema,
  ActivityOverrideSchema,
  ARCHETYPE_META,
  AthleteOverrideSchema,
  AthleteProfileSchema,
  CalibrationStateSchema,
  CITATIONS,
  createFuelEngine,
  FuelingManifestItemSchema,
  LanguageSchema,
  ProtocolIdSchema,
  PROTOCOLS,
  SDK_VERSION,
  SessionFeedbackSchema,
  type FuelEngine,
  type FuelPlanInput,
  type FuelPlanResult,
} from '@open-sport-fuel/core'
import {
  generateContingencyScenarios,
  simulateFuelTimeline,
} from '@open-sport-fuel/core/sim'
import {
  BUILTIN_CATALOGS,
  mapFuelPlanToPractical,
  solvePortionStrategies,
} from '@open-sport-fuel/portions'
import {
  fromOpenWearablesBundle,
  toCanonicalWearableIR,
  type OpenWearablesBundle,
} from '@open-sport-fuel/adapters'

const PortionCatalogIdSchema = z.enum([
  'hand_portions',
  'chinese_daily',
  'convenience_store',
  'sports_fuel',
])

const WearableSourceSchema = z.enum(['open-wearables', 'garmin', 'strava', 'zepp'])
const PlanIncludeSchema = z.enum(['portions', 'portion_options'])
const DetailLevelSchema = z.enum(['compact', 'full'])

const WearableInputSchema = z.object({
  source: WearableSourceSchema,
  payload: z.record(z.unknown()).optional(),
  openWearablesBundle: z
    .object({
      workout: z.record(z.unknown()),
      recovery: z.record(z.unknown()).optional(),
      profile: z.record(z.unknown()).optional(),
    })
    .optional(),
  maxHrBpm: z.number().min(100).max(230).optional(),
  ageYears: z.number().min(10).max(100).optional(),
  ambientTempC: z.number().min(-30).max(55).optional(),
  tempSensorSource: z.enum(['wrist_watch', 'head_unit', 'external_tempe', 'weather_api']).optional(),
  durationMode: z.enum(['moving', 'elapsed']).optional(),
  fallbackTempC: z.number().min(-30).max(55).optional(),
  utcOffsetMinutes: z.number().int().min(-720).max(840).optional(),
})

function safeToolResult(fn: () => unknown) {
  try {
    const data = fn()
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(data) }],
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return {
      isError: true,
      content: [{ type: 'text' as const, text: JSON.stringify({ error: message }) }],
    }
  }
}

/**
 * Strips `undefined` keys from an override object so spreading over wearable telemetry
 * never overwrites populated fields with `undefined`.
 */
function stripUndefined<T extends Record<string, unknown>>(obj?: T): Partial<T> {
  if (!obj) return {}
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) clean[k] = v
  }
  return clean as Partial<T>
}

interface MergedPlanResolution {
  planInput: FuelPlanInput
  wearableTelemetry?: {
    source: string
    timezoneResolution: string
    tempReliability: string
    telemetryWarnings: string[]
  }
}

function resolveMergedPlanInput(args: {
  athlete?: z.infer<typeof AthleteOverrideSchema>
  activity?: z.infer<typeof ActivityOverrideSchema>
  wearable?: z.infer<typeof WearableInputSchema>
  protocol?: z.infer<typeof ProtocolIdSchema>
  lang?: z.infer<typeof LanguageSchema>
}): MergedPlanResolution {
  let mergedAthlete: Record<string, unknown> | undefined = args.athlete
    ? stripUndefined(args.athlete)
    : undefined
  let mergedActivity: Record<string, unknown> | undefined = args.activity
    ? stripUndefined(args.activity)
    : undefined
  let wearableTelemetry: MergedPlanResolution['wearableTelemetry']

  if (args.wearable) {
    const ctx = {
      maxHrBpm: args.wearable.maxHrBpm,
      ageYears: args.wearable.ageYears,
      ambientTempC: args.wearable.ambientTempC,
      tempSensorSource: args.wearable.tempSensorSource,
      durationMode: args.wearable.durationMode,
      fallbackTempC: args.wearable.fallbackTempC,
      utcOffsetMinutes: args.wearable.utcOffsetMinutes,
    }
    if (args.wearable.openWearablesBundle) {
      const bundled = fromOpenWearablesBundle(
        args.wearable.openWearablesBundle as unknown as OpenWearablesBundle,
        ctx
      )
      const ir = toCanonicalWearableIR(
        'open-wearables',
        args.wearable.openWearablesBundle.workout,
        ctx
      )
      wearableTelemetry = {
        source: ir.source,
        timezoneResolution: ir.timezoneResolution,
        tempReliability: ir.tempReliability,
        telemetryWarnings: ir.telemetryWarnings,
      }
      mergedAthlete = {
        ...bundled.athlete,
        ...(mergedAthlete ?? {}),
      }
      mergedActivity = {
        ...bundled.activity,
        ...(mergedActivity ?? {}),
      }
    } else if (args.wearable.payload) {
      const ir = toCanonicalWearableIR(args.wearable.source, args.wearable.payload, ctx)
      wearableTelemetry = {
        source: ir.source,
        timezoneResolution: ir.timezoneResolution,
        tempReliability: ir.tempReliability,
        telemetryWarnings: ir.telemetryWarnings,
      }
      mergedActivity = {
        ...ir.activity,
        ...(mergedActivity ?? {}),
      }
    }
  }

  if (!mergedAthlete || !mergedActivity) {
    throw new Error(
      'Provide both `athlete` and `activity` (or supply `wearable.openWearablesBundle` / `wearable.payload` with `athlete`).'
    )
  }

  const parsedAthlete = AthleteProfileSchema.parse(mergedAthlete)
  const parsedActivity = ActivityInputSchema.parse(mergedActivity)

  return {
    planInput: {
      athlete: parsedAthlete,
      activity: parsedActivity,
      protocol: args.protocol ?? 'consensus-acsm-2016',
      lang: args.lang ?? 'zh',
    },
    ...(wearableTelemetry ? { wearableTelemetry } : {}),
  }
}

function formatPlanForDetailLevel(
  plan: FuelPlanResult,
  detailLevel: 'compact' | 'full'
): Record<string, unknown> {
  if (detailLevel === 'full') {
    return { ...plan }
  }
  const { aliases: _dropAliases, ...compactSport } = plan.meta.sport
  return {
    meta: {
      ...plan.meta,
      sport: compactSport,
    },
    expenditure: plan.expenditure,
    clinical: plan.clinical,
    envelope: plan.envelope,
    warnings: plan.warnings,
    citationIds: plan.citations.map((c) => c.id),
  }
}

export interface CreateMcpServerOptions {
  /** Optional custom immutable FuelEngine (for tenant-specific sports, protocols, or guardrail plugins) */
  engine?: FuelEngine
}

/**
 * Creates the modern Open-Sport-Fuel MCP server (v0.4.0):
 * - 3 MCP Resources (`osf://catalog/sports`, `osf://catalog/protocols`, `osf://citations`) — zero tool-call token tax.
 * - 6 Orthogonal Compact Tools:
 *   1. `fuel_plan`: Deterministic Pre/Intra/Post clinical plan + `ClinicalEnvelope` + optional practical portions + wearable telemetry audit.
 *   2. `fuel_verify`: Deterministic clinical verifier (`verifyFuelingManifest`) for LLM creative meal self-correction loops.
 *   3. `fuel_course`: GPX or manual checkpoint aid-station segment fueling planner.
 *   4. `fuel_multiday`: 48h-7d rolling glycogen, EIMD, fluid carryover & IOC REDs Energy Availability planner.
 *   5. `fuel_simulate`: On-demand 3-compartment advective BMS ODE simulation and/or F1 Plan A/B/C contingencies.
 *   6. `fuel_calibrate`: Covariate-inverting, indoor-isolated bidirectional sweat/gut/sodium calibration state machine.
 */
export function createOpenSportFuelMcpServer(options: CreateMcpServerOptions = {}): McpServer {
  const engine = options.engine ?? createFuelEngine()
  const server = new McpServer({
    name: 'open-sport-fuel',
    version: SDK_VERSION,
  })

  // ---------------------------------------------------------------------------
  // MCP Resources (read-only static catalogs & audited evidence)
  // ---------------------------------------------------------------------------
  server.registerResource(
    'sports-catalog',
    'osf://catalog/sports',
    {
      title: 'Open-Sport-Fuel Bounded Sports & Archetypes Catalog',
      description:
        'Evidence-bounded 12-sport Tier-1/Tier-2 catalog, metabolic archetypes, and built-in portion catalog IDs.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const sports = engine.listSports()
      const payload = {
        sdkVersion: SDK_VERSION,
        scopePolicy: 'bounded_tier1_consensus_plus_tier2_wearable_core',
        archetypes: Object.values(ARCHETYPE_META),
        portionCatalogIds: Object.keys(BUILTIN_CATALOGS),
        sportsCount: sports.length,
        sports: sports.map((s) => ({
          id: s.id,
          nameEn: s.nameEn,
          nameZh: s.nameZh,
          supportTier: s.supportTier,
          archetype: s.archetype,
          locomotion: s.locomotion,
          windowModel: s.windowModel,
          defaultMet: s.defaultMet,
          traits: s.traits ?? [],
          consensusCitationIds: s.consensusCitationIds ?? [],
        })),
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(payload),
          },
        ],
      }
    }
  )

  server.registerResource(
    'protocols-catalog',
    'osf://catalog/protocols',
    {
      title: 'Open-Sport-Fuel Evidence Protocols',
      description: 'Versioned clinical consensus and research protocol definitions.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify({
            sdkVersion: SDK_VERSION,
            protocols: Object.values(engine.protocols ?? PROTOCOLS),
          }),
        },
      ],
    })
  )

  server.registerResource(
    'citations-registry',
    'osf://citations',
    {
      title: 'Open-Sport-Fuel Audited Evidence Citations',
      description: 'Peer-reviewed international federation consensus statements and physiological citations.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify({
            sdkVersion: SDK_VERSION,
            count: Object.keys(CITATIONS).length,
            citations: Object.values(CITATIONS),
          }),
        },
      ],
    })
  )

  // ---------------------------------------------------------------------------
  // Tool 1: fuel_plan
  // ---------------------------------------------------------------------------
  server.registerTool(
    'fuel_plan',
    {
      title: 'Calculate Clinical Fueling Plan',
      description:
        'Calculate a deterministic, mass-conserving Pre/Intra/Post sports fueling plan with a ClinicalEnvelope and uncertainty bounds. Accepts direct { athlete, activity } OR wearable payloads/bundles with default-free partial overrides.',
      inputSchema: {
        athlete: AthleteOverrideSchema.optional(),
        activity: ActivityOverrideSchema.optional(),
        wearable: WearableInputSchema.optional(),
        protocol: ProtocolIdSchema.optional().default('consensus-acsm-2016'),
        lang: LanguageSchema.optional().default('zh'),
        detailLevel: DetailLevelSchema.optional().default('compact'),
        include: z.array(PlanIncludeSchema).optional().default(['portions']),
        mealCatalog: PortionCatalogIdSchema.optional(),
        intraCatalog: PortionCatalogIdSchema.optional(),
      },
    },
    async (args) =>
      safeToolResult(() => {
        const { planInput, wearableTelemetry } = resolveMergedPlanInput(args)
        const clinicalPlan = engine.plan(planInput)
        const includes = new Set(args.include ?? ['portions'])
        const output = formatPlanForDetailLevel(clinicalPlan, args.detailLevel ?? 'compact')

        if (wearableTelemetry) {
          output.wearableTelemetry = wearableTelemetry
        }

        if (includes.has('portions')) {
          output.practical = mapFuelPlanToPractical(clinicalPlan, {
            mealCatalog: args.mealCatalog,
            intraCatalog: args.intraCatalog,
            lang: args.lang,
          })
        }

        if (includes.has('portion_options') && clinicalPlan.meta.applicability !== 'not_applicable_medical_referral') {
          const excludeTrailGear = clinicalPlan.envelope.intra.excludeTrailGear
          output.postPortionOptions = solvePortionStrategies(
            {
              carbsG: clinicalPlan.clinical.post.carbsG.recommended,
              proteinG: clinicalPlan.clinical.post.proteinG.recommended,
              fluidMl: clinicalPlan.clinical.post.immediateFluidMl,
              sodiumMg: clinicalPlan.clinical.post.immediateSodiumMg,
              includeVegetables: !clinicalPlan.envelope.post.avoidHeavyRawFiber,
            },
            {
              phase: 'post',
              dietaryPreference: clinicalPlan.meta.dietaryPreference as 'omnivore' | 'vegetarian' | 'vegan' | 'low_fodmap',
              dietaryRestrictions: clinicalPlan.meta.dietaryRestrictions as Array<
                'vegan' | 'vegetarian' | 'low_fodmap' | 'gluten_free' | 'lactose_free'
              >,
              excludeTrailGear: true,
              lang: args.lang,
            }
          )
          if (clinicalPlan.clinical.intra.totalCarbsG > 0 || clinicalPlan.clinical.intra.totalFluidMl > 0) {
            output.intraPortionOptions = solvePortionStrategies(
              {
                carbsG: clinicalPlan.clinical.intra.totalCarbsG,
                proteinG: 0,
                fluidMl: clinicalPlan.clinical.intra.totalFluidMl,
                sodiumMg: clinicalPlan.clinical.intra.totalSodiumMg,
              },
              {
                phase: 'intra',
                dietaryPreference: clinicalPlan.meta.dietaryPreference as 'omnivore' | 'vegetarian' | 'vegan' | 'low_fodmap',
                dietaryRestrictions: clinicalPlan.meta.dietaryRestrictions as Array<
                  'vegan' | 'vegetarian' | 'low_fodmap' | 'gluten_free' | 'lactose_free'
                >,
                excludeTrailGear,
                maxConcentrationPct: clinicalPlan.envelope.intra.maxConcentrationPct,
                lang: args.lang,
              }
            )
          }
        }

        return output
      })
  )

  // ---------------------------------------------------------------------------
  // Tool 2: fuel_verify (Paradigm 1: LLM Self-Correction Verifier)
  // ---------------------------------------------------------------------------
  server.registerTool(
    'fuel_verify',
    {
      title: 'Verify Fueling Manifest Against Clinical Envelope',
      description:
        'Deterministically audit an LLM-generated or user-assembled list of real foods, drinks, and supplements against the calculated ClinicalEnvelope (caffeine ceiling, ORS tonicity, swim 6% cap, SGLT1/GLUT5 load, dietary restrictions, overhydration triage).',
      inputSchema: {
        athlete: AthleteOverrideSchema.optional(),
        activity: ActivityOverrideSchema.optional(),
        wearable: WearableInputSchema.optional(),
        protocol: ProtocolIdSchema.optional().default('consensus-acsm-2016'),
        lang: LanguageSchema.optional().default('zh'),
        items: z.array(FuelingManifestItemSchema).min(1),
      },
    },
    async (args) =>
      safeToolResult(() => {
        const { planInput } = resolveMergedPlanInput(args)
        const plan = engine.plan(planInput)
        const verification = engine.verify(plan, args.items)
        return {
          provenanceHash: plan.meta.provenanceHash,
          applicability: plan.meta.applicability,
          sportId: plan.meta.sport.id,
          ...verification,
          envelope: plan.envelope,
        }
      })
  )

  // ---------------------------------------------------------------------------
  // Tool 3: fuel_course (GPX / Manual Aid-Station Course Planner)
  // ---------------------------------------------------------------------------
  server.registerTool(
    'fuel_course',
    {
      title: 'Plan Course Checkpoint Aid-Station Fueling',
      description:
        'Slice a GPX track or manual course segments into conserved pure-metric (carbsG/fluidMl/sodiumMg) aid-station cards across diurnal temperature curves. Optional gel/flask/salt-cap counts are computed ONLY when caller supplies exact product specs.',
      inputSchema: {
        athlete: AthleteOverrideSchema.optional(),
        activity: ActivityOverrideSchema.optional(),
        wearable: WearableInputSchema.optional(),
        protocol: ProtocolIdSchema.optional().default('consensus-acsm-2016'),
        lang: LanguageSchema.optional().default('zh'),
        gpxXml: z.string().min(20).max(2_000_000).optional(),
        checkpoints: z
          .array(
            z.union([
              z.number().positive(),
              z.object({
                km: z.number().positive(),
                name: z.string().min(1).optional(),
                hasHotFood: z.boolean().optional(),
                hasDropBag: z.boolean().optional(),
              }),
            ])
          )
          .optional(),
        segments: z
          .array(
            z.object({
              name: z.string().min(1),
              distanceKm: z.number().positive(),
              elevationGainM: z.number().min(0),
              elevationLossM: z.number().min(0),
              altitudeM: z.number().min(-500).max(8850).optional(),
              hasHotFood: z.boolean().optional(),
              hasDropBag: z.boolean().optional(),
            })
          )
          .min(1)
          .max(64)
          .optional(),
        gelCarbsG: z.number().min(5).max(100).optional(),
        flaskVolumeMl: z.number().min(100).max(2000).optional(),
        saltCapSodiumMg: z.number().min(50).max(1000).optional(),
      },
    },
    async (args) =>
      safeToolResult(() => {
        const { planInput } = resolveMergedPlanInput(args)
        const res = engine.planCourse({
          planInput,
          gpxXml: args.gpxXml,
          checkpoints: args.checkpoints,
          segments: args.segments,
          gelCarbsG: args.gelCarbsG,
          flaskVolumeMl: args.flaskVolumeMl,
          saltCapSodiumMg: args.saltCapSodiumMg,
        })
        return {
          applicability: res.overallPlan.meta.applicability,
          courseSummary: res.courseSummary,
          totalsCheck: res.totalsCheck,
          segments: res.segments,
          warnings: res.overallPlan.warnings,
        }
      })
  )

  // ---------------------------------------------------------------------------
  // Tool 4: fuel_multiday (48h-7d Rolling State & IOC REDs EA Screening)
  // ---------------------------------------------------------------------------
  server.registerTool(
    'fuel_multiday',
    {
      title: 'Plan Multi-Day Rolling Schedule & REDs Screening',
      description:
        'Track cross-session glycogen depletion carryover, EIMD recovery impairment, unreplaced fluid deficits, twice-a-day rapid refuel windows, and daily IOC REDs Energy Availability.',
      inputSchema: {
        athlete: AthleteProfileSchema,
        sessions: z
          .array(
            z.object({
              id: z.string().min(1).optional(),
              dayIndex: z.number().int().min(1),
              startHourLocal: z.number().min(0).lt(24).optional(),
              activity: ActivityInputSchema,
              actualRecoveryCarbsG: z.number().min(0).max(2000).optional(),
              actualRecoveryFluidMl: z.number().min(0).max(15000).optional(),
            })
          )
          .min(1)
          .max(64),
        dailyIntakes: z
          .array(
            z.object({
              dayIndex: z.number().int().min(1),
              totalIntakeKcal: z.number().min(0).max(20000),
            })
          )
          .optional(),
        protocol: ProtocolIdSchema.optional().default('consensus-acsm-2016'),
        lang: LanguageSchema.optional().default('zh'),
      },
    },
    async (args) =>
      safeToolResult(() => {
        const res = engine.planMultiDay({
          athlete: args.athlete,
          sessions: args.sessions,
          dailyIntakes: args.dailyIntakes,
          protocol: args.protocol,
          lang: args.lang,
        })
        return {
          ffmKg: res.ffmKg,
          sessionCount: res.sessionCount,
          daySpan: res.daySpan,
          scheduleAlerts: res.scheduleAlerts,
          dailySummaries: res.dailySummaries,
          sessions: res.sessions.map((s) => ({
            id: s.id,
            dayIndex: s.dayIndex,
            startHourLocal: s.startHourLocal,
            hoursSincePreviousSession: s.hoursSincePreviousSession,
            hoursUntilNextSession: s.hoursUntilNextSession,
            applicability: s.plan.meta.applicability,
            enteringState: s.enteringState,
            exitingState: s.exitingState,
            estimatedKcalTotal: s.plan.expenditure.estimatedKcalTotal,
            postUrgency: s.plan.clinical.post.urgency,
            warnings: s.plan.warnings,
          })),
        }
      })
  )

  // ---------------------------------------------------------------------------
  // Tool 5: fuel_simulate (Orthogonal 3-Compartment Advective BMS + Plan A/B/C)
  // ---------------------------------------------------------------------------
  server.registerTool(
    'fuel_simulate',
    {
      title: 'Run Experimental BMS Simulation & Contingency Scenarios',
      description:
        'Run the 3-compartment advective GI-plasma BMS ODE timeline simulation and/or F1 Plan A/B/C contingency scenarios without duplicating the full clinical plan payload.',
      inputSchema: {
        athlete: AthleteOverrideSchema.optional(),
        activity: ActivityOverrideSchema.optional(),
        wearable: WearableInputSchema.optional(),
        protocol: ProtocolIdSchema.optional().default('consensus-acsm-2016'),
        lang: LanguageSchema.optional().default('zh'),
        mode: z.enum(['timeline', 'contingencies', 'both']).optional().default('timeline'),
        stepMinutes: z.number().int().min(5).max(30).optional().default(15),
        intakeAdherence: z.number().min(0).max(2).optional().default(1),
        fluidAdherence: z.number().min(0).max(2).optional().default(1),
        compactTimeline: z.boolean().optional().default(true),
      },
    },
    async (args) =>
      safeToolResult(() => {
        const { planInput } = resolveMergedPlanInput(args)
        const result: Record<string, unknown> = {}

        if (args.mode === 'timeline' || args.mode === 'both') {
          const sim = simulateFuelTimeline(planInput, {
            stepMinutes: args.stepMinutes,
            intakeAdherence: args.intakeAdherence,
            fluidAdherence: args.fluidAdherence,
            engineConfig: engine.runtimeConfig,
          })
          result.simulation = {
            applicability: sim.plan.meta.applicability,
            modelCertainty: sim.modelCertainty,
            deratedGutCeilingGPerHour: sim.deratedGutCeilingGPerHour,
            reserves: sim.reserves,
            summary: sim.summary,
            ...(args.compactTimeline ? {} : { timeline: sim.timeline }),
            timelinePoints: sim.timeline.length,
          }
        }

        if (args.mode === 'contingencies' || args.mode === 'both') {
          const res = generateContingencyScenarios(planInput, engine.runtimeConfig)
          const summarize = (card: typeof res.scenarios.planA) => ({
            id: card.id,
            triggerCode: card.triggerCode,
            applicability: card.plan.meta.applicability,
            intraTargets: {
              carbsPerHour: card.plan.clinical.intra.carbsPerHour.recommended,
              fluidPerHour: card.plan.clinical.intra.fluidPerHour.recommended,
              sodiumPerHour: card.plan.clinical.intra.sodiumPerHour.recommended,
              totalCarbsG: card.plan.clinical.intra.totalCarbsG,
              totalFluidMl: card.plan.clinical.intra.totalFluidMl,
              totalSodiumMg: card.plan.clinical.intra.totalSodiumMg,
            },
            bmsSummary: card.bmsSummary,
            reserves: card.reserves,
          })
          result.contingencies = {
            deltasPlanBvsA: res.deltasPlanBvsA,
            scenarios: {
              planA: summarize(res.scenarios.planA),
              planB: summarize(res.scenarios.planB),
              planC: summarize(res.scenarios.planC),
            },
          }
        }

        return result
      })
  )

  // ---------------------------------------------------------------------------
  // Tool 6: fuel_calibrate (Covariate-Inverting Bidirectional State Machine)
  // ---------------------------------------------------------------------------
  server.registerTool(
    'fuel_calibrate',
    {
      title: 'Update Personal Fueling Calibration State',
      description:
        'Update an athlete personal calibration state using RQ-exact respiratory/metabolic mass correction, covariate inversion, indoor/outdoor bucket isolation, per-dimension sample counts, and bidirectional sweat sodium + lab patch support.',
      inputSchema: {
        previousState: CalibrationStateSchema.partial().optional(),
        feedback: SessionFeedbackSchema,
        giTraining: z.enum(['Low', 'Moderate', 'Well']).optional().default('Moderate'),
        sweatSodiumProfile: z.enum(['light', 'normal', 'heavy']).optional().default('normal'),
        protocol: ProtocolIdSchema.optional().default('consensus-acsm-2016'),
        lang: LanguageSchema.optional().default('zh'),
      },
    },
    async (args) =>
      safeToolResult(() =>
        engine.calibrate({
          previousState: args.previousState,
          feedback: args.feedback,
          athlete: {
            giTraining: args.giTraining,
            sweatSodiumProfile: args.sweatSodiumProfile,
          },
          protocol: args.protocol,
          lang: args.lang,
        })
      )
  )

  return server
}
