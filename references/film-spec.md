# film.json 怎么写

`film.json` 是一条片子的画面脚本：镜头怎么走、线路什么时候长、地名和数字什么时候出。引擎按时间 t 把每一帧摆好，所以同一个 film.json 每次渲出来都一样。

完整例子：`examples/beijing-water/film.json`。

## 时间怎么写

凡是写时间的地方都可以写：
- 秒：`12.5`
- 第几句：`"s3"`（第 3 句开始）、`"s3.end"`（结束）、`"s3.mid"`（中间）、`"s3+0.4"`、`"s3.end-0.2"`
- 片尾：`"end"`、`"end-0.5"`、`"end+1"`

显示时间段的结束写到 `"end"` 或更晚，这个元素就一直留到最后一帧，不会在片尾淡出。

句子编号从 1 开始，按 `timings.json` 来。尽量写"第几句"，换了配音也不用重算。

## 顶层字段

| 字段 | 例子 | 说明 |
|---|---|---|
| `name` | `"北京人喝的水"` | 成片文件名 |
| `aspect` | `"16:9"` | `16:9`、`4:3`、`9:16`、`1:1`。排版尺寸：1920×1080、1440×1080、1080×1920、1080×1080 |
| `fps` | `30` | |
| `audio` | `"voice.mp3"` | 配音，出片时合进去 |
| `timings` | `"timings.json"` | align.mjs 的输出 |
| `tail` | `1.5` | 配音结束后再留几秒 |
| `duration` | `46` | 一般不写，按配音算 |
| `imagery` | `"esri"` | `esri`（默认，好看）或 `eox2016`（授权最宽，CC BY 4.0）。见 sources.md |
| `maxzoom` | `11` | 卫星图最高取到第几级。Esri 默认 11，防拼缝；拍街区特写时提到 16–17 |
| `terrain` | `2.0` | 地形起伏放大几倍，0 关 |
| `hillshade` | `0.4` | 山体阴影强度，0 关 |
| `grade` | `{"saturation":0.15,"contrast":0.12}` | 调色，一般不动 |
| `globe` | `true` | 从太空看地球开场时开；zoom 4 以下是球 |
| `subtitles` | `false` | `true` 把字幕烧进画面；不管开不开，都会出 `.srt` |
| `fonts` | `{"heavy":"字体名","medium":"字体名"}` | 用本机装的字体。默认苹方、微软雅黑这类系统黑体 |
| `credits` | `["渠线 © OpenStreetMap"]` | 加在右下角署名后面。用了 OSM 数据就要写 |
| `followSmooth` | `0.45` | 镜头跟随有多"懒"（秒）。线路弯多就调大 |

## camera：镜头关键帧

```json
"camera": [
  { "t": 0,      "center": [111.58, 32.72], "zoom": 9.2, "pitch": 56, "bearing": 30 },
  { "t": "s3",   "follow": "canal", "zoom": 9.0 },
  { "t": "s6",   "follow": "canal", "zoom": 6.9, "pitch": 48, "bearing": 22 },
  { "t": "s12",  "follow": "canal", "zoom": 8.7, "pitch": 54 },
  { "t": "end",  "center": [116.30, 39.93], "zoom": 9.15, "pitch": 56, "bearing": 18 }
]
```

- `center` 固定看一个点，`follow` 跟着某条线路的线头走，两样写一样。
- `zoom`：4 是整个国家，7 是几个省，9 是一个市，12 是城区，15 是街区。
- `pitch`：0 是正俯视，60 是斜着看，地形最好看。
- `bearing`：镜头朝向（度）。设成前进方向，路线就往屏幕上方长。
- 没写的 zoom、pitch、bearing 沿用上一个关键帧。
- 关键帧上可以写 `"maxzoom": 16`：从这个关键帧起，卫星图最高取到 16 级（拍街区特写用），直到下一个写了 maxzoom 的关键帧。远景还是用顶层的 `maxzoom`（默认 11），防拼缝。
- 关键帧之间镜头连着走，不在中间关键帧停下。想在某个关键帧停稳，加 `"hold": true`。

