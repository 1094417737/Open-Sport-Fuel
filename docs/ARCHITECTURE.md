# Open-Sport-Fuel Architecture & Conservation Contracts (v0.4.0)

This document defines the v0.4.0 architectural boundaries, bounded sport governance, hard medical exclusion rules, and physical/clinical conservation invariants verified continuously in CI (`packages/core/tests/conservation.test.ts` and `spec/conformance-vectors.json`).

## 1. Bounded Sport Governance & Immutable Multi-Tenant Factory

- **Bounded Catalog**: `CORE_SPORT_CATALOG` contains exactly **12 validated sports** (9 `tier1_consensus` backed by international federation statements + 3 `tier2_applied` high-volume wearable activities).
- **Honest Tier-3 Degradation**: Unrecognized niche sports resolve to `tier3_generic_met` with conservative Compendium MET energy + basic hydration and emit `OUT_OF_SCOPE_GENERIC_MET_FALLBACK`.
- **Zero Global Mutable State**: Process-global registries (`registerSport`) have been removed. Multi-tenant deployments instantiate isolated engines via `createFuelEngine({ sports, protocols, plugins })`.

## 2. Subpath & Package Separation

- **`@open-sport-fuel/core`** (Pure, Locale-Agnostic Clinical Kernel):
  - `physics/locomotion.ts`: Minetti (2002) uphill/downhill + BMR + Pandolf (1977), Martin (1998) Newtonian cycling, sport-specific $\Delta$-efficiency power meters (rowing ~18% GE vs cycling ~24% GE), hydrodynamic swimming, composite triathlon, Wehrlin & Hallén (2006) altitude + Tanaka (2008) age $\text{VO}_{2\max}$ ceiling.
  - `physics/environment.ts`: Stull (2011) Wet-Bulb + Vecellio (2022) abort ($T_{wb} \ge 30.5^\circ\text{C}$), Parton-Logan (1981) asymmetric diurnal thermal integration, Cramer & Jay (2016) partitional calorimetry with exact convective wind sign, respiratory vapor loss, cold-water hypothermia.
  - `physics/bioenergetics.ts`: Swain (1994) `%HRmax -> %VO2max`, fitness crossover, fasted fat oxidation shift, mass-conserving glycogen pools.
  - `engine/gatekeeper.ts`: Hard medical exclusion (`diabetes_t1`, `diabetes_t2`, `ckd`, `hypertension`, `ed_history`, `isPregnant` → `not_applicable_medical_referral` + zero dosing + `MEDICAL_EXCLUSION_DO_NOT_USE`) plus healthy-athlete safety guardrails (pediatric `<18y`, rehab energy-deficit arbitration, amenorrhea REDs, iron/hepcidin timing).
  - `engine/course-planner.ts` & `engine/multi-day.ts`: O(n) ReDoS-proof GPX aid-station planner (Parton-Logan diurnal temperature + conserved checkpoint packing) and 48h–7d rolling glycogen/EIMD/fluid + Net-EEE IOC REDs engine.
  - `engine/verifier.ts`: Paradigm 1 deterministic manifest auditor (`verifyFuelingManifest`) consuming `plan.envelope` (enforcing empty-manifest rejection, cross-phase caffeine caps, liquid-only ORS brine tonicity, upper intra fluid EAH guard, and medical-exclusion refusal).
  - `engine/calibration.ts`: RQ-exact CO2-O2 + respiratory vapor, shared algebraic covariate inversion (`computeSweatCovariateMultiplier`), strict indoor/outdoor isolation, per-dimension `sampleCounts`, bidirectional sodium + lab patch protection.
- **`@open-sport-fuel/core/sim`** (Experimental Kinetic Subpath):
  - 3-compartment advective GI-plasma BMS ODE (`Stomach -> Intestine -> Plasma/Glycogen`) with exact advective solute transport (`eta = Q_s / V_s`), capped intestinal water absorption (~18.5 ml/min), maltodextrin DP + NaCl osmolality, independent SGLT1/GLUT5 kinetics, and step-size invariance (`dt = 1 min`).
- **`@open-sport-fuel/core/i18n`**: Decoupled locale renderer (`zh` / `en`) mapping structured `{ code, params }` warnings.
- **`@open-sport-fuel/portions`**: Optional reference food mapper & 4D feasible Pareto solver honoring multi-tag dietary intersections (`vegan ∩ low_fodmap`), 3-tier pre-exercise gastric emptying, fluid-first concentration caps, proportional `immediateSodiumMg`, and explicit shortfall diagnostics.
- **`@open-sport-fuel/adapters`**: Timezone-safe `CanonicalWearableIR` with wrist-sensor skin-heat warnings (`WRIST_TEMP_SENSOR_SKIN_HEAT_BIAS`) and strict positive duration fallback.
- **`@open-sport-fuel/mcp-server`**: Library-safe `index.ts` + dedicated `cli.ts`, exposing 3 MCP Resources (`osf://catalog/sports`, `osf://catalog/protocols`, `osf://citations`) and 6 orthogonal compact tools (`fuel_plan`, `fuel_verify`, `fuel_course`, `fuel_multiday`, `fuel_simulate`, `fuel_calibrate`).

## 3. Iron Conservation Invariants (Verified in CI)

1. **Event-Stream Mass Conservation**: `intra.totalCarbsG === sum(events.carbsG)`, `totalFluidMl === sum(events.fluidMl)`, `totalSodiumMg === sum(events.sodiumMg)` via Largest-Remainder exact-quota partitioning; zero events at exact finish or underwater during triathlon swim legs.
2. **Advective 3-Compartment Conservation**: Zero sodium teleportation when `fluidAdherence === 0`; `totalExogenousFluidAbsorbedMl <= totalExogenousFluidIngestedMl`; liver glycogen never supercompensates mid-exercise; only newly generated metabolic water (`0.555 ml/g`) offsets net TBW loss.
3. **Edelman / Shirreffs-Maughan Post-Exercise Stoichiometry**: Signed net water/sodium balance; negative deficit triggers Overhydrated EAH Triage (`immediateFluidMl = 0`); large-deficit `immediateSodiumMg` stays proportional (`<= 1450 mg/L`), never dumping multi-hour sodium into a single hypertonic bottle.
4. **Default-Free Wearable Merge**: MCP overrides validate against `AthleteOverrideSchema` & `ActivityOverrideSchema` (zero `.default()`s) before merging over wearable telemetry.
