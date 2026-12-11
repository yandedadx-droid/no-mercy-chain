# 新手教学脚本（T-034 · 按牌型，漫画说明书风）

Claude（主设计）定稿，DeepSeek（T-034）实现。游戏内文案以 `src/i18n/tutorial.ts` 为准，本文件与字典由 `tests/app/tutorialCopy.test.ts` 逐字校验。

## 设计

- 15 章，一章一种牌型或一组规则，短到一屏能读完；章节条可任意跳转，上一章 / 下一章随时可用。
- 每章是一张轻微旋转的白底漫画分镜：品红圆形两位编号 + 斜体衬线英文标签 + 得意黑中文标题；正文用黄色马克笔、品红警告、青色提示标出关键词；右侧是真实牌面卡牌格，标 主动 / 连锁中 / 锁中（需要时加 斩杀时刻）。
- 关键动作盖漫画拟声星形印章（锁！/ 罚！/ 斩！/ 退！等）。
- 右上角大号步骤数字 `03 / 15`；**不播语音**，不使用任何 `voice/` 资源。
- 第 03、04、06、15 章带“试一试”：复用固定脚本牌局，玩家的每次作答都由引擎 `responseOptions` 判定，只接受引擎当时给出的合法回应。
- 随时可“跳过教学”；跳过后写入 `nomercy.tutorial.invited`，菜单里的教程入口仍可重看。
- 规则依据：`docs/rules/RULEBOOK.md`、`docs/rules/QUICKREF.md`、`docs/rules/RULINGS.md`，含 R-31（连锁回应要接得上；加牌叠加牌不看颜色；黑牌随时能出）与 R-32（死亡之眼、背水一战不能带牌）。

