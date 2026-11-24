# Open-Sport-Fuel 前沿运动科学论文雷达周报

> **生成时间**：2026-11-23T10:38:08.934Z ｜ **检索回溯窗口**：近 180 天 ｜ **共收录权威期刊论文**：20 篇
> **安全红线声明**：本机器人采用离线检索 + 人工审校模式，**绝不会在运行时自动修改 `@open-sport-fuel/core` 生理计算公式**。所有参数变更必须经由 PR + 单元测试 + 同行评审共识确认后，通过版本化协议（Evidence-as-Code）发布。

## 一、统计概览

| 证据层级 | 篇数 | 处理策略 |
| :--- | :---: | :--- |
| **Tier 1**（共识声明 / Meta 分析 / 系统综述） | **4** | 高优先人工复核，评估是否更新协议或新增循证文献 |
| **Tier 2**（随机对照 / 交叉临床试验） | **8** | 纳入循证观察池，等待重复验证或纳入 `experimental` 协议 |
| **Tier 3**（前沿初探 / 观察性研究） | **8** | 仅做前沿视野参考，严禁直接修改默认共识参数 |

## 二、当前 SDK 循证协议基线（对标基准）

| 协议 ID | 层级 | 肠胃碳水上限 (Low/Mod/Well) | 等渗上限 | 运动后补液系数 |
| :--- | :--- | :---: | :---: | :---: |
| `consensus-acsm-2016` | consensus | 60 / 75 / 90 g/h | 8% | 125% |
| `modern-endurance-2024` | clinical_guideline | 60 / 80 / 105 g/h | 9% | 135% |
| `experimental-elite-2026` | emerging | 60 / 85 / 120 g/h | 10% | 150% |

## 三、高优先复核（Tier 1：共识 / Meta 分析 / 系统综述）

