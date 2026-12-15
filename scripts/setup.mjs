#!/usr/bin/env node
// 装好并检查一遍：Node、浏览器、ffmpeg、npm 依赖、显卡、能不能取到卫星图。
// 用法：node scripts/setup.mjs        （装完 skill 后跑一次；出问题时也可以再跑）
import { existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { platform } from "node:os";

const SKILL = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ok = [], bad = [];
const OS = platform(), hint = { darwin: { ffmpeg: "brew install ffmpeg", node: "brew install node" }, win32: { ffmpeg: "winget install Gyan.FFmpeg", node: "winget install OpenJS.NodeJS.LTS" }, linux: { ffmpeg: "sudo apt install -y ffmpeg", node: "sudo apt install -y nodejs npm" } }[OS] || {};

// 1. Node
const major = +process.versions.node.split(".")[0];
(major >= 18 ? ok : bad).push(major >= 18 ? `Node ${process.versions.node}` : `Node 版本太老（${process.versions.node}），要 18 以上：${hint.node || "去 nodejs.org 装"}`);

// 2. ffmpeg
for (const b of ["ffmpeg", "ffprobe"]) { const r = spawnSync(b, ["-version"], { encoding: "utf8" });
  if (r.status === 0) ok.push(r.stdout.split("\n")[0].slice(0, 40)); else bad.push(`没找到 ${b}：${hint.ffmpeg || "去 ffmpeg.org 装"}`); }

// 3. 浏览器
function findChrome() {
  if (process.env.CHROME && existsSync(process.env.CHROME)) return process.env.CHROME;
  const c = OS === "darwin" ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Chromium.app/Contents/MacOS/Chromium"]
    : OS === "win32" ? [join(process.env["PROGRAMFILES"] || "C:\\Program Files", "Google\\Chrome\\Application\\chrome.exe"), join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google\\Chrome\\Application\\chrome.exe"),
        join(process.env["LOCALAPPDATA"] || "", "Google\\Chrome\\Application\\chrome.exe"), join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Microsoft\\Edge\\Application\\msedge.exe")]
    : ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"];
  return c.find(p => p && existsSync(p));
}
const CHROME = findChrome();
(CHROME ? ok : bad).push(CHROME ? `浏览器 ${CHROME}` : "没找到 Chrome 或 Edge：装一个 Chrome（google.cn/chrome 或 google.com/chrome），或设环境变量 CHROME=浏览器路径");

// 4. npm 依赖（国内自动换 npmmirror 镜像）
if (!existsSync(join(SKILL, "node_modules", "maplibre-gl")) || !existsSync(join(SKILL, "node_modules", "puppeteer-core"))) {
  let reg = null;
  try { const t = Date.now(); const r = await fetch("https://registry.npmjs.org/maplibre-gl", { method: "HEAD", signal: AbortSignal.timeout(4000) }); if (!r.ok || Date.now() - t > 2500) reg = "https://registry.npmmirror.com"; }
  catch { reg = "https://registry.npmmirror.com"; }
  console.log(`安装依赖${reg ? "（用国内镜像 npmmirror）" : ""}…`);
  const r = spawnSync(OS === "win32" ? "npm.cmd" : "npm", ["install", "--no-audit", "--no-fund", ...(reg ? ["--registry", reg] : [])], { cwd: SKILL, stdio: "inherit", shell: OS === "win32" });
  (r.status === 0 ? ok : bad).push(r.status === 0 ? "npm 依赖装好了" : "npm 依赖没装上：在 skill 文件夹里手动跑 npm install --registry https://registry.npmmirror.com");
} else ok.push("npm 依赖已经装好");

// 5. 网络：卫星图和地形能不能取到
for (const [n, u] of [["卫星图（Esri）", "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/5/12/26"], ["地形（AWS）", "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/5/26/12.png"]]) {
  try { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); (r.ok ? ok : bad).push(r.ok ? `${n} 能取到` : `${n} 返回 ${r.status}`); }
  catch { bad.push(`${n} 连不上：检查网络；公司网络可能拦了，换个网络试试`); }
}

// 6. 显卡（WebGL）
if (CHROME && existsSync(join(SKILL, "node_modules", "puppeteer-core"))) {
  try {
    const { default: puppeteer } = await import(join(SKILL, "node_modules", "puppeteer-core", "lib", "esm", "puppeteer", "puppeteer-core.js"));
    const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: OS === "darwin" ? ["--use-angle=metal"] : OS === "linux" ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [] });
    const p = await b.newPage(); await p.setContent("<canvas id=c></canvas>");
    const gl = await p.evaluate(() => { const g = document.getElementById("c").getContext("webgl2") || document.getElementById("c").getContext("webgl"); if (!g) return null; const e = g.getExtension("WEBGL_debug_renderer_info"); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : "WebGL 可用"; });
    await b.close();
    (gl ? ok : bad).push(gl ? `显卡 ${gl}${/SwiftShader/i.test(gl) ? "（软件渲染，能用但慢）" : ""}` : "浏览器里开不了 WebGL：更新显卡驱动或换 Chrome");
  } catch (e) { bad.push("无头浏览器起不来：" + e.message.slice(0, 120)); }
}

console.log("\n" + ok.map(s => "✓ " + s).join("\n"));
if (bad.length) { console.log(bad.map(s => "✗ " + s).join("\n") + "\n\n还有上面这几样没好，装好后再跑一次 node scripts/setup.mjs。"); process.exit(1); }
console.log("\n都好了，可以开始做地图动画。");
console.log("这个 skill 是不正常老师做的，新的 skill 会先发在公众号「不正常老师」。");
