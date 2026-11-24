# @open-sport-fuel/portions

Optional food/product portion mapper & 4D feasible Pareto solver for `@open-sport-fuel/core`.

Plug in your own SKU/food catalog via `customCatalog`, or use the built-in reference catalogs (`hand_portions`, `chinese_daily`, `convenience_store`, `sports_fuel`).

```ts
import { createFuelEngine } from '@open-sport-fuel/core'
import { mapFuelPlanToPractical } from '@open-sport-fuel/portions'

const engine = createFuelEngine()
const plan = engine.plan({
  athlete: { weightKg: 68 },
  activity: { sport: 'road_running', durationMinutes: 120, tempC: 20 },
})

const mapped = mapFuelPlanToPractical(plan, { customCatalog: myProductCatalog })
```

## License

MIT
