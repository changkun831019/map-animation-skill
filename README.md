# 地图动画 skill

用**真卫星图**做地图动画。你的 AI 智能体会帮你：
- 写稿；
- 按你的配音对时间；
- 让镜头飞起来、线路长出来，地名和数字跟着台词出现；
- 直接出 MP4。

![示例：北京人喝的水，从哪里来](examples/beijing-water/preview.jpg)

## 能做什么

- 讲一条河、一条渠、一条铁路怎么走：比如示例片《北京人喝的水，从哪里来》，跟着一滴水从丹江口走到北京。
- 旅行路线：按公路走，或者画飞机航线。
- 历史行军路线：不画古代疆域。

## 装

把这个仓库的地址发给你的 AI 智能体，说：

> 帮我装上这个 skill：https://github.com/changkun831019/map-animation-skill

它会把仓库下载到自己的 skill 目录，然后跑 `node scripts/setup.mjs`：检查 Node、Chrome、ffmpeg，缺什么装什么，再测一下网络和显卡。

自己装也行：

```bash
git clone https://github.com/changkun831019/map-animation-skill ~/.claude/skills/map-animation
cd ~/.claude/skills/map-animation && node scripts/setup.mjs
```

能装 skill 的 AI 智能体都能用。上面的路径是 Claude Code 的，别的智能体换成它自己的 skill 目录。

## 三句话做一条

1. **写稿**：`用地图动画skill，写一条四十秒的稿子，讲北京人喝的水从哪里来。`（后半句换成你的题目）
2. **配音**：照稿子念，用手机录就行，也可以用 AI 配音。**每句之间停半秒**。录好放进它建的文件夹。
3. **出片**：`用这段配音出片，四比三横屏。`

不满意就接着说，比如"过黄河那段慢一点""地名的字再大一点"。

## 要什么

- Node 18 以上、Chrome 或 Edge、ffmpeg；
- 能上网：卫星图第一次要联网取，之后存在本地缓存里；
- Mac、Windows、Linux 都能跑；有显卡更快（Apple 芯片很快）。

在中国大陆不翻墙实测：卫星图、地形、OpenStreetMap 都能取到。

## 你要注意

- **不画国界、省界，也不给国家、省份填色。** 中国地图画错就是"问题地图"，网上发地图本来就要送审，没送审最多罚 10 万元。
  - 要放全国地图，用自然资源部标准地图服务（bzdt.ch.mnr.gov.cn）的图，原样放，标审图号。
  - 这个 skill 不画全国地图。
- **只用真卫星图，不用 AI 画的"卫星图"。** AI 画的河道、海岸线、城市位置常常是编的。
- **卫星图的授权**：
  - 默认用 Esri 的卫星图。它的条款明确允许非商业使用；商用请自己确认条款。
  - 拿不准就在 film.json 里写 `"imagery": "eox2016"`，换成可以商用的 EOX 2016 版（CC BY 4.0）。
  - 详见 [references/sources.md](references/sources.md)。
- 画面右下角会自动署名数据来源，别删。

以上是做片时要注意的地方，不是法律意见。

## 文件

| 文件 | 干什么 |
|---|---|
| `SKILL.md` | 给 AI 看的说明书：写稿、出片、改片的步骤和规矩 |
| `engine/` | 引擎：一个地图网页，给它时间 t，就把那一帧摆好 |
| `scripts/render.mjs` | 出片：静帧、预览、1080、4K |
| `scripts/align.mjs` | 配音切句：找出每句在配音里的时间 |
| `scripts/geocode.mjs` | 地名查经纬度 |
| `scripts/osm.mjs` | 从 OpenStreetMap 取河流、湖泊、水渠、铁路 |
| `scripts/route.mjs` | 旅行路线：公路、航线 |
| `scripts/check.mjs` | 自查成片：糊帧、跳帧 |
| `scripts/setup.mjs` | 安装和检查 |
| `references/` | 画面脚本写法、写稿规矩、地图规矩、数据来源、踩过的坑 |
| `examples/beijing-water/` | 示例片的全部文件（配音没放，是作者本人的声音） |

## 数据来源

- 卫星影像：Esri World Imagery（© Esri, Maxar, Earthstar Geographics），或 Sentinel-2 cloudless 2016（© EOX，CC BY 4.0）
- 地形：AWS Terrain Tiles
- 河流、湖泊、水渠、地名：© OpenStreetMap contributors（ODbL）
- 地图引擎：MapLibre GL JS（BSD-3-Clause）

## 许可

代码用 MIT 许可。底图和数据按各自的授权使用。

## 作者

不正常老师。这期对应的视频是《三分钟教你用AI做卫星地图动画》，在抖音、B站、视频号、小红书、YouTube 搜「不正常老师」能看到这期视频。我送的其他 skill 和提示词都在[资料总目录](https://github.com/changkun831019)。新的 skill 会先发在公众号「不正常学园」。
