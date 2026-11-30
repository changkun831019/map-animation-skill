"use strict";
// 地图动画引擎：给一个时间 t（秒），把这一帧摆好——镜头、线路、地名、数字、字幕。
// render.mjs 用无头浏览器打开 film.html，逐帧调用 window.seek(t)，等瓦片到齐再截图。
// 画面只由 t 决定：不读系统时间、不用 CSS 动画、地图样式的过渡全关。同一个 t 每次画出来都一样。

// ---------- 底图来源（都免费；画面角落自动署名） ----------
const IMAGERY = {
  esri: { tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], maxzoom: 18,
          attr: "卫星影像 © Esri, Maxar, Earthstar Geographics" },
  eox2016: { tiles: ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg"], maxzoom: 14,
             attr: "卫星影像 Sentinel-2 cloudless 2016 © EOX（含 Copernicus Sentinel 数据）" },
};
const DEM = { tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], maxzoom: 13, attr: "地形 AWS Terrain Tiles" };

// ---------- 小工具 ----------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = k => { k = clamp(k); return k * k * (3 - 2 * k); };
const easeOut = k => 1 - Math.pow(1 - clamp(k), 3);
function hav(a, b) { const R = 6371.0088, r = Math.PI / 180;
  const dLa = (b[1] - a[1]) * r, dLo = (b[0] - a[0]) * r, la1 = a[1] * r, la2 = b[1] * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
function cumLen(c) { const L = [0]; for (let i = 1; i < c.length; i++) L.push(L[i - 1] + hav(c[i - 1], c[i])); return L; }
function along(c, L, d) { // 沿线 d 公里处的点，和它所在的段号
  if (d <= 0) return { p: c[0], i: 0 }; const T = L[L.length - 1]; if (d >= T) return { p: c[c.length - 1], i: c.length - 2 };
  let lo = 0, hi = L.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m] <= d) lo = m; else hi = m; }
  const k = (d - L[lo]) / (L[hi] - L[lo] || 1); return { p: [lerp(c[lo][0], c[hi][0], k), lerp(c[lo][1], c[hi][1], k)], i: lo }; }
function nearestKm(c, L, p) { let best = 1e18, km = 0;
  for (let i = 0; i < c.length - 1; i++) { const a = c[i], b = c[i + 1], cx = Math.cos(p[1] * Math.PI / 180);
    const ax = (b[0] - a[0]) * cx, ay = b[1] - a[1], px = (p[0] - a[0]) * cx, py = p[1] - a[1];
    const k = clamp((px * ax + py * ay) / ((ax * ax + ay * ay) || 1e-18)); const dx = px - ax * k, dy = py - ay * k, d = dx * dx + dy * dy;
    if (d < best) { best = d; km = L[i] + (L[i + 1] - L[i]) * k; } }
  return km; }
function chaikin(c, n) { for (let r = 0; r < n; r++) { const o = [c[0]];
  for (let i = 0; i < c.length - 1; i++) { const a = c[i], b = c[i + 1]; o.push([a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25], [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]); }
  o.push(c[c.length - 1]); c = o; } return c; }
function resampleKm(c, step) { const L = cumLen(c), T = L[L.length - 1], o = []; for (let d = 0; d < T; d += step) o.push(along(c, L, d).p); o.push(c[c.length - 1]); return o; }
const toM = ([lng, lat]) => [(lng + 180) / 360, (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2];
const fromM = ([x, y]) => [x * 360 - 180, (360 / Math.PI) * Math.atan(Math.exp((1 - 2 * y) * Math.PI)) - 90];
const pt = v => typeof v === "string" ? v.split(",").map(Number) : v;
// 单调三次插值（Fritsch–Carlson）：过锚点、不回头
function monotone(xs, ys) {
  const n = xs.length; if (n === 1) return () => ys[0];
  const d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / ((xs[i + 1] - xs[i]) || 1e-9));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b; if (s > 9) { const k = 3 / Math.sqrt(s); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; } }
  return x => { if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (xs[i + 1] < x) i++; const h = xs[i + 1] - xs[i], s = (x - xs[i]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * ys[i + 1] + (s3 - s2) * h * m[i + 1]; };
}