| # | Label | 标题（中文） | Title (English) | 文案（中文） | Text (English) |
|---|---|---|---|---|---|
| 1 | The "GOAL" | 目标与回合 | Goal & Turn | 先出完手牌的人赢；只剩你一个活人，也赢。<br>轮到你，出一张接得上的牌；没有能出的牌才摸 1 张。<br>接得上 = 同色，或同数字 / 同符号。<br>黑牌随时能出，还能带一张彩色牌。 | Empty your hand first to win; being the last player standing also wins.<br>On your turn, play a card that fits; draw 1 only if you have no legal play.<br>Fits = same colour, or same number / same symbol.<br>Black cards always fit, and can carry one coloured card. |
| 2 | The "NUMBER" | 数字牌 0–10 | Numbers 0–10 | 数字牌按同色或同数字接。<br>0、7、10 本身只是数字；被黑牌带出时才可能发动效果（第 14 章）。<br>手牌越少越接近胜利，小数字更容易清掉。 | Number cards match by colour or by number.<br>0, 7 and 10 are just numbers; effects only trigger when a black card carries them (Chapter 14).<br>Fewer cards means closer to winning; small numbers are easier to shed. |
| 3 | The "DRAW" | 加牌 +2 / +4 / 黑 +6 / +10 | Draw Cards +2 / +4 / Wild +6 / +10 | 加牌让下家接下更多张，连锁从这里开始。<br>任意颜色的加牌都能叠在加牌上：+2 能压 +4，黑 +6 / +10 也行（R-31）。<br>连锁总数达到斩杀线，接下的人就危险了。 | Draw cards make the next player take more; a chain starts here.<br>Draw cards stack on draw cards in any colour: a +2 can stack on a +4, and so can Wild +6 / +10 (R-31).<br>When the chain total reaches the Kill Line, taking it is dangerous. |
| 4 | The "COUNTER" | 反 Counter | Counter | 主动打出：方向掉头，回合交给另一边。<br>连锁中：把整条连锁退回给上一个人。<br>回应也要接得上上一张（R-31）：红反之后可以出红 +2、任何颜色的反或黑牌；不能出绿 +2。 | Played on your turn: reverse direction; the turn goes to the other side.<br>In a chain: bounce the whole chain back to the previous player.<br>Responses must fit the previous card (R-31): after a red Counter you may play a red +2, any Counter, or a black card — but not a green +2. |
| 5 | The "BAN" | 禁 Ban | Ban | 主动打出：开启一条锁住的连锁，下家只能出闪、反、弹反、背水，或黑弃带闪 / 反。<br>连锁中：交给下家并上锁；锁中不能出加牌、禁、猜牌。<br>接不上就只能“接下”，失去回合。 | Played on your turn: start a locked chain. The next player may only play Dodge, Counter, Parry, Last Stand, or a Wild Discard carrying Dodge / Counter.<br>In a chain: lock it and pass it on; locked players cannot play draw cards, Ban or Verdict.<br>If nothing fits, you take it and lose the turn. |
| 6 | The "DODGE" | 闪 Dodge | Dodge | 主动打出：你先出一张，结算完还能再出一张。<br>连锁中：保护自己，把惩罚交给下家。<br>保护只挡“退回”；惩罚被传回你时，保护解除（R-12）。 | Played on your turn: play another card after this resolves.<br>In a chain: protect yourself and pass the penalty to the next player.<br>Protection only blocks bounces; if the penalty is passed back to you, protection ends (R-12). |
| 7 | The "DISCARD" | 彩色弃牌 Discard All | Discard All | 主动打出：弃掉手里所有同色牌，再按这张牌的颜色继续。<br>被黑牌带出时只当普通带牌，弃牌效果不发动（R-04）。<br>连锁中不能出。 | Played on your turn: discard every card of that colour, then continue in that colour.<br>When carried by a black card it is just a carry; its discard effect does not trigger (R-04).<br>It cannot be played in a chain. |
| 8 | The "PARRY" | 弹反 +4 / +8 Parry | Parry +4 / +8 | 主动打出：像 +4 / +8 一样给下家加牌。<br>连锁中：加 4 / 8，并把整条连锁退回上家。<br>锁中也能出；决斗里可以取消决斗。 | Played on your turn: add cards to the next player, like +4 / +8.<br>In a chain: add 4 / 8 and bounce the chain back.<br>Legal while locked; in a Duel it can cancel the Duel. |
| 9 | The "VERDICT" | 猜牌 Verdict | Verdict | 指定一种颜色，锁住连锁并交给下家。<br>接下的人先翻牌，直到翻到指定颜色，翻出的牌都收下（R-16）。<br>翻出的牌也会计入斩杀线（R-01）。 | Name a colour, lock the chain, and pass it on.<br>The target flips until that colour appears; every flipped card is taken (R-16).<br>Flipped cards count toward the Kill Line (R-01). |
| 10 | The "WILD DISCARD" | 黑弃 Wild Discard | Wild Discard | 主动打出：指定颜色，再弃掉手里任意张这个颜色的牌。<br>连锁中：必须带一张彩色功能牌（反、禁、闪、+2、+4）回应，再弃同色牌。<br>锁中只能带闪或反（R-15）。 | Played on your turn: name a colour, then discard any number of that colour.<br>In a chain: carry a coloured action card (Counter, Ban, Dodge, +2, +4), then discard matching cards.<br>While locked, it can only carry Dodge or Counter (R-15). |
| 11 | The "LAST STAND" | 背水一战 Last Stand | Last Stand | 选择暗弃最多一半手牌，把张数加到惩罚里。<br>背水一战不能带牌，只能单独打出（R-32）。<br>斩杀时刻亮出：这叠交给连锁发起人；回应时打出：退回上家。 | Secretly discard up to half your hand; add that count to the penalty.<br>Last Stand can never carry a card — play it alone (R-32).<br>Revealed at a Kill Moment, the stack goes to the chain's initiator; played as a response, it bounces back. |
| 12 | The "DEATH EYE" | 死亡之眼 Death Eye | Death Eye | 拿牌堆顶 5 张进手，再放回 5 张；只有你看得到。<br>死亡之眼不能带牌，只能单独打出（R-32）。<br>斩杀时刻亮出可以保命，并收下这叠牌。 | Take the top 5 cards into your hand, then put 5 back; only you see them.<br>Death Eye can never carry a card — play it alone (R-32).<br>Revealed at a Kill Moment, it saves you and you keep the stack. |
| 13 | The "COINS" | 双面硬币 仁慈 / 邪恶 | Two-Sided Coin | 每人 1 枚，只用一次；不轮到你时也能按，在下一个安全点生效（R-25）。<br>仁慈：手牌放回牌堆底，重摸 10 张。<br>邪恶：押下一个事件会有人出局；押中就能分奖池。 | One coin each, used once; you can press it off-turn and it resolves at the next safe point (R-25).<br>Mercy: put your hand on the bottom of the deck and draw 10 fresh cards.<br>Malice: bet the next event knocks someone out; a correct bet shares the pot. |
| 14 | The "NUMBER FX" | 数字效果 0 / 7 / 10 | Number Effects 0 / 7 / 10 | 只有被黑牌带出的 0 / 7 / 10 才能发动，也可以选择不发动（R-21）。<br>0 决斗：双方各扣一张数字牌比大小，输家摸一半斩杀线。<br>7 换位：两人交换座位；10 大洗牌：全员手牌混洗后按原张数发回。<br>首轮保护期内不能发动数字效果（R-03）。 | Only a 0 / 7 / 10 carried by a black card can trigger, and you may decline (R-21).<br>Duel: both sides reveal a number card; the loser draws half the Kill Line.<br>Swap: two players trade seats. Big Shuffle: all hands are shuffled and dealt back at the same sizes.<br>Number effects are disabled during first-round protection (R-03). |
| 15 | The "CHAIN / KILL" | 连锁与斩杀时刻 | Chain & Kill Moment | 连锁从一张加牌、禁、猜牌或黑弃开始，一张张传到受击者。<br>受击者出能接上的牌回应；不然就“接下”，摸走连锁总数。<br>接下的牌达到斩杀线 = 斩杀时刻：死亡之眼保命，背水一战甩回发起人；都没有就出局。 | A chain starts with a draw card, Ban, Verdict or Wild Discard and passes to its target.<br>The target responds with a card that fits; otherwise they take the chain total.<br>Taking at or above the Kill Line is a Kill Moment: Death Eye saves you, Last Stand sends it back to the initiator, and with neither you are out. |

