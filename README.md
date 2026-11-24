<div align="center">
  <img src="./docs/assets/banner.svg" alt="Open-Sport-Fuel — Pure TypeScript Sports Nutrition & Hydration Calculation SDK" width="100%" />

  <h1>Open-Sport-Fuel</h1>

  <p><strong>Pure, headless TypeScript calculation SDK for sports nutrition &amp; dynamic hydration (<code>Input -&gt; Grams / mL / mg + Safety Envelope</code>).</strong></p>
  <p>纯无界面开源运动营养与动态补给计算 SDK（<code>输入运动与生理参数 -&gt; 输出纯克/毫升/毫克 + 安全包络</code>）</p>

  <p>
    <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#calculation-pipeline-nodes">Pipeline Nodes</a> ·
    <a href="#core-api-surface">API Reference</a> ·
    <a href="#repository-structure-nodes">Project Nodes</a> ·
    <a href="./docs/EMPIRICAL_COHORT_VALIDATION.md">Empirical Validation</a> ·
    <a href="#contact--maintainer">Contact</a>
  </p>

  <p>
    <a href="https://github.com/1094417737/Open-Sport-Fuel/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/1094417737/Open-Sport-Fuel/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
    <img src="https://img.shields.io/badge/TypeScript-5.7%20Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript Strict" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D20.0.0-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node >= 20" />
    <a href="./docs/EMPIRICAL_COHORT_VALIDATION.md"><img src="https://img.shields.io/badge/Literature%20Fit-98%25%20(40%20Cohorts%2C%20N%3D1%2C707)-10b981?style=flat-square" alt="98% Empirical Fit" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-f59e0b?style=flat-square" alt="MIT License" /></a>
  </p>
</div>

---

## Overview

**Open-Sport-Fuel** is an embeddable, deterministic sports-science calculation library designed for running/cycling apps, smartwatch backends, coaching platforms, and AI agents.

- **Pure Headless Quantities**: Outputs strictly conserved carbohydrates (`g`), fluids (`ml`), sodium (`mg`), protein (`g`), caffeine (`mg`), minute-by-minute `events[]`, and uncertainty intervals — **zero UI lock-in, zero database**.
- **Bring Your Own Gel / Bottle / Food Specs**: Never hardcodes commercial brands or hidden `"25g gel"` defaults. Callers or end users supply their own product specs only when unit conversion is desired.
- **Deterministic Safety Gatekeeper & Verifier**: Enforces hard medical exclusions, pediatric (`<18y`) zero-caffeine rules, Stull/Vecellio wet-bulb heat aborts, isotonic concentration caps (`<=6%` for swimming, `<=8–10%` for land), and ORS sodium bounds via `engine.verify(...)`.
- **Literature Back-Tested**: Validated across **40 peer-reviewed experimental and field cohorts ($N = 1,707$ athletes)** spanning all 12 built-in sports ([98% empirical check pass rate, 40/40 gastric osmolality safety](./docs/EMPIRICAL_COHORT_VALIDATION.md)).

> [!CAUTION]
> **Not a Medical Device · Healthy Population Scope Only**
> Open-Sport-Fuel is an educational sports-science calculation library. If an input profile includes **diabetes (`diabetes_t1`/`diabetes_t2`), chronic kidney disease (`ckd`), hypertension, eating disorder history (`ed_history`), or pregnancy (`isPregnant: true`)**, the engine refuses heuristic dosing and returns `applicability: "not_applicable_medical_referral"` with zero prescribed macros/fluids (`MEDICAL_EXCLUSION_DO_NOT_USE`). See [Safety & Scope Policy](./docs/CLINICAL_SAFETY_AND_SCOPE.md).

---

## Calculation Pipeline Nodes

**End-to-End Deterministic Flow:**
`[01. Athlete & Env Input]` ➔ `[02. Clinical Safety Gate]` ➔ `[03. Physics & Bioenergetics]` ➔ `[04. Pre / Intra / Post Allocation]` ➔ `[05. Envelope Manifest Audit]` ➔ `[06. Post-Session Calibration]`

| Node | Responsibility | Key Scientific / Physical Models | Deterministic Output |
| :--- | :--- | :--- | :--- |
| **`01` Input & Sport Router** | Schema validation, wearable telemetry hygiene, bounded 12-sport resolution | Zod strict bounds, wrist-temp bias guard, `tier3_generic_met` fallback | Validated `Athlete + Activity`, `SportDefinition` |
| **`02` Safety Gatekeeper** | Non-bypassable clinical exclusions & demographic safety ceilings | Chronic/pregnancy hard refusal, AAP `<18y` guard, IOC REDs conflict veto | `applicability`, `caffeineCeilingMg`, `contraindications` |
| **`03` Physics & Sweat Kernel** | Mechanical energy cost, diurnal heat integration & partitional sweat loss | Minetti (2002), Pandolf (1977), Martin (1998), Cramer & Jay (2016), Nadel (1974) | `estimatedKcalTotal`, `sweatRateLPerHour`, `wetBulbC` |
| **`04` Conserved Allocation** | Pre-loading, dual-transporter intra schedule & stoichiometric post recovery | Swain `%VO2max`, Costa splanchnic cap, solvent-safe `<=13%` floor, Shirreffs ORS | `clinical.{pre,intra,post}`, `events[]` (`sum === total`), `envelope` |
| **`05` Manifest Verifier** | Audits caller-supplied foods, custom gels, or LLM meal drafts | Gastric concentration, SGLT1/GLUT5 ceilings, ORS tonicity, allergen tags | `{ pass, score, violations[] }` |
| **`06` Personal Calibration** | Updates indoor/outdoor sweat rate, sodium & gut ceiling from real feedback | Baker (2017) RQ respiratory mass credit, bidirectional covariate inversion | Updated `CalibrationState` (`predict(calibrate(obs)) === obs`) |

