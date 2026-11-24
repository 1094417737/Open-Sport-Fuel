import { PRESETS } from '@open-sport-fuel/core'
import { generateContingencyScenarios, simulateFuelTimeline } from '@open-sport-fuel/core/sim'
import { solvePortionStrategies } from '@open-sport-fuel/portions'

console.log('=== 1. Experimental BMS Simulation (Trail 50K, 100% vs 40% Carb Adherence) ===')
const bmsFull = simulateFuelTimeline(PRESETS.trail50k, { stepMinutes: 30, intakeAdherence: 1.0 })
const bmsUnderfueled = simulateFuelTimeline(PRESETS.trail50k, { stepMinutes: 30, intakeAdherence: 0.4 })

console.log('Full Adherence Summary:', bmsFull.summary)
console.log('Aviation Reserves:', bmsFull.reserves)
console.log('Underfueled (40% adherence) First Bonk Risk Minute:', bmsUnderfueled.summary.firstBonkRiskMinute)
console.log('Sample BMS Checkpoints (Full Adherence):')
for (const pt of bmsFull.timeline.filter((_, idx) => idx % 3 === 0)) {
  console.log(
    `  [${pt.timeLabel}] Glycogen SOC: ${pt.glycogenSocPct}% (Liver ${pt.liverSocPct}%) | COB: ${pt.carbsOnBoardG}g | Dehydration: ${pt.dehydrationPctBodyMass}% | Status: ${pt.status}`
  )
}

console.log('\n=== 2. F1-Style Plan A / B / C Contingency Stress Test (Marathon) ===')
const contingencies = generateContingencyScenarios(PRESETS.marathon)
console.log('Plan B vs A Deltas:', contingencies.deltasPlanBvsA)
console.log('  - Plan A totalCarbsG:', contingencies.scenarios.planA.plan.clinical.intra.totalCarbsG)
console.log('  - Plan B totalCarbsG:', contingencies.scenarios.planB.plan.clinical.intra.totalCarbsG)
console.log('  - Plan C carbsPerHour:', contingencies.scenarios.planC.plan.clinical.intra.carbsPerHour.recommended)

console.log('\n=== 3. Multi-Constraint Pareto Portion Solver (Post-Workout Recovery) ===')
const solved = solvePortionStrategies(
  {
    carbsG: 65,
    proteinG: 32,
    fluidMl: 600,
    sodiumMg: 450,
    includeVegetables: true,
  },
  { phase: 'post', currency: 'CNY', maxBudget: 25, lang: 'zh' }
)
console.log(solved.summaryText)
