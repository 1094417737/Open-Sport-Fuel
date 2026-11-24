# Contributing to Open-Sport-Fuel

Thank you for helping make open-source sports nutrition & rehabilitation calculation transparent, conservative, and scientifically rigorous!

## 1. Evidence-as-Code Policy (Non-Negotiable)

Open-Sport-Fuel **never** accepts unverified heuristics or hallucinated citations. Any PR that modifies a physiological formula, clinical threshold, or safety cap MUST include:

1. **Peer-Reviewed DOI / Citation** registered in `packages/core/src/evidence.ts` with an honest evidence tier (`consensus`, `clinical_guideline`, or `emerging`).
   - Level-A international federation consensus / position stands may update default behavior (`consensus-acsm-2016`).
   - Single-lab or early-stage findings MUST be marked `tier: 'emerging'` or scoped to opt-in protocols (`modern-endurance-2024` / `experimental-elite-2026`).
2. **Adversarial Boundary & Conservation Tests** in `packages/core/tests/conservation.test.ts` proving:
   - Mass conservation (`intra.total === sum(events)`, `absorbedFluid <= ingestedFluid`, no liver supercompensation).
   - Clinical safety invariance (hard medical exclusion for chronic disease & pregnancy, pediatric `<18y`, wet-bulb/dry-heat abort, overhydration triage).
3. **Conformance Spec Sync**: Run `npm run spec:export` when intentionally changing golden specs, and ensure `npm run spec:check` passes cleanly.

## 2. Bounded Sport Scope Policy

To keep Open-Sport-Fuel maintainable and scientifically trustworthy, **we do NOT expand `CORE_SPORT_CATALOG` with niche or low-evidence sports** (e.g., equestrian, alpine skiing, dance, golf, climbing, surfing, scuba/apnea, motorsport, archery).

A new built-in sport is only considered if it satisfies **BOTH**:
- Top-tier global wearable recording volume (e.g., Strava Year in Sport / Garmin Connect annual report), **AND**
- Published peer-reviewed sport-specific nutrition consensus or validated biomechanical/thermoregulatory model.

For specialized vertical sports, contribute an external plugin pack using the immutable factory:

```ts
import { createFuelEngine } from '@open-sport-fuel/core'

const customEngine = createFuelEngine({ sports: [/* your SportDefinition[] */] })
```

## 3. Local Development Checklist

Before opening a Pull Request, verify all checks pass with exit code 0:

```bash
npm ci
npm run build
npm run typecheck
npm test
npm run spec:check
npm run example:quickstart
npm run example:agent
npm run example:bms
```
