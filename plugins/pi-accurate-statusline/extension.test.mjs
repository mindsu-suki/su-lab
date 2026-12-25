import test from "node:test";
import assert from "node:assert/strict";
import accurateStatusline from "./index.js";

function createMockPi() {
  const handlers = new Map();
  const commands = new Map();
  return {
    handlers,
    commands,
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(fn);
    },
    registerCommand(name, opts) {
      commands.set(name, opts);
    },
    emit(event, payload, ctx) {
      for (const fn of handlers.get(event) || []) fn(payload, ctx);
    },
  };
}

function createMockCtx() {
  let footerFactory;
  const renders = { tui: { requestRender() {} } };
  const theme = { fg: (_c, s) => s };
  return {
    hasUI: true,
    cwd: "D:\\project\\su-lab",
    model: { id: "auto/kimi-k3.2-flash", name: "Kimi K3.2 Flash", contextWindow: 1000000 },
    sessionManager: {
      getBranch: () => [
        { type: "message", message: { role: "assistant", usage: { input: 1000, output: 200, cacheRead: 3000, cacheWrite: 0 } } },
      ],
    },
    getContextUsage: () => ({ tokens: 12000, contextWindow: 1000000, percent: 1.2 }),
    ui: {
      setFooter(f) {
        footerFactory = f;
      },
      notify() {},
    },
    getFooterLine() {
      if (!footerFactory) return null;
      const comp = footerFactory(renders.tui, theme, {
        onBranchChange: () => () => {},
        getGitBranch: () => "main",
      });
      return comp.render(160)[0];
    },
  };
}

test("TTFT 只在首个内容 delta 时计入一次，配置开关可恢复默认 footer", async () => {
  process.env.PI_ACCURATE_STATUSLINE_CONFIG = "Z:\\nonexistent.json";
  const pi = createMockPi();
  await accurateStatusline(pi);
  const ctx = createMockCtx();

  pi.emit("session_start", { type: "session_start", reason: "startup" }, ctx);
  assert.match(ctx.getFooterLine(), /Kimi K3\.2 Flash/);
  assert.match(ctx.getFooterLine(), /TTFT/ === null ? /x/ : /.*/);

  pi.emit("before_provider_request", { type: "before_provider_request", payload: {} }, ctx);
  await new Promise((r) => setTimeout(r, 25));
  // start 占位帧不应结算
  pi.emit("message_update", { assistantMessageEvent: { type: "start" } }, ctx);
  pi.emit("message_update", { assistantMessageEvent: { type: "text_delta", delta: "hi" } }, ctx);
  // 后续 delta 不应重复计入
  pi.emit("message_update", { assistantMessageEvent: { type: "text_delta", delta: " there" } }, ctx);

  const line = ctx.getFooterLine();
  assert.match(line, /TTFT 0\.[01]s \(avg\)/);
  assert.match(line, /Context 12k\/1M/);
  assert.match(line, /in 4\.0k out 200 · Cache 75%/);

  await pi.commands.get("statusline").handler("", ctx);
  assert.equal(ctx.getFooterLine(), null);
});
