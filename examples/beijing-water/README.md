# 示例：北京人喝的水，从哪里来

这条片子的全部文件：
- 台词 `script.txt`
- 出处 `sources.md`
- 画面计划 `plan.md`
- 每句时间 `timings.json`
- 画面脚本 `film.json`
- 数据 `data/`

配音没放进来，那是作者本人的声音。所以直接出片是无声的，时长按 `timings.json` 算：

```bash
node ../../scripts/render.mjs film.json --stills s1,s2.end,s8.end,s10.mid,s12.mid,s14.end
node ../../scripts/render.mjs film.json --preview
```

想听有声的：照 `script.txt` 自己录一段（每句之间停半秒），存成 `voice.mp3` 放进来，然后：

```bash
node ../../scripts/align.mjs voice.mp3 script.txt
```

再在 `film.json` 里加一行 `"audio": "voice.mp3"`，出片。
