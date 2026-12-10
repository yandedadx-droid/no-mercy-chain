# 引擎本地化键草稿

供 T-024 接入、T-020b 翻译，Claude 定稿。术语译名见 [GLOSSARY.md](./GLOSSARY.md)。

## 读取消息

决策请求读 `promptMessage`，选项读 `labelMessage`，出牌和回应预览读 `previewMessage`。每条消息均为 `{ key, params }`，无参数时为 `{}`。原有 `prompt`、`label`、`preview` 和日志 `text` 保留为中文回退。`option.key` 是发回引擎的选择标识，同一张牌的不同实体可拥有不同选择标识和相同翻译。

牌面参数为 `cardImageKey`（如 `r7`、`w-parry4`），颜色为 `R/Y/G/B`。座位从 0 开始。请求中的座位使用该请求的玩家视图。日志条目的 `personsBySeat[seat]` 为事件当时占该座位的玩家 ID，换位完成事件采用交换后的座次。`person`、`eliminatedPerson` 与 `gameOver.winners` 直接使用玩家 ID。显示姓名或“你”时按玩家 ID 解析。

## 决策提示与标签

| 键 | 参数 | 使用场景 |
|---|---|---|
| `prompt.play`、`prompt.afterDraw` | 无 | 自由选择合法出法、必须包含刚摸牌的出法 |
| `prompt.respond`、`prompt.color`、`prompt.save` | 无 | 连锁回应、指定颜色、斩杀自救 |
| `prompt.discardExtras` | color | 黑弃选弃同色牌 |
| `prompt.lastStand` | max | 选择暗弃 0 至 max 张 |
| `prompt.deathEye` | count | 从手中选 count 张放回 |
| `prompt.orderCards`、`prompt.duelPick` | 无 | 排列选好的牌、扣决斗数字牌 |
| `prompt.activate`、`prompt.target` | digit | 发动 0/7/10、为 0/7 选择目标 |
| `prompt.duelChallenge` | 无 | 接受、拒绝或取消决斗 |
| `prompt.duelMode` | ownValue, high | 本人扣牌点数与当前比大或比小，仅发给答题者 |
| `prompt.swap`、`prompt.swapBounced` | opponent | 换位请求、换位弹回 |
| `prompt.shuffle` | veto | 大洗牌当前否决状态 |
| `option.card`、`option.carry` | card；带牌时另有 carry | 一张牌、黑牌带彩色牌 |
| `option.color`、`option.target` | 分别为 color、seat | 选择颜色或目标座位 |
| `option.take`、`option.pass` | 无 | 接下、不出回应牌 |
| `option.activate`、`option.decline` | 发动时有 digit | 发动或放弃数字效果 |
| `option.save.deathEye`、`option.save.lastStand`、`option.save.mercy` | 无 | 合法自救方式 |

## 出牌、回应与接下预览

| 键 | 参数 | 语义 |
|---|---|---|
| `outcome.emptyHand` | 无 | 本选项立即清手获胜，优先显示 |
| `preview.sequence` | parts | 按顺序翻译子消息，用目标语言的标点连接 |
| `preview.chooseColor`、`preview.carryFace` | 后者有 card | 需要选色、按带出的牌确定牌面 |
| `preview.num`、`preview.counter`、`preview.ban`、`preview.dodge`、`preview.discardAll` | 无 | 主动打出的数字牌匹配、改方向、禁、闪、同色全弃 |
| `preview.carryOnly`、`preview.discardExtras` | 无 | 带出的彩色弃牌只定牌面、黑弃可选弃同色牌 |
| `preview.verdict`、`preview.deathEye` | 无 | 接下时须猜色翻牌、查看并放回堆顶牌 |
| `preview.numberProtected`、`preview.numberAvailable` | digit | 保护期内只带牌、可选择发动该数字 |
| `preview.duelFixed` | amount | 选择发动 0 时计入决斗的黑牌固定加牌数 |
| `preview.lastStandRange` | min, max, conditions | 当前能暗弃的张数区间及适用条件 |
| `preview.playTransfer` | target, min, max, locked, conditions | 如果传出，下一受击座位、连锁总数区间、锁及条件 |
| `preview.chainAmount`、`preview.duelOrChain`、`preview.lastStand` | 前两项有 amount | 兼容只传手牌的 `legalPlays` 匹配接口。实战出牌请求通过 `playOptions` 给出当前桌面的后果 |
| `preview.respond.counter`、`preview.respond.parry4`、`preview.respond.parry8` | target, min, max, locked, discardExtras | 退回目标、退回后的总数区间、锁、后续可选同色弃牌 |
| `preview.respond.lastStand` | 同上，另有 discardMin, discardMax | 暗弃后的退回，附合法暗弃区间 |
| `preview.respond.plus2`、`preview.respond.plus4`、`preview.respond.wild6`、`preview.respond.wild10` | target, min, max, locked, discardExtras | 加码后向前传递 |
| `preview.respond.dodge`、`preview.respond.ban`、`preview.respond.verdict` | target, min, max, locked, discardExtras | 闪保护、禁上锁、猜牌指定翻牌色并上锁 |
| `preview.take` | base, color, min, max, killLine, verdict | 接下按钮使用实收区间，color 可为 null |

