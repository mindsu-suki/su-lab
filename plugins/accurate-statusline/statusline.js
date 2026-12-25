#!/usr/bin/env node
// Claude Code status line — accurate-only edition.
// 模型/路径/git │ Context 占用/窗口 (百分比) │ in 输入 out 输出 · Cache 命中率 │ API 耗时
// 只读 Claude Code 自身 stdin 与 transcript_path，不访问任何外部工具或网关。

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const MAX_SEEN_IDS = 4000; // 只需要覆盖相邻的流式分片行，避免缓存无限膨胀

// ---------- 基础工具 ----------
function fmtTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return "0";
  n = Math.round(n);
  if (n >= 1_000_000) {
    const v = (n / 1_000_000).toFixed(2).replace(/\.?0+$/, "");
    return v + "M";
  }
  if (n >= 10_000) {
    return (n / 1_000).toFixed(1).replace(/\.0$/, "") + "k";
  }
  if (n >= 1_000) {
    return (n / 1_000).toFixed(2).replace(/\.?0+$/, "") + "k";
  }
  return String(n);
}

function fmtDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const s = Math.round(ms / 1000);
  if (s < 60) return s + "s";
  if (s < 3600) return Math.floor(s / 60) + "m" + String(s % 60).padStart(2, "0") + "s";
  return Math.floor(s / 3600) + "h" + String(Math.floor((s % 3600) / 60)).padStart(2, "0") + "m";
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// ---------- 颜色（克制配色，NO_COLOR / TERM=dumb 时自动关闭） ----------
const useColor =
  !process.env.NO_COLOR &&
  process.env.TERM !== "dumb" &&
  process.env.CLICOLOR !== "0";
const C = useColor
  ? {
      reset: "\x1b[0m",
      dim: "\x1b[90m",
      text: "\x1b[37m",
      model: "\x1b[36m",
      dir: "\x1b[94m",
      branch: "\x1b[35m",
      dirty: "\x1b[33m",
      green: "\x1b[32m",
      yellow: "\x1b[33m",
      red: "\x1b[31m",
    }
  : new Proxy({}, { get: () => "" });

function colored(color, text) {
  return color ? color + text + C.reset : text;
}

// ---------- Git 信息 ----------
function getGitInfo(cwd) {
  if (!cwd) return null;
  try {
    const out = execFileSync(
      "git",
      ["--no-optional-locks", "-C", cwd, "status", "--porcelain=v2", "--branch", "--untracked-files=normal"],
      {
        encoding: "utf8",
        timeout: 800,
        stdio: ["ignore", "pipe", "ignore"],
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
        windowsHide: true,
      }
    );
    let branch = "";
    let oid = "";
    let dirty = false;
    for (const line of out.split(/\r?\n/)) {
      if (line.startsWith("# branch.head ")) branch = line.slice(14).trim();
      else if (line.startsWith("# branch.oid ")) oid = line.slice(13).trim();
      else if (line && !line.startsWith("#")) dirty = true;
    }
    if (branch === "(detached)") {
      branch = /^[0-9a-f]{7,}$/i.test(oid) ? "@" + oid.slice(0, 7) : "";
    }
    if (branch.length > 22) branch = branch.slice(0, 21) + "…";
    return branch ? { branch, dirty } : null;
  } catch {
    return null;
  }
}

// ---------- 会话累计 token（按 message.id 去重 + 增量读取 transcript） ----------
function emptyTotals() {
  return { input: 0, output: 0, cacheRead: 0, cacheCreation: 0, lastMainInput: 0 };
}

