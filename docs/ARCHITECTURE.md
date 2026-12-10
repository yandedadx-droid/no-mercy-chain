# 架构（ARCHITECTURE）

## 1. 技术选型

| 项 | 选择 | 理由 |
|---|---|---|
| 平台 | 桌面浏览器（Chrome 优先），本地构建 | 用户选择网页游戏；免安装，自动化测试成熟 |
| 语言 | TypeScript 5（strict） | 规则复杂，类型帮助防错；引擎可独立测试 |
| 构建 | Vite | 快速开发服务器与静态构建 |
| UI | React 18 + CSS（主题变量） | 卡牌游戏以布局和状态呈现为主，DOM/CSS 足够；两套皮肤靠 CSS 变量切换 |
| 测试 | Vitest（引擎与 AI）、Playwright（端到端，本机 Chrome） | 规则用场景测试锁定，界面用真实点击验证 |
| 音频 | 预渲染 AAC（`public/audio/`，由 `tools/audio` 程序合成）+ WebAudio 播放：短音效解码缓存，音乐用媒体元素流式播放 | 原创合成，无采样许可问题；音乐约 62 MB 按需流式加载，不计入首屏 |

不使用游戏引擎、ECS 或对象池：桌面同屏对象 < 200，帧率瓶颈不在逻辑层。

## 2. 模块与依赖方向

```
ui (React 组件、皮肤、特效、音效)
 └─ app (GameController、store、HumanAgent、节奏/中止)
     ├─ engine (纯规则：状态、合法动作、结算、事件)
     └─ ai (电脑策略，只读 PlayerView)
```

`src/engine` 不得依赖其他目录，也不得使用 DOM/浏览器 API。

| 文件 | 职责 | 任务 |
|---|---|---|
| `engine/types.ts` | Card、Color、Seat、PersonId、GameState 等核心类型 | T-002 |
| `engine/config.ts` | RulesConfig 默认值（简洁版）、牌组表（简洁/复杂） | T-002 |
| `engine/rng.ts` | 种子随机（sfc32）与洗牌 | T-002 |
| `engine/cards.ts` | 牌组生成、匹配判断、牌名/说明（中文）、图片键 | T-002 |
| `engine/state.ts` | createGame（发牌、硬币、起始牌）、座位/方向辅助、斩杀线 | T-002 |
| `engine/decisions.ts` | DecisionRequest / DecisionResponse / Agent 契约 | T-002 |
| `engine/events.ts` | GameEvent 联合类型 | T-002 |
| `engine/view.ts` | PlayerView 投影（隐藏信息） | T-002 |
| `engine/runner.ts` | runGame 协程：回合循环、安全点、结束判定 | T-002 |
| `engine/play.ts` | 普通出牌：合法出法、黑牌带牌、结算顺序 ①②③④ | T-002/T-003 |
| `engine/chain.ts` | 连锁：发起、回应、锁、保护、退回、接下 | T-003 |
| `engine/kill.ts` | 斩杀时刻、出局结算、背水反扑 | T-004 |
| `engine/legends.ts` | 死亡之眼、背水一战的主动效果 | T-004 |
| `engine/coins.ts` | 仁慈、邪恶押注、公共区、邪恶奖池、分配 | T-007 |
| `engine/numbers.ts` | 0 决斗、7 换位、10 大洗牌、首轮保护 | T-008 |
| `engine/invariants.ts` | 牌数守恒、状态一致性检查 | T-002 起 |
| `ai/random.ts` | 随机合法决策（测试用） | T-002 |
| `ai/heuristic.ts` | 标准电脑策略 | T-005 |
| `app/controller.ts` | 创建/中止对局、连接 agent 与 store、节奏 | T-006 |
| `app/humanAgent.ts` | 把决策请求交给 UI，用户操作后 resolve | T-006 |
| `app/store.ts` | 外部 store（useSyncExternalStore） | T-006 |
| `ui/**` | 菜单、桌面、手牌、连锁 HUD、决策面板、结果页、设置、规则速查、皮肤、特效、音效 | T-006 起 |

## 3. 引擎模型：异步协程 + 决策请求

引擎是一个 `async` 协程。遇到需要玩家选择的地方，向该玩家的 `Agent` 发出 `DecisionRequest` 并 `await` 回复：电脑立刻（或延时）回答，人类由 UI 在用户点击后回答。
- 规则代码可以按说明书的顺序直线书写（"先问对手要不要取消决斗，再扣牌，再轮流翻比大小……"），比把每个中间步骤拆成显式状态机更不容易写错。
- 测试用脚本化 Agent 精确控制每个选择；批量模拟用电脑 Agent。
- 以后做联机时，同一协程可以跑在服务器上，远端玩家就是一种 Agent。
- 代价：对局进行中无法直接序列化"暂停在某个决策上"的状态。本期不做存档，因此可以接受；复现依靠"种子 + 决策日志"。

