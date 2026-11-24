# Open-Sport-Fuel 12-Sport Empirical Cohort Back-Test & Dynamic Fueling Audit (v0.4.0)

> Generated on 2026-11-24T09:28:55.582Z · **40 peer-reviewed experimental/field cohorts** across **all 12 built-in sports** · **Total measured sample pool: N = 1707 participants**.

## 1. Executive Validation Summary

- **Empirical Paper-vs-SDK Checks Passed**: **65/66 (98%)** (strict uninflated paper ranges, zero artificial padding).
- **GI Osmolality Safety Across All 40 Cohorts**: **40/40** stayed strictly within safe gastric osmolality (<= 450 mOsm/kg) and concentration (<= 14%) — zero self-inflicted GI slowdown.
- **Long-Duration Endurance Performance Protection (>= 2.5h)**: **16/16** prolonged cohorts maintained higher glycogen SOC and delayed/eliminated bonk compared to zero-CHO / ad-libitum under-fueling.

## 2. Per-Sport Coverage & Sample Size Matrix (All 12 Built-In Sports)

| Built-In Sport ID | Cohorts Tested | Total Sample ($N$) | Empirical Check Pass Rate |
| :--- | :---: | :---: | :---: |
| `road_running` | 4 | 313 | 4/4 (100%) |
| `trail_running` | 4 | 90 | 6/6 (100%) |
| `cycling` | 3 | 121 | 4/4 (100%) |
| `swimming` | 4 | 44 | 5/5 (100%) |
| `triathlon` | 4 | 114 | 7/7 (100%) |
| `team_intermittent` | 4 | 550 | 7/7 (100%) |
| `racket_sports` | 3 | 77 | 5/6 (83%) |
| `strength_hypertrophy` | 4 | 149 | 5/5 (100%) |
| `combat_sports` | 3 | 81 | 5/5 (100%) |
| `hiking` | 2 | 17 | 4/4 (100%) |
| `rowing` | 2 | 37 | 4/4 (100%) |
| `general_walking_fitness` | 3 | 114 | 9/9 (100%) |

## 3. Full 40-Cohort Back-Test Results (Paper Ground Truth vs. SDK + 3-Comp BMS)

