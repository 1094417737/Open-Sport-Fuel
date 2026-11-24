# Changelog

All notable changes to **Open-Sport-Fuel** are documented in this file.

## [0.4.0] - 2026-11-24

### Added
- **Agent Skill (`skills/open-sport-fuel/SKILL.md`)**: Standard multi-platform AI Agent skill encoding the deterministic `fuel_plan -> LLM meal drafting -> fuel_verify self-correction -> fuel_calibrate` workflow and clinical red lines.
- **GPX / Course Aid-Station Fueling Planner (`planCourseCheckpoints` & `parseGpxTrack`)**: Zero-dependency GPX XML parser + segment-level Minetti slope, Millet fatigue pacing, and Parton-Logan diurnal temperature integration for checkpoint-by-checkpoint gel/water/sodium/caffeine packing cards.
- **Multi-Day Rolling State Engine (`planMultiDaySchedule`)**: Tracks 48h–7d rolling muscle/liver glycogen recovery, 24–48h EIMD resynthesis impairment, cumulative fluid deficit carryover, daily protein adequacy, and Energy Availability / REDs risk alerts across consecutive training days or stage races.
- **Interactive Local Playground (`npm run playground`)**: Zero-bundler browser UI visualizing 3-compartment BMS glycogen/osmolality curves, dry-gel vs. hydrated comparisons, Plan A/B/C deltas, GPX checkpoint tables, and multi-day recovery curves.
- **Pure Headless SDK & Bring-Your-Own Product Specs**: Removed hardcoded `25g` gel / `500ml` flask / `250mg` salt capsule defaults from `planCourseCheckpoints` (omitted specs return `null` unit counts alongside pure `g`/`ml`/`mg`), added non-throwing `engine.safePlan(input)` and tenant-aware `engine.calibrate(input)`, set conservative `caffeineHabitual = false` default (`<=200 mg` ceiling), and enabled float `ageYears` inputs.
- **12-Sport Empirical Literature Back-Testing (`npm run benchmark:cohorts`, `docs/EMPIRICAL_COHORT_VALIDATION.md`)**: Back-tested 40 peer-reviewed experimental & field cohorts ($N = 1,707$ athletes) across all 12 built-in sports (**98% / 65 of 66 empirical checks**, **40/40 GI osmolality safety**, **16/16 long-duration bonk protection**), fixing Nadel (1974) aquatic water-cooling, Cramer-Jay level locomotion mechanical efficiency + ISO 9920 dynamic clothing insulation + Candas dripping sweat inefficiency, Pandolf mountain hiking terrain cost, and solvent-safe (`<=13%`) prolonged endurance glycogen-sparing floors.
- **Real-World Shadow Testing & Audit (`scripts/shadow-test/`, `docs/SHADOW_TEST_AUDIT.md`)**: 10 public athlete & published literature cases (PF&H UTMB/Chicago/IRONMAN, GSSI soccer/tennis, Macaluso swimming, World Rowing) plus Garmin wrist-temp bias trap audited against model outputs.
- **Wearable Temperature Bias & Elapsed-Time Guards (`@open-sport-fuel/adapters`)**: Explicit `ambientTempC` override, `tempSensorSource` provenance, `wrist_sensor_biased` warning for Garmin/watch internal sensors (+5 to +15°C skin heat bias), and `elapsedDurationMinutes` vs `movingDurationMinutes` tracking.
- **Governance & CI Drift Protection**: Added `CHANGELOG.md`, `CONTRIBUTING.md`, `docs/CLINICAL_SAFETY_AND_SCOPE.md`, plus `typecheck`, `spec:export` drift verification, and example smoke tests in `.github/workflows/ci.yml`.

