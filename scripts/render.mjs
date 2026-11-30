#!/usr/bin/env node
// 出片：用无头浏览器打开引擎页面，逐帧 seek(t) → 等瓦片到齐 → 截图 → 交给 ffmpeg，最后合上配音。
// 瓦片第一次从网上取，存进 ~/.cache/map-animation/tiles，以后重渲不再联网，每次结果一样。
//
// 用法：
//   node render.mjs 项目/film.json --stills s1,s5.mid,20   只出几张静帧＋一张联系表（先看效果）
//   node render.mjs 项目/film.json --preview               低清快出（半分辨率、15 帧）
//   node render.mjs 项目/film.json                         正式出片（1080）
//   node render.mjs 项目/film.json --4k                     4K
//   node render.mjs 项目/film.json --probe                  只打印每个时刻镜头和线路走到哪，不出画面
// 其他：--from 秒 --to 秒（只渲一段）  --out 文件名
import http from "node:http";
import { readFileSync, existsSync, mkdirSync, writeFileSync, statSync, readdirSync, unlinkSync } from "node:fs";
import { join, extname, dirname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { homedir, platform } from "node:os";

const SKILL = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = k => args.includes("--" + k);
const opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const filmPath = resolve(args.find(a => a.endsWith(".json")) || "film.json");
if (!existsSync(filmPath)) { console.error(`找不到 ${filmPath}`); process.exit(2); }
const PROJ = dirname(filmPath), F = JSON.parse(readFileSync(filmPath, "utf8"));
const ASPECT = { "16:9": [1920, 1080], "4:3": [1440, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080] };
const [W, H] = Array.isArray(F.aspect) ? F.aspect : ASPECT[F.aspect || "16:9"] || ASPECT["16:9"];
const MODE = flag("probe") ? "probe" : opt("stills") ? "stills" : flag("preview") ? "preview" : flag("4k") ? "4k" : "final";
const DSF = { preview: 0.5, stills: flag("4k") ? 2 : 1, final: 1, "4k": 2, probe: 0.5 }[MODE];
const FPS = MODE === "preview" ? 15 : (F.fps || 30);
const OUTDIR = join(PROJ, "out"); mkdirSync(OUTDIR, { recursive: true });
const NAME = (F.name || basename(PROJ)).replace(/[\\/:*?"<>|]/g, "_");

// ---- 时长：配音长度＋片尾留白；有 timings 时以最后一句结束时间为准 ----
function audioDur(p) { const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p], { encoding: "utf8" }); return parseFloat(r.stdout) || 0; }
const AUDIO = F.audio ? resolve(PROJ, F.audio) : null;
if (AUDIO && !existsSync(AUDIO)) { console.error(`film.json 里写的配音 ${F.audio} 不在项目文件夹里`); process.exit(2); }
const SENT = F.timings && existsSync(join(PROJ, F.timings)) ? JSON.parse(readFileSync(join(PROJ, F.timings), "utf8")) : [];
const DUR = F.duration || Math.max(SENT.length ? SENT[SENT.length - 1].end + (F.tail ?? 1.5) : 0, AUDIO ? audioDur(AUDIO) + (F.tail ?? 1.5) - 1.0 : 0) || 10;

// ---- 本地服务器：/engine 引擎，/node_modules 依赖，/project 项目文件 ----
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".geojson": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let f = null;
  if (u.startsWith("/project/")) f = join(PROJ, u.slice(9));
  else if (u.startsWith("/engine/")) f = join(SKILL, "engine", u.slice(8));
  else if (u.startsWith("/node_modules/")) f = join(SKILL, "node_modules", u.slice(14));
  if (!f || !(f.startsWith(PROJ) || f.startsWith(SKILL)) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": MIME[extname(f)] || "application/octet-stream" }); res.end(readFileSync(f));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const PORT = server.address().port;

// ---- 瓦片缓存 ----
const CACHE = process.env.MAP_TILE_CACHE || join(homedir(), ".cache", "map-animation", "tiles"); mkdirSync(CACHE, { recursive: true });
const TILE = /arcgisonline\.com|tiles\.maps\.eox\.at|elevation-tiles-prod|gibs\.earthdata\.nasa\.gov/;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36";
let inflight = 0, net = 0, hit = 0, empty = 0, fail = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getTile(u) {
  const k = createHash("sha1").update(u).digest("hex"), f = join(CACHE, k.slice(0, 2), k);
  if (existsSync(f)) { hit++; return { status: 200, body: readFileSync(f) }; }
  if (existsSync(f + ".404")) { empty++; return { status: 404, body: Buffer.alloc(0) }; }
  for (let a = 0; a < 4; a++) {
    try {
      const r = await fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) }), b = Buffer.from(await r.arrayBuffer());
      if (r.ok) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, b); net++; return { status: 200, body: b }; }
      if (r.status === 404 || r.status === 204) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f + ".404", ""); empty++; return { status: 404, body: b }; }
    } catch { /* 重试 */ }
    await sleep(600 * (a + 1));
  }
  fail++; return null;
}