// ---------- 时间写法："s3" 第 3 句开始，"s3.end" 结束，"s3.mid" 中间，"s3+0.5"，"end" 片尾，或直接写秒 ----------
let F, SENT = [], DUR = 0, W = 0, H = 0, map;
function T(e) {
  if (e === undefined || e === null) return undefined;
  if (typeof e === "number") return e;
  const s = String(e).replace(/\s/g, "");
  if (s === "end") return DUR;
  const me = s.match(/^end([+-][\d.]+)$/); if (me) return DUR + parseFloat(me[1]);
  const m = s.match(/^s(\d+)(?:\.(start|end|mid))?([+-][\d.]+)?$/);
  if (m) { const x = SENT[+m[1] - 1]; if (!x) throw new Error(`时间"${e}"：台词里没有第 ${m[1]} 句（一共 ${SENT.length} 句）`);
    let v = m[2] === "end" ? x.end : m[2] === "mid" ? (x.start + x.end) / 2 : x.start; if (m[3]) v += parseFloat(m[3]); return v; }
  if (/^-?[\d.]+$/.test(s)) return parseFloat(s);
  throw new Error(`看不懂的时间写法："${e}"`);
}
const win = s => [T(s[0]), T(s[1])];
function fade(t, w, fi = 0.35, fo = 0.3) { const out = w[1] >= DUR - 1e-6 ? 1 : 1 - smooth((t - w[1] + fo) / fo); return Math.min(easeOut((t - w[0]) / fi), out); } // 结束时间写到片尾（end）就一直留到最后一帧

// ---------- 镜头 ----------
let CAMK = [];
function buildCamera() {
  const K = F.camera.map(k => ({ ...k, t: T(k.t) })).sort((a, b) => a.t - b.t);
  let last = { zoom: 4, pitch: 0, bearing: 0 };
  for (const k of K) { for (const p of ["zoom", "pitch", "bearing"]) { if (k[p] === undefined) k[p] = last[p]; last[p] = k[p]; }
    if (k.center) k.center = pt(k.center); if (!k.center && !k.follow) throw new Error(`镜头关键帧 t=${k.t} 要写 center 或 follow`); }
  for (let i = 1; i < K.length; i++) { while (K[i].bearing - K[i - 1].bearing > 180) K[i].bearing -= 360; while (K[i].bearing - K[i - 1].bearing < -180) K[i].bearing += 360; }
  CAMK = K;
}
function spline(prop, t) { // Catmull-Rom；两头和 hold 的关键帧速度为零，其余关键帧不停
  const K = CAMK; if (K.length === 1 || t <= K[0].t) return K[0][prop]; if (t >= K[K.length - 1].t) return K[K.length - 1][prop];
  let i = 0; while (K[i + 1].t < t) i++;
  const p1 = K[i], p2 = K[i + 1], h = p2.t - p1.t, s = (t - p1.t) / h;
  const slope = j => { if (j === 0 || j === K.length - 1 || K[j].hold) return 0; // 限幅，不冲过头
    const sl = (K[j][prop] - K[j - 1][prop]) / (K[j].t - K[j - 1].t), sr = (K[j + 1][prop] - K[j][prop]) / (K[j + 1].t - K[j].t), m = (K[j + 1][prop] - K[j - 1][prop]) / (K[j + 1].t - K[j - 1].t);
    return sl * sr <= 0 ? 0 : Math.sign(m) * Math.min(Math.abs(m), 3 * Math.min(Math.abs(sl), Math.abs(sr))); };
  const m1 = slope(i) * h, m2 = slope(i + 1) * h;
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * p1[prop] + (s3 - 2 * s2 + s) * m1 + (-2 * s3 + 3 * s2) * p2[prop] + (s3 - s2) * m2;
}
const headCache = new Map();
function headSmooth(id, t) { // 镜头跟的是水滴前后约 1 秒位置的加权平均：线路拐小弯，镜头只跟大方向
  const key = id + "@" + t.toFixed(4); if (headCache.has(key)) return headCache.get(key);
  const r = R[id]; if (!r) throw new Error(`镜头 follow 的线路 "${id}" 不存在`);
  let sx = 0, sy = 0, sw = 0; const sg = F.followSmooth ?? 0.45;
  for (let d = -2 * sg; d <= 2 * sg + 1e-9; d += sg / 4) { const w = Math.exp(-0.5 * (d / sg) ** 2), q = toM(along(r.cam, r.camL, r.prog(t + d) * r.camT).p); sx += q[0] * w; sy += q[1] * w; sw += w; }
  const v = fromM([sx / sw, sy / sw]); if (headCache.size > 4000) headCache.clear(); headCache.set(key, v); return v;
}
const keyC = (k, t) => k.follow ? headSmooth(k.follow, t) : k.center;
function keyV(i) { // 关键帧处镜头中心的速度（墨卡托坐标/秒）
  const K = CAMK, k = K[i];
  if (k.hold) return [0, 0];
  if (k.follow) { const a = toM(headSmooth(k.follow, k.t - 0.05)), b = toM(headSmooth(k.follow, k.t + 0.05)); return [(b[0] - a[0]) / 0.1, (b[1] - a[1]) / 0.1]; }
  if (i === 0 || i === K.length - 1) return [0, 0];
  const a = toM(keyC(K[i - 1], K[i - 1].t)), p = toM(keyC(k, k.t)), b = toM(keyC(K[i + 1], K[i + 1].t)), dt = K[i + 1].t - K[i - 1].t;
  // 限幅（同单调插值的思路）：前后两段方向相反、或有一段几乎不动时，这里速度为零；否则不超过两边较慢那段的 3 倍。镜头不会冲过头再折回来
  return [0, 1].map(j => { const sl = (p[j] - a[j]) / (k.t - K[i - 1].t), sr = (b[j] - p[j]) / (K[i + 1].t - k.t), m = (b[j] - a[j]) / dt;
    return sl * sr <= 0 ? 0 : Math.sign(m) * Math.min(Math.abs(m), 3 * Math.min(Math.abs(sl), Math.abs(sr))); });
}
function centerAt(t) {
  const K = CAMK; if (t <= K[0].t) return keyC(K[0], t); if (t >= K[K.length - 1].t) return keyC(K[K.length - 1], t);
  let i = 0; while (K[i + 1].t < t) i++;
  const a = K[i], b = K[i + 1];
  if (a.follow && a.follow === b.follow) return headSmooth(a.follow, t);
  const h = b.t - a.t, s = (t - a.t) / h, s2 = s * s, s3 = s2 * s;
  const Pa = toM(keyC(a, a.t)), Pb = toM(keyC(b, b.t)), Va = keyV(i), Vb = keyV(i + 1);
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  return fromM([h00 * Pa[0] + h10 * h * Va[0] + h01 * Pb[0] + h11 * h * Vb[0], h00 * Pa[1] + h10 * h * Va[1] + h01 * Pb[1] + h11 * h * Vb[1]]);
}
function cameraAt(t) { return { center: centerAt(t), zoom: spline("zoom", t), pitch: spline("pitch", t), bearing: spline("bearing", t) }; }

