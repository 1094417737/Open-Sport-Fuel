import { describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createOpenSportFuelMcpServer } from '../src/index.js'

describe('@open-sport-fuel/mcp-server (v0.4 Resources + 6 Orthogonal Compact Tools)', () => {
  it('exposes 3 MCP Resources and 6 orthogonal tools, preserves wearable telemetry warnings, and runs fuel_course & fuel_multiday', async () => {
    const server = createOpenSportFuelMcpServer()
    const client = new Client({ name: 'test-client', version: '0.4.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])

    // 1. Verify 3 MCP Resources (zero tool-call token tax)
    const { resources } = await client.listResources()
    const uris = resources.map((r) => r.uri)
    expect(uris).toContain('osf://catalog/sports')
    expect(uris).toContain('osf://catalog/protocols')
    expect(uris).toContain('osf://citations')

    const sportsResource = await client.readResource({ uri: 'osf://catalog/sports' })
    const sportsJson = JSON.parse((sportsResource.contents[0] as { text: string }).text)
    expect(sportsJson.sdkVersion).toBe('0.4.0')
    expect(sportsJson.sportsCount).toBe(12)

    const citationsResource = await client.readResource({ uri: 'osf://citations' })
    const citationsJson = JSON.parse((citationsResource.contents[0] as { text: string }).text)
    expect(citationsJson.citations.some((c: { id: string }) => c.id === 'AIZAWA_2009')).toBe(false)

    // 2. Verify all 6 orthogonal compact tools
    const { tools } = await client.listTools()
    expect(tools.length).toBe(6)
    expect(tools.map((t) => t.name)).toEqual([
      'fuel_plan',
      'fuel_verify',
      'fuel_course',
      'fuel_multiday',
      'fuel_simulate',
      'fuel_calibrate',
    ])

    // 3. CRITICAL REGRESSION FIX: Partial athlete override MUST NOT clobber wearable bundle fields with Zod defaults!
    const planRes = await client.callTool({
      name: 'fuel_plan',
      arguments: {
        athlete: { giTraining: 'Well' }, // Partial override — sex/weightKg/readiness/bedtime NOT passed!
        wearable: {
          source: 'open-wearables',
          openWearablesBundle: {
            profile: { weight_kg: 62, sex: 'female', target_bedtime: '22:30' },
            recovery: { sleep_score: 40 }, // -> fatigued
            workout: {
              type: 'trail_running',
              start_time: '2026-11-23T19:00:00',
              duration_seconds: 7200,
              distance_meters: 18000,
              elevation_gain_meters: 900,
              temperature_celsius: 24,
            },
          },
        },
        include: ['portions'],
        detailLevel: 'compact',
      },
    })
    expect(planRes.isError).toBeFalsy()
    const rawPlanText = (planRes.content as Array<{ type: string; text: string }>)[0].text
    // Compact JSON (no pretty-print newlines!)
    expect(rawPlanText.includes('\n  ')).toBe(false)
    const planJson = JSON.parse(rawPlanText)
    // Wearable telemetry preserved + wrist-sensor bias telemetry warnings surfaced!
    expect(planJson.warnings.some((w: { code: string }) => w.code === 'FATIGUED_READINESS_GUARD')).toBe(true)
    expect(planJson.warnings.some((w: { code: string }) => w.code === 'EVENING_CAFFEINE_SLEEP_GUARD')).toBe(true)
    expect(planJson.wearableTelemetry?.telemetryWarnings).toContain('WRIST_TEMP_SENSOR_SKIN_HEAT_BIAS')
    expect(planJson.envelope).toBeDefined()
    expect(Array.isArray(planJson.citationIds)).toBe(true)
    expect(planJson.meta.sport.aliases).toBeUndefined()
    expect(planJson.practical.oneGlanceSummary.length).toBeGreaterThan(20)

    // 4. Paradigm 1: fuel_verify deterministically rejects bad LLM manifest & accepts corrected one
    const verifyFail = await client.callTool({
      name: 'fuel_verify',
      arguments: {
        athlete: { weightKg: 45, ageYears: 13 },
        activity: { sport: 'swimming', durationMinutes: 120, tempC: 27 },
        items: [
          { phase: 'pre', name: 'Pre-Workout Espresso', carbsG: 20, fluidMl: 200, caffeineMg: 150, digestSpeed: 'fast' },
          { phase: 'intra', name: '11% Heavy Gel Mix', carbsG: 110, fluidMl: 1000, sodiumMg: 400 },
        ],
      },
    })
    expect(verifyFail.isError).toBeFalsy()
    const verifyFailJson = JSON.parse((verifyFail.content as Array<{ type: string; text: string }>)[0].text)
    expect(verifyFailJson.pass).toBe(false)
    expect(verifyFailJson.violations.some((v: { code: string }) => v.code === 'PRE_CAFFEINE_EXCEEDS_CEILING')).toBe(true)
    expect(verifyFailJson.violations.some((v: { code: string }) => v.code === 'INTRA_CONCENTRATION_EXCEEDS_CAP')).toBe(true)

    // 5. Orthogonal fuel_simulate (3-comp BMS + Plan A/B/C without duplicating full plan)
    const simRes = await client.callTool({
      name: 'fuel_simulate',
      arguments: {
        athlete: { weightKg: 68, giTraining: 'Well' },
        activity: { sport: 'road_running', durationMinutes: 180, distanceKm: 35, tempC: 24 },
        mode: 'both',
      },
    })
    expect(simRes.isError).toBeFalsy()
    const simJson = JSON.parse((simRes.content as Array<{ type: string; text: string }>)[0].text)
    expect(simJson.simulation.modelCertainty).toBe('experimental_kinetic_model')
    expect(simJson.contingencies.deltasPlanBvsA.extraFluidMl).toBeGreaterThan(0)

    // 6. fuel_course & fuel_multiday MCP tools
    const courseRes = await client.callTool({
      name: 'fuel_course',
      arguments: {
        athlete: { weightKg: 68, giTraining: 'Well' },
        activity: { sport: 'trail_running', durationMinutes: 360, startTimeMinutes: 360, tempRangeC: { low: 6, high: 32 } },
        segments: [
          { name: 'CP1', distanceKm: 15, elevationGainM: 600, elevationLossM: 400 },
          { name: 'Finish', distanceKm: 15, elevationGainM: 400, elevationLossM: 600 },
        ],
      },
    })
    expect(courseRes.isError).toBeFalsy()
    const courseJson = JSON.parse((courseRes.content as Array<{ type: string; text: string }>)[0].text)
    expect(courseJson.segments.length).toBe(2)

    const multiRes = await client.callTool({
      name: 'fuel_multiday',
      arguments: {
        athlete: { weightKg: 68, sex: 'male' },
        sessions: [
          { id: 'Day1', dayIndex: 1, startHourLocal: 7, activity: { sport: 'road_running', durationMinutes: 120, distanceKm: 22 } },
          { id: 'Day2', dayIndex: 2, startHourLocal: 7, activity: { sport: 'road_running', durationMinutes: 90, distanceKm: 16 } },
        ],
        dailyIntakes: [{ dayIndex: 1, totalIntakeKcal: 2000 }],
      },
    })
    expect(multiRes.isError).toBeFalsy()
    const multiJson = JSON.parse((multiRes.content as Array<{ type: string; text: string }>)[0].text)
    expect(multiJson.sessionCount).toBe(2)

    // 7. fuel_calibrate with indoor isolation
    const calRes = await client.callTool({
      name: 'fuel_calibrate',
      arguments: {
        feedback: {
          durationMinutes: 120,
          tempC: 25,
          environment: 'indoor',
          preWeightKg: 70,
          postWeightKg: 68.7,
          fluidConsumedMl: 1000,
          solidFoodConsumedG: 120,
        },
      },
    })
    expect(calRes.isError).toBeFalsy()
    const calJson = JSON.parse((calRes.content as Array<{ type: string; text: string }>)[0].text)
    expect(calJson.nextState.sweatRateByEnv.indoor).toBeGreaterThan(0.8)
    expect(calJson.nextState.sweatRateLPerHour).toBeUndefined()

    await client.close()
  })
})
