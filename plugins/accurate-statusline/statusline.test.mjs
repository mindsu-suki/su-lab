import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { install, uninstall } from "./install.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(__dirname, "statusline.js");

function runStatusline(payload, env = {}) {
  return execFileSync(process.execPath, [SCRIPT], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1", ...env },
  });
}

function writeTranscript(lines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asl-test-"));
  const file = path.join(dir, "session.jsonl");
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n", "utf8");
  return { file, dir };
}

const assistant = (id, usage, extra = {}) => ({
  type: "assistant",
  message: { id, usage, model: "test-model" },
  ...extra,
});

test("空输入 / 无效 JSON 不崩溃且不输出垃圾", () => {
  assert.equal(runStatusline({}), "");
  const out = execFileSync(process.execPath, [SCRIPT], {
    input: "not-json{{{",
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  });
  assert.equal(out, "");
});

test("默认不显示价格，不画进度条方块，按 Context / in / out / Cache 格式输出", () => {
  const { file } = writeTranscript([
    assistant("m1", { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 9000, cache_creation_input_tokens: 0 }),
    assistant("m2", { input_tokens: 500, output_tokens: 200, cache_read_input_tokens: 9500, cache_creation_input_tokens: 0 }),
  ]);

  const out = runStatusline({
    model: { display_name: "Kimi K3.2 Flash", id: "group/kimi-k3.2-flash" },
    workspace: { current_dir: "D:\\project", project_dir: "D:\\project" },
    context_window: {
      total_input_tokens: 10000,
      total_output_tokens: 200, // 旧版误用的“最后一轮输出”，新状态栏不应把它当累计
      context_window_size: 200000,
      used_percentage: 5,
    },
    cost: {
      total_cost_usd: 12.34,
      total_duration_ms: 999000,
      total_api_duration_ms: 45000,
    },
    transcript_path: file,
  });

  assert.ok(!out.includes("$"), `不应包含价格: ${out}`);
  assert.ok(!out.includes("█") && !out.includes("░"), `不应包含方块进度条: ${out}`);
  assert.ok(out.includes("Context 10k/200k (5%)"), `Context 段不正确: ${out}`);
  // 累计 in = (1000+9000) + (500+9500) = 20000 -> 20k；累计 out = 100 + 200 = 300
  assert.ok(out.includes("in 20k out 300"), `in/out 应为累计去重值而非最后一轮: ${out}`);
  // cacheRead = 18500 / 20000 = 92.5% -> 93%
  assert.ok(out.includes("Cache 93%"), `Cache 命中率不正确: ${out}`);
  assert.ok(out.includes("API 45s"), `应显示 API 耗时而非总墙钟时间: ${out}`);
  assert.ok(!out.includes("999") && !out.includes("16m"), `不应显示墙钟总时长: ${out}`);
});

test("同一 message.id 的多行流式分片（thinking / tool_use）只计一次", () => {
  const { file } = writeTranscript([
    assistant("dup", { input_tokens: 100, output_tokens: 500, cache_read_input_tokens: 1000 }),
    assistant("dup", { input_tokens: 100, output_tokens: 500, cache_read_input_tokens: 1000 }),
    assistant("dup", { input_tokens: 100, output_tokens: 500, cache_read_input_tokens: 1000 }),
  ]);

  const out = runStatusline({
    model: { display_name: "Test" },
    context_window: { total_input_tokens: 1100, context_window_size: 200000, used_percentage: 1 },
    transcript_path: file,
  });
  // 若重复计数会是 in 3.3k out 1.5k；正确应为 in 1.1k out 500
  assert.ok(out.includes("in 1.1k out 500"), `重复消息未被去重: ${out}`);
});