// ---------- 线路：按锚点长出来，屏幕上的速度大致恒定（拉远走得快，推近走得慢） ----------
const R = {};
function buildRoute(r) {
  const c = r.c, Lc = r.L, T0 = r.T;
  r.dash = (r.dashed || []).map(([a, b]) => [typeof a === "number" ? a : nearestKm(c, Lc, pt(a)), typeof b === "number" ? b : nearestKm(c, Lc, pt(b))].sort((x, y) => x - y));
  const cs = chaikin(resampleKm(c, Math.max(2, T0 / 120)), 4); r.cam = cs; r.camL = cumLen(cs); r.camT = r.camL[cs.length - 1];
  const A = (r.draw || [[0, 0], [DUR, 1]]).map(([te, pos]) => [T(te), typeof pos === "number" ? pos : nearestKm(c, Lc, pt(pos)) / T0]).sort((x, y) => x[0] - y[0]);
  if (A.length < 2) throw new Error(`线路 ${r.id} 的 draw 至少要两个锚点：[开始时间, 0] 和 [结束时间, 1]`);
  const t0 = A[0][0], t1 = A[A.length - 1][0], N = 3000, ramp = r.ramp || [0.7, 0.9], U = [0];
  const v = i => { const t = lerp(t0, t1, i / N); return Math.pow(2, -spline("zoom", t)) * Math.max(Math.min(smooth((t - t0) / ramp[0]), smooth((t1 - t) / ramp[1])), 0.002); };
  let prev = v(0); for (let i = 1; i <= N; i++) { const cur = v(i); U.push(U[i - 1] + (prev + cur) / 2); prev = cur; }
  const u = t => { if (t <= t0) return 0; if (t >= t1) return 1; const x = (t - t0) / (t1 - t0) * N, i = Math.floor(x); return lerp(U[i], U[Math.min(N, i + 1)], x - i) / U[N]; };
  const f = monotone(A.map(a => u(a[0])), A.map(a => a[1]));
  r.prog = t => clamp(f(u(t))); r.t0 = t0; r.t1 = t1;
}
const inDash = (r, km) => r.dash.some(([a, b]) => km >= a && km <= b);
function routeData(r, k) {
  const km = k * r.T, h = along(r.c, r.L, km), coords = r.c.slice(0, h.i + 1); coords.push(h.p); if (coords.length < 2) coords.push(h.p);
  r.head = h.p; r.km = km;
  if (!r.dash.length) return { type: "FeatureCollection", features: [{ type: "Feature", properties: { d: 0 }, geometry: { type: "LineString", coordinates: coords } }] };
  // 按虚线区间切段（隧洞、地下管道画虚线）
  const feats = []; let cur = [coords[0]], curD = inDash(r, 0), acc = 0;
  for (let i = 1; i < coords.length; i++) { const seg = hav(coords[i - 1], coords[i]); const d = inDash(r, acc + seg / 2);
    if (d !== curD) { feats.push({ d: curD, c: cur }); cur = [coords[i - 1]]; curD = d; } cur.push(coords[i]); acc += seg; }
  feats.push({ d: curD, c: cur });
  return { type: "FeatureCollection", features: feats.filter(f => f.c.length > 1).map(f => ({ type: "Feature", properties: { d: f.d ? 1 : 0 }, geometry: { type: "LineString", coordinates: f.c } })) };
}