### Changed & Hardened (v0.4.0 Subtraction & Red-Team Lock Release)
- **Hard Medical Exclusion for Chronic Conditions & Pregnancy**: Profiles with `diabetes_t1`, `diabetes_t2`, `ckd`, `hypertension`, `ed_history`, or `isPregnant` now short-circuit immediately to `meta.applicability = "not_applicable_medical_referral"`, zero prescribed dosing, and `MEDICAL_EXCLUSION_DO_NOT_USE` (and `verifyFuelingManifest` refuses approval).
- **Unified `0.4.0` Versioning & Complete 6-Tool MCP Server**: Added `SDK_VERSION` Single Source of Truth, wired `fuel_course` and `fuel_multiday` plus wearable telemetry warnings into `@open-sport-fuel/mcp-server`, and hardened CLI `--version`/`SIGINT` handling.
- **Deterministic Physics & Kinetics Fixes**: Fixed GPX Parton-Logan minute-vs-hour diurnal sampling, O(n) ReDoS-proof GPX parser, `events.ts` open-water `steady` routing, shared algebraic `computeSweatCovariateMultiplier` round-trip symmetry, strict MFO `fat + carb === 1` normalization, non-inverted depleted-glycogen carb demand, extreme dry-heat (`>=42°C`) abort, solar daytime separation for evening runs, multi-day Net-EEE IOC REDs calculation & monotonic EIMD composition, and solid-vs-liquid ORS sodium verification.
- **Security & Honesty Hardening**: Escaped all Playground DOM outputs (XSS fix), added 512 KB body limit / Host validation / CSP headers to `playground-server.ts`, enforced strict honest ±35% thresholds in `shadow-test`, and synced audited citations (`ITF_WTA_ATP_2025`, `UCI_2026_CYCLING`, `PEELING_2009_HEPCIDIN`).
- **Purified 12-Sport Scope Aliases**: Scoped `cycling` strictly to road & indoor trainer (explicitly excluding off-road `gravel` / `mtb` rolling-resistance variance), blocked cross-category prefix hijacks (`motorcycling`, `horse_ride`, `e_bike`), moved `hyrox` to hybrid strength conditioning, and kept excluded sports routed transparently to `tier3_generic_met`.

## [0.3.0] - 2026-11-23

### Added
- **5 Paradigm Upgrades**:
  1. `ClinicalEnvelope` + deterministic `verifyFuelingManifest` (`fuel_verify`) for LLM meal self-correction.
  2. First-principles physics kernel: Minetti (2002) + BMR + Pandolf (1977), Martin (1998) Newtonian cycling, sport-specific $\Delta$-efficiency power meters, Stull Wet-Bulb / Vecellio (2022) abort, Parton-Logan (1981) diurnal integration, Cramer & Jay (2016) partitional calorimetry, 3-compartment advective BMS ODE, Edelman/Shirreffs-Maughan post-exercise stoichiometry, covariate-inverting bidirectional calibration.
  3. Non-bypassable Clinical Safety Gatekeeper (pediatric `<18y`, pregnancy, diabetes, CKD, hypertension, ED/low-BMI, rehab conflict arbitration, amenorrhea REDs, Moore `>=60y` protein ramp) + audited 54-citation registry (purged fabricated `AIZAWA_2009`).
  4. Confidence-aware `UncertainQuantity` intervals + pure FNV-1a `provenanceHash`.
  5. Immutable multi-tenant `createFuelEngine({ sports, protocols, plugins })`, decoupled `@open-sport-fuel/core/i18n`, timezone-safe `CanonicalWearableIR`, modern MCP server (3 Resources + 4 compact orthogonal tools + dedicated `cli.ts`), and Spec-First `spec/open-sport-fuel.spec.json` + 12 golden conformance vectors.
- **Bounded 12-Sport Governance**: Anchored built-in catalog to 9 Tier-1 consensus sports + 3 Tier-2 high-volume wearable sports.

## [0.2.0] - 2026-11-20

- Introduced orthogonal locomotion routing, unified `IngestionEvent[]` conservation, `@open-sport-fuel/core/sim` BMS & Plan A/B/C contingencies, constraint-aware `@open-sport-fuel/portions`, Open Wearables bundle adapter, and PubMed Evidence Radar.
