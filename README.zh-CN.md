<div align="center">
  <img src="./docs/assets/banner.svg" alt="Open-Sport-Fuel — 纯无界面开源运动营养与动态水合计算 SDK" width="100%" />

  <h1>Open-Sport-Fuel</h1>

  <p><strong>纯无界面（Headless）的开源运动营养与动态补给计算 SDK（<code>输入运动与生理参数 -&gt; 输出纯克/毫升/毫克 + 安全包络</code>）。</strong></p>

  <p>
    <a href="./README.md">English</a> · <strong>简体中文</strong> ·
    <a href="#快速集成">快速集成</a> ·
    <a href="#计算全链路流程节点">计算流程节点</a> ·
    <a href="#核心-api-速查表">API 速查</a> ·
    <a href="#项目目录与模块节点">目录模块节点</a> ·
    <a href="./docs/EMPIRICAL_COHORT_VALIDATION.md">论文实证反推</a> ·
    <a href="#联系作者与反馈">联系作者</a>
  </p>

  <p>
    <a href="https://github.com/1094417737/Open-Sport-Fuel/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/1094417737/Open-Sport-Fuel/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
    <img src="https://img.shields.io/badge/TypeScript-5.7%20Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript Strict" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D20.0.0-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node >= 20" />
    <a href="./docs/EMPIRICAL_COHORT_VALIDATION.md"><img src="https://img.shields.io/badge/论文实证吻合度-98%25%20(40组队列%2C%20N%3D1%2C707)-10b981?style=flat-square" alt="98% 论文实证吻合度" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-f59e0b?style=flat-square" alt="MIT License" /></a>
  </p>
</div>

---

## 项目简介

**Open-Sport-Fuel** 是一个可直接嵌入第三方项目的确定性运动营养与水合计算引擎，适用于跑步/骑行 App、智能穿戴后端、训练计划小程序与 AI Agent 工作流。

- **纯生理物理量输出（零 UI / 零数据库绑定）**：严格按质量守恒输出练前、练中、练后的碳水（`g`）、水分（`ml`）、钠（`mg`）、蛋白质（`g`）、咖啡因（`mg`）、逐分钟补给事件流 `events[]` 与不确定度区间。
- **不替用户假设任何品牌或规格**：核心引擎绝不暗箱默认“1 支能量胶 = 25g 碳水”；能量胶克数、软水壶容量、盐丸含钠量全部由宿主程序或终端用户按实际携带品自由传入。
- **确定性安全门禁与清单核验**：内置慢性病/孕期硬拒答、未成年人（`<18 岁`）零咖啡因保护、湿球温度不可代偿热中断、等渗浓度上限（游泳 `<=6%`、陆上 `<=8–10%`）以及 `engine.verify(...)` 食物/补剂核验器。
- **真实运动科学论文大样本反推校验**：已使用覆盖全部 12 项内置运动的 **40 组同行评议实验与实测队列（共 N = 1,707 人次）** 进行倒推检验（[实证指标命中率 98%，40/40 胃肠渗透压安全](./docs/EMPIRICAL_COHORT_VALIDATION.md)）。

> [!CAUTION]
> **非医疗工具 · 仅限健康人群估算参考**
> 本项目是开源运动营养计算引擎，**不是医疗器械，不构成任何医疗诊断或临床营养处方**。当输入画像包含**糖尿病（1型/2型）、慢性肾病（`ckd`）、高血压、进食障碍史（`ed_history`）或孕期（`isPregnant: true`）**时，引擎会直接拒绝给出定量方案，返回 `applicability: "not_applicable_medical_referral"` 与全零剂量（`MEDICAL_EXCLUSION_DO_NOT_USE`）。详见 [安全边界与运动范围说明](./docs/CLINICAL_SAFETY_AND_SCOPE.md)。

---

## 计算全链路流程节点

**一行式确定性计算链路：**
`[01. 画像与环境输入]` ➔ `[02. 临床安全门禁拦截]` ➔ `[03. 能耗与热平衡汗损]` ➔ `[04. 练前·练中·练后守恒分配]` ➔ `[05. 安全包络清单核验]` ➔ `[06. 赛后称重个人校准]`