## routes：会长出来的线路（线头有水滴）

```json
"routes": [{
  "id": "canal", "file": "data/canal.geojson",
  "draw": [["s3", 0], ["s8.end", "113.25,34.88"], ["s12.end", 1]],
  "dashed": [["113.24,34.85", "113.22,34.93"]],
  "color": "#a8f0ff", "glow": "#56d4ff", "drop": true
}]
```

- `draw` 是锚点：`[时间, 走到哪]`。"走到哪"可以写 0–1 的比例，也可以写一个点（自动找线上最近的位置）。
  - 至少写开始和结束两个锚点。
  - 中间可以多加几个，让水滴在台词说到某地时正好走到那儿。
- 锚点之间，水滴在屏幕上的速度大致不变：镜头拉远时走得快，推近时走得慢。
- `dashed`：哪几段画虚线（隧洞、地下管道、航线未定段）。可以写公里数 `[455, 470]`，也可以写两个点。水滴走到虚线段会变暗。
- `drop: false` 不要水滴。

## lines：亮一下的线（河流、铁路，不会长）

```json
"lines": [{ "id": "yr", "file": "data/yellow_river.geojson", "color": "#ffe6b0", "glow": "#e8b04a", "width": 3.6, "show": ["s8", "s10.end"] }]
```

和主线路区分颜色：主线路用青蓝，河流用暖沙色或白色。

## areas：亮起来的面（湖、水库、公园、山区）

```json
"areas": [{ "id": "djk", "file": "data/danjiangkou.geojson", "show": [0.2, "s2.end"], "fill": "#46c8ff", "fillOpacity": 0.3 }]
```

**不能是行政区。** osm.mjs 会拒绝取行政区边界。

## labels：地名

```json
"labels": [{ "text": "丹江口水库", "at": [111.579, 32.736], "show": ["s1+0.3", "s2.end"], "side": "left", "style": "place" }]
```

- `side`：字在点的哪边，`right`（默认）、`left`、`top`、`bottom`。
- `style`：`place`（44 号，默认）、`small`（34 号）、`big`（64 号粗）。
- `dot: false`：只要字，不要点。

## rings：一圈波纹

```json
"rings": [{ "at": [111.709, 32.6745], "t": "s3", "r": 120 }]
```

## numbers：会数上来的数字

```json
"numbers": [{ "value": 1276, "unit": "公里", "at": [116.39, 39.91], "offset": [-40, -50], "align": "right", "show": ["s2", "s2.end"], "count": 0.6 }]
```

- 写 `at` 就钉在地图上，跟着镜头走；不写 `at` 就写 `pos`：`top`、`center`、`bottom`、`top-left`、`top-right`、`bottom-left`、`bottom-right`，或 `[x,y]`。
- `count` 是数上来用几秒，0 表示直接出。
- `decimals`：小数位。
- `prefix`：数字前面的字，比如 `"prefix": "近"` 出"近 80%"。

## texts：大字

```json
"texts": [{ "html": "<b>3</b> 杯里 <b>2</b> 杯", "pos": "top", "show": ["s1", "s1.end"], "size": 68 }]
```

`<b>` 里的字是金色加大，适合数字。也可以写 `at` 钉在地图上。

## counters：跟着线路走的计数

```json
"counters": [{ "route": "canal", "from": 1, "to": 15, "prefix": "第 ", "unit": " 天", "show": ["s12", "s12.end"], "pos": "head" }]
```

数值跟线路进度走：线头在起点时是 from，到终点时是 to。`pos: "head"` 跟着水滴，也可以写屏幕位置。

## svgs：自己画的小示意图

```json
"svgs": [{ "svg": "<svg width='520' height='300' …>…</svg>", "pos": "center", "show": ["s9", "s9.end"] }]
```

剖面图、示意图这类地图上没有的东西用它画。线条简单、颜色和整片一致，别画地图和边界。

## 排版尺寸

字号按"高 1080"的排版写（竖屏按"宽 1080"）。出 4K 时整体放大两倍，不用改字号。
