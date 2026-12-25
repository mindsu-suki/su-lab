import test from "node:test";
import assert from "node:assert/strict";
import { buildFooterLine, collectUsage, formatSeconds, formatTokens } from "./stats.mjs";

// 用 [color]...[/] 标记颜色，验证配色逻辑
const theme = {
  fg(color, s) {
    return `\x1b[1m[${color}]${s}[/]\x1b[0m`;
  },
};

test("formatTokens 与 formatSeconds", () => {
  assert.equal(formatTokens(0), "0");
  assert.equal(formatTokens(999), "999");
  assert.equal(formatTokens(1055), "1.1k");
  assert.equal(formatTokens(24500), "25k");
  assert.equal(formatTokens(1060000), "1.06M");
  assert.equal(formatSeconds(1200), "1.2s");
  assert.equal(formatSeconds(15000), "15s");
});

test("collectUsage 累计 input+cacheRead+cacheWrite 作为总输入，Cache 取最近一次", () => {
  const entries = [
    { type: "message", message: { role: "user" } },
    {
      type: "message",
      message: { role: "assistant", usage: { input: 1000, output: 200, cacheRead: 3000, cacheWrite: 500, cost: { total: 99 } } },
    },
    {
      type: "message",
      message: { role: "assistant", usage: { input: 500, output: 300, cacheRead: 4500, cacheWrite: 0, cost: { total: 99 } } },
    },
    { type: "usage", usage: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0 } },
  ];
  const t = collectUsage(entries);
  assert.equal(t.input, 4500 + 5000 + 100);
  assert.equal(t.output, 550);
  // 累计 cacheRead 7500 / 累计总输入 9600 ≈ 78%（与 Claude Code 版口径一致）
  assert.equal(t.cachePct, Math.round(((3000 + 4500) / (4500 + 5000 + 100)) * 100));
});

test("buildFooterLine 标签、配色、无价格与 TTFT 阈值", () => {
  const line = buildFooterLine({
    theme,
    width: 500,
    cwd: "D:\\project\\su-lab",
    branch: "main",
    modelLabel: "Kimi K3.2 Flash",
    contextTokens: 55000,
    contextWindow: 1000000,
    contextPercent: 5.5,
    totals: { input: 100000, output: 20000, cacheRead: 90000, cachePct: 95 },
    ttftList: [1000, 1400],
    config: {},
  });
  const plain = line.replace(/\x1b\[[0-9;]*m/g, "").replace(/\[\/?[a-z]*\]/g, "");
  assert.match(plain, /Kimi K3\.2 Flash/);
  assert.match(plain, /su-lab \(main\)/);
  assert.match(plain, /Context 55k\/1M \(6%\)/);
  assert.match(plain, /in 100k out 20k · Cache 95%/);
  assert.match(plain, /TTFT 1\.2s \(avg\)/);
  assert.ok(!plain.includes("$"));
  assert.match(line, /\[accent\]Kimi K3\.2 Flash/);
  assert.match(line, /\[success\]55k/);
  assert.match(line, /\[success\]1\.2s/);
});

test("左侧默认缩进与自定义 indent", () => {
  const base = {
    theme: { fg: (_c, s) => s },
    width: 200,
    cwd: "D:\\project",
    modelLabel: "Kimi",
    totals: null,
    ttftList: [],
  };
  assert.ok(buildFooterLine({ ...base, config: { indent: 2 } }).startsWith("  Kimi"));
  assert.ok(buildFooterLine({ ...base, config: { indent: 0 } }).startsWith("Kimi"));
  assert.ok(buildFooterLine({ ...base, config: {} }).startsWith("Kimi")); // 未传配置时不缩进
});