### 3.1 核心接口（契约，T-002 落地；修改需经 Claude 同意）

```ts
// engine/types.ts
type Color = 'R' | 'Y' | 'G' | 'B';
type CardKind =
  | 'num' | 'counter' | 'ban' | 'dodge' | 'plus2' | 'plus4' | 'discardAll'          // 彩色
  | 'wild6' | 'wild10' | 'parry4' | 'parry8' | 'verdict' | 'wildDiscard' | 'lastStand' | 'deathEye'; // 黑色
interface Card { readonly id: number; readonly kind: CardKind; readonly color: Color | null; readonly value: number | null }
type Seat = number;      // 固定桌位 0..n-1（逆时针/顺时针由 direction 决定）
type PersonId = number;  // 玩家身份；7 换位时人和座位的对应会变，手牌跟座位走，硬币跟人走

// engine/decisions.ts
interface Agent {
  decide(req: DecisionRequest, view: PlayerView, signal?: AbortSignal): Promise<DecisionResponse>;
  pollCoin?(view: PlayerView): CoinAction | null;   // 安全点询问（R-25）
}
type DecisionResponse =
  | { optionKey: string }        // 从 req.options 里选一个
  | { cardIds: number[] }        // selectCards / orderCards / duelPick
  | { coin: CoinAction };        // 插入硬币动作（仅当 req.coinActions 包含它），引擎处理后重新发出请求
type CoinAction = 'mercy' | 'malice';
```

`DecisionRequest` 共同字段：`id`、`type`、`seat`、`person`、`prompt`（中文说明）、`coinActions`（此刻可用的硬币动作）。类型：

| type | 用途 | 关键字段 |
|---|---|---|
| `play` | 普通出牌（含摸牌后的出牌） | `options: PlayOption[]`（cardId、carryId、label、预览）；`afterDraw` |
| `respond` | 连锁回应 | `chain: ChainPublic`，`options`（含 `take`，以及黑弃带的功能牌） |
| `color` | 指定颜色 | `reason` |
| `selectCards` | 背水暗弃、黑弃选弃、死亡之眼放回 | `candidates`、`min`、`max`、`reason` |
| `orderCards` | 死亡之眼放回顺序 | `cards`（回复为从牌堆顶到下的顺序） |
| `save` | 斩杀时刻亮哪张救命牌 | `options`（deathEye / lastStand / mercy 仅 R-18） |
| `confirm` | 是否发动数字效果等 | `options`（yes / no） |
| `target` | 决斗/换位指定玩家 | `options`（座位） |
| `duelPick` | 决斗扣牌 | `candidates`（可回空数组 = 算 0） |
| `react` | 决斗开始前、比大小、换位、大洗牌的回应 | `context`、`options`（含 pass） |

UI 对每种 type 都有通用渲染（选项按钮 / 多选牌 / 排序），关键类型（play、respond）再做专门交互。新增决策类型时必须同时提供：电脑处理、通用 UI 可用。

### 3.1a 实际落地的契约（T-002，2026-12-09）

以 `src/engine/*.ts` 为准，要点：
- `GameConfig`：`seed`、`players` 必填；`humanSeat` 省略时默认座位 0，`null` 表示全电脑；`firstSeat` 可覆盖；`names` 按 PersonId 顺序；`rules?: Partial<RulesConfig>`。
- `runGame(state, { agents, onEvent, signal })`：`agents` 是按 PersonId 索引的数组（换座后同一 Agent 继续决策）；同一 state 同时只能运行一个协程；`GameResult = { reason: 'emptyHand' | 'lastAlive' | 'turnCap', winners: PersonId[], normalTurns }`。
- `onEvent(event, snapshot)` 拿到的是**含所有手牌的完整冻结快照**，只给受信任的控制器用；展示给玩家前必须用 `toPlayerView(snapshot, seat)`、`eventForSeat(event, seat)` 投影（`seat = null` 为旁观视角）。私密摸牌在 `drew.privateTo`，猜牌翻牌是公开的 `flipped` 事件。
- 出牌选项 key：单出 `play:<cardId>`，带牌 `play:<cardId>:<carryId>`；颜色选项 key 为 `R/Y/G/B`；`selectCards` 回复互不重复、在候选范围内的 id。
- `AbortSignal` 采用结构化子集（`aborted`、`addEventListener/removeEventListener('abort')`），浏览器和 Node 的真实信号都可直接传入。
- 状态字段命名：`currentColor`、`currentSymbol`（数字值或 CardKind）、`evilPot`（邪恶奖池）、`pendingCards`（结算中的暂存牌，参与牌数守恒）、`decisionCounter`、`eventCounter`（只统计连锁与决斗）。