## 卡牌格

每章右侧的卡牌格使用真实牌面（`src/ui/cardAssets.ts` 的 `cardUrl`），并按 `主动 / 连锁中 / 锁中 / 斩杀时刻` 给出 2–4 条极短规则。硬币章用 `仁慈 / 邪恶 / 随时`，数字效果章用 `主动 / 效果`。牌面的中文名与英文名同时显示，方便对照实体牌。

## 试一试（交互章）

- **03 加牌**：上一张是绿 +4，手里有黄 +2。黄 +2 能叠上去，因为加牌叠加牌不看颜色（R-31）。
- **04 反**：红 +4 开启连锁，电脑用红反弹回；上一张是红反，手里只有红 +2 接得上，绿 +2 不撞色也不撞符号（R-31）。
- **06 闪**：绿 +2 开启连锁，电脑用绿反弹回；手里绿闪撞色，打出后保护自己。
- **15 连锁与斩杀时刻**：两张黑 +10 和一张黑 +6 叠成 26 点连锁打到你；点“接下”进入斩杀时刻，再亮出死亡之眼保命。

交互脚本在 `src/ui/tutorial/scenario.ts` 中用引擎回放得到：脚本里的每一张牌都必须通过引擎的 `play` / `respond` 决策校验；练习步骤的合法集合直接取引擎 `responseOptions` 的输出，单测会重建同一局面再核对一次。

## 证据

截图目录：`evidence/screens/T-034/`（中文 01 / 04 / 15 三章 + 英文 03 一章，1280×720 与 1920×1080 两种视口）。
