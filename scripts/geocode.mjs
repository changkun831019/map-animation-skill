#!/usr/bin/env node
// 查地名的经纬度（OpenStreetMap 的 Nominatim，免费，每秒最多查一次）。
// 用法：node geocode.mjs "丹江口水库" "陶岔渠首" [--country cn] [--json]
// 国内的地名加 --country cn，不然"陶岔渠首"这种名字可能查到日本去。
// 查城市名给的是行政中心点（不一定在城区中间）；要城区就查"某某市人民政府"或城里的标志性地点。
// 行政区（省、市、县）只给一个点，不给边界：片子里不画行政区边界。
const args = process.argv.slice(2), json = args.includes("--json"), ci = args.indexOf("--country"), cc = ci >= 0 ? args[ci + 1] : null;
const names = args.filter((a, i) => a !== "--json" && a !== "--country" && i !== ci + 1 || (ci < 0 && a !== "--json"));
if (!names.length) { console.error('用法：node geocode.mjs "地名1" "地名2" …'); process.exit(2); }
const UA = "map-animation-skill/0.1";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const all = {};
for (const [i, q] of names.entries()) {
  if (i) await sleep(1100);
  let res = [];
  try {
    const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&accept-language=zh-CN${cc ? "&countrycodes=" + cc : ""}&q=${encodeURIComponent(q)}`;
    const r = await fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) }); res = await r.json();
  } catch (e) { console.error(`${q}：查询失败（${e.message}），过一会儿再试`); continue; }
  all[q] = res.map(x => ({ name: x.display_name, lng: +(+x.lon).toFixed(5), lat: +(+x.lat).toFixed(5), kind: `${x.category}/${x.type}`,
    bbox: x.boundingbox ? [+x.boundingbox[0], +x.boundingbox[2], +x.boundingbox[1], +x.boundingbox[3]] : null, admin: x.category === "boundary", country: (x.address && x.address.country_code || "").toUpperCase() }));
  if (!json) { console.log(`\n${q}${res.length ? "" : "：没查到，换个叫法（加省市名、用全称）"}`);
    for (const x of all[q]) console.log(`  ${x.lng},${x.lat}  [${x.country}] ${x.kind}${x.admin ? "（行政区：只用这个点，不画边界）" : ""}  ${x.name.slice(0, 60)}`); }
}
if (json) console.log(JSON.stringify(all, null, 1));
