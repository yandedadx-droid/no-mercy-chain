# 音频契约（AUDIO）

音乐与音效由 Claude 负责制作（T-013，程序合成，原创）；界面只通过下面的**英文事件键**播放，T-009 预留钩子，T-014 接入真实资源。

## 1. 音效事件键（SFX）

| 键 | 触发 |
|---|---|
| `ui.click` `ui.confirm` `ui.cancel` `ui.hover` | 按钮、确认、取消、悬停 |
| `card.draw` `card.play` `card.carry` `card.shuffle` `card.discard` | 摸牌、出牌、黑牌带牌、洗牌、弃牌 |
| `chain.start` `chain.plus` `chain.pass` `chain.counter` `chain.parry` `chain.dodge` `chain.lock` `chain.verdict` `chain.flip` `chain.take` | 连锁开始、加牌、传递、反（退回）、弹反、闪、上锁、猜牌、翻牌、接下 |
| `kill.warning` `kill.moment` `kill.eye` `kill.laststand` `kill.backlash` `kill.eliminated` `killline.drop` | 逼近斩杀线、斩杀时刻、死亡之眼、背水一战、背水反扑、出局、斩杀线下降 |
| `coin.mercy` `coin.malice` `coin.payout` | 仁慈、押注、分币 |
| `number.duel` `number.reveal` `number.swap` `number.shuffle` | 决斗、翻牌比大小、换位、大洗牌 |
| `turn.yours` `uno.call` `game.victory` `game.defeat` | 轮到你、只剩一张、胜利、失败 |

## 2. 英文语音键（Voice）

`vo.chain` "Chain!" · `vo.plus2` "Plus two!" · `vo.plus4` "Plus four!" · `vo.plus6` "Plus six!" · `vo.plus10` "Plus ten!" · `vo.counter` "Counter!" · `vo.parry` "Parry!" · `vo.dodge` "Dodge!" · `vo.lock` "Locked!" · `vo.verdict` "Verdict!" · `vo.take` "Take it!" · `vo.killmoment` "Kill moment!" · `vo.deatheye` "Death Eye!" · `vo.laststand` "Last Stand!" · `vo.eliminated` "Eliminated!" · `vo.uno` "Uno!" · `vo.mercy` "Mercy!" · `vo.malice` "Malice!" · `vo.duel` "Duel!" · `vo.swap` "Swap!" · `vo.bigshuffle` "Big shuffle!" · `vo.victory` "Victory!" · `vo.defeat` "Defeat!" · `vo.yourturn` "Your turn!"

## 3. 两套音效风格（随皮肤切换，也可单独选）

| 包 | 风格 | 默认皮肤 |
|---|---|---|
| `alloy` | 打击乐：铝合金敲击、工业机械、无刷电机啸叫、气动泄压 | 漫画宇宙 |
| `glass` | 弦乐：玻璃、三角钢琴、拨弦与弓弦 | 上海复古 |

## 4. 音乐电台（每台约 15 分钟循环，原创曲目）

电台清单与文件见 `public/audio/manifest.json`（T-013 五个原创电台；T-019 起新增风格电台，第 6 台 Filter Disco 采样用户提供的参考音乐，律动分析见 `docs/audio/REFERENCE-GROOVE.md`）。播放器按电台播放列表顺序循环、曲间淡入淡出，斩杀时刻压低音乐（ducking）。

## 5. 资源位置与格式

`public/audio/sfx/<pack>/<key>.m4a`、`public/audio/voice/<pack>/<key>.m4a`、`public/audio/music/<station>/<track>.m4a`；AAC-LC，音乐 44.1 kHz 立体声，按需加载（不计入首屏预算）。

## 声画同步（2026-12-09）
- 每个音效与语音文件开头的静音已去掉（-50 / -45 dB 以下），起音即首个可闻样本。
- `manifest.json` 的每个音效条目带 `hitMs`：最响的击中时刻（5 ms RMS 峰值，毫秒）。动画的击中帧（落地、爆开、印章、灯效峰值）对齐到"起播时刻 + hitMs"；`hitMs` > 80 ms 的音效（蓄力型，如 `kill.moment`、`chain.verdict`）先起音，动画晚 `hitMs` 击中。实现见 T-015。

