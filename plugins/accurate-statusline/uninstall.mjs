#!/usr/bin/env node
import { uninstall } from "./install.mjs";

try {
  const r = uninstall({ dryRun: process.argv.includes("--dry-run") });
  console.log("已卸载 accurate-statusline");
  if (r.backupPath) console.log(`原配置已备份到：${r.backupPath}`);
} catch (err) {
  console.error(`卸载失败：${err.message}`);
  process.exit(1);
}
