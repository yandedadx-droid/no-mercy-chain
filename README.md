# No Mercy 连锁版

一款单人对战电脑的连锁出牌游戏：3–6 人，106 张牌，连锁加码、斩杀线、死亡之眼与背水一战。浏览器里直接玩，TypeScript + React + Vite。

A single-player chain-stacking card game against robot opponents, in the browser. 3–6 players, 106 cards, chains, a kill line and legendary cards.

![牌桌](docs/screenshots/table.png)

## 特色

- **连锁与斩杀**：加牌可以叠加牌（不看颜色），其他回应要接得上上一张；一次接下达到斩杀线就进入斩杀时刻。
- **四档电脑**：入门、标准、专家、大师（采样搜索 + 价值网络），新规则下四档强度严格有序。
- **两区操作**：左边手牌单击即出，右边列出每种出法和大概胜率（★ 为最高）。
- **画面**：正多边形牌桌（亚克力 / 实木），中央状态表盘，换色光波，特殊牌专属特效，斩杀时刻漫画集中线；漫画与上海复古两套皮肤。
- **音乐**：7 个原创电台（含欢乐派对电台 Wild Card Party），程序合成；“音乐跟随战况”可调，连锁越长越快、鼓点越重。

## 下载（Windows x64）

到 [Releases](https://github.com/yandedadx-droid/no-mercy-chain/releases) 下载：

- `NoMercyChain-Setup-1.0.0-x64.exe`：安装版
- `NoMercyChain-1.0.0-win-x64.zip`：免安装版，解压后运行 `No Mercy Chain.exe`

安装包未做代码签名，Windows 可能提示“已保护你的电脑”：点“更多信息 → 仍要运行”。

自己打包：根目录 `npm ci && npm run build`，再到 `desktop/` 运行 `npm ci && npm run dist:win`。

## 运行

需要 Node.js 20.19+ 或 22.12+。

```bash
npm ci
npm run dev
```

打开 http://127.0.0.1:5173/ 。生产构建：`npm run build`，预览：`npm run preview`。

| 命令 | 用途 |
|---|---|
| `npm run typecheck` | 严格类型检查（含引擎隔离） |
| `npm run lint` | ESLint |
| `npm test` | Vitest 单元测试 |
| `npm run e2e -- --workers=1` | Playwright 浏览器测试 |
| `npm run sim -- --games 200 --players 4 --seed 1` | 批量模拟对局 |

## 资源与许可

- **牌面**：瑞士海报式——巨型得意黑数字或图标、玻璃角标、类别徽章（攻 ▲ / 守 ⬟ / 控 ◆ / 传说 ★），手牌高光随指针光源滑动；图标与游戏界面同一套；由 `tools/cards/render_cards.mjs` 原创渲染（`node tools/cards/render_cards.mjs`，需要 Playwright 的 Chromium），不含任何第三方图片。
- **音乐与音效**：程序合成（`tools/audio/`）；New World Overdrive 电台重编德沃夏克《自新大陆》Largo 主题（公有领域）；Filter Disco 电台采样自作者提供的开源参考音乐。
- **英文语音**：Kokoro-82M（Apache-2.0）经 kokoro-onnx（MIT）生成。
- **字体**：得意黑 Smiley Sans、Noto Sans SC，SIL OFL 1.1（`public/fonts/LICENSES/`）。
- 规则以官方说明书为准（版权原因不随仓库发布），本项目的补充裁定见 `docs/rules/RULINGS.md`。

本项目是爱好者作品，与 Mattel 及 UNO 品牌无关联。