| 流程节点 | 节点职责 | 底层物理 / 运动生理模型 | 确定性输出产物 |
| :--- | :--- | :--- | :--- |
| **`01` 参数校验与运动路由** | 输入边界校验、穿戴传感器纠偏、12 项运动路由 | Zod 严格边界、手表腕温正偏差拦截、小众项目 `tier3` 诚实兜底 | 标准化 `Athlete + Activity`、`SportDefinition` |
| **`02` 安全门禁（Gatekeeper）** | 不可绕过的慢病拒答与特殊人群剂量锁 | 慢病/孕期硬阻断、AAP 未成年人保护、IOC REDs 伤病能量冲突否决 | `applicability`、`caffeineCeilingMg`、`contraindications` |
| **`03` 物理能耗与出汗内核** | 机械做功能耗、昼夜温差积分与热平衡出汗率 | Minetti (2002)、Pandolf (1977)、Martin (1998)、Cramer & Jay (2016)、Nadel 水冷导热 | `estimatedKcalTotal`、`sweatRateLPerHour`、`wetBulbC` |
| **`04` 三阶段守恒分配** | 赛前充碳、练中双通道供糖/补水、练后等当量恢复 | Swain `%VO2max`、内脏血流上限、`<=13%` 溶剂安全耦合、Shirreffs 补液化学计量 | `clinical.{pre,intra,post}`、守恒 `events[]`、`envelope` |
| **`05` 安全包络核验器** | 校验宿主自有商品组合或大模型生成的食谱 | 胃内溶质浓度、SGLT1/GLUT5 通道上限、ORS 渗透压、过敏原与过水合红线 | `{ pass, score, violations[] }` |
| **`06` 赛后个人状态校准** | 根据前后体重、饮水量、胃肠反馈更新个人参数 | Baker (2017) 呼吸代谢失重修正、室内/室外分桶隔离与双向协变量反演 | 更新后的 `CalibrationState`（满足往返无漂移） |

---

## 快速集成

> **运行环境要求：** Node.js `>= 20.0.0`（纯 ESM / TypeScript 严格模式，可直接运行于 Node.js、现代前端打包器 Vite/Next/Webpack、小程序云函数或 Edge 环境）。

```bash
git clone https://github.com/1094417737/Open-Sport-Fuel.git
cd Open-Sport-Fuel
npm install
npm run build
```

### 1. 核心计算调用（`@open-sport-fuel/core`）

```ts
import { createFuelEngine } from '@open-sport-fuel/core'

const engine = createFuelEngine()

const res = engine.safePlan({
  athlete: {
    weightKg: 68,
    ageYears: 32,
    giTraining: 'Moderate',      // 'Low' | 'Moderate' | 'Well'
    sweatRateProfile: 'Normal',  // 'Low' | 'Normal' | 'High'
    sweatSodiumProfile: 'normal',
  },
  activity: {
    sport: 'road_running',
    sessionIntent: 'a_race',
    durationMinutes: 210,
    distanceKm: 42.2,
    elevationGainM: 120,
    hrZone: '70-80',
    tempC: 22,
    humidityPct: 60,
    hoursBeforeStart: 3,
  },
})

if (res.success) {
  const plan = res.data
  console.log({
    applicability: plan.meta.applicability,                 // 'applicable_healthy_adult'
    kcal: plan.expenditure.estimatedKcalTotal,              // 总耗能估算 (kcal)
    sweatLPerHour: plan.expenditure.estimatedSweatRateLPerHour,
    pre: {
      carbsG: plan.clinical.pre.carbsG.recommended,         // 练前碳水 (g)
      fluidMl: plan.clinical.pre.fluidMl.recommended,       // 练前补水 (mL)
      caffeineMg: plan.clinical.pre.caffeineMg.recommended, // 咖啡因建议 (mg，默认保守 <=200mg)
    },
    intra: {
      carbsPerHour: plan.clinical.intra.carbsPerHour.recommended,   // g/h
      fluidPerHour: plan.clinical.intra.fluidPerHour.recommended,   // mL/h
      sodiumPerHour: plan.clinical.intra.sodiumPerHour.recommended, // mg/h
      totalCarbsG: plan.clinical.intra.totalCarbsG,                 // 严格等于 sum(events.carbsG)
      totalFluidMl: plan.clinical.intra.totalFluidMl,               // 严格等于 sum(events.fluidMl)
      events: plan.clinical.intra.events,                           // 逐时间点补给事件流
    },
    post: {
      carbsG: plan.clinical.post.carbsG.recommended,
      proteinG: plan.clinical.post.proteinG.recommended,
      immediateFluidMl: plan.clinical.post.immediateFluidMl,
    },
    envelope: plan.envelope,                                // 供核验器或宿主业务使用的硬安全包络
  })
}
```