---

## Quick Start

> **Runtime Requirements:** Node.js `>= 20.0.0` (pure ESM & strict TypeScript; runs in Node.js, Vite/Next/Webpack bundlers, Cloudflare Workers, or Deno/Bun).

```bash
git clone https://github.com/1094417737/Open-Sport-Fuel.git
cd Open-Sport-Fuel
npm install
npm run build
```

### 1. Core Calculation (`@open-sport-fuel/core`)

```ts
import { createFuelEngine } from '@open-sport-fuel/core'

const engine = createFuelEngine()

const res = engine.safePlan({
  athlete: {
    weightKg: 68,
    ageYears: 32,
    giTraining: 'Moderate',      // 'Low' | 'Moderate' | 'Well'
    sweatRateProfile: 'Normal',  // 'Low' | 'Normal' | 'High'
    sweatSodiumProfile: 'normal',
  },
  activity: {
    sport: 'road_running',
    sessionIntent: 'a_race',
    durationMinutes: 210,
    distanceKm: 42.2,
    elevationGainM: 120,
    hrZone: '70-80',
    tempC: 22,
    humidityPct: 60,
    hoursBeforeStart: 3,
  },
  lang: 'en',
})

if (res.success) {
  const plan = res.data
  console.log({
    applicability: plan.meta.applicability,                 // 'applicable_healthy_adult'
    kcal: plan.expenditure.estimatedKcalTotal,              // e.g. 2745 kcal
    sweatLPerHour: plan.expenditure.estimatedSweatRateLPerHour,
    pre: {
      carbsG: plan.clinical.pre.carbsG.recommended,         // grams
      fluidMl: plan.clinical.pre.fluidMl.recommended,       // mL
      caffeineMg: plan.clinical.pre.caffeineMg.recommended, // mg (conservative <=200mg unless caffeineHabitual: true)
    },
    intra: {
      carbsPerHour: plan.clinical.intra.carbsPerHour.recommended,   // g/h
      fluidPerHour: plan.clinical.intra.fluidPerHour.recommended,   // mL/h
      sodiumPerHour: plan.clinical.intra.sodiumPerHour.recommended, // mg/h
      totalCarbsG: plan.clinical.intra.totalCarbsG,                 // === sum(events.carbsG)
      totalFluidMl: plan.clinical.intra.totalFluidMl,               // === sum(events.fluidMl)
      events: plan.clinical.intra.events,                           // minute-by-minute schedule
    },
    post: {
      carbsG: plan.clinical.post.carbsG.recommended,
      proteinG: plan.clinical.post.proteinG.recommended,
      immediateFluidMl: plan.clinical.post.immediateFluidMl,
    },
    envelope: plan.envelope,                                // hard safety bounds for verifiers
  })
}
```

### 2. Bring Your Own Gel / Bottle / Food Specs (Zero Brand Assumptions)

```ts
// 1) GPX / Checkpoint Course Planning: outputs pure g / mL / mg by default;
//    pass the user's actual gel/flask/salt specs ONLY when you want unit counts:
const course = engine.planCourse({
  planInput,
  gpxXml,                         // or manual `segments: [...]`
  checkpoints: [12, 25, 38],
  gelCarbsG: 40,                  // e.g. user's 40g gel (omit for null counts)
  flaskVolumeMl: 500,
  saltCapSodiumMg: 300,
})

// 2) Verify any custom product manifest or LLM-generated meal plan against `plan.envelope`:
const audit = engine.verify(plan, [
  { phase: 'intra', name: 'User Custom 40g Gel x2', carbsG: 80, fluidMl: 1000, sodiumMg: 600 },
])
// -> { pass: true, score: 100, violations: [] }
```

---

## Core API Surface

