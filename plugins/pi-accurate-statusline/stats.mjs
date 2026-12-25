// 纯函数：token 汇总、格式化与彩色单行排版（不依赖 Pi 运行时，方便单测）

export const TTFT_WINDOW = 20;

// ANSI 转义序列（CSI / OSC 等），宽度计算与截断时跳过
const ANSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

export function stripAnsi(s) {
  return String(s).replace(ANSI_RE, "");
}

function charWidth(ch) {
  const cp = ch.codePointAt(0);
  // 常见全角 / CJK 宽字符按 2 列计算
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

export function fallbackVisibleWidth(s) {
  let w = 0;
  for (const ch of stripAnsi(s)) w += charWidth(ch);
  return w;
}

/** ANSI 安全的截断兜底（支持 CJK 宽字符，行为与 pi-tui truncateToWidth 一致） */
export function fallbackTruncate(s, width, ellipsis = "…") {
  if (fallbackVisibleWidth(s) <= width) return s;
  let out = "";
  let w = 0;
  const budget = Math.max(0, width - 1);
  const tokens = String(s).match(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|./gsu) || [];
  for (const tok of tokens) {
    if (tok.startsWith("\x1b")) {
      out += tok;
      continue;
    }
    const tw = charWidth(tok);
    if (w + tw > budget) break;
    out += tok;
    w += tw;
  }
  return out + (width > 0 ? ellipsis : "");
}

/** 与 Pi 内置 footer 一致的紧凑格式：1.2k / 24k / 1.06M */
export function formatTokens(count) {
  const n = Number(count) || 0;
  if (n < 1000) return String(Math.max(0, Math.round(n)));
  if (n < 10000) return `${(n / 1000).toFixed(1)}k`;
  if (n < 1000000) return `${Math.round(n / 1000)}k`;
  if (n < 10000000) return `${Number((n / 1000000).toFixed(2))}M`;
  return `${Math.round(n / 1000000)}M`;
}

export function formatSeconds(ms) {
  const s = Math.max(0, ms) / 1000;
  return `${s < 10 ? s.toFixed(1) : String(Math.round(s))}s`;
}

export function basenameOf(p) {
  if (!p) return "";
  const parts = String(p).replace(/\\/g, "/").replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] || String(p);
}

/**
 * 汇总当前分支的 token 用量。
 * - assistant 消息：input 不含 cacheRead/cacheWrite（与 Pi 官方口径一致），故输入总量 = input + cacheRead + cacheWrite。
 * - usage 条目（插件上报）、toolResult / compaction / branch_summary 自带的 usage 也计入累计。
 * 同时返回最近一次非零输入对应的 Cache 命中率，口径与 Claude Code 版一致（cacheRead / 总输入）。
 */
export function collectUsage(entries) {
  const t = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, lastInput: 0, lastCacheRead: 0 };

  const add = (u) => {
    if (!u || typeof u !== "object") return;
    const input = Number(u.input) || 0;
    const output = Number(u.output) || 0;
    const cacheRead = Number(u.cacheRead) || 0;
    const cacheWrite = Number(u.cacheWrite) || 0;
    const totalIn = input + cacheRead + cacheWrite;
    t.input += totalIn;
    t.output += output;
    t.cacheRead += cacheRead;
    t.cacheWrite += cacheWrite;
    if (totalIn > 0) {
      t.lastInput = totalIn;
      t.lastCacheRead = cacheRead;
    }
  };

  for (const e of entries || []) {
    if (!e || typeof e !== "object") continue;
    if (e.type === "message" && e.message) {
      if (e.message.role === "assistant") add(e.message.usage);
      else if (e.message.role === "toolResult") add(e.message.usage);
    } else if (e.type === "usage") {
      add(e.usage);
    } else if ((e.type === "compaction" || e.type === "branch_summary") && e.usage) {
      add(e.usage);
    }
  }

  const cachePct = t.input > 0 ? Math.round((t.cacheRead / t.input) * 100) : null;
  return { ...t, cachePct };
}

export function averageTtft(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  return list.reduce((a, b) => a + b, 0) / list.length;
}

/**
 * 拼接彩色状态栏。
 * 颜色沿用 Pi 主题 token：accent（模型）、text（目录/数值）、muted（标签与分隔符）、
 * success / warning / error（Context 与 TTFT 阈值）。
 */
export function buildFooterLine(opts) {
  const {
    theme,
    width,
    cwd,
    branch,
    modelLabel,
    contextTokens,
    contextWindow,
    contextPercent,
    totals,
    ttftList,
    config,
  } = opts;

  const c = { showModel: true, showDir: true, showGit: true, showContext: true, showTokens: true, showCache: true, showTtft: true, ...config };
  const fg = (color, s) => theme.fg(color, s);
  const label = (s) => fg("muted", s);
  const val = (s, color) => (color ? fg(color, s) : fg("text", s));
  const sep = label("  │  ");

  const segments = [];

  if (c.showModel && modelLabel) {
    segments.push(fg("accent", modelLabel));
  }

  const dirPart = c.showDir ? basenameOf(cwd) : "";
  if (dirPart || (c.showGit && branch)) {
    let s = dirPart ? fg("text", dirPart) : "";
    if (c.showGit && branch) s += (s ? " " : "") + fg("accent", `(${branch})`);
    segments.push(s);
  }

  const win = Number(contextWindow) || 0;
  const used = Number(contextTokens) || 0;
  if (c.showContext && (used > 0 || (contextPercent !== null && contextPercent !== undefined))) {
    const pctRaw = typeof contextPercent === "number" ? contextPercent : win > 0 ? (used / win) * 100 : null;
    const pct = pctRaw !== null ? Math.round(pctRaw) : null;
    const color = pct === null ? undefined : pct >= 80 ? "error" : pct >= 50 ? "warning" : "success";
    let text = used > 0 ? formatTokens(used) : "";
    if (win > 0) text += (text ? "/" : "") + formatTokens(win);
    if (pct !== null) text += ` (${pct}%)`;
    segments.push(label("Context ") + val(text, color));
  }

  if (totals) {
    const parts = [];
    if (c.showTokens && (totals.input > 0 || totals.output > 0)) {
      parts.push(label("in ") + val(formatTokens(totals.input)) + label(" out ") + val(formatTokens(totals.output)));
    }
    if (c.showCache && totals.input > 0 && totals.cachePct !== null) {
      parts.push(label("Cache ") + val(`${totals.cachePct}%`));
    }
    if (parts.length) segments.push(parts.join(label(" · ")));
  }

  const avgMs = averageTtft(ttftList);
  if (c.showTtft && avgMs !== null) {
    const color = avgMs < 2000 ? "success" : avgMs < 5000 ? "warning" : "error";
    segments.push(label("TTFT ") + val(formatSeconds(avgMs), color) + label(" (avg)"));
  }

  const line = segments.join(sep);
  if (!line) return "";
  const indent = Math.max(0, Math.min(20, Number(config.indent) || 0));
  const prefix = " ".repeat(indent);
  const truncate = opts.truncate || fallbackTruncate;
  return prefix + truncate(line, Math.max(1, width - indent), "…");
}