### 2. 传入用户自己的能量胶 / 水壶 / 食物规格（零品牌绑定）

```ts
// 1) GPX 轨迹 / 补给站分段规划：默认只输出纯克数 / 毫升 / 毫克；
//    只有显式传入用户的实际胶、水壶、盐丸规格时，才换算携带份数：
const course = engine.planCourse({
  planInput,
  gpxXml,                         // 或传手动分段 `segments: [...]`
  checkpoints: [12, 25, 38],
  gelCarbsG: 40,                  // 例如用户自带 40g 能量胶（不传则返回 null，绝不暗箱默认 25g）
  flaskVolumeMl: 500,
  saltCapSodiumMg: 300,
})

// 2) 确定性核验宿主 App 自有商品组合或大模型生成的饮食清单：
const audit = engine.verify(plan, [
  { phase: 'intra', name: '用户自选 40g 能量胶 x2', carbsG: 80, fluidMl: 1000, sodiumMg: 600 },
])
// -> { pass: true, score: 100, violations: [] }
```

---

## 核心 API 速查表

| API | 所属包 | 作用 |
| :--- | :--- | :--- |
| `createFuelEngine(config?)` | `@open-sport-fuel/core` | 创建无全局状态的隔离引擎实例（支持注入自定义运动、协议与规则插件）。 |
| `engine.plan(input)` / `engine.safePlan(input)` | `@open-sport-fuel/core` | 计算练前 / 练中 / 练后纯物理量（`g` / `ml` / `mg`）、守恒事件流、安全包络与不确定度区间（`safePlan` 不抛异常，适合表单与接口调用）。 |
| `engine.verify(plan, items)` | `@open-sport-fuel/core` | 确定性校验任意食物/补剂清单（浓度上限、补液盐渗透压、咖啡因上限、过敏原、过水合预警）。 |
| `engine.planCourse(input)` | `@open-sport-fuel/core` | 按爬坡与昼夜温差把 GPX 轨迹或手动分段拆解为各站点守恒需求量（可按自定义规格换算）。 |
| `engine.planMultiDay(input)` | `@open-sport-fuel/core` | 追踪 48h–7 天连续训练的糖原滚存、肌肉微损伤衰减、脱水欠账与能量可用性（REDs）。 |
| `engine.calibrate(input)` | `@open-sport-fuel/core` | 根据赛后体重变化、肠胃不适度与盐渍反馈，校准个人室内外汗率、汗钠与碳水耐受上限。 |
| `simulateFuelTimeline(...)` | `@open-sport-fuel/core/sim` | 可选 3 室胃肠/糖原动力学仿真与高温/掉速应急方案（Plan A/B/C）。 |

---

## 项目目录与模块节点

