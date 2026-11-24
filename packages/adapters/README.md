# @open-sport-fuel/adapters

Explicit-timezone wearable telemetry normalizers (`CanonicalWearableIR`) for Garmin, Strava, Zepp, and Open Wearables payloads, with automatic wrist-sensor skin-heat bias (`+5°C` to `+15°C`) and elapsed-vs-moving duration guards.

```ts
import { createFuelEngine } from '@open-sport-fuel/core'
import { normalizeGarminActivity, canonicalIrToPlanInput } from '@open-sport-fuel/adapters'

const ir = normalizeGarminActivity(garminPayload, {
  utcOffsetMinutes: 480,
  ambientTempC: 14,
})
const engine = createFuelEngine()
const plan = engine.plan(canonicalIrToPlanInput(ir, { weightKg: 70 }))
```

## License

MIT
