#!/usr/bin/env node
// 自查成片：逐帧找"糊帧"（瓦片没到齐就截了图）和"跳帧"（画面突然跳一下）。
// 用法：node check.mjs 项目/out/片名.mp4
import { spawnSync } from "node:child_process";
const f = process.argv[2]; if (!f) { console.error("用法：node check.mjs 视频文件"); process.exit(2); }
const pr = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate", "-show_entries", "format=duration", "-of", "json", f], { encoding: "utf8" });
const info = JSON.parse(pr.stdout || "{}"), st = (info.streams || [])[0]; if (!st) { console.error("读不了这个视频"); process.exit(2); }
const [a, b] = st.r_frame_rate.split("/").map(Number), fps = a / (b || 1), w = 320, h = Math.round(320 * st.height / st.width / 2) * 2;
const raw = spawnSync("ffmpeg", ["-loglevel", "error", "-i", f, "-vf", `scale=${w}:${h},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 2 * 1024 ** 3 }).stdout;
const N = Math.floor(raw.length / (w * h)), sharp = [], diff = [];
for (let i = 0; i < N; i++) {
  const o = i * w * h; let s = 0, s2 = 0, n = 0, d = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = o + y * w + x, v = 4 * raw[p] - raw[p - 1] - raw[p + 1] - raw[p - w] - raw[p + w]; s += v; s2 += v * v; n++;
    if (i) d += Math.abs(raw[p] - raw[p - w * h]); }
  sharp.push(s2 / n - (s / n) ** 2); diff.push(i ? d / n : 0);
}
const med = (arr, i, r) => { const s = arr.slice(Math.max(0, i - r), i + r + 1).sort((x, y) => x - y); return s[s.length >> 1]; };
const blur = [], jump = [];
for (let i = 0; i < N; i++) { if (sharp[i] < 0.85 * med(sharp, i, 5)) blur.push(i); if (i > 1 && diff[i] > 2.5 * med(diff, i, 5) && diff[i] > 3) jump.push(i); }
const ts = l => l.slice(0, 15).map(i => (i / fps).toFixed(2) + "s").join(", ");
console.log(`${st.width}×${st.height} · ${fps} 帧 · ${(+info.format.duration).toFixed(2)} 秒 · ${N} 帧`);
console.log(blur.length ? `疑似糊帧 ${blur.length} 个：${ts(blur)}` : "没有糊帧");
console.log(jump.length ? `疑似跳帧 ${jump.length} 个：${ts(jump)}（硬切的地方也会算进来，自己看一下是不是故意的）` : "没有跳帧");
process.exit(blur.length || jump.length ? 1 : 0);