### 3.2 运行入口

```ts
createGame(config: GameConfig): GameState                 // 发牌、硬币、起始牌（R-27），不 await
runGame(state, { agents, onEvent, signal }): Promise<GameResult>
```
- `onEvent(event, snapshot)` 可以返回 Promise：UI 用它播放动画、控制节奏；测试传空函数。
- `signal` 中止后，协程在下一个 await 处抛出 `AbortError` 并停止；HumanAgent 同时拒绝挂起的请求。
- 每个事件的 `snapshot` 是不可变快照，UI 只读。

### 3.3 状态要点

- 摸牌堆、弃牌堆用数组，**末尾是牌堆顶**。
- `seats[i] = { person, alive, hand }`；`persons[p] = { name, isHuman, coins, bet }`。
- `chain`：`total、target、deliverer（交给你的人）、initiator（发起人）、lastAdder（最后加码的人）、locked、verdictColor、protected（受闪保护的座位）、steps（公开记录）`。
- 斩杀线：`state.killLine`，淘汰时更新为 `max(min, killLine − step)`。
- 回合：`current`（回合座位）、`direction`、`normalTurns`（普通回合数，用于首轮保护和 120 上限）。
- 事件序号：`eventCounter`（连锁和决斗都算事件，用于押注"下一个事件"）。

### 3.4 状态转换

```
菜单 ──开始──▶ 对局进行中 ──结束条件（R-19/R-28）──▶ 结果页
  ▲                │  ▲                              │
  │                ▼  │暂停/继续（UI 层，暂停节奏）    │
  └──返回菜单───────┴──┴────────再来一局（新 controller）◀┘
```
对局内：普通回合 →（出牌 → [数字效果] → [黑牌效果] → [彩色效果] → [加牌 → 连锁 → 接下 → 斩杀时刻 → 出局]）→ 回合推进（R-10）。
每局一个 `GameController`；重开时先 `abort()` 旧控制器、清空 store，再创建新的，保证不残留状态、不重复注册事件。

## 4. 电脑 AI

- 输入：`PlayerView`（公开信息 + 自己手牌）和当前请求。禁止读取 GameState 里他人手牌。
- 方法：对每个选项打分取最高（参考 `reference/python-v3/policies.py` 的启发式，按本游戏规则重写）；用种子随机打破平分，保证可复现。

## 5. 资源

- 卡牌：`public/cards/<key>.jpg`，键名规则见 `docs/ASSETS.md`；`engine/cards.ts` 提供 `cardImageKey(card)`。
- 皮肤：`src/ui/skins/comic.css`、`vintage.css` 只定义主题变量和装饰；组件只用变量。复古纹理在 `public/textures/`。
- 字体：Latin 衬线/装饰字体用本地打包（OFL）；中文用系统字体回退（宋体/苹方），联网时可加载在线字体增强。

## 6. 测试策略

| 层 | 工具 | 内容 |
|---|---|---|
| 规则场景 | Vitest | 构造手牌与牌堆 + 脚本化 Agent，验证每条说明书规则与裁定（测试名带 §/R 编号） |
| 不变量 | Vitest | 牌数守恒（任何时刻总数 = 106）、无重复牌、斩杀线范围、存活人数一致 |
| 批量模拟 | Vitest + `npm run sim` | 电脑对局 N 局无异常、都能结束、统计局长与淘汰来源 |
| 端到端 | Playwright | 开局、出牌、回应、结束、重开、皮肤切换、设置保存 |

## 7. 性能预算（目标，实测后才可报告结论）

| 项 | 预算 | 测法 |
|---|---|---|
| 电脑单次决策 | < 5 ms | sim 脚本计时 |
| 纯电脑完整一局（Node） | < 200 ms | sim 脚本计时 |
| 对局界面交互 | 60 fps 目标（M 系列 Mac + Chrome） | Playwright/DevTools 性能记录 |
| 首次加载（本地预览） | < 2 s | 浏览器网络面板 |
| 构建产物 | < 12 MB（真实牌面照片原图 8.2 MB，保留原图不压缩；T-001 实测 dist 8.2 MB） | `du -sh dist` |

## 8. 启动、测试、打包

见 `AGENTS.md` 第 2 节命令表。构建产物 `dist/` 为静态文件，用 `npm run preview` 或任意静态服务器打开 `index.html`。
