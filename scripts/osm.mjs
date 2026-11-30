#!/usr/bin/env node
// 从 OpenStreetMap 取真实的河流、湖泊水库、水渠、铁路、公路，存成 GeoJSON，给 film.json 用。
// 用法：
//   node osm.mjs find --bbox 南,西,北,东                     这一小块里有哪些有名字的河、湖、渠、铁路、大路（先用它查准名字）
//   node osm.mjs line --name "南水北调中线工程总干渠" --bbox 32.4,110.9,40.3,117.2 --from 111.709,32.675 --to 115.79,39.507 --out data/canal.geojson
//   node osm.mjs line --name 黄河 --bbox 34.55,112.3,35.25,114.3 --raw --out data/yellow_river.geojson
//   node osm.mjs area --name 丹江口水库 --bbox 32.4,110.9,33.2,111.9 --out data/danjiangkou.geojson
// line：把同名的零散路段接成一条连续的线（断口用直线补，会打印出来）；加 --raw 不接，原样输出（适合河流高亮）。
// area：湖泊、水库、公园这类面。不取行政区边界（国界、省界、市界）：片子里不画这些。
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const args = process.argv.slice(2), cmd = args[0];
const opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const flag = k => args.includes("--" + k);
const bbox = opt("bbox") ? opt("bbox").split(",").map(Number) : null; // 南,西,北,东
const name = opt("name"), out = opt("out");
if (!["find", "line", "area"].includes(cmd) || !bbox || bbox.length !== 4 || (cmd !== "find" && (!name || !out))) {
  console.error("用法见文件开头的说明。bbox 写成 南,西,北,东（纬度,经度,纬度,经度）。"); process.exit(2);
}
const EP = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function overpass(q) {
  for (let round = 0; round < 3; round++) for (const ep of EP) {
    try {
      const r = await fetch(ep, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "map-animation-skill/0.1" },
        body: "data=" + encodeURIComponent(q), signal: AbortSignal.timeout(70000) });
      const t = await r.text(); if (r.ok && t.startsWith("{")) return JSON.parse(t);
      console.log(`  ${new URL(ep).host} 返回 ${r.status}，换一台`);
    } catch (e) { console.log(`  ${new URL(ep).host} 超时或连不上，换一台`); }
    await sleep(round ? 4000 : 1500);
  }
  throw new Error("OpenStreetMap 的查询服务器都没回应，过几分钟再试，或者把 bbox 缩小一点");
}
const hav = (a, b) => { const R = 6371.0088, r = Math.PI / 180, dLa = (b[1] - a[1]) * r, dLo = (b[0] - a[0]) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const isAdmin = t => t && (t.boundary || t.admin_level || t.type === "boundary");
function chunks([s, w, n, e], step = 2.5) { // 顺着长边切成几条（名字查询有索引，条子宽一点没关系；块越少越快）
  const o = []; if (n - s >= e - w) { for (let a = s; a < n - 1e-9; a += step) o.push([a, w, Math.min(n, a + step), e]); } else { for (let b = w; b < e - 1e-9; b += step) o.push([s, b, n, Math.min(e, b + step)]); }
  return o.map(c => c.map(v => +v.toFixed(4))); }
function dp(pts, eps) { // 道格拉斯-普克抽稀，eps 单位：度（约 1e-5 度 ≈ 1 米）
  if (pts.length < 3) return pts; const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
  while (st.length) { const [i, j] = st.pop(), a = pts[i], b = pts[j], c = Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180);
    const dx = (b[0] - a[0]) * c, dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-12; let m = -1, k = -1;
    for (let x = i + 1; x < j; x++) { const p = pts[x], d = Math.abs(dy * (p[0] - a[0]) * c - dx * (p[1] - a[1])) / L; if (d > m) { m = d; k = x; } }
    if (m > eps) { keep[k] = 1; st.push([i, k], [k, j]); } }
  return pts.filter((_, i) => keep[i]);
}
const save = (obj, note) => { mkdirSync(dirname(resolve(out)), { recursive: true }); writeFileSync(out, JSON.stringify(obj)); console.log(`→ ${out}  ${note}`); };

