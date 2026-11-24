# Audited Evidence-as-Code Registry (v0.4.0)

Open-Sport-Fuel enforces strict citation integrity: every physiological constant, clinical ceiling, and safety guardrail maps to a verified peer-reviewed publication (`packages/core/src/evidence.ts`). Fabricated or misattributed references (such as legacy `AIZAWA_2009`) are permanently banned and checked in CI.

## Available Protocols

| Protocol ID | Tier | Gut Carb Ceiling (Low / Mod / Well) | Isotonic Cap | Post Fluid Replacement |
| :--- | :--- | :---: | :---: | :---: |
| `consensus-acsm-2016` *(default)* | Consensus | 60 / 75 / 90 g/h | 8% | 125% of net loss |
| `modern-endurance-2024` | Clinical Guideline | 60 / 80 / 105 g/h | 9% | 135% of net loss |
| `experimental-elite-2026` | Emerging (Opt-in) | 60 / 85 / 120 g/h | 10% | 150% of net loss |

## International Federation Consensus Statements (Tier-1 Sport Anchors)

- **ACSM_2016**: Thomas DT, Erdman KA, Burke LM (2016). *Nutrition and Athletic Performance*. Med Sci Sports Exerc. 48(3):543-568. DOI: `10.1249/MSS.0000000000000852`.
- **WORLD_ATHLETICS_2019**: Burke LM et al. (2019). *IAAF / World Athletics Consensus Statement 2019: Nutrition for Athletics*. Int J Sport Nutr Exerc Metab. 29(2):73-84. DOI: `10.1123/ijsnem.2019-0065`.
- **UCI_2026_CYCLING**: Burke LM, Podlogar T, Jeukendrup AE et al. (2026). *Union Cycliste Internationale (UCI) Consensus Statement on Nutrition in Road Cycling*. Int J Sport Nutr Exerc Metab. 36(6):700-726. DOI: `10.1123/ijsnem.2026-0135`.
- **FINA_2014**: Shaw G et al. (2014). *FINA Consensus Statement on Nutrition for the Aquatic Sports*. Int J Sport Nutr Exerc Metab. 24(4):360-372. DOI: `10.1123/ijsnem.2014-0024`.
- **UEFA_2021**: Collins J et al. (2021). *UEFA Expert Group Statement on Nutrition in Elite Football*. Br J Sports Med. 55(8):416-442. DOI: `10.1136/bjsports-2019-101961`.
- **ITF_WTA_ATP_2025**: Vicente-Salar N, Ranchordas MK et al. (2025). *ITF / WTA / ATP Joint Consensus on Nutrition for Tennis & Racket Sports*. Int J Sport Nutr Exerc Metab. 35(6):557-594. DOI: `10.1123/ijsnem.2025-0001`.
- **TILLER_2019_ULTRA**: Tiller NB et al. (2019). *ISSN Position Stand: Nutritional Considerations for Single-Stage Ultra-Marathon Training and Racing*. J Int Soc Sports Nutr. 16(1):50.
- **JEUKENDRUP_2011_TRI**: Jeukendrup AE (2011). *Nutrition for Endurance Sports: Marathon, Triathlon, and Road Cycling*. J Sports Sci. 29(Suppl 1):S91-S99.
- **REALE_2017_COMBAT**: Reale R, Slater G, Burke LM (2017). *Acute-Weight-Loss Strategies for Combat Sports and Applications to Olympic Success*. Int J Sports Physiol Perform. 12(2):142-151.
- **ISSN_PROTEIN_2017 / ISSN_TIMING_2017 / ISSN_CAFFEINE_2021 / ISSN_CREATINE_2017**: International Society of Sports Nutrition Position Stands.
- **IOC_REDS_2023**: Mountjoy M et al. (2023). *IOC Consensus Statement on Relative Energy Deficiency in Sport (REDs)*. Br J Sports Med. 57(17):1073-1097.

## Core Physics, Thermal, Hydration & Clinical References