| API | Package | Purpose |
| :--- | :--- | :--- |
| `createFuelEngine(config?)` | `@open-sport-fuel/core` | Creates an immutable, multi-tenant engine (supports custom `sports`, `protocols`, `plugins` with zero global state). |
| `engine.plan(input)` / `engine.safePlan(input)` | `@open-sport-fuel/core` | Deterministic Pre / Intra / Post targets (`g`, `ml`, `mg`), conserved `events[]`, `ClinicalEnvelope`, and uncertainty intervals (`safePlan` never throws). |
| `engine.verify(plan, items)` | `@open-sport-fuel/core` | Audits any custom or AI-generated food/drink manifest against `plan.envelope` (concentration, ORS tonicity, caffeine, allergens, overhydration). |
| `engine.planCourse(input)` | `@open-sport-fuel/core` | Splits a GPX track or manual segments across elevation & diurnal temperature curves into conserved per-checkpoint totals (plus optional custom unit counts). |
| `engine.planMultiDay(input)` | `@open-sport-fuel/core` | Tracks 48h–7d rolling glycogen, muscle-damage (EIMD) decay, carried fluid deficits, and IOC REDs Energy Availability. |
| `engine.calibrate(input)` | `@open-sport-fuel/core` | Updates personal indoor/outdoor sweat rate, sweat sodium, and gut carb ceiling from post-session weigh-in & GI feedback. |
| `simulateFuelTimeline(...)` | `@open-sport-fuel/core/sim` | Optional 3-compartment advective GI/glycogen kinetic simulator and Plan A/B/C heat contingencies. |

---

## Repository Structure Nodes

```text
Open-Sport-Fuel/
├── packages/
│   ├── core/                # [Core Required] Pure TypeScript calculation kernel (only runtime dep: zod)
│   │   └── src/
│   │       ├── physics/     # First-principles locomotion, thermal/aquatic sweat & substrate oxidation
│   │       ├── engine/      # Gatekeeper, Pre/Intra/Post, GPX course, multi-day, verifier & calibration
│   │       ├── sim/         # 3-compartment advective gastric-intestinal-glycogen ODE & Plan A/B/C
│   │       └── i18n/        # Decoupled warning message templates (en / zh)
│   ├── adapters/            # [Optional] Garmin, Strava, Zepp & Open Wearables normalizers + sensor guards
│   ├── portions/            # [Optional] Pluggable SKU/food portion mapper & 4D Pareto solver
│   └── mcp-server/          # [Optional] Stdio MCP server (6 tools + 3 catalog resources for AI agents)
├── spec/                    # Language-agnostic JSON specification & 13 golden conformance vectors
├── skills/open-sport-fuel/  # Companion AI Agent workflow skill & clinical guardrail instructions
├── scripts/shadow-test/     # 40-cohort (N=1,707) peer-reviewed paper benchmark & wearable trap audits
├── examples/                # Runnable quickstart, AI self-correction loop & BMS simulation scripts
├── playground/              # Local zero-bundler developer debug sandbox (`npm run playground`)
└── docs/                    # Clinical scope policy, 54-DOI evidence registry & empirical audit reports
```

---

## Bounded Sport Scope (12 Built-In Sports)

Rather than fabricating rules for 80+ niche activities, the built-in catalog covers **12 high-volume sports** anchored in published federation consensus or validated physical models:

- **Tier 1 (9 consensus sports)**: `road_running`, `trail_running`, `cycling` (road & indoor trainer), `swimming`, `triathlon`, `team_intermittent`, `racket_sports`, `strength_hypertrophy` (incl. CrossFit/HIIT/HYROX), `combat_sports`.
- **Tier 2 (3 wearable core sports)**: `hiking`, `rowing`, `general_walking_fitness`.
- **Excluded sports** (gravel / MTB off-road cycling, equestrian, skiing, dance, golf, climbing, surfing, diving, archery, motorsport, paragliding): degrade honestly to conservative `tier3_generic_met` with `OUT_OF_SCOPE_GENERIC_MET_FALLBACK`. Inject custom domain sports cleanly via `createFuelEngine({ sports })`.

---

## Documentation & Verification

- [Clinical Safety Disclaimer & Sport Scope](./docs/CLINICAL_SAFETY_AND_SCOPE.md)
- [12-Sport Empirical Cohort Validation (40 Studies, N = 1,707)](./docs/EMPIRICAL_COHORT_VALIDATION.md)
- [Architecture & Conservation Contracts](./docs/ARCHITECTURE.md)
- [Audited Peer-Reviewed Citation Registry (54 Papers)](./docs/EVIDENCE.md)
- [Real-World Athlete & Field Study Audit](./docs/SHADOW_TEST_AUDIT.md)
- [Contributing Guide](./CONTRIBUTING.md) · [Security Policy](./SECURITY.md) · [Changelog](./CHANGELOG.md)

```bash
npm test                  # Unit, conservation, safety, adapter & MCP tests (55 tests)
npm run typecheck         # Strict TypeScript typecheck
npm run spec:check        # Verify 13 golden conformance vectors
npm run benchmark:check   # Verify 40-cohort (N=1,707) empirical literature gate
npm run example:quickstart
```

---

## Contact & Maintainer

- **Author / Maintainer**: [@1094417737](https://github.com/1094417737)
- **Email**: [hasu-trail@foxmail.com](mailto:hasu-trail@foxmail.com)
- **Issues & Discussions**: [GitHub Issues](https://github.com/1094417737/Open-Sport-Fuel/issues)

---

## License

Released under the [MIT License](./LICENSE).