// ---------- 读片子、建地图 ----------
const Q = new URLSearchParams(location.search);
const FILM = Q.get("film"), BASE = FILM.replace(/[^/]*$/, "");
const getJSON = async p => { const r = await fetch(BASE + p); if (!r.ok) throw new Error(`读不到文件 ${p}（${r.status}）`); return r.json(); };
const OV = {};
window.__ready = (async () => {
  F = await (await fetch(FILM)).json();
  W = innerWidth; H = innerHeight;
  if (F.timings) SENT = await getJSON(F.timings);
  DUR = +Q.get("dur") || F.duration || (SENT.length ? SENT[SENT.length - 1].end + (F.tail ?? 1.5) : 10);
  // 字体：默认用系统黑体；F.fonts 可以写本机装的字体名
  const fz = F.fonts || {}, stack = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC","Source Han Sans SC",sans-serif';
  let css = ""; for (const [k, v] of Object.entries(fz)) css += `@font-face{font-family:"U-${k}";src:local("${v}")}`;
  css += `:root{--heavy:${fz.heavy ? '"U-heavy",' : ""}${stack};--medium:${fz.medium ? '"U-medium",' : ""}${stack};--body:${stack}}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  for (const r of (F.routes || [])) { const g = await getJSON(r.file); const geom = g.type === "FeatureCollection" ? g.features[0].geometry : g.geometry || g;
    const c = geom.type === "MultiLineString" ? geom.coordinates.flat() : geom.coordinates; R[r.id] = { ...r, c, L: cumLen(c) }; R[r.id].T = R[r.id].L[c.length - 1]; }
  buildCamera();
  for (const id in R) buildRoute(R[id]);
  for (const l of (F.lines || [])) l.data = await getJSON(l.file);
  for (const a of (F.areas || [])) a.data = await getJSON(a.file);
  await document.fonts.ready;
  const im = IMAGERY[F.imagery || "esri"]; if (!im) throw new Error(`imagery 只能是 ${Object.keys(IMAGERY).join(" / ")}`);
  const terr = F.terrain ?? 2.0, hs = F.hillshade ?? 0.4;
  document.getElementById("attr").textContent = [im.attr, terr || hs ? DEM.attr : null, ...(F.credits || [])].filter(Boolean).join(" · ");
  maplibregl.setMaxParallelImageRequests && maplibregl.setMaxParallelImageRequests(32);
  const dpr = window.devicePixelRatio || 1, cam0 = cameraAt(0);
  const lineLayers = l => [
    { id: "line-" + l.id + "-glow", type: "line", source: "line-" + l.id, layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": l.glow || "#5cc8ff", "line-opacity": 0, "line-blur": 8, "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 5, (l.width || 3) * 3, 10, (l.width || 3) * 6] } },
    { id: "line-" + l.id + "-core", type: "line", source: "line-" + l.id, layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": l.color || "#b8ecff", "line-opacity": 0, "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 5, l.width || 3, 10, (l.width || 3) * 2] } }];
  const areaLayers = a => [
    { id: "area-" + a.id + "-fill", type: "fill", source: "area-" + a.id, paint: { "fill-color": a.fill || "#46c8ff", "fill-opacity": 0 } },
    { id: "area-" + a.id + "-glow", type: "line", source: "area-" + a.id, layout: { "line-join": "round" },
      paint: { "line-color": a.glow || "#5cd0ff", "line-opacity": 0, "line-blur": 4, "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 6, 4, 11, 9] } },
    { id: "area-" + a.id + "-line", type: "line", source: "area-" + a.id, layout: { "line-join": "round" },
      paint: { "line-color": a.line || "#c9f4ff", "line-opacity": 0, "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 6, 0.8, 11, 2] } }];
  const routeLayers = r => [
    { id: r.id + "-case", type: "line", source: "route-" + r.id, layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "rgba(4,22,40,0.55)", "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 5, 6.5, 10, 12] } },
    { id: r.id + "-glow", type: "line", source: "route-" + r.id, filter: ["==", ["get", "d"], 0], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": r.glow || "#56d4ff", "line-opacity": 0.55, "line-blur": ["interpolate", ["linear"], ["zoom"], 5, 6, 10, 10], "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 5, 15, 10, 27] } },
    { id: r.id + "-core", type: "line", source: "route-" + r.id, filter: ["==", ["get", "d"], 0], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": r.color || "#a8f0ff", "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 5, 3.4, 10, 6.2] } },
    { id: r.id + "-dash", type: "line", source: "route-" + r.id, filter: ["==", ["get", "d"], 1], layout: { "line-cap": "butt", "line-join": "round" },
      paint: { "line-color": r.color || "#a8f0ff", "line-opacity": 0.85, "line-dasharray": [1.2, 1.1], "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 5, 3, 10, 5.5] } }];
  const S = {
    dem: { type: "raster-dem", tiles: DEM.tiles, tileSize: 256, maxzoom: DEM.maxzoom, encoding: "terrarium" },
    dem2: { type: "raster-dem", tiles: DEM.tiles, tileSize: 256, maxzoom: DEM.maxzoom, encoding: "terrarium" },
  };
  MZ0 = F.maxzoom ?? (F.imagery === "eox2016" ? 14 : 11);
  const zs = [...new Set([MZ0, ...CAMK.filter(k => k.maxzoom !== undefined).map(k => k.maxzoom)])];
  for (const z of zs) S["img" + z] = { type: "raster", tiles: im.tiles, tileSize: Math.min(512, Math.max(128, Math.round(256 / dpr))), maxzoom: z };
  for (const l of (F.lines || [])) S["line-" + l.id] = { type: "geojson", data: l.data };
  for (const a of (F.areas || [])) S["area-" + a.id] = { type: "geojson", data: a.data };
  for (const id in R) S["route-" + id] = { type: "geojson", data: routeData(R[id], 0) };
  const g = F.grade || {};
  map = new maplibregl.Map({
    container: "map", interactive: false, attributionControl: false, fadeDuration: 0, maxTileCacheSize: 8000, maxPitch: 80,
    canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true }, pixelRatio: dpr,
    style: { version: 8, transition: { duration: 0, delay: 0 }, sources: S,
      projection: F.globe ? { type: "globe" } : undefined,
      sky: { "sky-color": "#9cc6ea", "horizon-color": "#dfeaf3", "fog-color": "#dbe6ef", "sky-horizon-blend": 0.5, "horizon-fog-blend": 0.5, "fog-ground-blend": 0.94,
             "atmosphere-blend": F.globe ? ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0] : 0 },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": F.globe ? "rgba(0,0,0,0)" : "#0b1016" } },
        ...zs.map(z => ({ id: "img" + z, type: "raster", source: "img" + z, layout: { visibility: z === mzAt(0) ? "visible" : "none" },
          paint: { "raster-saturation": g.saturation ?? 0.15, "raster-contrast": g.contrast ?? 0.12, "raster-brightness-max": g.brightnessMax ?? 1, "raster-resampling": "linear" } })),
        ...(hs ? [{ id: "hs", type: "hillshade", source: "dem2", paint: { "hillshade-exaggeration": hs, "hillshade-shadow-color": "rgba(10,16,30,0.9)", "hillshade-highlight-color": "rgba(255,250,235,0.35)", "hillshade-accent-color": "rgba(0,0,0,0)" } }] : []),
        ...(F.areas || []).flatMap(areaLayers), ...(F.lines || []).flatMap(lineLayers), ...Object.values(R).flatMap(routeLayers),
      ],
      terrain: terr ? { source: "dem", exaggeration: terr } : undefined },
    center: cam0.center, zoom: cam0.zoom, pitch: cam0.pitch, bearing: cam0.bearing,
  });
  await new Promise((res, rej) => { map.on("load", res); map.on("error", e => console.warn("[map] " + (e.error && e.error.message || e))); });
  const gl = map.painter.context.gl, ext = gl.getExtension("WEBGL_debug_renderer_info");
  window.__glinfo = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  buildOverlay();
  return { duration: DUR, sentences: SENT.length, size: [W, H] };
})().catch(e => { window.__error = e.message || String(e); throw e; });

// ---------- 画面上的字和记号 ----------
function el(cls, html, parent) { const e = document.createElement("div"); e.className = cls; if (html !== undefined) e.innerHTML = html; (parent || document.getElementById("ov")).appendChild(e); return e; }
const portrait = () => H > W;
function screenPos(pos) { // "top" "center" "bottom" "top-left" "top-right" "bottom-left" "bottom-right" 或 [x,y]
  if (Array.isArray(pos)) return { x: pos[0], y: pos[1], ax: 0.5 };
  const top = portrait() ? 330 : H * 0.17, bottom = portrait() ? 1180 : H * 0.72;
  return ({ top: { x: W / 2, y: top, ax: 0.5 }, center: { x: W / 2, y: H * 0.45, ax: 0.5 }, bottom: { x: W / 2, y: bottom, ax: 0.5 },
    "top-left": { x: 80, y: top, ax: 0 }, "top-right": { x: W - 80, y: top, ax: 1 }, "bottom-left": { x: 80, y: bottom, ax: 0 }, "bottom-right": { x: W - 80, y: bottom, ax: 1 } })[pos || "top"];
}
function buildOverlay() {
  OV.labels = (F.labels || []).map(l => ({ ...l, w: win(l.show), at: pt(l.at), dot: l.dot === false ? null : el("dot"), lab: el("lab " + (l.style || "place"), l.text) }));
  OV.rings = (F.rings || []).map(g => ({ ...g, t: T(g.t), at: pt(g.at), e: el("ring") }));
  OV.drops = Object.values(R).filter(r => r.drop !== false).map(r => ({ r, e: el("drop", '<i class="halo"></i><i class="core"></i>') }));
  OV.nums = (F.numbers || []).map(n => ({ ...n, w: win(n.show), at: n.at ? pt(n.at) : null, e: el("num", `${n.prefix ? `<i>${n.prefix}</i>` : ""}<b>0</b><i>${n.unit || ""}</i>`) }));
  OV.txts = (F.texts || []).map(x => ({ ...x, w: win(x.show), at: x.at ? pt(x.at) : null, e: el("txt", x.html || x.text) }));
  OV.cnts = (F.counters || []).map(c => ({ ...c, w: win(c.show), e: el("cnt", "") }));
  OV.svgs = (F.svgs || []).map(s => ({ ...s, w: win(s.show), at: s.at ? pt(s.at) : null, e: el("svg", s.svg) }));
  for (const s of OV.svgs) { if (s.width) s.e.style.width = s.width + "px"; }
  // 字幕：每句切成不超过 13 个字的小段，去标点，按字数分时间
  OV.subs = [];
  if (F.subtitles && SENT.length) for (const s of SENT) {
    const parts = s.text.split(/[，。、；：！？,.;:!?“”"「」（）()…—\s]+/).filter(Boolean), chunks = [];
    for (const p of parts) { let x = p; while (x.length > 13) { const k = Math.ceil(x.length / Math.ceil(x.length / 13)); chunks.push(x.slice(0, k)); x = x.slice(k); } if (x) chunks.push(x); }
    const tot = chunks.reduce((a, c) => a + c.length, 0); let t = s.start;
    for (const c of chunks) { const d = (s.end - s.start) * c.length / tot; OV.subs.push({ text: c, a: t, b: t + d }); t += d; }
  }
  const sub = document.getElementById("sub"); if (portrait()) sub.style.top = "1240px"; else sub.style.bottom = "64px";
}
function place(e, x, y, ax = 0.5, ay = 1) { const w = e.offsetWidth, h = e.offsetHeight; e.style.transform = `translate(${x - w * ax}px,${y - h * ay}px)`; }
function overlay(t) {
  for (const l of OV.labels) {
    const a = fade(t, l.w), vis = a > 0.001; l.lab.style.display = vis ? "block" : "none"; if (l.dot) l.dot.style.display = l.lab.style.display; if (!vis) continue;
    const p = map.project(l.at), rise = (1 - easeOut((t - l.w[0]) / 0.5)) * 14, side = l.side || "right";
    if (l.dot) { l.dot.style.transform = `translate(${p.x}px,${p.y}px) scale(${0.6 + 0.4 * easeOut((t - l.w[0]) / 0.3)})`; l.dot.style.opacity = a; }
    const w = l.lab.offsetWidth, h = l.lab.offsetHeight;
    const x = side === "left" ? p.x - 22 - w : side === "right" ? p.x + 22 : p.x - w / 2, y = side === "top" ? p.y - 26 - h : side === "bottom" ? p.y + 24 : p.y - h / 2;
    l.lab.style.transform = `translate(${x}px,${y + rise}px)`; l.lab.style.opacity = a;
  }
  for (const g of OV.rings) {
    const k = (t - g.t) / (g.dur || 1.1), vis = k >= 0 && k <= 1; g.e.style.display = vis ? "block" : "none"; if (!vis) continue;
    const p = map.project(g.at), r = 12 + (g.r || 120) * easeOut(k);
    Object.assign(g.e.style, { width: 2 * r + "px", height: 2 * r + "px", transform: `translate(${p.x - r}px,${p.y - r}px)`, opacity: (1 - k) * 0.95 });
  }
  for (const d of OV.drops) {
    const r = d.r, vis = t >= r.t0 - 0.25 && r.head; d.e.style.display = vis ? "block" : "none"; if (!vis) continue;
    const p = map.project(r.head), under = inDash(r, r.km), s = (0.6 + 0.4 * easeOut((t - r.t0 + 0.25) / 0.4)) * (1 + 0.07 * Math.sin(t * 2 * Math.PI * 1.3)) * (under ? 0.75 : 1);
    d.e.style.transform = `translate(${p.x}px,${p.y}px) scale(${s})`; d.e.style.opacity = under ? 0.55 : 1;
  }
  for (const n of OV.nums) {
    const a = fade(t, n.w, 0.3, 0.3); n.e.style.display = a > 0.001 ? "flex" : "none"; if (a <= 0.001) continue;
    const v = n.count === 0 ? n.value : n.value * easeOut((t - n.w[0]) / (n.count || 0.7));
    n.e.querySelector("b").textContent = (Number.isInteger(n.value) ? Math.round(v) : v.toFixed(n.decimals ?? 1)).toLocaleString("en-US").replace(/,/g, n.sep ?? "");
    const rise = (1 - easeOut((t - n.w[0]) / 0.5)) * 18;
    if (n.at) { const p = map.project(n.at), o = n.offset || [0, -40]; place(n.e, p.x + o[0], p.y + o[1] + rise, n.align === "right" ? 1 : n.align === "left" ? 0 : 0.5, 1); }
    else { const s = screenPos(n.pos); place(n.e, s.x, s.y + rise, s.ax, 0.5); }
    n.e.style.opacity = a;
  }
  for (const x of OV.txts) {
    const a = fade(t, x.w, 0.3, 0.3); x.e.style.display = a > 0.001 ? "flex" : "none"; if (a <= 0.001) continue;
    if (x.size) x.e.style.fontSize = x.size + "px";
    const rise = (1 - easeOut((t - x.w[0]) / 0.5)) * 18;
    if (x.at) { const p = map.project(x.at), o = x.offset || [0, -40]; place(x.e, p.x + o[0], p.y + o[1] + rise, 0.5, 1); }
    else { const s = screenPos(x.pos); place(x.e, s.x, s.y + rise, s.ax, 0.5); }
    x.e.style.opacity = a;
  }
  for (const c of OV.cnts) {
    const a = fade(t, c.w, 0.3, 0.3); c.e.style.display = a > 0.001 ? "flex" : "none"; if (a <= 0.001) continue;
    const r = c.route ? R[c.route] : null;
    const k = r ? clamp((r.prog(t) - r.prog(r.t0)) / ((r.prog(r.t1) - r.prog(r.t0)) || 1)) : clamp((t - c.w[0]) / (c.w[1] - c.w[0]));
    const v = Math.round(lerp(c.from ?? 0, c.to, k)); c.e.innerHTML = `${c.prefix || ""}<b>${v}</b>${c.unit || ""}`;
    if (c.pos === "head" && r && r.head) { const p = map.project(r.head); place(c.e, p.x + 34, p.y - 26, 0, 1); }
    else { const s = screenPos(c.pos || "top-left"); place(c.e, s.x, s.y, s.ax, 0.5); }
    c.e.style.opacity = a;
  }
  for (const s of OV.svgs) {
    const a = fade(t, s.w, 0.35, 0.3); s.e.style.display = a > 0.001 ? "block" : "none"; if (a <= 0.001) continue;
    const sc = 0.94 + 0.06 * easeOut((t - s.w[0]) / 0.5);
    let x, y; if (s.at) { const p = map.project(s.at), o = s.offset || [0, 0]; x = p.x + o[0]; y = p.y + o[1]; } else { const q = screenPos(s.pos || "center"); x = q.x; y = q.y; }
    const w = s.e.offsetWidth, h = s.e.offsetHeight; s.e.style.transform = `translate(${x - w / 2}px,${y - h / 2}px) scale(${sc})`; s.e.style.opacity = a;
  }
  const sub = document.getElementById("sub"), cur = OV.subs.find(x => t >= x.a && t < x.b); sub.textContent = cur ? cur.text : "";
}

// ---------- 每帧 ----------
let MZ0 = 11, lastMZ = null;
function mzAt(t) { let z = MZ0; for (const k of CAMK) if (k.t <= t + 1e-9 && k.maxzoom !== undefined) z = k.maxzoom; return z; } // 写在关键帧上的 maxzoom 从这个关键帧起生效
function setImagery(t) { const z = mzAt(t); if (z === lastMZ) return;
  for (const L of map.getStyle().layers) if (/^img\d+$/.test(L.id)) map.setLayoutProperty(L.id, "visibility", L.id === "img" + z ? "visible" : "none"); lastMZ = z; }
const lastA = {};
function setFades(t) {
  for (const l of (F.lines || [])) { const a = Math.max(0, Math.round(fade(t, win(l.show), 0.45, 0.5) * 100) / 100); if (lastA["l" + l.id] === a) continue; lastA["l" + l.id] = a;
    map.setPaintProperty("line-" + l.id + "-glow", "line-opacity", a * 0.5); map.setPaintProperty("line-" + l.id + "-core", "line-opacity", a * 0.95); }
  for (const g of (F.areas || [])) { const a = Math.max(0, Math.round(fade(t, win(g.show), 0.5, 0.6) * 100) / 100); if (lastA["a" + g.id] === a) continue; lastA["a" + g.id] = a;
    map.setPaintProperty("area-" + g.id + "-fill", "fill-opacity", a * (g.fillOpacity ?? 0.3)); map.setPaintProperty("area-" + g.id + "-glow", "line-opacity", a * 0.55); map.setPaintProperty("area-" + g.id + "-line", "line-opacity", a * 0.95); }
}
const lastK = {};
function setRoutes(t) { for (const id in R) { const r = R[id], k = r.prog(t), key = Math.round(k * 1e6); if (lastK[id] === key) continue; lastK[id] = key; map.getSource("route-" + id).setData(routeData(r, k)); } }
function raf2() { return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); }
function waitIdle(ms) { return raf2().then(() => new Promise(res => { const t0 = performance.now();
  (function poll() { if (map.loaded() && map.areTilesLoaded()) { map.triggerRepaint(); raf2().then(() => res(false)); return; }
    if (performance.now() - t0 > ms) { res(true); return; } setTimeout(poll, 30); })(); })); }
window.seek = async t => { map.jumpTo(cameraAt(t)); setImagery(t); setRoutes(t); setFades(t); overlay(t); const to = await waitIdle(25000); overlay(t); await raf2(); return to; };
window.settle = async t => { const to = await waitIdle(25000); overlay(t); await raf2(); return to; };
window.info = t => ({ cam: cameraAt(t), routes: Object.fromEntries(Object.values(R).map(r => [r.id, { km: Math.round(r.prog(t) * r.T), of: Math.round(r.T) }])) });
