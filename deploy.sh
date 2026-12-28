#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/root/ring_music"
SERVICE="ring-music"
BRANCH="${1:-$(git -C "$APP_DIR" rev-parse --abbrev-ref HEAD)}"
HEALTH_URL="http://127.0.0.1:3101/api/songs"

cd "$APP_DIR"
PREV_COMMIT="$(git rev-parse HEAD)"

if [ -n "$(git status --porcelain)" ]; then
  echo "工作区有未提交改动，请先处理后再部署："
  git status --short
  exit 1
fi

echo "==> 拉取 $BRANCH"
git fetch origin "$BRANCH"
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"

echo "==> 运行测试"
if ! node --test; then
  echo "测试失败，回滚到 $PREV_COMMIT"
  git reset --hard "$PREV_COMMIT"
  exit 1
fi

echo "==> 重启 $SERVICE"
systemctl restart "$SERVICE"

for i in $(seq 1 10); do
  if curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null; then
    echo "部署成功：$(git rev-parse --short HEAD)"
    exit 0
  fi
  sleep 1
done

echo "健康检查失败，回滚到 $PREV_COMMIT"
git reset --hard "$PREV_COMMIT"
systemctl restart "$SERVICE"
exit 1