test("transcript 末尾未写完的半行不会被错误计入，下次增量读取时补回", () => {
  const line1 = JSON.stringify(assistant("a", { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 0 })) + "\n";
  const line2 = JSON.stringify(assistant("b", { input_tokens: 200, output_tokens: 20, cache_read_input_tokens: 0 })) + "\n";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asl-partial-"));
  const file = path.join(dir, "partial.jsonl");
  fs.writeFileSync(file, line1 + line2.slice(0, 40), "utf8"); // 只写 line2 的前 40 字节

  const payload = {
    model: { display_name: "Test" },
    context_window: { total_input_tokens: 100, context_window_size: 200000 },
    transcript_path: file,
  };
  const first = runStatusline(payload);
  assert.ok(first.includes("in 100 out 10"), `第一次不应计入半行: ${first}`);

  // 补全第二行
  fs.appendFileSync(file, line2.slice(40), "utf8");
  const second = runStatusline(payload);
  assert.ok(second.includes("in 300 out 30"), `补全后应增量计入第二行且不重复第一行: ${second}`);
});

test("路径、模型名、颜色开关等边界情况正常", () => {
  // 带斜杠模型 ID 只显示最后一段
  const out = runStatusline({
    model: { display_name: "auto/kimi-k3.2-flash" },
    workspace: { current_dir: "D:\\work\\my-app" },
    context_window: { total_input_tokens: 80000, context_window_size: 200000, used_percentage: 40 },
  });
  assert.ok(out.includes("kimi-k3.2-flash") && !out.includes("auto/kimi"), out);
  assert.ok(out.includes("my-app"), out);
  assert.ok(out.includes("(40%)"), out);

  // 高占用 >=80% 时带红色 ANSI 码（未设置 NO_COLOR）
  const coloredOut = runStatusline(
    {
      model: { display_name: "M" },
      context_window: { total_input_tokens: 180000, context_window_size: 200000, used_percentage: 90 },
    },
    { NO_COLOR: "" }
  );
  assert.ok(coloredOut.includes("\x1b[31m"), `>=80% 应为红色: ${JSON.stringify(coloredOut)}`);
});

test("安装与卸载使用独立配置目录，备份原 settings 且不污染其他设置", () => {
  const fakeClaude = fs.mkdtempSync(path.join(os.tmpdir(), "asl-claude-dir-"));
  const settingsPath = path.join(fakeClaude, "settings.json");
  fs.writeFileSync(
    settingsPath,
    JSON.stringify({ model: "keep-me", statusLine: { type: "command", command: "old.sh" } }),
    "utf8"
  );

  const prev = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = fakeClaude;
  try {
    const r = install();
    assert.ok(fs.existsSync(r.backupPath), "安装必须备份原 settings.json");
    const after = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    assert.equal(after.model, "keep-me", "不能破坏 settings.json 中的其他字段");
    assert.ok(after.statusLine.command.includes("accurate-statusline.js"));
    assert.ok(fs.existsSync(r.destScript));

    uninstall();
    const removed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    assert.equal(removed.model, "keep-me");
    assert.equal(removed.statusLine, undefined, "卸载后应移除我们自己的 statusLine 配置");
    assert.ok(!fs.existsSync(r.destScript));
  } finally {
    if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = prev;
    fs.rmSync(fakeClaude, { recursive: true, force: true });
  }
});

test("环境变量开关可独立隐藏各模块，默认行为不受影响", () => {
  const payload = {
    model: { display_name: "Kimi K3.2 Flash" },
    workspace: { current_dir: "D:\\project\\demo" },
    context_window: { total_input_tokens: 20000, context_window_size: 200000, used_percentage: 10 },
    cost: { total_api_duration_ms: 12000 },
  };
  const all = runStatusline(payload);
  assert.ok(all.includes("Kimi K3.2 Flash") && all.includes("Context") && all.includes("API 12s"));

  const partial = runStatusline(payload, {
    STATUSLINE_SHOW_MODEL: "0",
    STATUSLINE_SHOW_DIR: "false",
    STATUSLINE_SHOW_API: "off",
  });
  assert.ok(!partial.includes("Kimi K3.2 Flash"));
  assert.ok(!partial.includes("demo"));
  assert.ok(!partial.includes("API "));
  assert.ok(partial.includes("Context 20k/200k (10%)"));
});
