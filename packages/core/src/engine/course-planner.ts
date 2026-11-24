import { fatigueMultiplier } from '../constants.js'
import { samplePartonLoganTempC } from '../physics/environment.js'
import { minettiNetCostKcalPerKgKm } from '../physics/locomotion.js'
import type { FuelPlanInput } from '../schema.js'
import {
  calculateFuelPlan,
  type FuelEngineRuntimeConfig,
  type FuelPlanResult,
} from './plan.js'

export interface GpxTrackPoint {
  lat: number
  lon: number
  eleM: number
  cumulativeKm: number
}

export interface ParsedGpxTrack {
  name?: string
  pointCount: number
  totalDistanceKm: number
  totalElevationGainM: number
  totalElevationLossM: number
  minElevationM: number
  maxElevationM: number
  points: GpxTrackPoint[]
}

export interface CourseCheckpointSpec {
  /** Cumulative distance from start in km */
  km: number
  name?: string
  hasHotFood?: boolean
  hasDropBag?: boolean
}

export interface ManualCourseSegment {
  name: string
  distanceKm: number
  elevationGainM: number
  elevationLossM: number
  altitudeM?: number
  hasHotFood?: boolean
  hasDropBag?: boolean
}

export interface CoursePlanInput {
  planInput: FuelPlanInput
  /** Raw GPX XML string (parsed with zero external dependencies + 3m elevation deadband smoothing) */
  gpxXml?: string
  /** Aid station cumulative km markers when using `gpxXml` (start 0 and finish are added automatically) */
  checkpoints?: Array<number | CourseCheckpointSpec>
  /** Alternative to `gpxXml`: structured manual course segments */
  segments?: ManualCourseSegment[]
  /** Optional caller-supplied gel carbohydrate content in grams (e.g. 25, 30, 40, 90); omitted = pure grams only */
  gelCarbsG?: number
  /** Optional caller-supplied soft-flask / bottle volume in ml (e.g. 250, 500, 750); omitted = pure ml only */
  flaskVolumeMl?: number
  /** Optional caller-supplied electrolyte / salt capsule sodium in mg (e.g. 200, 250, 300); omitted = pure mg only */
  saltCapSodiumMg?: number
}

export interface CourseSegmentFuelCard {
  index: number
  fromLabel: string
  toLabel: string
  startKm: number
  endKm: number
  distanceKm: number
  elevationGainM: number
  elevationLossM: number
  avgGradePct: number
  estimatedDurationMinutes: number
  cumulativeStartMinutes: number
  cumulativeEndMinutes: number
  estimatedStartClock: string | null
  estimatedArrivalClock: string | null
  segmentTempC: number
  carbsG: number
  fluidMl: number
  sodiumMg: number
  suggestedCarry: {
    /** Computed ONLY when caller supplies `gelCarbsG`; null otherwise (SDK never assumes a brand's gel size) */
    gelsCount: number | null
    gelCarbsGUsed: number | null
    /** Computed ONLY when caller supplies `flaskVolumeMl`; null otherwise */
    flasksCount: number | null
    flaskVolumeMlUsed: number | null
    /** Computed ONLY when caller supplies `saltCapSodiumMg`; null otherwise */
    saltCapsCount: number | null
    saltCapSodiumMgUsed: number | null
    caffeineDoseMg: number
    savoryFoodRecommended: boolean
  }
  segmentAlerts: string[]
}

