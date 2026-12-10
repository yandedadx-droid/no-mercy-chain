# 资源清单（ASSETS）

状态：**完成** = 已接入并在游戏里验证；**临时** = 可用但计划替换；**缺失** = 未提供。

## 1. 卡牌牌面

全部牌面（79 张，含牌背与两枚硬币）由 `tools/cards/render_cards.mjs` 原创渲染：HTML/CSS 版式经 Chromium 截图出 JPG；图标取自游戏界面的 `src/ui/icons/Icon.tsx`，数字用项目自带的 Noto Sans SC（SIL OFL）。重新生成：`node tools/cards/render_cards.mjs`。

## 2. 纹理与字体

| 资源 | 来源 | 状态 |
|---|---|---|
| 纸张、做旧、油墨磨损纹理（复古皮肤） | 本项目程序生成，缩小到 1400 px 后放在 `public/textures/vintage/{paper.jpg,age.jpg,wear.png}` | 已生成，待接入（T-010） |
| 外滩线稿 / 平涂天际线（复古皮肤） | 本项目程序生成（海报 `art.py`），`public/textures/vintage/{bund-lineart.svg,bund-flat.svg}` | 已生成，待接入（T-010） |
| 六边形隧道主视觉、爆炸星（漫画皮肤） | 本项目程序生成（海报 `verse.py`），`public/textures/comic/{hero-tunnel.svg,burst.svg}` | 已生成，待接入（T-006/T-009） |
| Latin 字体 Playfair Display、Grand Hotel、Limelight、Jost | Google Fonts，SIL OFL 1.1，本地打包 | 待接入 |
| 中文字体 | 系统字体回退（宋体/苹方）；联网时可加载 Noto Serif SC / 站酷庆科黄油体（OFL） | 待接入 |

## 3. 音频

| 资源 | 来源 | 状态 |
|---|---|---|
| 音乐电台 5 个 × 3 首原创曲目（每台约 15.2 分钟循环，AAC 112 kbps，共约 62 MB） | Claude 程序合成（`tools/audio/stations.py`）；第二台重编德沃夏克《第九交响曲"自新大陆"》第二乐章 Largo 主题（1893，公有领域） | 已生成（T-013），待接入（T-014） |
| 音效包 `alloy` / `glass` 各 37 个英文事件键 | Claude 程序合成（`tools/audio/sfx.py`），无采样 | 已生成（T-013），待接入（T-014） |
| 英文语音 29 句 × 2 种处理 | Kokoro-82M 文字转语音（Apache-2.0，hexgrad/Kokoro-82M，经 kokoro-onnx，MIT）：alloy 用 am_fenrir（男，男高音音域），glass 用 bf_alice（英式女声，女高音音域）；末音节拖长并加轻颤音（`tools/audio/build_sfx.py`）。可公开分发（保留许可声明） | 已生成（T-018） |
| 参考音乐（作者提供，约 2 小时 20 分） | 作者说明：公开开源、由作者此前制作，允许正常使用（含采样） | 节奏、律动与编曲结构分析，可采样（T-019） |
| 自适应音乐：15 首鼓点层与 45 个大调 / 小调 / 强力乐句；彩蛋音效 12 个 | Claude 程序合成（`tools/audio/adaptive.py`、`sfx.py`） | 已生成（T-018） |
| 电台 6「Filter Disco」3 首（法式滤波 house） | Claude 编曲合成；**采样自用户提供的参考音乐**（12 段 2 小节切片，`tools/audio/samples/ref/`，用户说明开源、可正常使用含采样）；律动模板见 `docs/audio/REFERENCE-GROOVE.md` | 已生成（T-019） |

试听：双击 `public/audio/preview.html`。重新生成：`tools/audio/` 下依次运行 `render_music.py`、`build_sfx.py`、`manifest.py`（需要 numpy、scipy、soundfile、Pillow 与 ffmpeg）。
