# @open-sport-fuel/core

Pure, headless TypeScript sports nutrition & hydration calculation kernel (`Input -> Grams / mL / mg + Safety Envelope`).

- **Zero UI / brand lock-in**: outputs pure physiological demands (`g`, `ml`, `mg`), conserved `IngestionEvent[]` schedules, `ClinicalEnvelope` bounds, and uncertainty intervals.
- **Safe by default**: hard medical exclusion refusal (`MEDICAL_EXCLUSION_DO_NOT_USE`) for diabetes, CKD, hypertension, eating disorders, and pregnancy; pediatric `<18y` zero-caffeine gatekeeper; wet-bulb heat abort.
- **Subpath exports**:
  - `@open-sport-fuel/core` — `createFuelEngine`, `calculateFuelPlan`, `verifyFuelingManifest`, `planCourseCheckpoints`, `planMultiDaySchedule`, `updateCalibrationState`, `PRESETS`
  - `@open-sport-fuel/core/sim` — 3-compartment advective GI/glycogen kinetic simulator (`simulateFuelTimeline`, `generateContingencyScenarios`)
  - `@open-sport-fuel/core/i18n` — Warning localization (`en` / `zh`)

## Quick Start

```ts
import { createFuelEngine } from '@open-sport-fuel/core'

const engine = createFuelEngine()
const res = engine.safePlan({
  athlete: { weightKg: 68, ageYears: 32 },
  activity: { sport: 'road_running', durationMinutes: 120, distanceKm: 21.1, tempC: 22 },
  lang: 'en',
})

if (res.success) {
  console.log(res.data.clinical.intra.carbsPerHour.recommended) // g/h
  console.log(res.data.clinical.intra.fluidPerHour.recommended) // ml/h
}
```

## License

MIT