| Sport | Published Study & Cohort ($N$) | SDK Output | Paper vs. SDK Audit | BMS Dynamic Fueling & GI Check | Status |
| :--- | :--- | :--- | :--- | :--- | :---: |
| `road_running` | Hansen et al. (2014) IJSNEM — Copenhagen Marathon RCT (N=14) | 3013 kcal · 0.87 L/h · 71 g/h · 772 ml/h | ✅ CHO 71 g/h vs [55–75] | SDK min SOC 86% (bonk=none) vs 0g-CHO 38% (bonk=150) | Peak Osm 264 mOsm | ✅ PASS |
| `road_running` | Pfeiffer et al. (2012) MSSE — Marathon Field Cohort (N=48) | 2808 kcal · 1.03 L/h · 63 g/h · 905 ml/h | ✅ CHO 63 g/h vs [55–80] | SDK min SOC 36% (bonk=none) vs 0g-CHO 9% (bonk=98) | Peak Osm 212 mOsm | ✅ PASS |
| `road_running` | Barnes et al. (2019) J Sports Sci — GSSI Normative Sweat Dataset (N=250) | 1160 kcal · 1.11 L/h · 60 g/h · 944 ml/h | ✅ Sweat 1.11 L/h vs [0.71–1.85] | Min SOC 75% | Peak Osm 197 mOsm | Dehyd 1.3% | ✅ PASS |
| `road_running` | PF&H Case Study — Chicago Marathon (N=1) | 2677 kcal · 1.17 L/h · 88 g/h · 1000 ml/h | ✅ CHO 88 g/h vs [70–100] | SDK min SOC 43% (bonk=none) vs 0g-CHO 9% (bonk=82) | Peak Osm 258 mOsm | ✅ PASS |
| `trail_running` | Viribay et al. (2020) Nutrients — Mountain Marathon RCT (N=20) | 3720 kcal · 1.04 L/h · 98 g/h · 913 ml/h | ✅ CHO 98 g/h vs [85–120] | SDK min SOC 93% (bonk=none) vs 0g-CHO 14% (bonk=129) | Peak Osm 339 mOsm | ✅ PASS |
| `trail_running` | Costa et al. (2014) & Wardenaar et al. (2015) — Ultra Field Cohorts (N=68) | 5718 kcal · 0.66 L/h · 55 g/h · 577 ml/h | ✅ Sweat 0.66 L/h vs [0.45–1.4]<br>✅ CHO 55 g/h vs [50–80] | SDK min SOC 115% (bonk=none) vs 0g-CHO 30% (bonk=263) | Peak Osm 252 mOsm | ✅ PASS |
| `trail_running` | PF&H Case Study — UTMB 171km Male (N=1) | 13157 kcal · 0.64 L/h · 77 g/h · 585 ml/h | ✅ CHO 77 g/h vs [60–100]<br>✅ Fluid 585 ml/h vs [450–850] | SDK min SOC 109% (bonk=none) vs 0g-CHO 0% (bonk=188) | Peak Osm 330 mOsm | ✅ PASS |
| `trail_running` | PF&H Case Study — UTMB 171km Female (N=1) | 11423 kcal · 0.3 L/h · 38 g/h · 289 ml/h | ✅ CHO 38 g/h vs [35–65] | SDK min SOC 102% (bonk=none) vs 0g-CHO 0% (bonk=207) | Peak Osm 338 mOsm | ✅ PASS |
| `cycling` | Smith et al. (2013) MSSE — Curvilinear CHO Dose-Response RCT (N=51) | 2060 kcal · 0.91 L/h · 63 g/h · 803 ml/h | ✅ CHO 63 g/h vs [60–90] | SDK min SOC 60% (bonk=none) vs 0g-CHO 33% (bonk=103) | Peak Osm 232 mOsm | ✅ PASS |
| `cycling` | Podlogar et al. (2022) MSSE — 13C-Isotope 120 vs 90 g/h Cycling RCT (N=16) | 2682 kcal · 1.01 L/h · 95 g/h · 889 ml/h | ✅ Energy 2682 kcal vs [2300–3100]<br>✅ CHO 95 g/h vs [90–120] | SDK min SOC 104% (bonk=none) vs 0g-CHO 49% (bonk=150) | Peak Osm 345 mOsm | ✅ PASS |
| `cycling` | Pfeiffer et al. (2012) MSSE — Competitive Road Cycling Field Cohort (N=54) | 4171 kcal · 1.04 L/h · 85 g/h · 920 ml/h | ✅ CHO 85 g/h vs [55–90] | SDK min SOC 32% (bonk=none) vs 0g-CHO 0% (bonk=95) | Peak Osm 266 mOsm | ✅ PASS |
| `swimming` | Maughan et al. (2009) IJSNEM — National Pool Swimmers (N=17) | 1488 kcal · 0.3 L/h · 16 g/h · 304 ml/h | ✅ Sweat 0.3 L/h vs [0.21–0.45]<br>✅ Fluid 304 ml/h vs [200–500] | Min SOC 60% | Peak Osm 180 mOsm | Dehyd 0.2% | ✅ PASS |
| `swimming` | Macaluso et al. (2011) — 5km Swim @ 23°C Water (N=9) | 1557 kcal · 0.69 L/h · 38 g/h · 663 ml/h | ✅ Sweat 0.69 L/h vs [0.25–0.75] | Min SOC 45% | Peak Osm 177 mOsm | Dehyd 0.5% | ✅ PASS |
| `swimming` | Macaluso et al. (2011) — 5km Swim @ 27°C Water (N=9) | 1557 kcal · 0.95 L/h · 45 g/h · 842 ml/h | ✅ Sweat 0.95 L/h vs [0.4–1.12] | Min SOC 42% | Peak Osm 170 mOsm | Dehyd 0.7% | ✅ PASS |
| `swimming` | Macaluso et al. (2011) — 5km Swim @ 32°C Warm Water (N=9) | 1557 kcal · 1.28 L/h · 45 g/h · 1000 ml/h | ✅ Sweat 1.28 L/h vs [0.85–1.65] | Min SOC 33% | Peak Osm 154 mOsm | Dehyd 1.2% | ✅ PASS |
| `triathlon` | Kimber et al. (2002) IJSNEM — Ironman Energy Balance (N=18) | 8579 kcal · 0.93 L/h · 81 g/h · 803 ml/h | ✅ Energy 8579 kcal vs [6500–9500]<br>✅ CHO 81 g/h vs [65–95] | SDK min SOC 71% (bonk=none) vs 0g-CHO 0% (bonk=154) | Peak Osm 281 mOsm | ✅ PASS |
| `triathlon` | Pfeiffer et al. (2012) MSSE — Ironman Hawaii & Germany (N=94) | 8819 kcal · 1.07 L/h · 66 g/h · 913 ml/h | ✅ CHO 66 g/h vs [55–85] | SDK min SOC 5% (bonk=378) vs 0g-CHO 0% (bonk=127) | Peak Osm 213 mOsm | ✅ PASS |
| `triathlon` | PF&H Case Study — IRONMAN 70.3 World Championship (N=1) | 4297 kcal · 1.2 L/h · 98 g/h · 1030 ml/h | ✅ CHO 98 g/h vs [85–120]<br>✅ Fluid 1030 ml/h vs [600–1050] | SDK min SOC 49% (bonk=none) vs 0g-CHO 0% (bonk=104) | Peak Osm 277 mOsm | ✅ PASS |
| `triathlon` | PF&H Case Study — IRONMAN Kona Female (N=1) | 6958 kcal · 1.51 L/h · 89 g/h · 1000 ml/h | ✅ CHO 89 g/h vs [65–100]<br>✅ Fluid 1000 ml/h vs [800–1200] | SDK min SOC 63% (bonk=none) vs 0g-CHO 0% (bonk=114) | Peak Osm 252 mOsm | ✅ PASS |
| `team_intermittent` | Barnes et al. (2019) J Sports Sci — GSSI Normative Soccer (N=280) | 959 kcal · 0.8 L/h · 35 g/h · 694 ml/h | ✅ Sweat 0.8 L/h vs [0.56–1.32]<br>✅ CHO 35 g/h vs [30–60] | Min SOC 81% | Peak Osm 195 mOsm | Dehyd 0.7% | ✅ PASS |
| `team_intermittent` | Barnes et al. (2019) J Sports Sci — GSSI Normative Basketball (N=220) | 1140 kcal · 1.22 L/h · 42 g/h · 1000 ml/h | ✅ Sweat 1.22 L/h vs [0.53–1.37]<br>✅ CHO 42 g/h vs [30–60] | Min SOC 81% | Peak Osm 148 mOsm | Dehyd 1.1% | ✅ PASS |
| `team_intermittent` | Tarnowski et al. (2022) Nutrients — Elite Female Soccer (N=26) | 1010 kcal · 0.83 L/h · 47 g/h · 710 ml/h | ✅ Sweat 0.83 L/h vs [0.64–1.32]<br>✅ Fluid 710 ml/h vs [500–950] | Min SOC 58% | Peak Osm 240 mOsm | Dehyd 0.9% | ✅ PASS |
| `team_intermittent` | Rollo / Tarnowski (2021) Nutrients — Elite Male Soccer Hot (N=24) | 1238 kcal · 1.47 L/h · 47 g/h · 1000 ml/h | ✅ Sweat 1.47 L/h vs [1.2–1.66] | Min SOC 52% | Peak Osm 267 mOsm | Dehyd 2% | ✅ PASS |
| `racket_sports` | Abián-Vicén et al. (2012) PLoS ONE — National Badminton Men (N=35) | 743 kcal · 1.17 L/h · 50 g/h · 991 ml/h | ✅ Sweat 1.17 L/h vs [0.68–1.6]<br>✅ Fluid 991 ml/h vs [550–1200] | Min SOC 72% | Peak Osm 164 mOsm | Dehyd 0.9% | ✅ PASS |
| `racket_sports` | Abián-Vicén et al. (2012) PLoS ONE — National Badminton Women (N=35) | 611 kcal · 0.84 L/h · 50 g/h · 718 ml/h | ✅ Sweat 0.84 L/h vs [0.38–1.66]<br>✅ Fluid 718 ml/h vs [550–1200] | Min SOC 72% | Peak Osm 206 mOsm | Dehyd 0.7% | ✅ PASS |
| `racket_sports` | Tippet et al. (2011) J Athl Train — WTA Pro Tennis Heat (N=7) | 1133 kcal · 1.29 L/h · 30 g/h · 1000 ml/h | ❌ Sweat 1.29 L/h vs [1.5–2.5]<br>✅ CHO 30 g/h vs [30–60] | Min SOC 76% | Peak Osm 111 mOsm | Dehyd 2.1% | ⚠️ GAP |
| `strength_hypertrophy` | Cronin et al. (2016) IJES — CrossFit Sweat Men (N=30) | 683 kcal · 1.52 L/h · 50 g/h · 1000 ml/h | ✅ Sweat 1.52 L/h vs [1.18–2.14] | Min SOC 75% | Peak Osm 172 mOsm | Dehyd 1% | ✅ PASS |
| `strength_hypertrophy` | Cronin et al. (2016) IJES — CrossFit Sweat Women (N=20) | 549 kcal · 1.08 L/h · 50 g/h · 920 ml/h | ✅ Sweat 1.08 L/h vs [0.62–1.16] | Min SOC 74% | Peak Osm 172 mOsm | Dehyd 0.8% | ✅ PASS |
| `strength_hypertrophy` | Willis et al. (2019) JPAH & WKU HIFT Calorimetry (N=50) | 483 kcal · 1 L/h · 38 g/h · 850 ml/h | ✅ Energy 483 kcal vs [352–584] | Min SOC 88% | Peak Osm 148 mOsm | Dehyd 0.6% | ✅ PASS |
| `strength_hypertrophy` | Henselmans et al. (2022) Nutrients — 49-Study Resistance Review (N=49) | 453 kcal · 0.42 L/h · 0 g/h · 374 ml/h | ✅ Energy 453 kcal vs [250–480]<br>✅ Zero intra CHO (0 g/h) | Min SOC 92% | Peak Osm 43 mOsm | Dehyd 0.2% | ✅ PASS |
| `combat_sports` | Rivera-Brown & De Félix-Dávila (2012) — Tropical Adolescent Judo (N=24) | 802 kcal · 1.27 L/h · 18 g/h · 770 ml/h | ✅ Sweat 1.27 L/h vs [0.8–1.5]<br>✅ Zero youth caffeine (0 mg) | Min SOC 71% | Peak Osm 208 mOsm | Dehyd 2.9% | ✅ PASS |
| `combat_sports` | Ceylan & Santos (2022) — U15 Youth Judo Training (N=22) | 588 kcal · 0.56 L/h · 18 g/h · 476 ml/h | ✅ Sweat 0.56 L/h vs [0.55–1.15]<br>✅ Zero youth caffeine (0 mg) | Min SOC 75% | Peak Osm 174 mOsm | Dehyd 1.2% | ✅ PASS |
| `combat_sports` | Reale et al. (2017) IJSPP — Adult Combat Sparring & Weigh-In Recovery (N=35) | 916 kcal · 1.81 L/h · 18 g/h · 1000 ml/h | ✅ Sweat 1.81 L/h vs [1–1.9] | Min SOC 60% | Peak Osm 218 mOsm | Dehyd 6.2% | ✅ PASS |
| `hiking` | Ainslie et al. (2002) J Appl Physiol — Mountain Hill Walking (Young) (N=9) | 2428 kcal · 0.37 L/h · 17 g/h · 335 ml/h | ✅ Energy 2428 kcal vs [2200–3600]<br>✅ Sweat 0.37 L/h vs [0.3–0.9] | SDK min SOC 82% (bonk=none) vs 0g-CHO 59% (bonk=none) | Peak Osm 161 mOsm | ✅ PASS |
| `hiking` | Ainslie et al. (2002) J Appl Physiol — Mountain Hill Walking (Older 60y) (N=8) | 2445 kcal · 0.37 L/h · 17 g/h · 335 ml/h | ✅ Energy 2445 kcal vs [2200–3600]<br>✅ Sweat 0.37 L/h vs [0.25–0.85] | SDK min SOC 82% (bonk=none) vs 0g-CHO 59% (bonk=none) | Peak Osm 161 mOsm | ✅ PASS |
| `rowing` | Slater et al. (2005) MSSE — Lightweight Rowers in Heat (N=17) | 1137 kcal · 1.93 L/h · 45 g/h · 1000 ml/h | ✅ Energy 1137 kcal vs [950–1300]<br>✅ Sweat 1.93 L/h vs [1–2.2] | Min SOC 41% | Peak Osm 172 mOsm | Dehyd 2.1% | ✅ PASS |
| `rowing` | Hagerman / World Rowing — 200W Concept2 Steady Erg (N=20) | 1015 kcal · 1.3 L/h · 45 g/h · 1000 ml/h | ✅ Energy 1015 kcal vs [800–1100]<br>✅ Sweat 1.3 L/h vs [0.8–1.5] | Min SOC 73% | Peak Osm 154 mOsm | Dehyd 1.1% | ✅ PASS |
| `general_walking_fitness` | Browning et al. (2006) JAP & 2024 Compendium — Brisk Walking (N=39) | 301 kcal · 0.26 L/h · 0 g/h · 234 ml/h | ✅ Energy 301 kcal vs [260–390]<br>✅ Sweat 0.26 L/h vs [0.25–0.65]<br>✅ Zero intra CHO (0 g/h) | Min SOC 94% | Peak Osm 64 mOsm | Dehyd 0.2% | ✅ PASS |
| `general_walking_fitness` | Sherman et al. (2017) & Clay et al. (2005) — Hatha/Vinyasa Yoga (N=55) | 162 kcal · 0.15 L/h · 0 g/h · 145 ml/h | ✅ Energy 162 kcal vs [150–260]<br>✅ Sweat 0.15 L/h vs [0.1–0.4]<br>✅ Zero intra CHO (0 g/h) | Min SOC 98% | Peak Osm 94 mOsm | Dehyd 0.1% | ✅ PASS |
| `general_walking_fitness` | Hot Yoga Thermoregulation Literature (38°C Indoor) (N=20) | 185 kcal · 0.76 L/h · 0 g/h · 608 ml/h | ✅ Energy 185 kcal vs [150–290]<br>✅ Sweat 0.76 L/h vs [0.75–2]<br>✅ Zero intra CHO (0 g/h) | Min SOC 95% | Peak Osm 37 mOsm | Dehyd 0.7% | ✅ PASS |

## 4. Honest Discrepancy & Calibration Gap Log (Every Single Miss Explained)

- **`racket_tippet_2011_wta_heat`** (racket_sports, N=7): Sweat 1.29 L/h vs [1.5–2.5] — *Radiant hard-court heat pushes pro female sweat to 2.0±0.5 L/h — motivates personal sweat calibration.*