export interface CourseFuelPlanResult {
  overallPlan: FuelPlanResult
  courseSummary: {
    totalDistanceKm: number
    totalElevationGainM: number
    totalElevationLossM: number
    totalDurationMinutes: number
    segmentCount: number
    source: 'gpx' | 'manual_segments'
  }
  segments: CourseSegmentFuelCard[]
  totalsCheck: {
    carbsG: number
    fluidMl: number
    sodiumMg: number
  }
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0088
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const rawA =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  const a = Math.min(1, Math.max(0, rawA))
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function formatClock(minutesFromMidnight: number): string {
  const norm = ((Math.round(minutesFromMidnight) % 1440) + 1440) % 1440
  const hh = Math.floor(norm / 60)
  const mm = norm % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

/**
 * Largest-remainder integer allocation guaranteeing exact conservation:
 * `sum(result) === total` for any non-negative weights.
 */
function allocateConservedTotal(total: number, weights: number[]): number[] {
  const n = weights.length
  if (n === 0) return []
  const roundedTotal = Math.max(0, Math.round(total))
  if (roundedTotal === 0) return new Array(n).fill(0)

  const sumW = weights.reduce((s, w) => s + Math.max(0, w), 0)
  const safeWeights = sumW > 0 ? weights.map((w) => Math.max(0, w)) : new Array(n).fill(1)
  const safeSum = safeWeights.reduce((s, w) => s + w, 0)

  const exact = safeWeights.map((w) => (roundedTotal * w) / safeSum)
  const floors = exact.map((v) => Math.floor(v))
  let remainder = roundedTotal - floors.reduce((s, v) => s + v, 0)

  const ranked = exact
    .map((v, idx) => ({ idx, frac: v - floors[idx] }))
    .sort((a, b) => b.frac - a.frac)

  for (let i = 0; i < remainder && i < ranked.length; i++) {
    floors[ranked[i].idx] += 1
  }
  return floors
}

const MAX_GPX_XML_CHARS = 2_000_000

/**
 * Strip XML comments in O(n) linear time without backtracking regexes.
 */
function stripXmlComments(xml: string): string {
  let out = ''
  let pos = 0
  while (pos < xml.length) {
    const start = xml.indexOf('<!--', pos)
    if (start === -1) {
      out += xml.slice(pos)
      break
    }
    out += xml.slice(pos, start)
    const end = xml.indexOf('-->', start + 4)
    if (end === -1) break
    pos = end + 3
  }
  return out
}

/**
 * Zero-dependency O(n) GPX XML parser (ReDoS-proof) with Haversine distance, coordinate bounds,
 * missing-elevation carry-forward, and 3m hysteresis deadband elevation smoothing.
 */
export function parseGpxTrack(gpxXml: string, elevationDeadbandM = 3.0): ParsedGpxTrack {
  if (typeof gpxXml !== 'string' || gpxXml.length === 0) {
    throw new Error('GPX XML input must be a non-empty string.')
  }
  if (gpxXml.length > MAX_GPX_XML_CHARS) {
    throw new Error(`GPX XML exceeds ${MAX_GPX_XML_CHARS} character safety limit.`)
  }

  const cleaned = stripXmlComments(gpxXml)
  const lower = cleaned.toLowerCase()

  let name: string | undefined
  const trkStart = lower.indexOf('<trk')
  const nameSearchFrom = trkStart >= 0 ? trkStart : 0
  const nameOpen = lower.indexOf('<name>', nameSearchFrom)
  if (nameOpen >= 0) {
    const nameClose = lower.indexOf('</name>', nameOpen + 6)
    if (nameClose > nameOpen + 6 && nameClose - nameOpen < 300) {
      name = cleaned.slice(nameOpen + 6, nameClose).trim() || undefined
    }
  }

  const rawPoints: Array<{ lat: number; lon: number; eleM: number }> = []
  let lastValidEle: number | undefined
  let cursor = 0

  while (cursor < lower.length) {
    const idx = lower.indexOf('<trkpt', cursor)
    if (idx === -1) break
    const nextChar = lower[idx + 6]
    if (nextChar !== ' ' && nextChar !== '\t' && nextChar !== '\r' && nextChar !== '\n' && nextChar !== '>' && nextChar !== '/') {
      cursor = idx + 6
      continue
    }
    const tagEnd = lower.indexOf('>', idx + 6)
    if (tagEnd === -1) break

    const selfClosing = lower[tagEnd - 1] === '/'
    const attrs = cleaned.slice(idx + 6, selfClosing ? tagEnd - 1 : tagEnd)
    let body = ''
    if (selfClosing) {
      cursor = tagEnd + 1
    } else {
      const closeIdx = lower.indexOf('</trkpt>', tagEnd + 1)
      if (closeIdx === -1) {
        cursor = tagEnd + 1
        continue
      }
      body = cleaned.slice(tagEnd + 1, closeIdx)
      cursor = closeIdx + 8
    }

    const latMatch = /\blat\s*=\s*["']([^"']{1,32})["']/i.exec(attrs)
    const lonMatch = /\blon\s*=\s*["']([^"']{1,32})["']/i.exec(attrs)
    if (!latMatch || !lonMatch) continue

    const lat = Number(latMatch[1])
    const lon = Number(lonMatch[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      continue
    }

    let eleM: number
    const bodyLower = body.toLowerCase()
    const eleOpen = bodyLower.indexOf('<ele>')
    const eleClose = eleOpen >= 0 ? bodyLower.indexOf('</ele>', eleOpen + 5) : -1
    if (eleOpen >= 0 && eleClose > eleOpen + 5) {
      const parsedEle = Number(body.slice(eleOpen + 5, eleClose).trim())
      if (Number.isFinite(parsedEle) && parsedEle >= -500 && parsedEle <= 9000) {
        eleM = parsedEle
        lastValidEle = parsedEle
      } else {
        eleM = lastValidEle ?? 0
      }
    } else {
      // Carry forward previous valid elevation instead of injecting a fake 0m cliff!
      eleM = lastValidEle ?? 0
    }

    rawPoints.push({ lat, lon, eleM })
  }

  if (rawPoints.length < 2) {
    throw new Error('GPX track must contain at least 2 valid <trkpt lat lon> points.')
  }

  let cumulativeKm = 0
  let totalGain = 0
  let totalLoss = 0
  let anchorEle = rawPoints[0].eleM
  let minEle = rawPoints[0].eleM
  let maxEle = rawPoints[0].eleM

  const points: GpxTrackPoint[] = [
    { lat: rawPoints[0].lat, lon: rawPoints[0].lon, eleM: rawPoints[0].eleM, cumulativeKm: 0 },
  ]

  for (let i = 1; i < rawPoints.length; i++) {
    const prev = rawPoints[i - 1]
    const cur = rawPoints[i]
    cumulativeKm += haversineKm(prev.lat, prev.lon, cur.lat, cur.lon)

    const deltaEle = cur.eleM - anchorEle
    if (deltaEle >= elevationDeadbandM) {
      totalGain += deltaEle
      anchorEle = cur.eleM
    } else if (deltaEle <= -elevationDeadbandM) {
      totalLoss += Math.abs(deltaEle)
      anchorEle = cur.eleM
    }

    if (cur.eleM < minEle) minEle = cur.eleM
    if (cur.eleM > maxEle) maxEle = cur.eleM

    points.push({
      lat: cur.lat,
      lon: cur.lon,
      eleM: Math.round(cur.eleM * 10) / 10,
      cumulativeKm: Math.round(cumulativeKm * 1000) / 1000,
    })
  }

  return {
    name,
    pointCount: points.length,
    totalDistanceKm: Math.round(cumulativeKm * 100) / 100,
    totalElevationGainM: Math.round(totalGain),
    totalElevationLossM: Math.round(totalLoss),
    minElevationM: Math.round(minEle),
    maxElevationM: Math.round(maxEle),
    points,
  }
}

interface NormalizedSegment {
  fromLabel: string
  toLabel: string
  startKm: number
  endKm: number
  distanceKm: number
  elevationGainM: number
  elevationLossM: number
  altitudeM?: number
  hasHotFood?: boolean
  hasDropBag?: boolean
}

function sliceGpxIntoSegments(
  track: ParsedGpxTrack,
  checkpoints?: Array<number | CourseCheckpointSpec>
): NormalizedSegment[] {
  const totalKm = track.totalDistanceKm
  const normalizedSpecs: CourseCheckpointSpec[] = []

  if (checkpoints && checkpoints.length > 0) {
    const sorted = checkpoints
      .map((cp) => (typeof cp === 'number' ? { km: cp } : cp))
      .filter((spec) => Number.isFinite(spec.km) && spec.km > 0.2 && spec.km < totalKm - 0.2)
      .sort((a, b) => a.km - b.km)
    // Deduplicate checkpoints spaced closer than 0.2 km so zero-length segments never form
    for (const spec of sorted) {
      if (normalizedSpecs.length === 0 || spec.km - normalizedSpecs[normalizedSpecs.length - 1].km >= 0.2) {
        normalizedSpecs.push(spec)
      }
    }
  } else {
    // Auto-partition into realistic aid-station segments (~10-15 km chunks, 2 to 8 segments)
    const targetChunkKm = totalKm > 80 ? 15 : totalKm > 30 ? 10 : Math.max(5, totalKm / 3)
    const count = Math.max(2, Math.min(8, Math.round(totalKm / targetChunkKm)))
    for (let i = 1; i < count; i++) {
      normalizedSpecs.push({ km: Math.round(((totalKm * i) / count) * 10) / 10, name: `CP${i}` })
    }
  }

  const boundaries: CourseCheckpointSpec[] = [
    { km: 0, name: 'Start' },
    ...normalizedSpecs.map((s, idx) => ({ ...s, name: s.name ?? `CP${idx + 1}` })),
    { km: totalKm, name: 'Finish' },
  ]

  const segments: NormalizedSegment[] = []
  for (let b = 0; b < boundaries.length - 1; b++) {
    const startSpec = boundaries[b]
    const endSpec = boundaries[b + 1]
    const slicePts = track.points.filter(
      (p) => p.cumulativeKm >= startSpec.km - 0.05 && p.cumulativeKm <= endSpec.km + 0.05
    )

    let gain = 0
    let loss = 0
    let avgEle = 0
    if (slicePts.length >= 2) {
      let anchor = slicePts[0].eleM
      let sumEle = slicePts[0].eleM
      for (let i = 1; i < slicePts.length; i++) {
        sumEle += slicePts[i].eleM
        const d = slicePts[i].eleM - anchor
        if (d >= 3.0) {
          gain += d
          anchor = slicePts[i].eleM
        } else if (d <= -3.0) {
          loss += Math.abs(d)
          anchor = slicePts[i].eleM
        }
      }
      avgEle = sumEle / slicePts.length
    }

    const distKm = Math.max(0.1, Math.round((endSpec.km - startSpec.km) * 100) / 100)
    segments.push({
      fromLabel: startSpec.name ?? `CP${b}`,
      toLabel: endSpec.name ?? `CP${b + 1}`,
      startKm: Math.round(startSpec.km * 100) / 100,
      endKm: Math.round(endSpec.km * 100) / 100,
      distanceKm: distKm,
      elevationGainM: Math.round(gain),
      elevationLossM: Math.round(loss),
      altitudeM: avgEle > 0 ? Math.round(avgEle) : undefined,
      hasHotFood: endSpec.hasHotFood,
      hasDropBag: endSpec.hasDropBag,
    })
  }

  return segments
}

/**
 * P1-4: First-Principles GPX / Course Aid-Station Fueling Planner.
 *
 * Uses Minetti slope cost, Millet late-stage fatigue slowdown, and Parton-Logan
 * diurnal temperature curves to distribute conserved total carbs, fluids, sodium,
 * savory food, and circadian caffeine windows across every checkpoint segment.
 */
export function planCourseCheckpoints(
  input: CoursePlanInput,
  engineConfig?: FuelEngineRuntimeConfig
): CourseFuelPlanResult {
  // Never assume universal product specs: only translate into gel/flask/salt counts when caller supplies exact specs!
  const gelCarbsG =
    input.gelCarbsG !== undefined && Number.isFinite(input.gelCarbsG) && input.gelCarbsG > 0
      ? Math.max(5, Math.min(100, input.gelCarbsG))
      : undefined
  const flaskVolumeMl =
    input.flaskVolumeMl !== undefined && Number.isFinite(input.flaskVolumeMl) && input.flaskVolumeMl > 0
      ? Math.max(100, Math.min(2000, input.flaskVolumeMl))
      : undefined
  const saltCapSodiumMg =
    input.saltCapSodiumMg !== undefined && Number.isFinite(input.saltCapSodiumMg) && input.saltCapSodiumMg > 0
      ? Math.max(50, Math.min(1000, input.saltCapSodiumMg))
      : undefined

  let normalizedSegments: NormalizedSegment[] = []
  let source: 'gpx' | 'manual_segments' = 'manual_segments'
  let totalDistKm = 0
  let totalGainM = 0
  let totalLossM = 0

  if (input.gpxXml) {
    source = 'gpx'
    const parsed = parseGpxTrack(input.gpxXml)
    normalizedSegments = sliceGpxIntoSegments(parsed, input.checkpoints)
    totalDistKm = parsed.totalDistanceKm
    totalGainM = parsed.totalElevationGainM
    totalLossM = parsed.totalElevationLossM
  } else if (input.segments && input.segments.length > 0) {
    if (input.segments.length > 64) {
      throw new Error('planCourseCheckpoints() supports at most 64 manual segments.')
    }
    let cursor = 0
    normalizedSegments = input.segments.map((seg, idx) => {
      if (!Number.isFinite(seg.distanceKm) || seg.distanceKm <= 0) {
        throw new Error(`Segment "${seg.name}" must have a finite positive distanceKm.`)
      }
      if (!Number.isFinite(seg.elevationGainM) || seg.elevationGainM < 0 || !Number.isFinite(seg.elevationLossM) || seg.elevationLossM < 0) {
        throw new Error(`Segment "${seg.name}" elevationGainM and elevationLossM must be non-negative finite numbers.`)
      }
      const startKm = cursor
      const endKm = Math.round((cursor + seg.distanceKm) * 100) / 100
      cursor = endKm
      totalDistKm += seg.distanceKm
      totalGainM += seg.elevationGainM
      totalLossM += seg.elevationLossM
      return {
        fromLabel: idx === 0 ? 'Start' : input.segments![idx - 1].name,
        toLabel: seg.name,
        startKm,
        endKm,
        distanceKm: Math.round(seg.distanceKm * 100) / 100,
        elevationGainM: Math.round(seg.elevationGainM),
        elevationLossM: Math.round(seg.elevationLossM),
        altitudeM: seg.altitudeM,
        hasHotFood: seg.hasHotFood,
        hasDropBag: seg.hasDropBag,
      }
    })
    totalDistKm = Math.round(totalDistKm * 100) / 100
  } else {
    throw new Error('Provide either `gpxXml` or non-empty `segments` to planCourseCheckpoints().')
  }

  // Feed accurate course totals (bounded cleanly to schema limits) into the canonical clinical planner
  const syncedPlanInput: FuelPlanInput = {
    ...input.planInput,
    activity: {
      ...input.planInput.activity,
      distanceKm: Math.min(500, Math.max(0.1, totalDistKm)),
      elevationGainM: Math.min(20000, Math.max(0, totalGainM)),
      elevationLossM: Math.min(20000, Math.max(0, totalLossM)),
    },
  }
  const overallPlan = calculateFuelPlan(syncedPlanInput, engineConfig)
  const totalDurationMinutes = overallPlan.meta.durationMinutes
  const isMedicalExcluded = overallPlan.meta.applicability === 'not_applicable_medical_referral'
  const isCycling = overallPlan.meta.sport.locomotion === 'wheeled'
  const gait: 'run' | 'walk' = overallPlan.meta.sport.id === 'hiking' ? 'walk' : 'run'

  // 1. Physics-weighted segment duration distribution (Minetti slope effort + Millet fatigue slowdown)
  const rawEffortWeights = normalizedSegments.map((seg, idx) => {
    const progressFrac = (idx + 0.5) / normalizedSegments.length
    const fatigueSlowdown = fatigueMultiplier(progressFrac * totalDurationMinutes, totalDurationMinutes)
    if (isCycling) {
      const equivKm = seg.distanceKm + (seg.elevationGainM / 100) * 1.6 - Math.min(seg.distanceKm * 0.25, (seg.elevationLossM / 100) * 0.3)
      return Math.max(0.5, equivKm) * fatigueSlowdown
    }
    const distM = Math.max(100, seg.distanceKm * 1000)
    const upGrade = Math.min(0.45, seg.elevationGainM / distM)
    const downGrade = -Math.min(0.45, seg.elevationLossM / distM)
    const flatCost = minettiNetCostKcalPerKgKm(0, gait)
    const climbCost = seg.elevationGainM > 0 ? minettiNetCostKcalPerKgKm(upGrade, gait) : flatCost
    const descCost = seg.elevationLossM > 0 ? minettiNetCostKcalPerKgKm(downGrade, gait) : flatCost
    const effortRatio = (climbCost * 0.65 + descCost * 0.35) / Math.max(0.4, flatCost)
    return Math.max(0.5, seg.distanceKm * effortRatio) * fatigueSlowdown
  })

  // Strictly conserve totalDurationMinutes while guaranteeing >= 1 min per segment when totalDuration >= segmentCount
  const segDurations =
    totalDurationMinutes >= normalizedSegments.length
      ? allocateConservedTotal(totalDurationMinutes - normalizedSegments.length, rawEffortWeights).map((d) => d + 1)
      : allocateConservedTotal(totalDurationMinutes, rawEffortWeights)

  // 2. Sample dynamic Parton-Logan temperature & circadian windows per segment
  const startClockMin = input.planInput.activity.startTimeMinutes
  const tempRange = input.planInput.activity.tempRangeC
  const baseTempC = input.planInput.activity.tempC ?? 20
  const hasCaffeineProhibition =
    isMedicalExcluded ||
    overallPlan.envelope.contraindications.includes('NO_ERGOGENIC_CAFFEINE_UNDER_18') ||
    overallPlan.warnings.some((w) => w.code === 'SPORT_NO_HIGH_CAFFEINE')
  const remainingDailyCaffeineMg = Math.max(
    0,
    overallPlan.envelope.pre.caffeineCeilingMg - overallPlan.clinical.pre.caffeineMg.recommended
  )
  const effectiveIntraCaffeineBudgetMg = hasCaffeineProhibition ? 0 : Math.min(200, remainingDailyCaffeineMg)
  const caffeineAllowed = effectiveIntraCaffeineBudgetMg > 0

  const carbWeights: number[] = []
  const fluidWeights: number[] = []
  const sodiumWeights: number[] = []
  const segTimingMeta: Array<{
    startMin: number
    endMin: number
    tempC: number
    inCircadianTrough: boolean
  }> = []

  let elapsedMin = 0
  for (let i = 0; i < normalizedSegments.length; i++) {
    const dur = segDurations[i]
    const midMin = elapsedMin + dur / 2
    let segTempC = baseTempC
    let inCircadianTrough = false

    if (startClockMin !== undefined) {
      const midClock = (startClockMin + midMin) % 1440
      inCircadianTrough = midClock >= 60 && midClock <= 300 // 01:00–05:00 local circadian trough
      if (tempRange) {
        // CRITICAL FIX: samplePartonLoganTempC expects minutes of day [0..1440), NOT hours!
        segTempC = Math.round(samplePartonLoganTempC(midClock, tempRange.low, tempRange.high) * 10) / 10
      }
    }

    // Hot segments demand disproportionately more fluid & sodium; climbing segments maintain carb density
    const weightDur = Math.max(1, dur)
    const thermalFluidBoost = segTempC > 22 ? 1 + (segTempC - 22) * 0.045 : Math.max(0.65, 1 - (22 - segTempC) * 0.02)
    carbWeights.push(weightDur * (1 + (normalizedSegments[i].elevationGainM / Math.max(1, normalizedSegments[i].distanceKm * 100)) * 0.06))
    fluidWeights.push(weightDur * thermalFluidBoost)
    sodiumWeights.push(weightDur * thermalFluidBoost)

    segTimingMeta.push({
      startMin: elapsedMin,
      endMin: elapsedMin + dur,
      tempC: segTempC,
      inCircadianTrough,
    })
    elapsedMin += dur
  }

  // 3. Strictly conserved allocation matching overallPlan.clinical.intra totals
  const segCarbs = isMedicalExcluded
    ? new Array<number>(normalizedSegments.length).fill(0)
    : allocateConservedTotal(overallPlan.clinical.intra.totalCarbsG, carbWeights)
  const segFluids = isMedicalExcluded
    ? new Array<number>(normalizedSegments.length).fill(0)
    : allocateConservedTotal(overallPlan.clinical.intra.totalFluidMl, fluidWeights)
  const segSodiums = isMedicalExcluded
    ? new Array<number>(normalizedSegments.length).fill(0)
    : allocateConservedTotal(overallPlan.clinical.intra.totalSodiumMg, sodiumWeights)

  let cumulativeCaffeineAssignedMg = 0
  let lastCaffeineAssignedMin = -180
  const maxIntraCaffeineMg = effectiveIntraCaffeineBudgetMg
  const targetBedtimeMin = input.planInput.athlete.targetBedtimeMinutes ?? 23 * 60
  const excludeTrailGear = overallPlan.envelope.intra.excludeTrailGear

  const segments: CourseSegmentFuelCard[] = normalizedSegments.map((seg, i) => {
    const meta = segTimingMeta[i]
    const carbsG = segCarbs[i]
    const fluidMl = segFluids[i]
    const sodiumMg = segSodiums[i]
    const alerts: string[] = []
    if (isMedicalExcluded) alerts.push('MEDICAL_EXCLUSION_DO_NOT_USE')

    const avgGradePct = Math.round(((seg.elevationGainM - seg.elevationLossM) / Math.max(100, seg.distanceKm * 1000)) * 1000) / 10
    const steepDescent = seg.elevationLossM >= 500 && seg.elevationLossM / Math.max(1, seg.distanceKm) >= 80
    const savoryFoodRecommended =
      !isMedicalExcluded &&
      overallPlan.envelope.intra.requiresSavoryProteinFat &&
      meta.endMin >= 240 &&
      (i >= Math.floor(normalizedSegments.length / 2) || Boolean(seg.hasHotFood))

    let caffeineDoseMg = 0
    const isFinalQuarter = meta.startMin >= totalDurationMinutes * 0.65
    let nearBedtime = false
    if (startClockMin !== undefined && !meta.inCircadianTrough) {
      const segClock = (startClockMin + meta.startMin) % 1440
      let minsToBed = targetBedtimeMin - segClock
      if (minsToBed < -240) minsToBed += 1440
      if (minsToBed > 1200) minsToBed -= 1440
      nearBedtime = minsToBed < 9 * 60
    }
    if (
      caffeineAllowed &&
      cumulativeCaffeineAssignedMg < maxIntraCaffeineMg &&
      meta.startMin - lastCaffeineAssignedMin >= 120 &&
      (meta.inCircadianTrough || (!nearBedtime && totalDurationMinutes >= 180 && isFinalQuarter && i === normalizedSegments.length - 1))
    ) {
      caffeineDoseMg = Math.min(75, maxIntraCaffeineMg - cumulativeCaffeineAssignedMg)
      cumulativeCaffeineAssignedMg += caffeineDoseMg
      lastCaffeineAssignedMin = meta.startMin
      alerts.push(meta.inCircadianTrough ? 'CIRCADIAN_CAFFEINE_WINDOW' : 'FINAL_STAGE_CAFFEINE_BOOST')
    }

    if (meta.tempC <= 5) alerts.push('NIGHT_COLD_LAYER_REQUIRED')
    if (meta.tempC >= 29) alerts.push('HEAT_SPIKE_COOLING_PRIORITY')
    if (steepDescent) alerts.push('STEEP_DESCENT_EIMD_GUARD')
    if (savoryFoodRecommended) alerts.push('FLAVOR_FATIGUE_SAVORY_FOOD')

    return {
      index: i + 1,
      fromLabel: seg.fromLabel,
      toLabel: seg.toLabel,
      startKm: seg.startKm,
      endKm: seg.endKm,
      distanceKm: seg.distanceKm,
      elevationGainM: seg.elevationGainM,
      elevationLossM: seg.elevationLossM,
      avgGradePct,
      estimatedDurationMinutes: segDurations[i],
      cumulativeStartMinutes: meta.startMin,
      cumulativeEndMinutes: meta.endMin,
      estimatedStartClock: startClockMin !== undefined ? formatClock(startClockMin + meta.startMin) : null,
      estimatedArrivalClock: startClockMin !== undefined ? formatClock(startClockMin + meta.endMin) : null,
      segmentTempC: meta.tempC,
      carbsG,
      fluidMl,
      sodiumMg,
      suggestedCarry: {
        gelsCount:
          gelCarbsG !== undefined
            ? !excludeTrailGear && carbsG > 0
              ? Math.round((carbsG / gelCarbsG) * 2) / 2
              : 0
            : null,
        gelCarbsGUsed: gelCarbsG ?? null,
        flasksCount:
          flaskVolumeMl !== undefined
            ? !excludeTrailGear && fluidMl > 0
              ? Math.max(0.5, Math.round((fluidMl / flaskVolumeMl) * 2) / 2)
              : 0
            : null,
        flaskVolumeMlUsed: flaskVolumeMl ?? null,
        saltCapsCount:
          saltCapSodiumMg !== undefined
            ? !isMedicalExcluded && sodiumMg >= saltCapSodiumMg * 0.5
              ? Math.round(sodiumMg / saltCapSodiumMg)
              : 0
            : null,
        saltCapSodiumMgUsed: saltCapSodiumMg ?? null,
        caffeineDoseMg,
        savoryFoodRecommended,
      },
      segmentAlerts: alerts,
    }
  })

  return {
    overallPlan,
    courseSummary: {
      totalDistanceKm: totalDistKm,
      totalElevationGainM: totalGainM,
      totalElevationLossM: totalLossM,
      totalDurationMinutes,
      segmentCount: segments.length,
      source,
    },
    segments,
    totalsCheck: {
      carbsG: segments.reduce((s, x) => s + x.carbsG, 0),
      fluidMl: segments.reduce((s, x) => s + x.fluidMl, 0),
      sodiumMg: segments.reduce((s, x) => s + x.sodiumMg, 0),
    },
  }
}
