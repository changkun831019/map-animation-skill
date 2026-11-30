# 底图和数据的来源、授权

| 用途 | 来源 | 授权 | 署名（引擎自动加） |
|---|---|---|---|
| 卫星图（默认） | Esri World Imagery | Esri 的使用条款：明确允许非商业使用；商业用途请自己确认条款，或向 Esri 申请 | 卫星影像 © Esri, Maxar, Earthstar Geographics |
| 卫星图（备选） | EOX Sentinel-2 cloudless **2016 版** | CC BY 4.0，可商用，署名即可 | 卫星影像 Sentinel-2 cloudless 2016 © EOX（含 Copernicus Sentinel 数据） |
| 地形 | AWS Terrain Tiles（terrarium） | 开放数据，来源含 SRTM 等公开数据 | 地形 AWS Terrain Tiles |
| 河流、湖泊、水渠、铁路 | OpenStreetMap（Overpass 查询） | ODbL，署名 | © OpenStreetMap contributors（写进 film.json 的 credits） |
| 地名查坐标 | Nominatim（OpenStreetMap） | 每秒最多查一次 | — |
| 公路路线 | OSRM 公共服务器 | 演示用，别频繁调用 | © OpenStreetMap contributors, OSRM |

## 怎么选卫星图

- **Esri**：颜色好看、没有云，大部分地方无缝，默认用它。
  - 推太近（取到 12 级以上）会换成另一批高清照片，斜着看时可能出拼缝，所以默认最高取到 11 级。
- **EOX 2016**：授权最干净，可以商用。
  - 有的地方有拼缝和白色云块，颜色偏灰。
  - 要商用、又拿不准 Esri 条款的，用它：film.json 里写 `"imagery": "eox2016"`。
- EOX 2018 年以后的版本是 CC BY-NC-SA（不能商用），引擎里没放。

## 国内能不能用

在中国大陆不翻墙实测（杭州电信，2026-11）：
- Esri、AWS 地形、EOX、Nominatim 都能直接取；
- OpenStreetMap 的查询服务器（Overpass）时好时坏，osm.mjs 会自动换服务器重试；
- npm 官方源慢，setup.mjs 会自动换成 npmmirror 镜像。
