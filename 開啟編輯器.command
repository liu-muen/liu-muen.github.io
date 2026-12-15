#!/bin/bash
# 雙擊這個檔案即可啟動網站編輯器(Double-click to start the site editor).
# 資料夾搬到別處也能用:它會自動切換到自己所在的資料夾。

cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

PORT="${PORT:-4174}"
URL="http://localhost:$PORT"

pause() { read -n 1 -s -r -p "按任意鍵關閉視窗…"; echo; }

if ! command -v node >/dev/null 2>&1; then
  echo "找不到 Node.js。請先到 https://nodejs.org 安裝 LTS 版本,再重新雙擊。"
  pause
  exit 1
fi

# 已經在執行就不再重複啟動,直接開啟瀏覽器
if curl -s -o /dev/null --max-time 2 "$URL/"; then
  echo "編輯器已在執行,直接開啟瀏覽器:$URL"
  open "$URL"
  exit 0
fi

echo "正在啟動網站編輯器…"
echo "要關閉編輯器:在這個視窗按 Ctrl+C,再關閉視窗。"
echo
exec node scripts/admin.mjs