- **MINETTI_2002**: Minetti AE et al. (2002). *Energy cost of walking and running at extreme uphill and downhill slopes*. J Appl Physiol. 93(3):1039-1046.
- **MARTIN_1998_CYCLING**: Martin JC et al. (1998). *Validation of a mathematical model for road cycling power*. J Appl Biomech. 14(3):276-291.
- **PANDOLF_1977**: Pandolf KB, Givoni B, Goldman RF (1977). *Predicting energy expenditure with external loads*. J Appl Physiol. 43(4):577-581.
- **COMPENDIUM_2024**: Herrmann SD et al. (2024). *2024 Adult Compendium of Physical Activities*. J Sport Health Sci. 13(1):6-12.
- **CRAMER_JAY_2016_THERMAL**: Cramer MN, Jay O (2016). *Biophysical aspects of human thermoregulation during heat stress*. Auton Neurosci. 196:3-13.
- **VECELLIO_2022_WETBULB**: Vecellio DJ et al. (2022). *Evaluating the 35°C wet-bulb temperature adaptability threshold for young, healthy subjects (PSU HEAT Project)*. J Appl Physiol. 132(2):340-345.
- **PARTON_LOGAN_1981**: Parton WJ, Logan JA (1981). *A model for diurnal variation in soil and air temperature*. Agric Meteorol. 23:205-216.
- **WEHRLIN_HALLEN_2006**: Wehrlin JP, Hallén J (2006). *Linear decrease in VO2max and performance with increasing altitude in endurance athletes*. Eur J Appl Physiol. 96(4):404-412.
- **CASTELLANI_2006_COLD**: Castellani JW et al. (2006). *ACSM Position Stand: Prevention of Cold Injuries during Exercise*. Med Sci Sports Exerc. 38(11):2012-2029.
- **SWAIN_1994**: Swain DP et al. (1994). *Target heart rates for the development of cardiorespiratory fitness*. Med Sci Sports Exerc. 26(1):112-116.
- **SAWKA_2007**: Sawka MN et al. (2007). *ACSM Position Stand: Exercise and Fluid Replacement*. Med Sci Sports Exerc. 39(2):377-390.
- **MAUGHAN_2012**: Maughan RJ (2012). *Investigating the associations between hydration and exercise performance: methodology and limitations*. Proc Nutr Soc. 71(1):112-119.
- **SHIRREFFS_MAUGHAN_1998**: Shirreffs SM, Maughan RJ (1998). *Volume repletion after exercise-induced volume depletion in humans: replacement of water and sodium losses*. Am J Physiol. 274(5):F868-F875.
- **JEUKENDRUP_2014 / PODLOGAR_2022 / COSTA_2017 / COSTILL_1974**: Carbohydrate oxidation, dual-transport ratios, and exercise-induced GI syndrome.
- **GARDINER_2023_SLEEP**: Gardiner C et al. (2023). *Effect of caffeine on subsequent sleep: systematic review & meta-analysis*. Sleep Med Rev. 69:101764.
- **AAP_2011_YOUTH**: Committee on Nutrition & Council on Sports Medicine and Fitness (2011). *Sports Drinks and Energy Drinks for Children and Adolescents*. Pediatrics. 127(6):1182-1189.
- **MOORE_2015 / TROMMELEN_2023 / TIPTON_2015_IMMOB**: Age-related anabolic resistance ($\ge 60\text{y}$), high-dose post-exercise protein utilization, and post-operative immobilization protein requirements (`2.0-2.5 g/kg/d`).
- **STACHENFELD_2008 / KENNEY_MUNCE_2003 / GAGNON_KENNY_2012 / PERIARD_2015 / PEELING_2009_HEPCIDIN**: Luteal sodium retention, older sweat gland decline, female thermoeffector threshold, heat acclimation, and post-exercise hepcidin iron window.
- **SHAW_BAAR_2017** *(tier: `emerging`)* & **HAAKONSSEN_2015** *(tier: `emerging`)*: Pre-exercise gelatin/collagen + Vitamin C (60 min prior) and pre-exercise 1350 mg calcium (120 min prior) — explicitly tagged as emerging evidence rather than Level-A federation consensus.