// ---- 找浏览器 ----
function findChrome() {
  if (process.env.CHROME && existsSync(process.env.CHROME)) return process.env.CHROME;
  const c = platform() === "darwin" ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Chromium.app/Contents/MacOS/Chromium"]
    : platform() === "win32" ? [join(process.env["PROGRAMFILES"] || "C:\\Program Files", "Google\\Chrome\\Application\\chrome.exe"), join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google\\Chrome\\Application\\chrome.exe"),
        join(process.env["LOCALAPPDATA"] || "", "Google\\Chrome\\Application\\chrome.exe"), join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Microsoft\\Edge\\Application\\msedge.exe")]
    : ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"];
  return c.find(p => p && existsSync(p));
}
const CHROME = findChrome();
if (!CHROME) { console.error("找不到 Chrome 或 Edge 浏览器。装一个 Chrome，或者设环境变量 CHROME=浏览器路径。"); process.exit(2); }
const { default: puppeteer } = await import(join(SKILL, "node_modules", "puppeteer-core", "lib", "esm", "puppeteer", "puppeteer-core.js"));
const glArgs = platform() === "darwin" ? ["--use-angle=metal"] : platform() === "linux" ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 900000,
  args: ["--hide-scrollbars", "--enable-webgl", "--ignore-gpu-blocklist", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", `--window-size=${W},${H}`, ...glArgs] });
let ff = null, code = 0;
const T0 = Date.now();
try {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: DSF });
  await page.setRequestInterception(true);
  page.on("request", async req => {
    const u = req.url(); if (!TILE.test(u)) return req.continue();
    inflight++;
    try { const r = await getTile(u); if (!r) return await req.abort();
      await req.respond({ status: r.status, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": u.includes(".png") || u.includes("terrarium") ? "image/png" : "image/jpeg" }, body: r.body });
    } catch { } finally { inflight--; }
  });
  page.on("console", m => { const s = m.text(); if ((m.type() === "error" || m.type() === "warning") && !/Failed to load resource/.test(s)) console.log("[页面]", s.slice(0, 300)); });
  page.on("pageerror", e => console.log("[页面出错]", e.message));
  await page.goto(`http://127.0.0.1:${PORT}/engine/film.html?film=/project/${encodeURIComponent(basename(filmPath))}&dur=${DUR}`, { waitUntil: "load" });
  const ready = await page.evaluate(() => window.__ready.then(v => ({ ok: true, v })).catch(() => ({ ok: false, e: window.__error })));
  if (!ready.ok) { console.error("film.json 有问题：" + ready.e); code = 3; throw new Error("stop"); }
  const gl = await page.evaluate(() => window.__glinfo);
  console.log(`画布 ${Math.round(W * DSF)}×${Math.round(H * DSF)} · ${FPS} 帧 · 时长 ${DUR.toFixed(1)} 秒 · ${SENT.length} 句 · 显卡 ${gl}`);
  if (/SwiftShader/i.test(gl)) console.log("提示：现在用的是软件渲染，会慢一些。");

  const frame = async t => {
    let to = await page.evaluate(tt => window.seek(tt), t);
    for (let k = 0; k < 3; k++) { let w = 0; while (inflight > 0 && w < 900) { await sleep(50); w++; } to = await page.evaluate(tt => window.settle(tt), t); if (inflight === 0) break; }
    return { img: Buffer.from(await page.screenshot({ type: "jpeg", quality: 95, optimizeForSpeed: true })), to };
  };
  const timeouts = [];
  if (MODE === "probe") {
    for (let t = 0; t <= DUR + 1e-9; t += 0.5) { const r = await page.evaluate(tt => window.info(tt), t);
      const routes = Object.entries(r.routes).map(([id, v]) => `${id} ${v.km}/${v.of}km`).join(" ");
      console.log(`${t.toFixed(1).padStart(5)}s  zoom ${r.cam.zoom.toFixed(2)} pitch ${r.cam.pitch.toFixed(0)} bearing ${r.cam.bearing.toFixed(0)}  中心 ${r.cam.center.map(v => v.toFixed(3)).join(",")}  ${routes}`); }
  } else if (MODE === "stills") {
    const dir = join(OUTDIR, "stills"); mkdirSync(dir, { recursive: true });
    for (const f of readdirSync(dir)) if (/^\d+\.jpg$/.test(f) || f === "联系表.jpg") unlinkSync(join(dir, f));
    const list = opt("stills").split(",").map(s => s.trim()).filter(Boolean), index = [];
    const times = await page.evaluate(L => L.map(x => { try { return T(x); } catch (e) { return null; } }), list);
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      if (times[i] === null) { console.log(`跳过 ${list[i]}：看不懂这个时间`); continue; }
      const { img, to } = await frame(times[i]); if (to) timeouts.push(list[i]);
      n++; const f = join(dir, `${String(n).padStart(2, "0")}.jpg`); writeFileSync(f, img);
      index.push(`${String(n).padStart(2, "0")}.jpg  ${list[i]}  ${times[i].toFixed(2)} 秒`); console.log(`静帧 ${n}：${list[i]}（${times[i].toFixed(2)} 秒）`);
    }
    writeFileSync(join(dir, "index.txt"), index.join("\n") + "\n");
    const cols = Math.min(4, n), rows = Math.ceil(n / cols), sheet = join(dir, "联系表.jpg");
    spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "1", "-i", join(dir, "%02d.jpg"), "-vf", `scale=480:-2,tile=${cols}x${rows}:padding=4:color=0x111111`, "-frames:v", "1", "-q:v", "3", sheet]);
    if (existsSync(sheet)) console.log(`联系表 → ${sheet}`);
  } else {
    const suffix = { preview: "_预览", final: "", "4k": "_4K" }[MODE];
    const silent = join(OUTDIR, `.${NAME}${suffix}_无声.mp4`), out = resolve(opt("out", join(OUTDIR, `${NAME}${suffix}.mp4`)));
    ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-", "-c:v", "libx264", "-preset", MODE === "preview" ? "veryfast" : "medium",
      "-crf", MODE === "4k" ? "18" : MODE === "preview" ? "26" : "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", silent], { stdio: ["pipe", "inherit", "inherit"] });
    const a = +opt("from", 0), b = +opt("to", DUR), N0 = Math.round(a * FPS), N1 = Math.round(b * FPS), t1 = Date.now();
    for (let i = N0; i < N1; i++) {
      const { img, to } = await frame(i / FPS); if (to) timeouts.push((i / FPS).toFixed(2));
      if (!ff.stdin.write(img)) await new Promise(r => ff.stdin.once("drain", r));
      if ((i - N0) % (FPS * 2) === 0 || i === N1 - 1) { const per = (Date.now() - t1) / 1000 / (i - N0 + 1);
        console.log(`  ${i - N0 + 1}/${N1 - N0} 帧 · ${per.toFixed(2)} 秒/帧 · 还要约 ${Math.ceil(per * (N1 - i - 1) / 60)} 分钟 · 瓦片 联网${net} 缓存${hit}`); }
    }
    ff.stdin.end(); await new Promise(r => ff.on("close", r));
    if (AUDIO && a === 0) {
      spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", silent, "-i", AUDIO, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out]);
    } else spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", silent, "-c", "copy", out]);
    try { unlinkSync(silent); } catch { }
    console.log(`成片 → ${out}`);
    if (SENT.length) { // 字幕文件，方便在剪辑软件里改
      const fmt = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = (s % 60).toFixed(3).replace(".", ",").padStart(6, "0"); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${x}`; };
      writeFileSync(join(OUTDIR, `${NAME}.srt`), SENT.map((s, i) => `${i + 1}\n${fmt(s.start)} --> ${fmt(s.end)}\n${s.text.replace(/[，。、；：！？]/g, " ").trim()}\n`).join("\n"));
    }
  }
  console.log(`用时 ${((Date.now() - T0) / 1000).toFixed(0)} 秒 · 瓦片 联网${net} 缓存${hit} 空${empty} 失败${fail}`);
  if (fail) console.log(`有 ${fail} 张瓦片没取到（网络问题），画面可能缺块；重跑一次通常就好。`);
  if (timeouts.length) { console.log(`有 ${timeouts.length} 帧等瓦片超时：${timeouts.slice(0, 10).join(", ")}`); code = 1; }
} catch (e) { if (e.message !== "stop") { console.error("出错：" + e.message); code = code || 1; } }
finally { await browser.close(); server.close(); }
process.exit(code);
