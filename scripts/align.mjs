#!/usr/bin/env node
// 配音切句：找出每句台词在配音里的开始和结束时间，写成 timings.json。
// 用法：node align.mjs 项目/voice.mp3 项目/script.txt [--out 项目/timings.json]
// script.txt 一句一行；如果是一整段，就按句号、问号、感叹号切。
// 原理：ffmpeg 找出配音里的停顿 → 按每句字数估计句子大概在哪儿断 → 在停顿里挑最接近的（保证顺序）。
// 所以配音时每句之间停半秒最稳。停顿不够时，缺的边界按字数比例估，并在表里标"估"。
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve, dirname, join } from "node:path";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const [audio, script] = args.filter(a => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--out");
if (!audio || !script) { console.error("用法：node align.mjs 配音文件 台词.txt [--out timings.json]"); process.exit(2); }
const out = resolve(opt("out", join(dirname(resolve(script)), "timings.json")));

let lines = readFileSync(script, "utf8").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
if (lines.length === 1) lines = lines[0].match(/[^。！？!?]+[。！？!?]?/g).map(s => s.trim()).filter(Boolean);
const chars = s => s.replace(/[，。、；：！？,.;:!?“”"'（）()\s…—-]/g, "").length || 1;

const dur = parseFloat(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", audio], { encoding: "utf8" }).stdout);
if (!dur) { console.error("读不出配音长度，检查文件和 ffmpeg"); process.exit(2); }
function silences(noise, d) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-i", audio, "-af", `silencedetect=noise=${noise}dB:d=${d}`, "-f", "null", "-"], { encoding: "utf8" });
  const s = [], txt = r.stderr; let m, cur = null; const re = /silence_(start|end): ([\d.]+)/g;
  while ((m = re.exec(txt))) { if (m[1] === "start") cur = +m[2]; else if (cur !== null) { s.push([cur, +m[2]]); cur = null; } }
  if (cur !== null) s.push([cur, dur]); return s;
}
const N = lines.length;
let S = [], used = null;
for (const [n, d] of [[-35, 0.22], [-32, 0.18], [-38, 0.18], [-30, 0.14]]) { S = silences(n, d); used = [n, d]; if (S.filter(x => x[0] > 0.05 && x[1] < dur - 0.05).length >= N - 1) break; }
const lead = S.length && S[0][0] <= 0.05 ? S.shift()[1] : 0;
const trail = S.length && S[S.length - 1][1] >= dur - 0.05 ? S.pop()[0] : dur;
// 期望的句间边界
const cum = []; let acc = 0; const tot = lines.reduce((a, l) => a + chars(l), 0);
for (let i = 0; i < N - 1; i++) { acc += chars(lines[i]); cum.push(lead + (trail - lead) * acc / tot); }
// 动态规划：从 M 个停顿里按顺序挑 N-1 个，让停顿中点离期望边界的距离之和最小；长停顿稍微优先
const M = S.length, mid = S.map(s => (s[0] + s[1]) / 2), len = S.map(s => s[1] - s[0]);
const pick = new Array(N - 1).fill(-1);
if (N > 1 && M >= N - 1) {
  const INF = 1e18, dp = Array.from({ length: N - 1 }, () => new Array(M).fill(INF)), bk = Array.from({ length: N - 1 }, () => new Array(M).fill(-1));
  const cost = (k, j) => Math.abs(mid[j] - cum[k]) - Math.min(len[j], 1.2) * 0.6;
  for (let j = 0; j < M; j++) dp[0][j] = cost(0, j);
  for (let k = 1; k < N - 1; k++) { let best = INF, bj = -1;
    for (let j = k; j < M; j++) { if (dp[k - 1][j - 1] < best) { best = dp[k - 1][j - 1]; bj = j - 1; } if (best < INF) { dp[k][j] = best + cost(k, j); bk[k][j] = bj; } } }
  let j = -1, b = INF; for (let x = 0; x < M; x++) if (dp[N - 2][x] < b) { b = dp[N - 2][x]; j = x; }
  for (let k = N - 2; k >= 0; k--) { pick[k] = j; j = bk[k][j]; }
}
const T = [];
for (let i = 0; i < N; i++) {
  const est = (i > 0 && pick[i - 1] < 0) || (i < N - 1 && pick[i] < 0);
  const start = i === 0 ? lead : pick[i - 1] >= 0 ? S[pick[i - 1]][1] : cum[i - 1];
  const end = i === N - 1 ? trail : pick[i] >= 0 ? S[pick[i]][0] : cum[i];
  T.push({ i: i + 1, text: lines[i], start: +start.toFixed(3), end: +end.toFixed(3), ...(est ? { estimated: true } : {}) });
}
writeFileSync(out, JSON.stringify(T, null, 1));
console.log(`配音 ${dur.toFixed(2)} 秒，${N} 句，找到 ${M} 处停顿（阈值 ${used[0]}dB / ${used[1]}s）→ ${out}`);
let warn = 0;
for (const x of T) { const d = x.end - x.start, cps = chars(x.text) / Math.max(d, 0.01), odd = cps < 2.5 || cps > 8;
  if (odd || x.estimated) warn++;
  console.log(`s${String(x.i).padEnd(3)} ${x.start.toFixed(2).padStart(6)}–${x.end.toFixed(2).padStart(6)}  ${cps.toFixed(1)}字/秒${x.estimated ? " 估" : ""}${odd ? " ←语速不对，可能切错" : ""}  ${x.text}`); }
if (warn) console.log(`\n有 ${warn} 句可能不准。最稳的办法：配音时每句之间停半秒，重新录或重新生成一次。`);
