#!/usr/bin/env node
/**
 * accurate-statusline 一键安装 / 卸载脚本（跨平台，无第三方依赖）
 *
 * 安装：   node install.mjs
 * 卸载：   node install.mjs --uninstall   （或运行 node uninstall.mjs）
 * 预览：   node install.mjs --dry-run     （只打印将要做的修改，不写文件）
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_NAME = "accurate-statusline.js";

export function resolveClaudeDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
}

export function buildStatusCommand(scriptPath) {
  // statusLine.command 由 shell 执行：统一用正斜杠并对含空格路径加双引号，兼容 Windows 与 POSIX。
  const normalized = scriptPath.replace(/\\/g, "/");
  return `node "${normalized}"`;
}

function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    throw new Error(`配置文件不是合法 JSON，已中止（未做任何修改）：${filePath}\n${err.message}`);
  }
}

function backupFile(filePath, dryRun) {
  if (!fs.existsSync(filePath)) return null;
  const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const bakPath = `${filePath}.bak-${ts}`;
  if (!dryRun) fs.copyFileSync(filePath, bakPath);
  return bakPath;
}

export function install({ dryRun = false } = {}) {
  const claudeDir = resolveClaudeDir();
  const settingsPath = path.join(claudeDir, "settings.json");
  const srcScript = path.join(__dirname, "statusline.js");
  const destScript = path.join(claudeDir, SCRIPT_NAME);

  if (!fs.existsSync(srcScript)) {
    throw new Error(`找不到状态栏脚本：${srcScript}`);
  }

  const settings = readJson(settingsPath, {});
  const backupPath = backupFile(settingsPath, dryRun);

  settings.statusLine = { type: "command", command: buildStatusCommand(destScript) };

  if (!dryRun) {
    fs.mkdirSync(claudeDir, { recursive: true });
    fs.copyFileSync(srcScript, destScript);
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n", "utf8");
  }

  return { claudeDir, settingsPath, destScript, backupPath, dryRun };
}

export function uninstall({ dryRun = false } = {}) {
  const claudeDir = resolveClaudeDir();
  const settingsPath = path.join(claudeDir, "settings.json");
  const destScript = path.join(claudeDir, SCRIPT_NAME);

  const settings = readJson(settingsPath, {});
  let backupPath = null;

  if (settings.statusLine && String(settings.statusLine.command || "").includes(SCRIPT_NAME)) {
    backupPath = backupFile(settingsPath, dryRun);
    delete settings.statusLine;
    if (!dryRun) {
      fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n", "utf8");
    }
  }

  if (!dryRun && fs.existsSync(destScript)) {
    fs.unlinkSync(destScript);
  }

  return { claudeDir, settingsPath, destScript, backupPath, dryRun };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  try {
    if (args.includes("--uninstall")) {
      const r = uninstall({ dryRun });
      console.log(dryRun ? "[dry-run] 预览卸载，不写入文件" : "已卸载 accurate-statusline");
      console.log(`  settings.json : ${r.settingsPath}`);
      console.log(`  移除脚本       : ${r.destScript}`);
      if (r.backupPath) console.log(`  配置备份       : ${r.backupPath}`);
    } else {
      const r = install({ dryRun });
      console.log(dryRun ? "[dry-run] 预览安装，不写入文件" : "已安装 accurate-statusline");
      console.log(`  状态栏脚本     : ${r.destScript}`);
      console.log(`  settings.json : ${r.settingsPath}`);
      if (r.backupPath) console.log(`  原配置已备份   : ${r.backupPath}`);
      if (!dryRun) console.log("\n下一次状态栏刷新时自动生效（也可重启 Claude Code）。");
    }
  } catch (err) {
    console.error(`安装失败：${err.message}`);
    process.exit(1);
  }
}
