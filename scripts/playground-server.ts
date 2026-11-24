import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CORE_SPORT_CATALOG,
  createFuelEngine,
  PRESETS,
  SDK_VERSION,
  type CoursePlanInput,
  type FuelPlanInput,
  type MultiDayScheduleInput,
} from '../packages/core/src/index.js'
import {
  generateContingencyScenarios,
  simulateFuelTimeline,
} from '../packages/core/src/sim/index.js'
import { mapFuelPlanToPractical } from '../packages/portions/src/index.js'

const RAW_PORT = Number(process.env.PORT ?? 4173)
const PORT = Number.isInteger(RAW_PORT) && RAW_PORT >= 1 && RAW_PORT <= 65535 ? RAW_PORT : 4173
const MAX_BODY_BYTES = 512 * 1024 // 512 KB upload safety cap
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const htmlPath = path.resolve(__dirname, '../playground/index.html')
const engine = createFuelEngine()

class PayloadTooLargeError extends Error {
  constructor() {
    super(`Request body exceeds ${MAX_BODY_BYTES} byte limit.`)
    this.name = 'PayloadTooLargeError'
  }
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let totalBytes = 0
    let aborted = false
    req.on('data', (c) => {
      if (aborted) return
      const buf = Buffer.isBuffer(c) ? c : Buffer.from(c)
      totalBytes += buf.length
      if (totalBytes > MAX_BODY_BYTES) {
        aborted = true
        reject(new PayloadTooLargeError())
        req.resume()
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => {
      if (!aborted) resolve(Buffer.concat(chunks).toString('utf-8'))
    })
    req.on('error', (err) => {
      if (!aborted) reject(err)
    })
  })
}

const COMMON_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
} as const

function sendJson(res: http.ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, {
    ...COMMON_SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
  })
  res.end(JSON.stringify(payload))
}

function isAllowedLocalHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true
  const host = hostHeader.split(':')[0]?.toLowerCase()
  return host === '127.0.0.1' || host === 'localhost' || host === '[::1]'
}

const server = http.createServer(async (req, res) => {
  if (!isAllowedLocalHost(req.headers.host)) {
    sendJson(res, 403, { error: 'Forbidden host header (localhost only).' })
    return
  }

  const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
  const pathname = parsedUrl.pathname

  try {
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const html = fs.readFileSync(htmlPath, 'utf-8')
      res.writeHead(200, {
        ...COMMON_SECURITY_HEADERS,
        'Content-Security-Policy':
          "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
        'Content-Type': 'text/html; charset=utf-8',
      })
      res.end(html)
      return
    }

    if (req.method === 'GET' && pathname === '/api/meta') {
      sendJson(res, 200, {
        version: SDK_VERSION,
        sports: CORE_SPORT_CATALOG.map((s) => ({
          id: s.id,
          nameZh: s.nameZh,
          nameEn: s.nameEn,
          supportTier: s.supportTier,
          archetype: s.archetype,
        })),
        presets: PRESETS,
      })
      return
    }

    if (req.method === 'POST' && pathname === '/api/plan') {
      const body = JSON.parse(await readBody(req)) as {
        input: FuelPlanInput
        intakeAdherence?: number
        fluidAdherence?: number
        mealCatalog?: 'chinese_daily' | 'convenience_store' | 'hand_portions' | 'sports_fuel'
      }
      if (!body || typeof body !== 'object' || !body.input) {
        sendJson(res, 400, { error: 'Missing required `input` payload.' })
        return
      }
      const plan = engine.plan(body.input)
      const practical = mapFuelPlanToPractical(plan, {
        mealCatalog: body.mealCatalog ?? 'chinese_daily',
        lang: body.input.lang ?? 'zh',
      })
      const stepMin = Math.max(5, Math.min(30, Math.round(plan.meta.durationMinutes / 28)))
      const bms = simulateFuelTimeline(body.input, {
        stepMinutes: stepMin,
        intakeAdherence: body.intakeAdherence ?? 1.0,
        fluidAdherence: body.fluidAdherence ?? 1.0,
        compact: false,
      })
      const bmsDry = simulateFuelTimeline(body.input, {
        stepMinutes: stepMin,
        intakeAdherence: body.intakeAdherence ?? 1.0,
        fluidAdherence: 0.15,
        compact: false,
      })
      const contingencies = generateContingencyScenarios(body.input)
      sendJson(res, 200, { plan, practical, bms, bmsDry, contingencies })
      return
    }

    if (req.method === 'POST' && pathname === '/api/course') {
      const body = JSON.parse(await readBody(req)) as CoursePlanInput
      const course = engine.planCourse(body)
      sendJson(res, 200, course)
      return
    }

    if (req.method === 'POST' && pathname === '/api/multiday') {
      const body = JSON.parse(await readBody(req)) as MultiDayScheduleInput
      const schedule = engine.planMultiDay(body)
      sendJson(res, 200, schedule)
      return
    }

    sendJson(res, 404, { error: 'Not found' })
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      sendJson(res, 413, { error: err.message })
      return
    }
    const isClientError =
      err instanceof SyntaxError ||
      (err instanceof Error && (err.name === 'ZodError' || err.message.length < 300))
    const status = isClientError ? 400 : 500
    const safeMessage =
      status === 500 ? 'Internal server error' : err instanceof Error ? err.message : 'Invalid request'
    sendJson(res, status, { error: safeMessage })
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n🚀 Open-Sport-Fuel Interactive Playground (v${SDK_VERSION}) running at:`)
  console.log(`   http://127.0.0.1:${PORT}\n`)
})