function scanTranscript(transcriptPath) {
  const result = { totals: emptyTotals(), size: 0, seen: [] };
  if (!transcriptPath) return result;

  let stat;
  try {
    stat = fs.statSync(transcriptPath);
  } catch {
    return result;
  }
  result.size = stat.size;

  let cacheFile = "";
  let state = { size: 0, totals: emptyTotals(), seen: [] };
  try {
    const hash = crypto.createHash("sha1").update(transcriptPath).digest("hex").slice(0, 16);
    cacheFile = path.join(os.tmpdir(), `cc-statusline-${hash}.json`);
    const raw = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    if (raw && typeof raw.size === "number" && raw.size <= stat.size && raw.totals && Array.isArray(raw.seen)) {
      state = raw;
    }
  } catch {
    // 无缓存或缓存损坏：从头扫
  }

  const startOffset = state.size;
  if (startOffset >= stat.size) return { totals: state.totals, size: state.size, seen: state.seen };

  let fd;
  try {
    fd = fs.openSync(transcriptPath, "r");
    const len = stat.size - startOffset;
    const buf = Buffer.alloc(len);
    const bytesRead = fs.readSync(fd, buf, 0, len, startOffset);
    fs.closeSync(fd);
    fd = undefined;

    const text = buf.slice(0, bytesRead).toString("utf8");
    const lastNl = text.lastIndexOf("\n");
    if (lastNl < 0) {
      // 新数据还没形成完整的一行，等下次再读
      return { totals: state.totals, size: state.size, seen: state.seen };
    }

    const completeText = text.slice(0, lastNl);
    const consumedBytes = Buffer.byteLength(completeText + "\n", "utf8");

    const seenSet = new Set(state.seen);
    const totals = { ...state.totals };
    const seenOrder = [...state.seen];

    for (const line of completeText.split("\n")) {
      if (!line || line.charCodeAt(0) !== 123 /* '{' */) continue;
      // 快速过滤掉绝大多数不含 usage 的行，避免全量 JSON.parse 拖慢
      if (line.indexOf('"usage"') === -1) continue;
      let d;
      try {
        d = JSON.parse(line);
      } catch {
        continue;
      }
      if (d.type !== "assistant" || !d.message || !d.message.usage) continue;
      const id = d.message.id || d.uuid;
      if (id) {
        if (seenSet.has(id)) continue;
        seenSet.add(id);
        seenOrder.push(id);
      }
      const u = d.message.usage;
      const inTok = num(u.input_tokens);
      const outTok = num(u.output_tokens);
      const cc = num(u.cache_creation_input_tokens);
      const cr = num(u.cache_read_input_tokens);
      totals.input += inTok + cc + cr;
      totals.output += outTok;
      totals.cacheRead += cr;
      totals.cacheCreation += cc;
      if (!d.isSidechain) {
        const ctxNow = inTok + cc + cr;
        if (ctxNow > 0) totals.lastMainInput = ctxNow;
      }
    }

    while (seenOrder.length > MAX_SEEN_IDS) {
      const evicted = seenOrder.shift();
      seenSet.delete(evicted);
    }

    result.totals = totals;
    result.size = startOffset + consumedBytes;
    result.seen = seenOrder;

    if (cacheFile) {
      try {
        fs.writeFileSync(cacheFile, JSON.stringify({ size: result.size, totals: result.totals, seen: result.seen }));
      } catch {
        // 临时目录不可写不影响主流程
      }
    }
  } catch {
    // 读取失败时返回已累计的部分
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }

  return result;
}

// ---------- 显示开关（默认全开，设环境变量为 0/false/no/off 可关闭对应段） ----------
function sectionEnabled(key) {
  const v = String(process.env[key] ?? "1").trim().toLowerCase();
  return !(v === "0" || v === "false" || v === "no" || v === "off");
}

