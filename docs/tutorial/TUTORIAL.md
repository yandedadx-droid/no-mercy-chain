# 新手教学脚本（游戏内文案的唯一依据）

Claude（主设计）编写。实现见 T-020。**不播语音**：每一步只显示一个大号步骤数字（得意黑，滚动跳入，如 `3 / 10`），配普通音效；文案逐字使用。随时可"跳过教学"；完成或跳过后记住，不再自动出现，菜单可重看。
对局用固定脚本发牌（4 人：你 + 电脑 1–3，斩杀线 20），电脑按脚本出牌；"需要的操作"未完成时不能进入下一步（"下一步"按钮仅用于纯说明的步骤）。高亮（聚光）指向对应界面，其余区域压暗但可见。

| # | 标题 / Title | 文案（中文） | Text (English) | 聚光 | 局面（脚本） | 需要的操作 |
|---|---|---|---|---|---|---|
| 1 | 目标 / Goal | 先出完手牌就赢。一次接下的牌达到斩杀线，就可能出局。 | Empty your hand first to win. Take too many cards at once — reaching the Kill Line — and you may be out. | 手牌、斩杀线 | 开局，你 7 张，弃牌堆顶 红 5 | 下一步 |
| 2 | 看牌 / Inspect | 单击一张牌：放大看说明，还有推荐。 | Click a card: it lifts, and you see what it does — plus a suggestion. | 手牌 | 同上 | 单击任意一张手牌 |
| 3 | 出牌 / Play | 能出的牌更亮、更高。双击一张能出的牌打出它：同色或同数字。 | Playable cards glow and rise. Double-click one to play it: same color or same number. | 可出的牌（红 2、蓝 5） | 你的回合 | 双击 红 2 或 蓝 5 |
| 4 | 黑牌带牌 / Wild + Carry | 黑牌随时能出，还能带一张彩色牌，两张都生效。死亡之眼和背水一战只能单独打出。 | Wilds can be played any time — and can carry one colored card. Both take effect. Death Eye and Last Stand are played alone. | 黑 +6、绿 3 | 再次轮到你，手里有 黑 +6 | 双击 黑 +6，选 绿 3 作为带牌 |
| 5 | 连锁 / Chain | 电脑把 +4 交给你：你是受击者。出加牌加码，交给下家。 | A CPU passes +4 to you — you're the target. Play a Draw card to raise it and pass it on. | 连锁总数、你的 +2 | 电脑 3 打出 +4 | 双击 +2（总数变 6） |
| 6 | 上锁 / Lock | 禁把连锁锁住：锁中只能出闪、反、弹反、背水一战，或黑弃带闪 / 反。 | A Ban locks the chain: now only Dodge, Counter, Parry, Last Stand — or a Wild Discard carrying a Dodge or Counter — work. | 锁标记、你的 闪 | 连锁被禁锁住后传回你 | 双击 闪 |
| 7 | 斩杀时刻 / Kill Moment | 接下的牌达到斩杀线，就是斩杀时刻：死亡之眼保命，背水一战甩回发起人。 | Take a stack at or above the Kill Line and it's a Kill Moment: Death Eye saves you; Last Stand throws it back. | 接下按钮、死亡之眼 | 总数 22 打到你，你有死亡之眼 | 点"接下"，再亮出死亡之眼 |
| 8 | 硬币 / Coins | 仁慈：手牌换成新的 10 张。邪恶：押下一个事件会有人出局。别人的回合也能按。 | Mercy: swap your hand for 10 fresh cards. Malice: bet that the next event knocks someone out. Works on other turns too. | 硬币按钮、公共区 | 普通局面 | 下一步 |
| 9 | 数字效果 / Number Effects | 黑牌带 0、7、10：决斗、换位、大洗牌。前几回合受首轮保护。 | A Wild carrying 0, 7 or 10 starts a Duel, a Swap or a Big Shuffle. Not in the first round. | 规则速查按钮 | 普通局面 | 下一步 |
| 10 | 开打 / Ready | 规则随时按 ? 查看。开始真正的对局吧！ | Press ? any time for the rules. Ready for a real game? | 开始按钮 | — | 开始对局 / 再看一遍 |

按钮文案：下一步 / Next · 跳过教学 / Skip Tutorial · 开始对局 / Start Game · 再看一遍 / Replay Tutorial。
步骤数字动画：从上一步数字滚动到新数字（0.4 s），轻微放大回弹，播放 `ui.confirm`；完成一步时数字闪一下绿色光圈并播放 `card.play` 或对应事件音效。
