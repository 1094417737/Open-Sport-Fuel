import type { Language, WarningItem } from '../schema.js'

type MessageParams = Record<string, string | number | boolean>

const TEMPLATES: Record<string, { en: (p: MessageParams) => string; zh: (p: MessageParams) => string }> = {
  EXPERIMENTAL_PROTOCOL_ACTIVE: {
    en: (p) => `Using experimental protocol "${p.protocolId}". Validate high-carb GI tolerance in training before race day.`,
    zh: (p) => `当前已开启前沿实验协议 "${p.protocolId}"，高碳水策略请在正式比赛前务必通过训练验证肠胃耐受。`,
  },
  OUT_OF_SCOPE_GENERIC_MET_FALLBACK: {
    en: (p) => `Sport "${p.sport}" is outside Open-Sport-Fuel's 12 validated Tier 1/2 consensus disciplines: using conservative 2024 Compendium MET + basic hydration only (no endurance carb loading). Register a custom sport via createFuelEngine({ sports }) if specialized physiology is required.`,
    zh: (p) => `运动 "${p.sport}" 超出 Open-Sport-Fuel 内置的 12 项 Tier 1/2 循证共识运动范围：已安全降级为通用 2024 Compendium MET + 基础补水（禁用耐力高碳负荷）；如需专项生理规则请通过 createFuelEngine({ sports }) 注入自定义插件。`,
  },
  MEDICAL_EXCLUSION_DO_NOT_USE: {
    en: (p) => `DO NOT USE THIS PLAN: Reported condition(s) [${p.reasons}] fall outside Open-Sport-Fuel's healthy-athlete scope. Quantitative fueling outputs have been disabled for safety — consult your physician or Registered Clinical Dietitian.`,
    zh: (p) => `【不适用提示 · 请勿参考本方案】检测到特殊慢性病或孕期状态（${p.reasons}）：本工具仅面向健康人群的常规运动营养参考，已主动关闭定量补给计算，切勿直接套用，请严格遵医嘱或咨询注册临床营养师。`,
  },
  ADOLESCENT_SAFETY_GUARD: {
    en: (p) => `Adolescent athlete (${p.ageYears}y < 18y): ergogenic caffeine disabled (0 mg), routine creatine disabled, and fat-loss/train-low energy restrictions blocked to protect growth and bone accrual (AAP 2011; IOC REDs 2023).`,
    zh: (p) => `未成年运动员（${p.ageYears} 岁 < 18 岁）：已强制禁用增效咖啡因（0 mg）与常规成人肌酸，并拦截减脂/空腹/控碳限制以保护生长发育与骨量积累（AAP 2011；IOC REDs 2023）。`,
  },
  PREGNANCY_SAFETY_GUARD: {
    en: () => 'Pregnancy safety guard active: pre-exercise caffeine capped <=100mg (ACOG total <=200mg/day), energy restriction & hyperthermia exposure blocked.',
    zh: () => '孕期安全护栏已激活：运动前咖啡因封顶 ≤100mg（ACOG 全天 ≤200mg），已拦截减脂/空腹与过热暴露。',
  },
  DIABETES_MEDICAL_SUPERVISION_REQUIRED: {
    en: () => 'Diabetes flagged: unsupervised 36h carb-loading, fasted training, and train-low disabled. Coordinate insulin/carbohydrate dosing with your clinical care team.',
    zh: () => '检测到糖尿病医疗标记：已禁用无人监管的 36h 碳水负荷、空腹与控碳模式，请务必在专科医生/营养师指导下联动胰岛素与碳水剂量。',
  },
  CKD_RENAL_RESTRICTION_GUARD: {
    en: () => 'Chronic kidney disease (CKD) flagged: daily protein capped <=1.0 g/kg/d, single meal <=30g, creatine disabled, and post-exercise sodium restricted <=1500mg.',
    zh: () => '检测到慢性肾脏病（CKD）标记：已将日蛋白限制在 ≤1.0 g/kg/d、单餐 ≤30g、禁用肌酸并限制恢复钠 ≤1500mg，请遵肾内科医嘱。',
  },
  HYPERTENSION_SODIUM_CAFFEINE_GUARD: {
    en: () => 'Hypertension flagged: post-exercise sodium capped <=1500mg and caffeine capped <=150mg. Monitor blood pressure closely.',
    zh: () => '检测到高血压标记：已将恢复钠封顶 ≤1500mg、咖啡因封顶 ≤150mg，请密切监测血压。',
  },
  REDS_ED_CLINICAL_GUARD: {
    en: (p) => `Low BMI${p.bmi ? ` (${p.bmi})` : ''} or eating-disorder history detected: fat-loss, fasted, and train-low restrictions blocked. Prioritize adequate Energy Availability (IOC REDs 2023).`,
    zh: (p) => `检测到偏低 BMI${p.bmi ? `（${p.bmi}）` : ''}或进食障碍风险：已拦截减脂/空腹/控碳，优先保障充足能量可用性并寻求运动医学支持（IOC REDs 2023）。`,
  },
  REHAB_ENERGY_DEFICIT_CONFLICT: {
    en: (p) => `Active tissue rehab (${p.rehabTarget}) conflicts with fat-loss/fasted/train-low restriction: carbohydrate cuts vetoed because low energy availability impairs bone & collagen healing (IOC REDs 2023).`,
    zh: (p) => `当前组织康复目标（${p.rehabTarget}）与减脂/空腹/控碳冲突：已自动否决碳水削减——低能量可用性会直接抑制骨与肌腱修复（IOC REDs 2023）。`,
  },
  AMENORRHEA_REDS_CRITICAL_FLAG: {
    en: () => 'Amenorrhea detected: key clinical red flag for REDs & bone stress injury. Energy/carb deficits blocked; seek sports medicine evaluation (IOC REDs 2023).',
    zh: () => '检测到闭经标记：属运动相对能量不足（REDs）与骨应力骨折核心临床红旗，已拦截能量/碳水赤字并建议尽快就医评估（IOC REDs 2023）。',
  },
  CRITICAL_UNCOMPENSABLE_HEAT_ABORT: {
    en: (p) => `CRITICAL HEAT ABORT: Wet-bulb temperature ${p.wetBulbC}C (peak ${p.maxTempC}C) exceeds human compensable heat limit (>=30.5C; Vecellio 2022). Postpone or move indoors—high fatal EHS risk!`,
    zh: (p) => `【致命湿热熔断】湿球温度达 ${p.wetBulbC}°C（峰值气温 ${p.maxTempC}°C），已突破人体可代偿散热极限（≥30.5°C，Vecellio 2022）！请取消户外高强度运动或转移室内，谨防致命热射病！`,
  },
  EXTREME_HEAT_EHS_RISK: {
    en: (p) => `Extreme wet-bulb heat stress (${p.wetBulbC}C, peak ${p.maxTempC}C): evaporative cooling severely impaired. Reduce intensity, pre-cool, and prioritize external cooling (Vecellio 2022).`,
    zh: (p) => `极端湿热风险（湿球 ${p.wetBulbC}°C，峰值 ${p.maxTempC}°C）：蒸发散热严重受限，请大幅降速、强化赛前/赛中浇水冰敷物理降温（Vecellio 2022）。`,
  },
  COLD_WATER_HYPOTHERMIA_RISK: {
    en: (p) => `Cold water immersion (${p.waterTempC}C < 18C): rapid conductive heat loss elevates metabolic demand and hypothermia risk. Wear thermal protection and plan warm post-swim fluids (Pendergast 2009).`,
    zh: (p) => `冷水暴露风险（水温 ${p.waterTempC}°C < 18°C）：水导热速率为空气 25 倍，显著升高产热耗能与失温风险，请做好保暖并准备赛后温热饮品（Pendergast 2009）。`,
  },
  EVENING_CAFFEINE_SLEEP_GUARD: {
    en: (p) => `Session starts within ${p.hoursBeforeBed}h of bedtime (cutoff ${p.cutoffHours}h for this dose): pre-workout caffeine disabled to protect sleep and HRV recovery (Gardiner 2023).`,
    zh: (p) => `开练距目标入睡仅约 ${p.hoursBeforeBed} 小时（该剂量安全截断窗 ${p.cutoffHours} 小时）：已自动关闭运动前咖啡因以保护睡眠与 HRV 恢复（Gardiner 2023）。`,
  },
  OVERNIGHT_CAFFEINE_DEFERRED_TO_TROUGH: {
    en: () => 'Overnight multi-hour race: pre-start caffeine deferred into timed 50-75mg intra-race doses during the 01:00-05:00 circadian trough to prevent early crash.',
    zh: () => '跨夜多小时赛事：已将咖啡因从起跑前延后至凌晨 01:00-05:00 困倦低谷期分次小剂量（50-75mg）启用，避免前半程透支反跳。',
  },
  SPORT_NO_HIGH_CAFFEINE: {
    en: (p) => `High-dose caffeine disabled for ${p.sportNameEn ?? p.sportId}: prevents fine-motor tremor or elevated breath-hold O2 demand.`,
    zh: (p) => `${p.sportNameZh ?? p.sportId}已自动禁用高剂量咖啡因：避免诱发手部细微震颤或升高闭气静息耗氧。`,
  },
  APNEA_EMPTY_STOMACH_GUARD: {
    en: () => 'Freediving / apnea (<3h prior): carbs, protein, and heavy fluids cleared to keep diaphragm free and reduce post-prandial O2 consumption (Pendergast 2009).',
    zh: () => '自由潜/闭气（下水前 <3 小时）：已清零碳水与蛋白并限制大口饮水，避免胃部消化耗氧与挤压横膈膜（Pendergast 2009）。',
  },
  TRAIN_LOW_PROTOCOL_ACTIVE: {
    en: () => 'Train-Low periodization active: pre/intra carbs intentionally reduced to stimulate mitochondrial adaptation (Bartlett 2015).',
    zh: () => '已开启 Train-Low 控碳代谢适配模式：刻意下调运动前/中碳水以促进线粒体适应（Bartlett 2015）。',
  },
  REHAB_TENDON_COLLAGEN_TIMING: {
    en: (p) =>
      p.veganAlternative
        ? `Tendon/ligament rehab (vegan): ingest 15g plant free amino acids (glycine+proline+lysine) + ${p.vitaminCMg}mg Vitamin C ~${p.timingMinutesBefore} min before loading (Shaw & Baar 2017, emerging).`
        : `Tendon/ligament rehab: ingest ${p.collagenG}g gelatin/collagen + ${p.vitaminCMg}mg Vitamin C ~${p.timingMinutesBefore} min before loading (Shaw & Baar 2017, emerging).`,
    zh: (p) =>
      p.veganAlternative
        ? `肌腱/韧带康复（纯素替代）：建议负荷前约 ${p.timingMinutesBefore} 分钟摄入 15g 植物游离氨基酸（甘氨酸+脯氨酸+赖氨酸）+ ${p.vitaminCMg}mg 维 C（Shaw & Baar 2017，新兴证据）。`
        : `肌腱/韧带康复窗口：建议负荷前约 ${p.timingMinutesBefore} 分钟摄入 ${p.collagenG}g 胶原蛋白/明胶 + ${p.vitaminCMg}mg 维 C（Shaw & Baar 2017，新兴证据）。`,
  },
  REHAB_BONE_STRESS_CALCIUM: {
    en: (p) => `Bone-stress rehab: ingest ~${p.calciumMg}mg calcium ~${p.timingMinutesBefore} min pre-exercise (Haakonssen 2015), separate iron >=2h, and discuss Vitamin D / pain medication with your clinician.`,
    zh: (p) => `骨应力保护窗口：建议运动前约 ${p.timingMinutesBefore} 分钟摄入约 ${p.calciumMg}mg 钙（Haakonssen 2015），与补铁间隔 ≥2 小时，维 D 与用药请遵医嘱。`,
  },
  REHAB_WINDOW_TOO_SHORT: {
    en: (p) => `Pre-session window (${p.availableMinutes} min) is shorter than optimal rehab pre-loading lead time (${p.timingMinutesBefore} min). Schedule earlier for future sessions.`,
    zh: (p) => `当前距开练仅剩 ${p.availableMinutes} 分钟，短于该康复预加载最佳提前量（${p.timingMinutesBefore} 分钟），下次请更早安排。`,
  },
  FATIGUED_READINESS_GUARD: {
    en: () => 'Fatigued readiness detected: elevated carb support and reduced caffeine stimulation to prioritize autonomic recovery.',
    zh: () => '检测到当前处于疲劳恢复态：已提高碳水保护并下调咖啡因刺激，优先保障神经与内分泌恢复。',
  },
  FASTED_LONG_SESSION_RISK: {
    en: (p) => `Fasted session >=90 min (${p.durationMinutes} min) increases hypoglycemia & catabolism risk; initiate intra-exercise carbs early.`,
    zh: (p) => `空腹进行 ≥90 分钟训练（${p.durationMinutes} 分钟）存在低血糖与肌肉分解风险，建议尽早开启运动中补碳。`,
  },
  FEMALE_FASTED_REDS_GUARD: {
    en: () => 'Low carbohydrate/energy availability in female athletes elevates REDs & bone stress risk (IOC 2023). Fuel adequately before/after.',
    zh: () => '女性耐力训练期间的空腹/控碳/减脂赤字会显著增加 REDs 与骨应力风险（IOC 2023 共识），请确保充足能量与碳水可用性。',
  },
  LUTEAL_THERMAL_LOAD: {
    en: () => 'Luteal phase detected: progesterone antagonism of aldosterone increases natriuresis and plasma-volume contraction — prioritize sodium & fluid retention (Stachenfeld 2008).',
    zh: () => '黄体期生理提示：孕酮拮抗醛固酮易引发排钠利尿与血浆容量轻微收缩，温热环境下请优先强化钠浓度与血浆容量维持（Stachenfeld 2008）。',
  },
  CIRCADIAN_TROUGH_NIGHT_SESSION: {
    en: () => 'Overnight session crosses 02:00-05:00 circadian trough: plan warm fluids and timed micro-dose caffeine (50-75mg) in the early morning hours.',
    zh: () => '赛程跨越凌晨 02:00-05:00 节律低谷：建议准备温热饮品并在后半程困倦期分次使用小剂量咖啡因（50-75mg）。',
  },
  UNACCLIMATED_HEAT_STRESS: {
    en: (p) => `Unacclimated athlete exposed to peak heat (${p.maxTempC}C): elevated sweat sodium loss and thermal strain expected. Pace conservatively.`,
    zh: (p) => `未完成热习服且面临高温峰值（${p.maxTempC}°C）：汗钠流失与热应激显著增加，建议保守配速并严格补钠散热。`,
  },
  BLUNTED_THIRST_OLDER_ATHLETE: {
    en: () => 'Age >=55y can blunt thirst perception during exercise: follow timed small sips rather than relying on thirst alone.',
    zh: () => '55 岁以上人群运动中口渴感可能迟钝，请按时间表小口规律补液，勿等口渴再喝。',
  },
  LOW_FODMAP_INTRA_SELECTION: {
    en: () => 'Low-FODMAP profile: prefer pure glucose/maltodextrin (1:0 up to 60g/h) or low-fructose mixes and avoid honey/sugar alcohols.',
    zh: () => '低 FODMAP 肠胃模式：运动中优先选纯葡萄糖/麦芽糊精（≤60g/h 用 1:0）或低果糖配方，避免蜂蜜与糖醇。',
  },
  ISOTONIC_SWIM_CAP_6PCT: {
    en: () => 'Prone aquatic posture slows gastric emptying and raises reflux risk: intra-swim solution strictly capped at <=6% isotonic limit (2-4% hypotonic preferred; FINA 2014).',
    zh: () => '水平俯卧泳姿易引发反流：泳池补液浓度已严格锁定在 ≤6% 等渗上限（推荐 2-4% 真低渗液，FINA 2014）。',
  },
  DCS_HYDRATION_GUARD: {
    en: () => 'Hyperbaric scuba diving: immersion diuresis + dry gas loss elevate dehydration & DCS risk. Prioritize pre-dive & surface-interval hydration (Pendergast 2009).',
    zh: () => '水肺潜水存在浸水利尿与干气失水，脱水会升高减压病（DCS）风险：请抓好下潜前与水面休息期补水（Pendergast 2009）。',
  },
  HIGH_FLUID_HYPONATREMIA_GUARD: {
    en: (p) => `Fluid target (${p.fluidMlPerHour} ml/h) > 800 ml/h: pair with electrolytes (~${p.sodiumMgPerHour} mg/h Na) to prevent dilutional hyponatremia.`,
    zh: (p) => `每小时补液目标达 ${p.fluidMlPerHour} ml/h（>800ml/h）：务必搭配电解质（约 ${p.sodiumMgPerHour} mg/h 钠），严防低钠血症。`,
  },
  SWEAT_LOSS_EXCEEDS_GUT_ABSORPTION: {
    en: (p) => `Sweat rate (${p.sweatRateLPerHour} L/h) exceeds safe gastric emptying (${p.fluidMlPerHour} ml/h): do not force-drink; prioritize external cooling & pacing.`,
    zh: (p) => `预估出汗率（${p.sweatRateLPerHour} L/h）超过肠胃安全吸收上限（${p.fluidMlPerHour} ml/h）：切勿强灌，优先浇水降温与控速。`,
  },
  COLD_WEATHER_ENERGY_AND_FLUID_GUARD: {
    en: (p) => `Cold exposure (min ${p.minTempC}C) blunts thirst and elevates respiratory water loss & thermogenesis: schedule warm sips and keep gels unfrozen.`,
    zh: (p) => `低温暴露（最低 ${p.minTempC}°C）会抑制口渴并增加呼吸失水与产热耗能：请按表规律喝温水并防止能量胶冻硬。`,
  },
  HIGH_ALTITUDE_GI_CAP: {
    en: (p) => `Extreme altitude (${p.altitudeM}m > 4000m) impairs splanchnic perfusion & exogenous oxidation: gut carb ceiling capped at 60 g/h.`,
    zh: (p) => `超高海拔（${p.altitudeM}m > 4000m）会降低肠道血流与外源氧化效率：每小时碳水上限已安全锁定在 60 g/h。`,
  },
  CARB_TARGET_EXCEEDS_RATIO_CEILING: {
    en: (p) => `Ratio ${p.ratio} absorption ceiling (~${p.ceiling} g/h) is below desired target (${p.target} g/h). Switch to 1:0.8 dual-transport ratio for higher oxidation.`,
    zh: (p) => `当前 ${p.ratio} 糖浆比例吸收上限约 ${p.ceiling} g/h，低于目标 ${p.target} g/h，如需更高碳水请改用 1:0.8 双通道比例。`,
  },
  EIMD_GLYCOGEN_IMPAIRMENT_48H: {
    en: (p) => `High eccentric/impact muscle load (EIMD ${p.eimdIndex}): inflammation can slow glycogen resynthesis for 24-48h (Costill 1990). Prioritize 0-2h carbs + protein and avoid post-session alcohol.`,
    zh: (p) => `检测到较高离心/冲击肌肉微损伤（EIMD 指数 ${p.eimdIndex}）：未来 24-48h 糖原合成可能受抑（Costill 1990），请抓住 0-2h 窗口补碳+蛋白并避免饮酒。`,
  },
  OVERHYDRATION_EAH_TRIAGE_POST: {
    en: (p) => `CRITICAL OVERHYDRATION (+${p.fluidSurplusMl} ml surplus): fluid intake halted to prevent exercise-associated hyponatremia (EAH). Take salty food/broth (${p.netSodiumDeficitMg} mg Na deficit) and monitor symptoms.`,
    zh: (p) => `【过水合/低钠血症预警】本场净多饮约 +${p.fluidSurplusMl} ml：已暂停赛后继续灌水，请仅摄取高钠咸食/淡咸汤补足钠赤字（约 ${p.netSodiumDeficitMg} mg），若头晕恶心立即就医。`,
  },
  SEVERE_DEHYDRATION_MULTI_HOUR_ORS: {
    en: (p) => `Severe fluid deficit (${p.netFluidDeficitMl} ml >= 5% body mass): spread ORS rehydration (<=1.0 L/h, ~1100-1450 mg/L Na) across at least ${p.minRehydrationHours} hours under supervision.`,
    zh: (p) => `重度脱水欠账（${p.netFluidDeficitMl} ml ≥ 体重 5%）：请使用标准口服补液浓度（1100-1450 mg/L 钠）按 ≤1.0 L/h 速率分至少 ${p.minRehydrationHours} 小时稳步复水，切勿短时猛灌纯水或过浓盐水。`,
  },
  SIGNIFICANT_DEHYDRATION_RECOVERY: {
    en: (p) => `Net fluid deficit (${p.netFluidDeficitMl} ml) >= 3% body mass: drink ~${p.immediateFluidMl} ml with balanced sodium in hours 0-2 and sip remaining ${p.extendedRehydrationMl} ml over hours 2-6.`,
    zh: (p) => `运动后净失水量（${p.netFluidDeficitMl} ml）≥ 体重 3%：前 1-2 小时按配比补液 ${p.immediateFluidMl} ml，剩余 ${p.extendedRehydrationMl} ml 在后续 2-6 小时分次慢饮。`,
  },
  LATE_NIGHT_REHYDRATION_SPLIT: {
    en: (p) => `Late-night finish near bedtime: capped pre-sleep fluid at ${p.immediateFluidMl} ml with electrolytes to avoid nocturia; complete remaining ${p.extendedRehydrationMl} ml upon waking.`,
    zh: (p) => `深夜完赛临近睡前：为防起夜打断深睡，睡前补液限制在 ${p.immediateFluidMl} ml（配电解质），剩余 ${p.extendedRehydrationMl} ml 次日晨起后补足。`,
  },
  WEIGHT_CUT_OR_MULTIDAY_DEFICIT_ACTIVE: {
    en: (p) => `Pre-existing fluid deficit (${p.baselineFluidDeficitMl} ml) integrated into ORS rehydration and Edelman-safe sodium budget.`,
    zh: (p) => `已将既有脱水欠账（${p.baselineFluidDeficitMl} ml，如称重减重/多日赛）纳入赛后 ORS 水盐恢复与 Edelman 血钠安全预算。`,
  },
  OVERHYDRATION_DETECTED: {
    en: (p) => `Post-exercise weight increased by ${p.gainG}g: over-drinking relative to sweat loss raises hyponatremia risk.`,
    zh: (p) => `运动后体重反增 ${p.gainG}g，提示补水过量存在低钠血症风险，下次请降低每小时饮水量。`,
  },
  GI_DISTRESS_STEPDOWN: {
    en: (p) => `GI discomfort (level ${p.level}) at ${p.actualCarbs}g/h triggered safety step-down of gut carb cap to ${p.updatedCap}g/h.`,
    zh: (p) => `在 ${p.actualCarbs}g/h 下出现 ${p.level} 级肠胃不适，已安全下调个人碳水上限至 ${p.updatedCap}g/h。`,
  },
  SERUM_SODIUM_CORRIDOR_ALERT: {
    en: (p) => `Projected post-rehydration serum [Na+] is ${p.projectedSerumSodiumMmolL} mmol/L (outside 136-144 mmol/L safe corridor): rebalance fluid (${p.fluidRec}ml) and sodium (${p.sodiumRec}mg) gradually with salty food/ORS.`,
    zh: (p) => `预计复水后血钠浓度为 ${p.projectedSerumSodiumMmolL} mmol/L（超出 136-144 mmol/L 安全区间）：请结合咸食或标准口服补液盐分次均衡补水（${p.fluidRec}ml）与补钠（${p.sodiumRec}mg）。`,
  },
}

export function formatWarningMessage(
  code: string,
  params: MessageParams | undefined,
  lang: Language = 'zh'
): string {
  const tpl = TEMPLATES[code]
  if (!tpl) return code
  return tpl[lang](params ?? {})
}

export function localizeWarnings(warnings: WarningItem[], lang: Language = 'zh'): WarningItem[] {
  return warnings.map((w) => ({
    ...w,
    message: formatWarningMessage(w.code, w.params, lang),
  }))
}