// ---------- 主流程 ----------
function buildLine(d) {
  const sections = [];
  const sep = colored(C.dim, " │ ");

  // 1. 模型 + 目录 + git
  const leftParts = [];
  let modelName = sectionEnabled("STATUSLINE_SHOW_MODEL")
    ? (d.model && (d.model.display_name || d.model.id)) || ""
    : "";
  if (modelName.includes("/")) modelName = modelName.split("/").pop();
  if (modelName.length > 26) modelName = modelName.slice(0, 25) + "…";
  if (modelName) leftParts.push(colored(C.model, modelName));

  const cwd =
    (d.workspace && (d.workspace.current_dir || d.workspace.project_dir)) ||
    d.cwd ||
    "";
  if (cwd && (sectionEnabled("STATUSLINE_SHOW_DIR") || sectionEnabled("STATUSLINE_SHOW_GIT"))) {
    const norm = String(cwd).replace(/\\/g, "/").replace(/\/+$/, "");
    if (sectionEnabled("STATUSLINE_SHOW_DIR")) {
      const segs = norm.split("/").filter(Boolean);
      let shortDir;
      if (/^[A-Za-z]:$/.test(segs[0] || "") && segs.length === 2) {
        shortDir = segs.join("/"); // 例如 D:/project，保留盘符避免同名目录混淆
      } else {
        shortDir = segs.slice(-2).join("/") || norm;
      }
      if (shortDir.length > 32) shortDir = "…" + shortDir.slice(-31);
      leftParts.push(colored(C.dir, shortDir));
    }

    const git = sectionEnabled("STATUSLINE_SHOW_GIT") ? getGitInfo(cwd) : null;
    if (git) {
      const branchText =
        colored(C.branch, git.branch) + (git.dirty ? colored(C.dirty, "*") : "");
      leftParts.push(branchText);
    }
  }
  if (leftParts.length) sections.push(leftParts.join(" "));

  // 2. 当前上下文占用（分子/分母/百分比强制自洽）
  const ctx = d.context_window || {};
  let used = num(ctx.total_input_tokens);
  const totalsInfo = scanTranscript(d.transcript_path);

  if (!used && ctx.current_usage) {
    const cu = ctx.current_usage;
    used = num(cu.input_tokens) + num(cu.cache_creation_input_tokens) + num(cu.cache_read_input_tokens);
  }
  if (!used) used = totalsInfo.totals.lastMainInput;

  let winSize = num(ctx.context_window_size);
  let pct = Number(ctx.used_percentage);
  if (!Number.isFinite(pct) || pct < 0) pct = null;

  if (used > 0 && sectionEnabled("STATUSLINE_SHOW_CONTEXT")) {
    // 若 used_percentage 与 used/winSize 不一致（例如分母按自动压缩窗口算），
    // 反推有效分母，保证 "占用/窗口 (百分比)" 三者永远一致。
    if (pct !== null && winSize > 0) {
      const calcPct = (used / winSize) * 100;
      if (Math.abs(calcPct - pct) > 1.5 && pct > 0.05) {
        winSize = Math.round(used / (pct / 100) / 1000) * 1000;
      }
    }
    if (winSize > 0 && pct === null) pct = (used / winSize) * 100;

    const pctRounded = pct !== null ? Math.round(pct) : null;
    const pctColor =
      pctRounded === null
        ? C.text
        : pctRounded >= 80
          ? C.red
          : pctRounded >= 50
            ? C.yellow
            : C.green;

    let val = fmtTokens(used);
    if (winSize > 0) val += "/" + fmtTokens(winSize);
    if (pctRounded !== null) val += ` (${pctRounded}%)`;
    sections.push(colored(C.dim, "Context ") + colored(pctColor, val));
  }

  // 3. 会话真实累计输入/输出 + 缓存命中率（来自 transcript 按 message.id 去重统计）
  const showTokens = sectionEnabled("STATUSLINE_SHOW_TOKENS");
  const showCache = sectionEnabled("STATUSLINE_SHOW_CACHE");
  const t = totalsInfo.totals;
  if ((showTokens && (t.input > 0 || t.output > 0)) || (showCache && t.input > 0)) {
    let line = "";
    if (showTokens && (t.input > 0 || t.output > 0)) {
      line =
        colored(C.dim, "in ") + colored(C.text, fmtTokens(t.input)) +
        " " +
        colored(C.dim, "out ") + colored(C.text, fmtTokens(t.output));
    }
    if (showCache && t.input > 0) {
      if (line) line += colored(C.dim, " · ");
      line += colored(C.dim, "Cache ") + colored(C.text, Math.round((t.cacheRead / t.input) * 100) + "%");
    }
    sections.push(line);
  }

  // 4. 模型 API 实际耗时（不含挂机和等待输入的时间）
  if (sectionEnabled("STATUSLINE_SHOW_API")) {
    const cost = d.cost || {};
    const apiMs =
      cost.total_api_duration_ms !== undefined
        ? Number(cost.total_api_duration_ms)
        : d.total_api_duration_ms !== undefined
          ? Number(d.total_api_duration_ms)
          : NaN;
    if (Number.isFinite(apiMs) && apiMs > 0) {
      sections.push(colored(C.dim, "API ") + colored(C.text, fmtDuration(apiMs)));
    }
  }

  return sections.join(sep);
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
  let data = {};
  try {
    data = JSON.parse(raw);
  } catch {}
  try {
    process.stdout.write(buildLine(data));
  } catch {
    // 状态栏绝不能因为异常打断主程序
  }
});