```text
Open-Sport-Fuel/
├── packages/
│   ├── core/                # 【核心必选】纯 TypeScript 计算内核（唯一运行时依赖仅 zod）
│   │   └── src/
│   │       ├── physics/     # 第一性原理物理层：移动能耗、热平衡/水冷出汗率、底物氧化与糖原池
│   │       ├── engine/      # 业务编排层：安全门禁、练前/中/后、GPX 分段、多日滚存、核验与个人校准
│   │       ├── sim/         # 仿真扩展层：3 室胃肠-血浆-糖原对流动力学 ODE 与 Plan A/B/C 应急推演
│   │       └── i18n/        # 文案解耦层：结构化预警码的中英文模板映射
│   ├── adapters/            # 【按需选装】Garmin / Strava / Zepp / Open Wearables 数据标准化与腕温纠偏
│   ├── portions/            # 【按需选装】支持传入宿主自有商品库（customCatalog）的份数映射与帕累托求解器
│   └── mcp-server/          # 【按需选装】标准 stdio MCP 服务端（6 个工具 + 3 个只读目录资源，供 AI Agent 调用）
├── spec/                    # 跨语言参考规范（open-sport-fuel.spec.json）与 13 组黄金一致性测试向量
├── skills/open-sport-fuel/  # 配套 AI Agent 调用工作流与临床红线规范（SKILL.md）
├── scripts/shadow-test/     # 40 组真实运动论文队列（N=1,707）反推基准脚本与穿戴设备偏差审计
├── examples/                # 一键可运行的纯 SDK 快速示例、AI 自纠错闭环示例与动力学仿真示例
├── playground/              # 本地零构建开发调试沙盒（运行 `npm run playground` 可视化查看曲线）
└── docs/                    # 临床安全边界声明、54 篇文献 DOI 注册表与实证校验报告
```

---

## 克制的运动边界（内置 12 项核心运动）

核心库不替几十种缺乏营养学共识的小众运动拍脑袋编公式，只内置**穿戴设备记录量最集中、科学模型最扎实的 12 项运动**：

- **Tier 1（9 项国际联合会共识运动）**：`road_running`（路跑/马拉松）、`trail_running`（越野/超马）、`cycling`（公路车/室内骑行台）、`swimming`（泳池/公开水域）、`triathlon`（铁人三项）、`team_intermittent`（足球/篮球/橄榄球/排球/冰球）、`racket_sports`（网球/羽毛球/匹克球/壁球/乒乓球）、`strength_hypertrophy`（力量/举重/CrossFit/HIIT/HYROX）、`combat_sports`（拳击/MMA/摔跤/柔术/柔道）。
- **Tier 2（3 项大众高频运动）**：`hiking`（山地徒步/登山）、`rowing`（赛艇/划船机/皮划艇）、`general_walking_fitness`（快走/瑜伽/普拉提/日常低强度健身）。
- **明确排除的项目**（砾石/山地越野骑行、马术、滑雪、舞蹈、高尔夫、攀岩、冲浪、潜水、射箭、赛车、滑翔伞）：诚实降级为基础补水估算并发出 `OUT_OF_SCOPE_GENERIC_MET_FALLBACK`；特定垂直应用可通过 `createFuelEngine({ sports })` 无侵入注入自定义模型。

---

## 进阶文档与验证命令

- [安全免责声明与运动范围说明](./docs/CLINICAL_SAFETY_AND_SCOPE.md)
- [12 项运动论文大样本实证反推报告（40 组队列，N = 1,707）](./docs/EMPIRICAL_COHORT_VALIDATION.md)
- [系统架构与守恒约束](./docs/ARCHITECTURE.md)
- [54 篇同行评审文献依据表](./docs/EVIDENCE.md)
- [真实运动员与公开研究对标审计](./docs/SHADOW_TEST_AUDIT.md)
- [贡献指南](./CONTRIBUTING.md) · [安全策略](./SECURITY.md) · [更新日志](./CHANGELOG.md)

```bash
npm test                  # 运行全部单元测试、守恒定律、适配器与 MCP 测试（55 项）
npm run typecheck         # TypeScript 严格类型检查
npm run spec:check        # 13 组黄金规范向量漂移校验
npm run benchmark:check   # 40 组论文队列（N=1,707）实证反推门禁校验
npm run example:quickstart
```

---

## 联系作者与反馈

如有集成问题、公式探讨、文献补充或合作交流，欢迎随时联系：

- **维护者 GitHub**：[@1094417737](https://github.com/1094417737)
- **个人联系邮箱**：[hasu-trail@foxmail.com](mailto:hasu-trail@foxmail.com)
- **问题反馈与建议**：[提交 GitHub Issue](https://github.com/1094417737/Open-Sport-Fuel/issues)

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源发布。
