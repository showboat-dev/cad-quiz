#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
host=aliyun
test -s private/CAD-233.html || { echo '请先用 python3 scripts/build_personal.py 生成练习页'; exit 1; }
echo '上传独立题库，保留原站和数据库…'
COPYFILE_DISABLE=1 tar -cf - -C "$PWD/private" CAD-233.html -C "$PWD/scripts" serve_personal.py |
ssh "$host" 'set -eu; umask 077; cd "$HOME/apps/cad-quiz"; test -d site; test -f docker-compose.yml; mkdir -p personal-snpro; cd personal-snpro; tmp=$(mktemp -d ./stage.XXXXXXXX); tar -xf - -C "$tmp"; test -s "$tmp/CAD-233.html"; python3 -m py_compile "$tmp/serve_personal.py"; mv "$tmp/serve_personal.py" .; mv "$tmp/CAD-233.html" .; echo 上传完成'
echo '个人题库只通过 SSH 访问。请保留此终端，按 Ctrl+C 关闭。'
ssh -tt -o ExitOnForwardFailure=yes -L 127.0.0.1:18733:127.0.0.1:18733 "$host" 'cd "$HOME/apps/cad-quiz/personal-snpro" && exec python3 serve_personal.py' |
while IFS= read -r line; do
  line=${line%$'\r'}
  echo "$line"
  case "$line" in http://127.0.0.1:18733/*) open "$line" ;; esac
done
