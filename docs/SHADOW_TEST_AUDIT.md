# Open-Sport-Fuel Real-World Shadow Test Audit (v0.4.0)

> Generated on 2026-11-24T09:28:54.630Z from 11 public athlete / peer-reviewed field cohort cases + 1 Garmin wrist-sensor bias stress case.

## 1. Public Athlete & Field Study Comparison Matrix

| Case ID | Real-World Event / Cohort | Model & Energy | Predicted Rate | Model vs. Observed Audit | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `pfh_chicago_marathon_ant_gritton` | Chicago Marathon (2h41m, 42.2km — Ant Gritton) | foot_minetti_pandolf (2677 kcal) | 88 g/h · 1000 ml/h · 1.17 L/h | Carbs 88 g/h vs obs 86 g/h (+2%); Fluid 1000 ml/h vs obs 445 ml/h (+125%) | CALIBRATION_GAP (BMS min SOC 43%) |
| `pfh_utmb_caleb` | UTMB 171km Mountain Ultra (18h47m, +10000m — Caleb) | foot_minetti_pandolf (13157 kcal) | 77 g/h · 585 ml/h · 0.64 L/h | Carbs 77 g/h vs obs 87 g/h (-11%); Fluid 585 ml/h vs obs 675 ml/h (-13%) | ALIGNED (BMS min SOC 109%) |
| `pfh_utmb_rachel_entrekin` | UTMB 171km Female Ultra (25h, +10000m — Rachel Entrekin) | foot_minetti_pandolf (11423 kcal) | 38 g/h · 289 ml/h · 0.3 L/h | Carbs 38 g/h vs obs 52 g/h (-27%); Fluid 289 ml/h vs obs 469 ml/h (-38%) | CALIBRATION_GAP (BMS min SOC 102%) |
| `pfh_ironman_703_worlds_ant` | IRONMAN 70.3 World Championship (4h33m — Ant Gritton) | multi_stage_composite (4297 kcal) | 98 g/h · 1030 ml/h · 1.2 L/h | Carbs 98 g/h vs obs 115 g/h (-15%); Fluid 1030 ml/h vs obs 767 ml/h (+34%) | ALIGNED (BMS min SOC 49%) |
| `pfh_ironman_kona_kellie` | IRONMAN World Championship (10h52m, Female — Kellie Branagan) | multi_stage_composite (6958 kcal) | 89 g/h · 1000 ml/h · 1.51 L/h | Carbs 89 g/h vs obs 81 g/h (+10%); Fluid 1000 ml/h vs obs 1083 ml/h (-8%) | ALIGNED (BMS min SOC 63%) |
| `macaluso_2011_swim_5km_27c` | Competitive 5km Pool Swim at 27°C Water (Macaluso et al. 2011) | aquatic_hydrodynamic (1557 kcal) | 45 g/h · 842 ml/h · 0.95 L/h | Sweat 0.95 L/h vs obs 0.4–1.12 L/h | ALIGNED (BMS min SOC 42%) |
| `tarnowski_2022_female_pro_soccer` | Elite Female Professional Soccer Match (Tarnowski et al. 2022) | sport_met_capped (1010 kcal) | 47 g/h · 710 ml/h · 0.83 L/h | Sweat 0.83 L/h vs obs 0.64–1.32 L/h; Fluid 710 ml/h vs obs 710 ml/h (+0%) | ALIGNED (BMS min SOC 58%) |
| `rollo_2021_male_pro_soccer_hot` | Elite Male Professional Soccer Hot High-Intensity (Rollo / Tarnowski 2021) | sport_met_capped (1238 kcal) | 47 g/h · 1000 ml/h · 1.47 L/h | Sweat 1.47 L/h vs obs 1.2–1.66 L/h | ALIGNED (BMS min SOC 52%) |
| `gssi_wta_hot_tennis_30c` | Pro Female Outdoor Hard-Court Tennis at 30.3°C (GSSI / WTA Study) | sport_met_capped (1133 kcal) | 30 g/h · 1000 ml/h · 1.29 L/h | Sweat 1.29 L/h vs obs 1.5–2.5 L/h; Fluid 1000 ml/h vs obs 1500 ml/h (-33%) | CALIBRATION_GAP (BMS min SOC 76%) |
| `hagerman_rowing_60m_200w` | 60-Min Steady-State Indoor Rowing Ergometer at 200W (Hagerman / World Rowing) | power_delta_efficiency (1015 kcal) | 45 g/h · 1000 ml/h · 1.3 L/h | Sweat 1.3 L/h vs obs 0.8–1.5 L/h; Energy 1015 kcal vs obs 750–1100 kcal | ALIGNED (BMS min SOC 73%) |

**Cohort Alignment Summary**: 7/10 cases within physical/cohort envelopes.

## 2. Real-World Wearable Telemetry Trap Audit (Case 12: Garmin Wrist Sensor + Aid-Station Pause)

Published Garmin/field observations confirm internal wrist temperature sensors read **+5°C to +15°C higher** than true ambient air temperature due to skin heat (~33–35°C), and ultra/trail `elapsed_time` frequently exceeds `moving_time` by 15–20%.

- **Unadjusted Raw Garmin Payload**: `tempReliability=wrist_sensor_biased`, `telemetryWarnings=[WRIST_TEMP_SENSOR_SKIN_HEAT_BIAS, ELAPSED_EXCEEDS_MOVING_BY_10PCT]` → planned at 18°C / 300 min → sweat `0.67 L/h`, cold guard fired: `false`.
- **Ambient-Corrected + Elapsed-Time IR**: `tempReliability=ambient_verified`, `telemetryWarnings=[]` → planned at 5°C / 360 min → sweat `0.44 L/h`, cold guard fired: `true`.

## 3. Key Real-World Takeaways Back-Propagated into v0.4.0

1. **Radiant Solar Heat vs. Individual Sweat Calibration (WTA Tennis @ 30.3°C)**: Outdoor hard-court sweat rates show huge individual spread (`1.5–2.5 L/h`), and fluid intake is capped by GI emptying (`<= 1,000–1,200 ml/h`) even when elite players drink `1,500 ml/h` during frequent changeovers. Any case outside the strict uncalibrated cohort/±35% band is reported honestly as `CALIBRATION_GAP`, reinforcing why `fuel_calibrate` is essential.
2. **Elite vs. Consensus Carb Intake (PF&H 70.3 Worlds)**: Elite gut-trained athletes routinely take 90–115 g/h, matching `modern-endurance-2024` / `experimental-elite-2026`, whereas `consensus-acsm-2016` deliberately stays conservative (60–90 g/h) to protect recreational GI tracts.
3. **Ad-Libitum Under-Fueling in Team Sports (Tarnowski 2022 Soccer)**: Female pros averaged only ~2 g/h ad-libitum carbs during matches despite high sweat loss (`0.98 L/h`), confirming why structured halftime/changeover reminders (`MATCH_HALFTIME_BOLUS`) are essential.
4. **Wrist Sensor Skin-Heat Guard (`@open-sport-fuel/adapters`)**: Added `ambientTempC`, `tempSensorSource`, `durationMode: "elapsed"`, and automatic `WRIST_TEMP_SENSOR_SKIN_HEAT_BIAS` + `ELAPSED_EXCEEDS_MOVING_BY_10PCT` telemetry warnings.