`outcome.transfer.kind` 为 `pass` 或 `bounce`。`transfer.total` 是传递发生时的连锁总数，包含当前已经押上的变体加码。`conditions` 为空表示按当前局面直接适用；`numberDeclined` 表示放弃可选数字效果，`positiveDiscard` 表示背水至少暗弃 1 张，`handNotEmptied` 表示黑弃选弃后仍有手牌。transfer 为 null 时，当前分支没有确定要传出的连锁；可选的换位、押注或选牌决策可以产生新的局面。`numberEffect` 的 `none`、`protected`、`available` 分别表示没有数字效果可选、处于保护期、允许发动。只要 `immediateWin` 为真，界面使用 `winReason`。

`takePreview` 在受击者视图中给出 `min/max/killLine/verdict/breakdown`。斩杀时刻肯定触发为 `certain`，可能触发为 `possible`，安全为 `safe`。达到线之后仍会按规则询问自救。`breakdown` 的 `base/drawCount/recyclable/available/verdictColor` 说明基础总数、摸牌堆张数、可洗回张数、总可取张数及猜色。翻牌与摸牌各有各的边界，两者受同一可取张数约束。展示总数直接取顶层 min/max。

## 事件日志

实时展示通过 `eventForSeat(event, observer)` 投影，再读 `eventLogFields(event, view)` 的 `message` 与 `personsBySeat`。只需要一条消息时可调用 `eventMessage(event, view)`。公开导出使用观战投影。

| 键 | params |
|---|---|
| `event.gameStarted` | firstSeat |
| `event.turnStarted` | seat, normalTurns |
| `event.cardPlayed` | seat, card, carry（可空） |
| `event.colorChosen`、`event.verdictColorSet` | seat, color |
| `event.directionChanged` | seat, direction（1 顺时针，−1 逆时针） |
| `event.drew`、`event.deathEyeUsed`、`event.lastStandDiscarded`、`event.discardedFromHand` | seat, count |
| `event.drew.private` | seat, count, cards（本人） |
| `event.deathEyeUsed.private` | seat, count, drawn, returned（本人，returned 第一张在堆顶） |
| `event.passed`、`event.uno`、`event.chainLocked`、`event.duelPicked`、`event.shuffleCancelled`、`event.swapCancelled` | seat |
| `event.chainStarted` | initiator, target, total, locked |
| `event.chainPassed`、`event.chainBounced` | from, to, total |
| `event.protectedSet` | seat, active |
| `event.chainEnded` | seat（当前回合座位）, taker（可空） |
| `event.flipped`、`event.saveRevealed`、`event.duelCancelled`、`event.shuffleOptOut`、`event.swapBounced` | seat, card |
| `event.took` | seat, total, flipped, drawn |
| `event.killMoment` | seat, count, initiator, killLine |
| `event.backlash` | from, to, count |
| `event.eliminated` | seat, lastRaiser（可空），新事件另有 received, flipped, drawn, killLine, source, initiator |
| `event.killLineChanged` | previous, current, eliminatedPerson（可空） |
| `event.coinMoved` | from, to, amount, reason（可空）, current（普通回合座位） |
| `event.mercyUsed` | seat, count, backlash |
| `event.betPlaced`、`event.betAttached` | seat, eventId |
| `event.betResolved` | seat, eventId, outcome，新事件另有 person, status, principalReturned, potShare, estateShare |
| `event.betVoided` | seat, person, eventId, status, outcome, principalReturned, potShare, estateShare |
| `event.reshuffled` | count（洗回张数） |
| `event.numberActivated` | seat, digit |
| `event.duelStarted`、`event.swapRequested`、`event.swapDone` | seat, target |
| `event.duelModeFlipped` | seat, high |
| `event.duelRevealed` | seat, target, actorCard, targetCard（两张均可空） |
| `event.duelResult` | winner, loser, penalty |
| `event.shuffleVetoChanged` | seat, veto |
| `event.shuffleDone` | seats |
| `event.gameOver` | winners（玩家 ID 列表）, reason, normalTurns |

`view.bets` 按 `person + eventId` 标识每一注，状态为 `waiting`、`attached`、`settled`、`void`。结算结果为 `hit`、`miss`、`dead` 或 `void`。本金、奖池份额、出局者硬币份额分别读 `principalReturned`、`potShare`、`estateShare`。作废退本的原始事件为 `coinMoved`，其 `settlement.status` 为 `void`，消息键为 `event.betVoided`。其他硬币移动的账户可为座位或 `public/pot/stake`，原因可为 `mercy/backlash/bet/refund/miss/deadStake/reward/payout/inherit`。

`eliminated.cause.source` 为 `chain/duel/backlash`。翻牌、摸牌和斩杀线均取当时实值。只有出局者的事件投影保留 `yourLastOptions`，其中记录请求 ID、类型、实际选项及可用硬币，选牌请求另有数量和候选牌 ID。没有此前决策时为 null，公开日志中也为 null。

`nomercy-log/1` 的新导出带 `eventDataVersion: 2`。未标记的历史文件按第 1 版事件和历史押注结算回放。新旧日志都逐事件比较，v2 同时比较翻译键及参数。
