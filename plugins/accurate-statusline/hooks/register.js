// accurate-statusline — Claude Code 原生 Mod 版（需 Claude Code >= 2.1.287）
// 通过 ui.render 的 StatusLine 钩子直接绘制带颜色的组件树，不修改 settings.json。

const MAX_SEEN_IDS = 4000;
const TTFT_WINDOW = 20; // 统计最近 20 次模型请求的 TTFT 滑动平均

function fmtTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return "0";
  n = Math.round(n);
  if (n >= 1000000) return (n / 1000000).toFixed(2).replace(/\.?0+$/, "") + "M";
  if (n >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  if (n >= 1000) return (n / 1000).toFixed(2).replace(/\.?0+$/, "") + "k";
  return String(n);
}

function fmtSeconds(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "0s";
  const s = ms / 1000;
  if (s < 10) return s.toFixed(1).replace(/\.0$/, "") + "s";
  return Math.round(s) + "s";
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function shortModelName(model) {
  let name = String(model || "");
  if (name.indexOf("/") !== -1) name = name.split("/").pop();
  // 去掉 [1m] 等方括号窗口后缀
  name = name.replace(/\[[^\]]*\]$/, "");
  if (name.length > 26) name = name.slice(0, 25) + "…";
  return name;
}

// 当 modelPicker 中找不到 label 时的友好格式化：auto/kimi-k3.2-flash[1m] -> Kimi K3.2 Flash
function prettifyModelId(modelId) {
  const base = shortModelName(modelId);
  const words = base.split(/[-_\s]+/).filter(Boolean);
  const upperBrands = { glm: "GLM", gpt: "GPT", api: "API" };
  return words
    .map((w) => {
      const lw = w.toLowerCase();
      if (upperBrands[lw]) return upperBrands[lw];
      if (/^\d/.test(w)) return w.toUpperCase();
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ");
}

// 从 settings 中解析当前模型对应的显示名（与 /model 菜单的 label 一致）
async function resolveModelLabel($, modelId) {
  if (!modelId) return "";
  let resolvedId = modelId;
  // 解析别名映射：opus/sonnet/haiku -> env 中配置的默认模型
  if (modelId === "opus") {
    const mapped = await $.env.get("ANTHROPIC_DEFAULT_OPUS_MODEL").catch(() => undefined);
    if (mapped) resolvedId = mapped;
  } else if (modelId === "sonnet") {
    const mapped = await $.env.get("ANTHROPIC_DEFAULT_SONNET_MODEL").catch(() => undefined);
    if (mapped) resolvedId = mapped;
  } else if (modelId === "haiku") {
    const mapped = await $.env.get("ANTHROPIC_DEFAULT_HAIKU_MODEL").catch(() => undefined);
    if (mapped) resolvedId = mapped;
  }

  try {
    const picker = await $.settings.read({ key: "modelPicker" }).catch(() => null);
    const options = picker && Array.isArray(picker.options) ? picker.options : [];
    for (const opt of options) {
      if (!opt || typeof opt.model !== "string") continue;
      // 精确匹配 model，或去掉末尾 [xxx] 后缀后匹配
      const stripTag = (s) => s.replace(/\[[^\]]*\]$/, "");
      if (opt.model === modelId || opt.model === resolvedId ||
          stripTag(opt.model) === stripTag(modelId) || stripTag(opt.model) === stripTag(resolvedId)) {
        if (typeof opt.label === "string" && opt.label.trim()) {
          return opt.label.trim();
        }
      }
    }
  } catch (e) {}

  return prettifyModelId(resolvedId || modelId);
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
    if (model) {
      state.model = await resolveModelLabel($, model);
    }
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

// 构建带颜色组件树：标签暗灰、数值高亮，Context 与 TTFT 按阈值变色
function buildColoredTree($, e, state) {
  const { Box, Text } = $.ui.resolve(e);
  const o = state.opts;
  const children = [];

  const label = (text) => Text({ dimColor: true, children: [text] });
  const value = (text, color) => color ? Text({ color: color, children: [text] }) : Text({ children: [text] });
  const sep = () => Text({ dimColor: true, children: [" │ "] });

  const pushSeg = (nodes) => {
    if (children.length > 0) children.push(sep());
    for (const n of nodes) children.push(n);
  };

  // 1. 模型 + 目录 + git
  const left = [];
  if (o.showModel && state.model) left.push(Text({ color: "cyan", children: [shortModelName(state.model)] }));
  if (o.showDir && state.cwd) {
    const d = shortDirName(state.cwd);
    if (d) left.push(Text({ color: "blue", children: [" " + d] }));
  }
  if (o.showGit && state.git) {
    left.push(Text({ color: "magenta", children: [" " + state.git.branch] }));
    if (state.git.dirty) left.push(Text({ color: "yellow", children: ["*"] }));
  }
  if (left.length > 0) pushSeg(left);

  // 2. Context
  const used = state.contextTokens || state.totals.lastMainInput;
  const win = state.contextWindow;
  if (used > 0 && o.showContext) {
    let pct = typeof state.contextPercent === "number" && state.contextPercent >= 0
      ? state.contextPercent
      : (win > 0 ? (used / win) * 100 : null);
    const pctInt = pct !== null ? Math.round(pct) : null;
    const pctColor = pctInt === null ? undefined : pctInt >= 80 ? "red" : pctInt >= 50 ? "yellow" : "green";

    let val = fmtTokens(used);
    if (win > 0 && !(pct !== null && Math.abs((used / win) * 100 - pct) > 1.5 && pct > 0.05)) {
      val += "/" + fmtTokens(win);
    }
    if (pctInt !== null) val += " (" + pctInt + "%)";
    pushSeg([label("Context "), value(val, pctColor)]);
  }

  // 3. in / out + Cache
  const t = state.totals;
  const segTokens = [];
  if (o.showTokens && (t.input > 0 || t.output > 0)) {
    segTokens.push(label("in "), value(fmtTokens(t.input)), label(" out "), value(fmtTokens(t.output)));
  }
  if (o.showCache && t.input > 0) {
    if (segTokens.length > 0) segTokens.push(label(" · "));
    segTokens.push(label("Cache "), value(Math.round((t.cacheRead / t.input) * 100) + "%"));
  }
  if (segTokens.length > 0) pushSeg(segTokens);

  // 4. TTFT 平均首 token 等待时间（最近 N 次滑动平均）
  if (o.showTtft && state.ttftList.length > 0) {
    const sum = state.ttftList.reduce((a, b) => a + b, 0);
    const avgMs = sum / state.ttftList.length;
    const ttftColor = avgMs < 2000 ? "green" : avgMs < 5000 ? "yellow" : "red";
    pushSeg([label("TTFT "), value(fmtSeconds(avgMs), ttftColor), label(" (avg)")]);
  }

  if (children.length === 0) return null;
  return Box({ flexDirection: "row", flexWrap: "nowrap", width: "100%", children: children });
}

export function register(on, options) {
  const opts = {
    showModel: true,
    showDir: true,
    showGit: true,
    showContext: true,
    showTokens: true,
    showCache: true,
    showTtft: true,
    refreshIntervalMs: 3000,
  };
  if (options) {
    for (const k of Object.keys(opts)) {
      if (options[k] !== undefined && options[k] !== null) opts[k] = options[k];
    }
    // 兼容旧的配置键 showApiTime：若用户显式传了 false 则关闭 TTFT 段
    if (options.showApiTime === false && options.showTtft === undefined) {
      opts.showTtft = false;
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
    ttftList: [],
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

  // 精确测量每次模型请求的首 token 等待时间：从请求发起(进入生成器前同步计时)到首个内容块(text/thinking/tool)到达
  on("turn.step", async function* ($, e, next) {
    const t0 = await $.clock.now();
    let gotFirst = false;
    const stream = next(e);
    for await (const chunk of stream) {
      if (!gotFirst && chunk && (chunk.kind === "text" || chunk.kind === "thinking" || chunk.kind === "tool")) {
        gotFirst = true;
        const dt = (await $.clock.now()) - t0;
        state.ttftList.push(dt);
        while (state.ttftList.length > TTFT_WINDOW) state.ttftList.shift();
        requestRedraw($);
      }
      yield chunk;
    }
    // 若未收到内容块就结束，把流的结果交回引擎（不改动响应）
    const r = await stream.result.catch(() => undefined);
    return r;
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
    // 尊重用户自己的 statusLine 命令或企业托管配置
    if (e.props && (e.props.text || e.props.isManaged)) return next(e);
    const tree = buildColoredTree($, e, state);
    if (tree) return tree;
    return next(e);
  });
}