### The Influence of Protein on Beverage Hydration Efficacy: A Systematic Review and Meta-analysis
- **期刊与日期**：*Sports medicine (Auckland, N.Z.)* (2026 Nov 10) | [PubMed #43007647](https://pubmed.ncbi.nlm.nih.gov/43007647/) | DOI: `10.1007/s40279-026-02577-3`
- **作者**：Gibbons FR, Mougin L, Nuttall H, Macrae HZ
- **所属主题**：出汗率、汗钠补充与高温/低钠血症防线
- **命中信号**：运动后恢复 / 蛋白质与肌酸
- **对标当前基线**：70% sweat sodium replacement (200-1500 mg/h), HIGH_FLUID_WARN >= 800 ml/h, 125-150% post fluid recovery

### Creatine supplementation in soccer players: a systematic review
- **期刊与日期**：*Journal of the International Society of Sports Nutrition* (2026 Dec 31) | [PubMed #42826085](https://pubmed.ncbi.nlm.nih.gov/42826085/) | DOI: `10.1080/15502783.2026.2735569`
- **作者**：Ashtary-Larky D, Candow DG, Antonio J, Quiceno C
- **所属主题**：运动后恢复、蛋白质合成与肌酸研究
- **命中信号**：运动后恢复 / 蛋白质与肌酸
- **对标当前基线**：postProteinGPerKg (0.30-0.40 g/kg, cap 45g), urgent glycogen resynthesis (1.0-1.2 g/kg/h), creatine 3-5 g/day

### Resistance training combined with creatine supplementation: a three-level meta-analysis of multidimensional outcomes from strength enhancement to body composition remodeling
- **期刊与日期**：*Journal of the International Society of Sports Nutrition* (2026 Dec 31) | [PubMed #42765482](https://pubmed.ncbi.nlm.nih.gov/42765482/) | DOI: `10.1080/15502783.2026.2718316`
- **作者**：Wang H, Wang H, Xin X, Yi Z
- **所属主题**：运动后恢复、蛋白质合成与肌酸研究
- **命中信号**：运动后恢复 / 蛋白质与肌酸
- **对标当前基线**：postProteinGPerKg (0.30-0.40 g/kg, cap 45g), urgent glycogen resynthesis (1.0-1.2 g/kg/h), creatine 3-5 g/day

### Caffeine makes a splash: a systematic review and multilevel meta-analysis exploring the effects of caffeine intake on swimming performance
- **期刊与日期**：*Journal of the International Society of Sports Nutrition* (2026 Dec 31) | [PubMed #42323844](https://pubmed.ncbi.nlm.nih.gov/42323844/) | DOI: `10.1080/15502783.2026.2692016`
- **作者**：Wang Z, Qiu B, Bao J, Diao P
- **所属主题**：球类/间歇高强度补给与运动营养增补剂
- **命中信号**：运动增补剂 / 碳水漱口
- **对标当前基线**：Intermittent cap 60 g/h, short high-intensity carb sip/rinse (25 g/h), caffeine 3-6 mg/kg (cap 400 mg)

## 四、重点观察（Tier 2：随机对照 / 交叉试验）

### The Interval Pattern, rather than High Intensity, Accounts for the Superior Effects of High-Intensity Interval Exercise on Glucose Tolerance
- **期刊与日期**：*Medicine and science in sports and exercise* (2026 Dec 1) | [PubMed #42599039](https://pubmed.ncbi.nlm.nih.gov/42599039/) | DOI: `10.1249/MSS.0000000000004104`
- **作者**：Mora-Rodriguez R, Moreno-Cabañas A, Alvarez-Jimenez L, Mora-Gonzalez D
- **所属主题**：耐力碳水氧化与肠胃训练（90-120 g/h 前沿）
- **命中信号**：碳水上限 / 双通道比例 / 肠胃训练
- **对标当前基线**：consensus-acsm-2016 gutCarbCap (60/75/90 g/h), modern-endurance-2024 (105 g/h), 8% isotonic cap

### The Effect of a Repetitive Feeding Challenge With Carbohydrate Versus Fat on Markers of Gastrointestinal Integrity and Systemic Outcomes in Response to Endurance Exercise
- **期刊与日期**：*International journal of sport nutrition and exercise metabolism* (2026 Nov 1) | [PubMed #42601059](https://pubmed.ncbi.nlm.nih.gov/42601059/) | DOI: `10.1123/ijsnem.2026-0043`
- **作者**：Martinez IG, Biesiekierski JR, Rauch CE, Costa RJS
- **所属主题**：耐力碳水氧化与肠胃训练（90-120 g/h 前沿）
- **命中信号**：综合运动营养参考
- **对标当前基线**：consensus-acsm-2016 gutCarbCap (60/75/90 g/h), modern-endurance-2024 (105 g/h), 8% isotonic cap

### Post-exercise rehydration: a randomized cross-over trial comparing a 100% fruit juice, a glucose-based sports drink, and water
- **期刊与日期**：*Journal of the International Society of Sports Nutrition* (2026 Dec 30) | [PubMed #42672944](https://pubmed.ncbi.nlm.nih.gov/42672944/) | DOI: `10.1080/15502783.2026.2721140`
- **作者**：Juett LA, van der Wolf-Ong J, Gyamfi PA, Ebrahim SD
- **所属主题**：出汗率、汗钠补充与高温/低钠血症防线
- **命中信号**：碳水上限 / 双通道比例 / 肠胃训练、补水 / 汗钠 / 低钠血症阈值
- **对标当前基线**：70% sweat sodium replacement (200-1500 mg/h), HIGH_FLUID_WARN >= 800 ml/h, 125-150% post fluid recovery

### Comparing the Effects of Water, Sodium-Potassium, and Potassium-Rich Solutions on Fluid Balance and Thermal Strain Following Exercise in the Heat: A Randomized Triple-Blind Crossover Study
- **期刊与日期**：*International journal of sport nutrition and exercise metabolism* (2026 Nov 1) | [PubMed #42601056](https://pubmed.ncbi.nlm.nih.gov/42601056/) | DOI: `10.1123/ijsnem.2026-0016`
- **作者**：Killick JA, Jenkins EJ, Benson J, Macciochi J
- **所属主题**：出汗率、汗钠补充与高温/低钠血症防线
- **命中信号**：补水 / 汗钠 / 低钠血症阈值、极端环境（高温/寒冷/高海拔）
- **对标当前基线**：70% sweat sodium replacement (200-1500 mg/h), HIGH_FLUID_WARN >= 800 ml/h, 125-150% post fluid recovery

### Novel Allulose- and Amino Acid-Containing Sugar-Free Electrolyte Beverage Improves Body Water Restoration in Ad Libitum Rehydration Following Exercise-Induced Dehydration
- **期刊与日期**：*Nutrients* (2026 Oct 30) | [PubMed #43030228](https://pubmed.ncbi.nlm.nih.gov/43030228/) | DOI: `10.3390/nu18213601`
- **作者**：Rezaei S, Gopalakrishnan ST, Kooima P, Wasserbeck AE
- **所属主题**：出汗率、汗钠补充与高温/低钠血症防线
- **命中信号**：补水 / 汗钠 / 低钠血症阈值
- **对标当前基线**：70% sweat sodium replacement (200-1500 mg/h), HIGH_FLUID_WARN >= 800 ml/h, 125-150% post fluid recovery

### Load and breath-hold: impact of 7-day creatine monohydrate loading on breath-hold exercise performance - a double-blind randomized controlled trial
- **期刊与日期**：*Journal of the International Society of Sports Nutrition* (2026 Dec 31) | [PubMed #42868132](https://pubmed.ncbi.nlm.nih.gov/42868132/) | DOI: `10.1080/15502783.2026.2732743`
- **作者**：Kurmazovic N, Nomikos T, Adamakis M, Forbes SC
- **所属主题**：运动后恢复、蛋白质合成与肌酸研究
- **命中信号**：运动后恢复 / 蛋白质与肌酸
- **对标当前基线**：postProteinGPerKg (0.30-0.40 g/kg, cap 45g), urgent glycogen resynthesis (1.0-1.2 g/kg/h), creatine 3-5 g/day

### Could creatine supplementation combined with physical rehabilitation accelerate return to play in athletes with patellar tendinopathy?
- **期刊与日期**：*Journal of the International Society of Sports Nutrition* (2026 Dec 31) | [PubMed #42730713](https://pubmed.ncbi.nlm.nih.gov/42730713/) | DOI: `10.1080/15502783.2026.2718846`
- **作者**：Sánchez-Gómez Á, Malaguti M, Sañudo B, López-Samanes Á
- **所属主题**：运动后恢复、蛋白质合成与肌酸研究
- **命中信号**：运动后恢复 / 蛋白质与肌酸
- **对标当前基线**：postProteinGPerKg (0.30-0.40 g/kg, cap 45g), urgent glycogen resynthesis (1.0-1.2 g/kg/h), creatine 3-5 g/day

### Ketone monoester ingestion and cognitive and physical performance during exercise-heat stress
- **期刊与日期**：*Journal of the International Society of Sports Nutrition* (2026 Dec 31) | [PubMed #42460838](https://pubmed.ncbi.nlm.nih.gov/42460838/) | DOI: `10.1080/15502783.2026.2695136`
- **作者**：Lints BS, Romersi RF, Earl JN, Lombardi MG
- **所属主题**：球类/间歇高强度补给与运动营养增补剂
- **命中信号**：极端环境（高温/寒冷/高海拔）
- **对标当前基线**：Intermittent cap 60 g/h, short high-intensity carb sip/rinse (25 g/h), caffeine 3-6 mg/kg (cap 400 mg)

## 五、前沿动态参考（Tier 3：其他最新研究）

### Cold fluid ingestion does not enhance exogenous carbohydrate oxidation during prolonged endurance exercise in the heat
- **期刊与日期**：*Journal of applied physiology (Bethesda, Md. : 1985)* (2026 Nov 1) | [PubMed #42932892](https://pubmed.ncbi.nlm.nih.gov/42932892/) | DOI: `10.1152/japplphysiol.00617.2026`
- **作者**：Mougin L, Will B, Bongers CCWG, James LJ
- **所属主题**：耐力碳水氧化与肠胃训练（90-120 g/h 前沿）
- **命中信号**：极端环境（高温/寒冷/高海拔）
- **对标当前基线**：consensus-acsm-2016 gutCarbCap (60/75/90 g/h), modern-endurance-2024 (105 g/h), 8% isotonic cap

### Accelerating endogenous carbohydrate oxidation impairs durability of the moderate-to-heavy intensity transition
- **期刊与日期**：*Journal of applied physiology (Bethesda, Md. : 1985)* (2026 Oct 9) | [PubMed #42932890](https://pubmed.ncbi.nlm.nih.gov/42932890/) | DOI: `10.1152/japplphysiol.90100.2026`
- **作者**：Maunder E, Hofmeyr S, Rothschild JA, Bate IS
- **所属主题**：耐力碳水氧化与肠胃训练（90-120 g/h 前沿）
- **命中信号**：综合运动营养参考
- **对标当前基线**：consensus-acsm-2016 gutCarbCap (60/75/90 g/h), modern-endurance-2024 (105 g/h), 8% isotonic cap

### Delaying task failure in high-intensity exercise: a Pi-afferent-effort framework for targeted sports nutrition
- **期刊与日期**：*Journal of the International Society of Sports Nutrition* (2026 Dec 31) | [PubMed #42530633](https://pubmed.ncbi.nlm.nih.gov/42530633/) | DOI: `10.1080/15502783.2026.2711031`
- **作者**：Stout JR, Housh TJ, Bergstrom HC
- **所属主题**：球类/间歇高强度补给与运动营养增补剂
- **命中信号**：综合运动营养参考
- **对标当前基线**：Intermittent cap 60 g/h, short high-intensity carb sip/rinse (25 g/h), caffeine 3-6 mg/kg (cap 400 mg)

### Dietary interventions interact with the perception of effort and enhance endurance performance: a brief narrative review
- **期刊与日期**：*Journal of the International Society of Sports Nutrition* (2026 Dec 31) | [PubMed #42338317](https://pubmed.ncbi.nlm.nih.gov/42338317/) | DOI: `10.1080/15502783.2026.2692003`
- **作者**：Strasser B, Burtscher J, Álvarez-Herms J, Kopp M
- **所属主题**：球类/间歇高强度补给与运动营养增补剂
- **命中信号**：综合运动营养参考
- **对标当前基线**：Intermittent cap 60 g/h, short high-intensity carb sip/rinse (25 g/h), caffeine 3-6 mg/kg (cap 400 mg)

### Ketones and Sleep: A Narrative Review of Mechanisms, Preclinical Models, and Human Evidence
- **期刊与日期**：*Nutrients* (2026 Oct 20) | [PubMed #42943007](https://pubmed.ncbi.nlm.nih.gov/42943007/) | DOI: `10.3390/nu18203437`
- **作者**：Jensen JC, Leavitt PC, Nehs CJ
- **所属主题**：高海拔、寒冷环境与超长耐力/户外代谢
- **命中信号**：综合运动营养参考
- **对标当前基线**：Altitude carb boost >2000m (+10-20%), >4000m GI cap 60 g/h, Minetti slope energy cost

### Total energy expenditure and water turnover during a 322 km mountain ultramarathon
- **期刊与日期**：*Journal of applied physiology (Bethesda, Md. : 1985)* (2026 Oct 1) | [PubMed #42788308](https://pubmed.ncbi.nlm.nih.gov/42788308/) | DOI: `10.1152/japplphysiol.00677.2026`
- **作者**：Rosales AM, Slivka DR, Schoeller DA, Shriver TC
- **所属主题**：高海拔、寒冷环境与超长耐力/户外代谢
- **命中信号**：综合运动营养参考
- **对标当前基线**：Altitude carb boost >2000m (+10-20%), >4000m GI cap 60 g/h, Minetti slope energy cost

### Adipose Tissue Expandability as a Link Between Nutrition and Obesity-Related Metabolic Risk: Insights from Bariatric Surgery
- **期刊与日期**：*Nutrients* (2026 Sep 20) | [PubMed #42797057](https://pubmed.ncbi.nlm.nih.gov/42797057/) | DOI: `10.3390/nu18183075`
- **作者**：Jiménez-Flores E, Reytor-González C, Jima Gavilanes D, Rossetti G
- **所属主题**：高海拔、寒冷环境与超长耐力/户外代谢
- **命中信号**：综合运动营养参考
- **对标当前基线**：Altitude carb boost >2000m (+10-20%), >4000m GI cap 60 g/h, Minetti slope energy cost

### Tibetan Butter Tea Consumption and Cognitive Performance Among Tibetan Adolescents at High Altitude
- **期刊与日期**：*Nutrients* (2026 Sep 15) | [PubMed #42796999](https://pubmed.ncbi.nlm.nih.gov/42796999/) | DOI: `10.3390/nu18183017`
- **作者**：Deng L, Fang Y, Pingcuo P, Cirenyangzong C
- **所属主题**：高海拔、寒冷环境与超长耐力/户外代谢
- **命中信号**：极端环境（高温/寒冷/高海拔）
- **对标当前基线**：Altitude carb boost >2000m (+10-20%), >4000m GI cap 60 g/h, Minetti slope energy cost

## 六、维护者人工审核 Checklist（发版前必检）

- [ ] 确认 Tier 1 论文样本人群（精英选手 vs 大众业余）与风险边界
- [ ] 若需新增/修改常量，仅在 `packages/core/src/evidence.ts` 中登记 DOI 并新增或更新对应协议版本
- [ ] 补充边界单元测试（如低钠血症、高海拔、短时运动护栏）并确保 `npm test` 100% 通过
