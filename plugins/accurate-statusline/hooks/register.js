// accurate-statusline — Claude Code 原生 Mod 版（需 Claude Code >= 2.1.287）
// 通过 ui.render 的 StatusLine 钩子直接绘制状态栏：不改用户的 settings.json。

const MAX_SEEN_IDS = 4000;

function fmtTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return "0";
  n = Math.round(n);
  if (n >= 1000000) return (n / 1000000).toFixed(2).replace(/\.?0+$/, "") + "M";
  if (n >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  if (n >= 1000) return (n / 1000).toFixed(2).replace(/\.?0+$/, "") + "k";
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

function shortModelName(model) {
  let name = String(model || "");
  if (name.indexOf("/") !== -1) name = name.split("/").pop();
  if (name.length > 26) name = name.slice(0, 25) + "…";
  return name;
}

function shortDirName(cwd) {
  const norm = String(cwd || "").replace(/\\/g, "/").replace(/\/+$/, "");
  if (!norm) return "";
  const segs = norm.split("/").filter(Boolean);
  let out;
  if (/^[A-Za-z]:$/.test(segs[0] || "") && segs.length === 2) {
    out = segs.join("/");
  } else {
    out = segs.slice(-2).join("/") || norm;
  }
  if (out.length > 32) out = "…" + out.slice(-31);
  return out;
}

function parseGitStatus(text) {
  let branch = "";
  let oid = "";
  let dirty = false;
  const lines = String(text || "").split(/\r?\n/);
  for (const line of lines) {
    if (line.indexOf("# branch.head ") === 0) branch = line.slice(14).trim();
    else if (line.indexOf("# branch.oid ") === 0) oid = line.slice(13).trim();
    else if (line && line.charAt(0) !== "#") dirty = true;
  }
  if (branch === "(detached)") {
    branch = /^[0-9a-f]{7,}$/i.test(oid) ? "@" + oid.slice(0, 7) : "";
  }
  if (branch.length > 22) branch = branch.slice(0, 21) + "…";
  return branch ? { branch: branch, dirty: dirty } : null;
}

function accumulateText(text, totals, seenSet, seenOrder) {
  const lines = text.split("\n");
  for (const line of lines) {
    if (!line || line.charCodeAt(0) !== 123) continue;
    if (line.indexOf('"usage"') === -1) continue;
    let d;
    try {
      d = JSON.parse(line);
    } catch (e) {
      continue;
    }
    if (!d || d.type !== "assistant" || !d.message || !d.message.usage) continue;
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
    if (!d.isSidechain && inTok + cc + cr > 0) {
      totals.lastMainInput = inTok + cc + cr;
    }
  }
  while (seenOrder.length > MAX_SEEN_IDS) {
    const evicted = seenOrder.shift();
    seenSet.delete(evicted);
  }
}

function resetTranscript(state, path) {
  state.transcriptPath = path;
  state.transcriptOffset = 0;
  state.partialBytes = new Uint8Array(0);
  state.totals = { input: 0, output: 0, cacheRead: 0, lastMainInput: 0 };
  state.seenSet = new Set();
  state.seenOrder = [];
}

async function refreshGit($, state) {
  if (!state.opts.showGit || !state.cwd) {
    state.git = null;
    return;
  }
  try {
    const r = await $.process.run(
      ["git", "--no-optional-locks", "status", "--porcelain=v2", "--branch", "--untracked-files=normal"],
      {
        cwd: state.cwd,
        timeoutMs: 1500,
        env: { GIT_OPTIONAL_LOCKS: "0" },
      }
    );
    state.git = r && r.exitCode === 0 ? parseGitStatus(r.stdout) : null;
  } catch (e) {
    state.git = null;
  }
}

async function refreshTranscript($, state) {
  const info = await $.session.info().catch(() => null);
  const tp = info && info.transcriptPath;
  if (!tp) return;
  if (tp !== state.transcriptPath) resetTranscript(state, tp);

  const stat = await $.fs.stat(tp).catch(() => null);
  if (!stat || typeof stat.size !== "number") return;

  if (stat.size < state.transcriptOffset) resetTranscript(state, tp);
  if (stat.size <= state.transcriptOffset) return;

  const MAX_READ = 4 * 1024 * 1024;
  let offset = state.transcriptOffset;
  while (offset < stat.size) {
    const len = Math.min(stat.size - offset, MAX_READ);
    const bytesRes = await $.fs.read(tp, { as: "bytes", offset: offset, length: len }).catch(() => null);
    if (!bytesRes || !bytesRes.base64) break;

    const binary = atob(bytesRes.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

    let full = bytes;
    if (state.partialBytes && state.partialBytes.length > 0) {
      full = new Uint8Array(state.partialBytes.length + bytes.length);
      full.set(state.partialBytes, 0);
      full.set(bytes, state.partialBytes.length);
    }

    let lastNl = -1;
    for (let i = full.length - 1; i >= 0; i--) {
      if (full[i] === 10) { lastNl = i; break; }
    }

    if (lastNl < 0) {
      state.partialBytes = full;
    } else {
      const complete = new TextDecoder("utf-8").decode(full.subarray(0, lastNl));
      accumulateText(complete, state.totals, state.seenSet, state.seenOrder);
      state.partialBytes = full.slice(lastNl + 1);
    }
    offset += len;
    state.transcriptOffset = offset;
  }
}

async function refreshUsage($, state) {
  if (state.isScanning) return;
  state.isScanning = true;
  try {
    const cwd = await $.session.cwd().catch(() => "");
    const model = await $.session.model().catch(() => "");
    const usage = await $.session.usage().catch(() => null);

    if (cwd) state.cwd = cwd;
    if (model) state.model = model;
    if (usage && usage.context) {
      if (typeof usage.context.tokens === "number" && usage.context.tokens > 0) {
        state.contextTokens = usage.context.tokens;
      }
      if (usage.context.window > 0) state.contextWindow = usage.context.window;
      if (typeof usage.context.percent === "number") state.contextPercent = usage.context.percent;
    }

    await refreshTranscript($, state);
    await refreshGit($, state);
  } catch (e) {
    // 读取失败不影响渲染
  } finally {
    state.isScanning = false;
  }
}

function requestRedraw($) {
  try {
    const p = $.ui.invalidate("ui.render");
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch (e) {}
}

export function register(on, options) {
  const opts = {
    showModel: true,
    showDir: true,
    showGit: true,
    showContext: true,
    showTokens: true,
    showCache: true,
    showApiTime: true,
    refreshIntervalMs: 3000,
  };
  if (options) {
    for (const k of Object.keys(opts)) {
      if (options[k] !== undefined && options[k] !== null) opts[k] = options[k];
    }
  }

  const state = {
    opts: opts,
    cwd: "",
    model: "",
    git: null,
    contextTokens: 0,
    contextWindow: 0,
    contextPercent: null,
    apiMs: 0,
    transcriptPath: "",
    transcriptOffset: 0,
    partialBytes: new Uint8Array(0),
    totals: { input: 0, output: 0, cacheRead: 0, lastMainInput: 0 },
    seenSet: new Set(),
    seenOrder: [],
    isScanning: false,
  };

  on("session.start", async ($, e, next) => {
    const interval = Math.max(1000, Number(opts.refreshIntervalMs) || 3000);
    $.clock.every(interval, () => {
      refreshUsage($, state).then(() => requestRedraw($)).catch(() => {});
    });
    await refreshUsage($, state);
    return next(e);
  });

  on("turn.step", async function* ($, e, next) {
    const t0 = await $.clock.now();
    try {
      const r = yield* next(e);
      const t1 = await $.clock.now();
      if (t1 > t0) {
        state.apiMs += t1 - t0;
        requestRedraw($);
      }
      return r;
    } catch (err) {
      const t1 = await $.clock.now();
      if (t1 > t0) state.apiMs += t1 - t0;
      throw err;
    }
  });

  on("turn.complete", ($, e, next) => {
    refreshUsage($, state).then(() => requestRedraw($)).catch(() => {});
    return next(e);
  });

  on("tool.call", async ($, e, next) => {
    const res = await next(e);
    refreshUsage($, state).then(() => requestRedraw($)).catch(() => {});
    return res;
  });

  on("ui.render", { component: "StatusLine" }, ($, e, next) => {
    if (e.props && (e.props.text || e.props.isManaged)) return next(e);

    const parts = [];
    const o = state.opts;

    if (o.showModel && state.model) parts.push(shortModelName(state.model));
    if (o.showDir && state.cwd) {
      const d = shortDirName(state.cwd);
      if (d) parts.push(d);
    }
    if (o.showGit && state.git) {
      parts.push(state.git.branch + (state.git.dirty ? "*" : ""));
    }

    const used = state.contextTokens || state.totals.lastMainInput;
    const win = state.contextWindow;
    if (used > 0 && o.showContext) {
      let pct = typeof state.contextPercent === "number" && state.contextPercent >= 0
        ? state.contextPercent
        : (win > 0 ? (used / win) * 100 : null);
      if (pct !== null && win > 0) {
        const calcPct = (used / win) * 100;
        if (Math.abs(calcPct - pct) > 1.5 && pct > 0.05) {
          parts.push("Context " + fmtTokens(used) + " (" + Math.round(pct) + "%)");
        } else {
          parts.push("Context " + fmtTokens(used) + "/" + fmtTokens(win) + " (" + Math.round(pct) + "%)");
        }
      } else {
        parts.push("Context " + fmtTokens(used) + (win > 0 ? "/" + fmtTokens(win) : "") + (pct !== null ? " (" + Math.round(pct) + "%)" : ""));
      }
    }

    const t = state.totals;
    if ((o.showTokens && (t.input > 0 || t.output > 0)) || (o.showCache && t.input > 0)) {
      let s = "";
      if (o.showTokens && (t.input > 0 || t.output > 0)) {
        s = "in " + fmtTokens(t.input) + " out " + fmtTokens(t.output);
      }
      if (o.showCache && t.input > 0) {
        if (s) s += " · ";
        s += "Cache " + Math.round((t.cacheRead / t.input) * 100) + "%";
      }
      parts.push(s);
    }

    if (o.showApiTime && state.apiMs > 0) {
      parts.push("API " + fmtDuration(state.apiMs));
    }

    const text = parts.join(" │ ");
    if (!text) return next(e);
    return next({ ...e, props: { ...e.props, text: text } });
  });
}