if (cmd === "find") {
  const [s, w, n, e] = bbox, B = `(${s},${w},${n},${e})`;
  const d = await overpass(`[out:json][timeout:40];(way["name"]["waterway"]${B};way["name"]["natural"="water"]${B};rel["name"]["natural"="water"]${B};way["name"]["railway"]${B};way["name"]["highway"~"motorway|trunk|primary"]${B};way["name"]["water"]${B};);out tags;`);
  const c = new Map(); for (const x of d.elements) { const t = x.tags || {}; if (isAdmin(t)) continue;
    const k = `${t.name}｜${t.waterway ? "水道 " + t.waterway : t.railway ? "铁路" : t.highway ? "公路 " + t.highway : "水面"}`; c.set(k, (c.get(k) || 0) + 1); }
  console.log([...c.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${String(v).padStart(4)} 段  ${k}`).join("\n") || "这块里没找到有名字的东西，把 bbox 放大一点");
  process.exit(0);
}

if (cmd === "line") {
  const ways = new Map();
  const cs = chunks(bbox);
  for (const [i, c] of cs.entries()) {
    const B = `(${c.join(",")})`, nm = JSON.stringify(name);
    const d = await overpass(`[out:json][timeout:60];rel["name"=${nm}]${B}->.r;(way["name"=${nm}]${B};way["name:zh"=${nm}]${B};way(r.r)${B};);out geom;`);
    for (const x of d.elements) { const t = x.tags || {}; if (x.type !== "way" || !x.geometry || isAdmin(t) || t.natural === "water" || t.area === "yes" || t.building || t.landuse) continue; ways.set(x.id, x); }
    console.log(`  第 ${i + 1}/${cs.length} 块：累计 ${ways.size} 段`);
  }
  if (!ways.size) { console.error(`没找到叫"${name}"的线。先用 find 在一小块里查准名字。`); process.exit(1); }
  const W = [...ways.values()].map(w => w.geometry.map(p => [+p.lon.toFixed(6), +p.lat.toFixed(6)]));
  if (flag("raw")) { const f = W.map(c => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: dp(c, 0.00012) } }));
    save({ type: "FeatureCollection", features: f }, `${f.length} 段（原样，没接）`); process.exit(0); }
  // 接成一条：图上找最短路，零散段之间用直线补（按 2 倍长度算，尽量走真线）
  const key = p => p[0] + "," + p[1], adj = new Map(), P = new Map();
  const edge = (a, b, w) => { const ka = key(a), kb = key(b); P.set(ka, a); P.set(kb, b); if (!adj.has(ka)) adj.set(ka, []); if (!adj.has(kb)) adj.set(kb, []); adj.get(ka).push([kb, w]); adj.get(kb).push([ka, w]); };
  for (const c of W) for (let i = 0; i < c.length - 1; i++) edge(c[i], c[i + 1], hav(c[i], c[i + 1]));
  const ends = [...new Set(W.flatMap(c => [key(c[0]), key(c[c.length - 1])]))].map(k => P.get(k));
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) { const d = hav(ends[i], ends[j]); if (d > 0 && d < 12) edge(ends[i], ends[j], d * 2); }
  // 连通块之间也接上（大缺口，比如有一段没标名字）
  const par = new Map(), fd = x => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; };
  for (const k of adj.keys()) par.set(k, k); for (const [k, l] of adj) for (const [m] of l) par.set(fd(k), fd(m));
  const comps = new Map(); for (const e of ends) { const r = fd(key(e)); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(e); }
  let from = opt("from") ? opt("from").split(",").map(Number) : null, to = opt("to") ? opt("to").split(",").map(Number) : null;
  if (!from || !to) { let best = -1, pa, pb; for (const a of ends) for (const b of ends) { const d = hav(a, b); if (d > best) { best = d; pa = a; pb = b; } } from = from || pa; to = to || pb; }
  const ax = [to[0] - from[0], to[1] - from[1]], proj = p => (p[0] - from[0]) * ax[0] + (p[1] - from[1]) * ax[1];
  const cl = [...comps.values()].sort((a, b) => Math.min(...a.map(proj)) - Math.min(...b.map(proj)));
  for (let i = 0; i < cl.length - 1; i++) { let best = [1e18]; for (const a of cl[i]) for (const b of cl[i + 1]) { const d = hav(a, b); if (d < best[0]) best = [d, a, b]; } if (best[1]) edge(best[1], best[2], best[0] * 2); }
  const nodes = [...adj.keys()].map(k => P.get(k)), near = p => key(nodes.reduce((a, b) => hav(a, p) < hav(b, p) ? a : b));
  const s = near(from), t = near(to), dist = new Map([[s, 0]]), prev = new Map(), H = [[0, s]];
  const push = x => { H.push(x); let i = H.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (H[p][0] <= H[i][0]) break; [H[p], H[i]] = [H[i], H[p]]; i = p; } };
  const pop = () => { const top = H[0], last = H.pop(); if (H.length) { H[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < H.length && H[l][0] < H[m][0]) m = l; if (r < H.length && H[r][0] < H[m][0]) m = r; if (m === i) break; [H[m], H[i]] = [H[i], H[m]]; i = m; } } return top; };
  while (H.length) { const [d, u] = pop(); if (u === t) break; if (d > (dist.get(u) ?? 1e18)) continue; for (const [v, w] of adj.get(u)) { const nd = d + w; if (nd < (dist.get(v) ?? 1e18)) { dist.set(v, nd); prev.set(v, u); push([nd, v]); } } }
  if (!prev.has(t) && s !== t) { console.error("接不成一条线（起点终点之间断开了），试试不写 --from/--to，或加 --raw"); process.exit(1); }
  const path = [t]; while (path[path.length - 1] !== s) path.push(prev.get(path[path.length - 1]));
  const coords = path.reverse().map(k => P.get(k));
  const gaps = []; let L = 0; for (let i = 1; i < coords.length; i++) { const d = hav(coords[i - 1], coords[i]); L += d; if (d > 1.5) gaps.push(`${d.toFixed(1)}km@${coords[i - 1].map(v => v.toFixed(3)).join(",")}`); }
  const simp = dp(coords, (+opt("simplify", 25)) * 1e-5);
  save({ type: "Feature", properties: { name, source: "© OpenStreetMap contributors" }, geometry: { type: "LineString", coordinates: simp } },
    `全长约 ${L.toFixed(0)} 公里，${coords.length}→${simp.length} 个点` + (gaps.length ? `\n  大于 1.5 公里的断口（用直线补的）：${gaps.slice(0, 12).join("  ")}${gaps.length > 12 ? " …" : ""}` : ""));
}

if (cmd === "area") {
  const [s, w, n, e] = bbox, B = `(${s},${w},${n},${e})`, nm = JSON.stringify(name);
  const d = await overpass(`[out:json][timeout:90];(rel["name"=${nm}]${B};way["name"=${nm}]${B};rel["name:zh"=${nm}]${B};way["name:zh"=${nm}]${B};);out geom;`);
  const els = d.elements.filter(x => { if (isAdmin(x.tags)) { console.log(`  跳过 ${x.type} ${x.id}：这是行政区边界，片子里不画`); return false; } return true; });
  if (!els.length) { console.error(`没找到叫"${name}"的面`); process.exit(1); }
  const ringsOf = segs => { const out = []; segs = segs.map(s => s.slice());
    while (segs.length) { let r = segs.pop(), changed = true; const eq = (a, b) => a[0] === b[0] && a[1] === b[1];
      while (!eq(r[0], r[r.length - 1]) && changed) { changed = false;
        for (let i = 0; i < segs.length; i++) { const g = segs[i];
          if (eq(g[0], r[r.length - 1])) r = r.concat(g.slice(1)); else if (eq(g[g.length - 1], r[r.length - 1])) r = r.concat(g.slice().reverse().slice(1));
          else if (eq(g[g.length - 1], r[0])) r = g.concat(r.slice(1)); else if (eq(g[0], r[0])) r = g.slice().reverse().concat(r.slice(1)); else continue;
          segs.splice(i, 1); changed = true; break; } }
      if (eq(r[0], r[r.length - 1]) && r.length >= 4) out.push(r); }
    return out; };
  const geo = m => m.geometry.map(p => [+p.lon.toFixed(6), +p.lat.toFixed(6)]);
  let outer = [], inner = [];
  for (const x of els) { if (x.type === "way" && x.geometry) outer.push(...ringsOf([geo(x)]));
    if (x.type === "relation") { outer.push(...ringsOf(x.members.filter(m => m.type === "way" && m.geometry && m.role !== "inner").map(geo)));
      inner.push(...ringsOf(x.members.filter(m => m.type === "way" && m.geometry && m.role === "inner").map(geo))); } }
  const area = r => Math.abs(r.reduce((a, p, i) => i ? a + r[i - 1][0] * p[1] - p[0] * r[i - 1][1] : 0, 0)) / 2;
  const simpR = r => { const h = r.length >> 1, a = dp(r.slice(0, h + 1), 0.0003), b = dp(r.slice(h), 0.0003), s = a.slice(0, -1).concat(b); if (s[0][0] !== s[s.length - 1][0] || s[0][1] !== s[s.length - 1][1]) s.push(s[0]); return s; };
  outer = outer.map(simpR).filter(r => r.length >= 4 && area(r) > 2e-6); inner = inner.map(simpR).filter(r => r.length >= 4 && area(r) > 4e-6);
  const inside = (p, r) => { let c = false; for (let i = 0; i < r.length - 1; i++) { const [x1, y1] = r[i], [x2, y2] = r[i + 1]; if ((y1 > p[1]) !== (y2 > p[1]) && p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1) c = !c; } return c; };
  const polys = outer.map(o => [o]); for (const h of inner) { const P = polys.find(p => inside(h[0], p[0])); if (P) P.push(h); }
  save({ type: "Feature", properties: { name, source: "© OpenStreetMap contributors" }, geometry: { type: "MultiPolygon", coordinates: polys } },
    `${polys.length} 块水面/面，${inner.length} 个岛或洞，${polys.flat(2).length} 个点`);
}
