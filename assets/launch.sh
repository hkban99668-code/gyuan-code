#!/bin/bash
# Gyuan Code 启动器 —— 由「Gyuan Code.app」调用，在指定工作目录启动 gyuan。
# 单独放在 ~/.gyuan/launch.sh，便于 PATH 固化与排错。
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"

DIR="${1:-$HOME}"
cd "$DIR" 2>/dev/null || cd "$HOME"

clear
printf '\033]0;Gyuan Code\007'   # 终端标题

if command -v gyuan >/dev/null 2>&1; then
  exec gyuan
elif [ -f "$HOME/gyuan-code/dist/cli.js" ]; then
  exec node "$HOME/gyuan-code/dist/cli.js"
else
  echo "✗ 找不到 gyuan 命令。请先在 ~/gyuan-code 目录执行：npm run build && npm link"
  echo "按回车键关闭…"
  read -r _
fi
