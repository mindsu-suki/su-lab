/**
 * accurate-statusline for Pi (@earendil-works/pi-coding-agent)
 *
 * 显示：模型显示名 │ 目录 (分支) │ Context used/win (%) │ in … out … · Cache …% │ TTFT x.xs (avg)
 * - 不显示价格（第三方网关下价格常失真）与进程墙钟时间
 * - TTFT 为最近 20 次 LLM 请求的真实首 token 等待时间滑动平均
 * - 默认开启，可用 /statusline 切换回 Pi 默认 footer
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { TTFT_WINDOW, buildFooterLine, collectUsage } from "./stats.mjs";

const DEFAULT_CONFIG = {
  enabled: true,
  indent: 2,
  showModel: true,
  showDir: true,
  showGit: true,
  showContext: true,
  showTokens: true,
  showCache: true,
  showTtft: true,
};

const FIRST_CONTENT_EVENTS = new Set([
  "text_delta",
  "thinking_delta",
  "toolcall_delta",
]);

function loadConfig() {
  const cfg = { ...DEFAULT_CONFIG };
  try {
    const agentDir = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
    const file =
      process.env.PI_ACCURATE_STATUSLINE_CONFIG || join(agentDir, "accurate-statusline.json");
    const raw = JSON.parse(readFileSync(file, "utf8"));
    if (raw && typeof raw === "object") Object.assign(cfg, raw);
  } catch {}
  return cfg;
}

export default function accurateStatusline(pi) {
  const config = loadConfig();
  const state = {
    active: config.enabled !== false,
    ttftList: [],
    pendingStart: null,
    lastModelFromEvent: null,
    context: null,
  };

  let activeCtx = null;
  let footerTui = null;

  function requestRender() {
    if (footerTui) {
      try {
        footerTui.requestRender();
      } catch {}
    }
  }

  function modelLabelFor(ctx) {
    const m = ctx?.model || state.lastModelFromEvent;
    if (!m) return "";
    if (m.name && m.name !== m.id) return m.name;
    return m.name || m.id || "";
  }

  function refreshContextUsage() {
    try {
      state.context = activeCtx?.getContextUsage?.() || null;
    } catch {
      state.context = null;
    }
  }

  function applyFooter(ctx) {
    activeCtx = ctx;
    if (!ctx?.hasUI) return;
    if (!state.active) {
      ctx.ui.setFooter(undefined);
      return;
    }
    ctx.ui.setFooter((tui, theme, footerData) => {
      footerTui = tui;
      const unsub = footerData.onBranchChange(() => tui.requestRender());
      let cachedEntries = null;
      let cachedTotals = null;
      return {
        dispose() {
          unsub();
          if (footerTui === tui) footerTui = null;
        },
        invalidate() {
          cachedEntries = null;
        },
        render(width) {
          refreshContextUsage();
          const branchEntries = ctx.sessionManager?.getBranch?.() || [];
          // 会话条目为只读追加数组：引用与长度不变时复用汇总结果，避免每次渲染全量扫描
          if (branchEntries !== cachedEntries || !cachedTotals || branchEntries.length !== cachedTotals._len) {
            cachedEntries = branchEntries;
            cachedTotals = collectUsage(branchEntries);
            cachedTotals._len = branchEntries.length;
          }
          const totals = cachedTotals;
          let contextTokens = state.context?.tokens;
          if (contextTokens === null || contextTokens === undefined) {
            // compaction 后未知，或自定义 provider 未估算时，退回最近一次请求的输入+缓存量
            contextTokens = totals.lastInput;
          }
          const contextWindow = state.context?.contextWindow || ctx.model?.contextWindow || 0;
          const contextPercent =
            state.context?.percent !== null && state.context?.percent !== undefined
              ? state.context.percent
              : contextWindow > 0
                ? (contextTokens / contextWindow) * 100
                : null;

          return [
            buildFooterLine({
              theme,
              width,
              cwd: ctx.cwd,
              branch: footerData.getGitBranch?.() || null,
              modelLabel: modelLabelFor(ctx),
              contextTokens,
              contextWindow,
              contextPercent,
              totals,
              ttftList: state.ttftList,
              config,
            }),
          ];
        },
      };
    });
  }

  // ---- TTFT 测量：before_provider_request 记起点，首个正文/思考/工具增量到达时结算 ----
  pi.on("before_provider_request", () => {
    state.pendingStart = Date.now();
  });

  pi.on("message_update", (event) => {
    if (state.pendingStart === null) return;
    const sub = event.assistantMessageEvent;
    if (!sub) return;
    if (FIRST_CONTENT_EVENTS.has(sub.type) && (sub.type !== "toolcall_delta" || sub.delta)) {
      const ms = Math.max(0, Date.now() - state.pendingStart);
      state.ttftList.push(ms);
      while (state.ttftList.length > TTFT_WINDOW) state.ttftList.shift();
      state.pendingStart = null;
      requestRender();
    }
  });

  const clearPending = () => {
    state.pendingStart = null;
    refreshContextUsage();
    requestRender();
  };
  pi.on("message_end", clearPending);
  pi.on("turn_end", clearPending);
  pi.on("agent_end", clearPending);

  pi.on("session_start", (_event, ctx) => {
    state.lastModelFromEvent = null;
    applyFooter(ctx);
    requestRender();
  });

  pi.on("model_select", (event) => {
    state.lastModelFromEvent = event.model;
    requestRender();
  });

  pi.on("session_shutdown", () => {
    footerTui = null;
  });

  pi.registerCommand("statusline", {
    description: "切换 accurate-statusline 自定义状态栏（开启 / 恢复默认 footer）",
    handler: async (args, ctx) => {
      const arg = String(args || "").trim().toLowerCase();
      if (arg === "on" || arg === "true") state.active = true;
      else if (arg === "off" || arg === "false") state.active = false;
      else state.active = !state.active;

      config.enabled = state.active;
      applyFooter(ctx);
      requestRender();
      ctx.ui.notify(state.active ? "accurate-statusline 已开启" : "已恢复 Pi 默认 footer", "info");
    },
  });
}
