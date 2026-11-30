#!/usr/bin/env node
// 旅行路线：几个地方连成一条线，给 film.json 的 routes 用。
// 用法：
//   node route.mjs --via "杭州西湖;黄山风景区;南京夫子庙" --mode road   --out data/trip.geojson   按公路走（OSRM 公共服务器，别频繁用）
//   node route.mjs --via "上海浦东机场;乌鲁木齐地窝堡机场" --mode flight --out data/flight.geojson   飞行弧线
//   node route.mjs --via "120.15,30.25;118.17,30.13" --mode straight --out data/x.geojson            直线连起来
// 地点用分号隔开；可以写地名（自动查经纬度），也可以直接写"经度,纬度"。
// 会顺手打印每个地点的经纬度，标地名时直接用。
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const via = (opt("via") || "").split(/[;；]/).map(s => s.trim()).filter(Boolean), mode = opt("mode", "road"), out = opt("out");
if (via.length < 2 || !out) { console.error('用法：node route.mjs --via "地点1;地点2;…" --mode road|flight|straight --out data/x.geojson'); process.exit(2); }
const UA = "map-animation-skill/0.1", sleep = ms => new Promise(r => setTimeout(r, ms));
const stops = [];
for (const [i, v] of via.entries()) {
  if (/^-?[\d.]+\s*,\s*-?[\d.]+$/.test(v)) { stops.push({ name: v, at: v.split(",").map(Number) }); continue; }
  if (i) await sleep(1100);
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=zh-CN&q=${encodeURIComponent(v)}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
  const j = await r.json(); if (!j.length) { console.error(`查不到"${v}"，换个叫法或直接写经纬度`); process.exit(1); }
  stops.push({ name: v, at: [+(+j[0].lon).toFixed(5), +(+j[0].lat).toFixed(5)] });
}
let coords = [];
if (mode === "road") {
  const q = stops.map(s => s.at.join(",")).join(";");
  const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${q}?overview=full&geometries=geojson`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60000) });
  const j = await r.json(); if (j.code !== "Ok") { console.error("公路路线没算出来：" + (j.message || j.code) + "。可以改用 --mode straight"); process.exit(1); }
  coords = j.routes[0].geometry.coordinates; console.log(`公路约 ${(j.routes[0].distance / 1000).toFixed(0)} 公里，开车约 ${(j.routes[0].duration / 3600).toFixed(1)} 小时（OSRM 估算）`);
} else if (mode === "flight") { // 大圆弧，每 20 公里一个点
  const rad = Math.PI / 180, toV = ([lo, la]) => [Math.cos(la * rad) * Math.cos(lo * rad), Math.cos(la * rad) * Math.sin(lo * rad), Math.sin(la * rad)];
  for (let i = 0; i < stops.length - 1; i++) { const a = toV(stops[i].at), b = toV(stops[i + 1].at), w = Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])), n = Math.max(2, Math.ceil(w * 6371 / 20));
    for (let k = i ? 1 : 0; k <= n; k++) { const t = k / n, s1 = Math.sin((1 - t) * w) / Math.sin(w || 1e-9), s2 = Math.sin(t * w) / Math.sin(w || 1e-9), v = w ? a.map((x, j) => s1 * x + s2 * b[j]) : a;
      coords.push([+(Math.atan2(v[1], v[0]) / rad).toFixed(5), +(Math.asin(v[2]) / rad).toFixed(5)]); } }
} else coords = stops.map(s => s.at);
mkdirSync(dirname(resolve(out)), { recursive: true });
writeFileSync(out, JSON.stringify({ type: "Feature", properties: { stops, mode, source: mode === "road" ? "© OpenStreetMap contributors, OSRM" : "" }, geometry: { type: "LineString", coordinates: coords } }));
console.log(`→ ${out}（${coords.length} 个点）`); for (const s of stops) console.log(`  ${s.at.join(",")}  ${s.name}`);
