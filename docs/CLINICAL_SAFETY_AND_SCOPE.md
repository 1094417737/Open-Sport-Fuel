# Clinical Safety Disclaimer & Bounded Sport Scope Policy

## 1. Medical & Clinical Disclaimer + Hard Exclusion Policy

**Open-Sport-Fuel** is an open-source, educational sports-science calculation library and deterministic constraint verifier intended **strictly for healthy, non-pregnant recreational and athletic populations**. **It is NOT a medical device and does NOT constitute medical diagnosis, clinical nutrition therapy, or individualized medical advice.**

- **Hard Medical Exclusion (DO NOT USE)**: If an athlete profile includes **Type 1 or Type 2 diabetes (`diabetes_t1`/`diabetes_t2`)**, **chronic kidney disease (`ckd`)**, **hypertension / cardiovascular disease (`hypertension`)**, **eating disorder history (`ed_history`)**, or **pregnancy (`isPregnant: true`)**, the engine intentionally refuses to generate heuristic quantitative fueling plans. It immediately returns `meta.applicability = "not_applicable_medical_referral"`, zero prescribed dosing, and a critical `MEDICAL_EXCLUSION_DO_NOT_USE` warning instructing the user to follow their licensed physician or registered clinical sports dietitian (CSSD / SENr).
- **Pediatric Athletes (`ageYears < 18`)**: Caffeine is locked to `0 mg`, routine adult creatine and experimental protocols are blocked, intra-exercise carbs are capped at `<= 60 g/h` with weight-scaled fluid limits, and energy-restriction modes (`fat_loss`, `isFasted`, `train_low`) are vetoed (AAP 2011).
- **Acute Environmental & Fluid Hazards**: Uncompensable heat alerts (`CRITICAL_UNCOMPENSABLE_HEAT_ABORT` at $T_{wb} \ge 30.5^\circ\text{C}$ or extreme dry heat $\ge 42^\circ\text{C}$) and overhydration alerts (`OVERHYDRATION_EAH_TRIAGE_POST`) represent conservative physiological safety boundaries; immediate clinical evaluation is required whenever symptoms of exertional heat stroke (EHS) or exercise-associated hyponatremia (EAH) occur.

---

## 2. Bounded 12-Sport Scope Rationale (Why Niche Sports Are Excluded)

An "infinite open world" of 80+ sports inevitably degrades into fabricated rules and silent metabolic errors. Open-Sport-Fuel deliberately intersects **real-world smartwatch activity volume** (Strava Year in Sport & Garmin Connect Annual Reports) with **peer-reviewed international federation nutrition consensus statements**:

### Included Core Catalog (12 Sports — Covering >90% of Real-World Wearable Volume)

| Tier | Sport ID | Primary Sports Covered | Scientific Consensus Anchor |
| :--- | :--- | :--- | :--- |
| **Tier 1** (9) | `road_running` | Road running, marathon, half marathon, track, treadmill | World Athletics 2019; ACSM 2016; Minetti 2002 |
| **Tier 1** | `trail_running` | Trail running, mountain ultra (50K–100M) | ISSN Ultra 2019 (Tiller); Minetti 2002; Pandolf 1977 |
| **Tier 1** | `cycling` | Road cycling, indoor trainer / spinning (asphalt $C_{rr}$ & power-meter anchored) | UCI 2026; Martin 1998 Newtonian power; Blocken 2018 |
| **Tier 1** | `swimming` | Pool lap swimming & open-water swimming (`<=6%` hypotonic cap) | FINA 2014; Macaluso 2011 |
| **Tier 1** | `triathlon` | Sprint / Olympic / 70.3 / Ironman (swim → T1 → bike → T2 → run) | Jeukendrup 2011; FINA 2014; UCI 2026 |
| **Tier 1** | `team_intermittent` | Soccer, basketball, rugby, hockey, volleyball | UEFA 2021; Rollo & Tarnowski 2021–2022 |
| **Tier 1** | `racket_sports` | Tennis, badminton, padel, pickleball, squash, table tennis | ITF / WTA / ATP 2025; GSSI Tennis Heat Studies |
| **Tier 1** | `strength_hypertrophy` | Gym resistance training, weightlifting, powerlifting, CrossFit, HIIT, HYROX | ISSN Protein & Creatine 2017; Trommelen 2023 |
| **Tier 1** | `combat_sports` | Boxing, MMA, wrestling, BJJ, judo, kickboxing, Muay Thai | Reale 2017; Carter 2004 (mouth rinse) |
| **Tier 2** (3) | `hiking` | Day hiking, trekking, mountaineering, backpacking | Minetti 2002 (walk); Pandolf 1977; Castellani 2006 |
| **Tier 2** | `rowing` | Rowing, indoor Concept2 ergometer, kayaking/canoeing | ACSM 2016; 18% $\Delta$-efficiency power meter |
| **Tier 2** | `general_walking_fitness` | Brisk walking (#2 globally on Strava/Garmin), yoga, pilates, stretching, elliptical | 2024 Adult Compendium; Sawka 2007 |

### Explicitly Excluded from Core (Routed Honestly to Tier-3 Generic MET Fallback)

Activities such as **gravel / mountain biking (砾石 / 山地越野骑行)**, **equestrian (马术)**, **alpine/nordic skiing & snowboarding (滑雪)**, **dance & ballet (舞蹈)**, **golf (高尔夫)**, **rock climbing & bouldering (攀岩)**, **surfing (冲浪)**, **scuba/freediving (潜水)**, **archery/shooting (射箭/射击)**, **motorsport (赛车)**, and **paragliding (滑翔伞)** are deliberately **excluded** from the built-in catalog because they either lack broadly applicable nutrition consensus, involve unmodeled off-road rolling resistance / suspension losses (gravel & MTB without a power meter), involve unique specialized hazards (hyperbaric DCS, apnea hypoxia, cold alpine lift-cycle intermittency, isometric forearm grip), or represent long-tail niche volume.

- Calling `calculateFuelPlan` with any excluded sport never crashes and never fabricates endurance carb-loading: it transparently resolves to `tier3_generic_met` (conservative Compendium MET + basic hydration) and emits `OUT_OF_SCOPE_GENERIC_MET_FALLBACK`.
- Domain-specific apps that need specialized niche models can inject them cleanly via `createFuelEngine({ sports })`.
