# Fonts

| File | Font | Licence | Source |
|---|---|---|---|
| `SmileySans-Oblique.subset.woff2` | 得意黑 Smiley Sans v2.0.1 (titles, numbers; subtitles with extra oblique) | SIL OFL 1.1 (`LICENSES/SmileySans-OFL.txt`) | github.com/atelier-anchor/smiley-sans |
| `NotoSansSC.subset.woff2` | Noto Sans SC variable (思源黑体, body text) | SIL OFL 1.1 (`LICENSES/NotoSansSC-OFL.txt`) | github.com/google/fonts (ofl/notosanssc) |

Both are subsets (game text + GB2312 level-1 Hanzi + ASCII). After adding new UI text, re-run:
`FONT_SRC=<folder with smiley/SmileySans-Oblique.ttf and NotoSansSC-wght.ttf> python tools/fonts/subset.py`.
Use the variables in `fonts.css`: `--font-title`, `--font-subtitle` (+ `font-style: oblique 8deg`), `--font-body`, `--font-number`.
