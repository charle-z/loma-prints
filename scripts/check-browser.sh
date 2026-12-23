set -euo pipefail
test "$(id -u)" -ne 0
test "$(node -p "require('playwright-core/package.json').version")" = '1.66.1'
work="$(mktemp -d)"
mkdir "$work/tools" "$work/suite"
cp -L "$(command -v node)" "$work/tools/node"
cp -aL node_modules/playwright-core "$work/tools/playwright-core"
docker build --tag loma-check -f scripts/Browser.Dockerfile "$work/tools"

trivy image --exit-code 1 --severity HIGH,CRITICAL --scanners vuln --image-src docker loma-check
export PLAYWRIGHT_BROWSERS_PATH="$work/browsers"
pnpm exec playwright install --only-shell chromium firefox webkit
cp -a dist scripts tests node_modules package.json playwright.config.cjs "$work/suite/"
docker run --rm --init --network none --read-only --user "$(id -u):$(id -g)" \
  --cap-drop=ALL --security-opt=no-new-privileges \
  --cpus=2 --memory=2g --memory-swap=2g --pids-limit=512 --shm-size=256m \
  --tmpfs /tmp:rw,exec,nosuid,nodev,size=384m --tmpfs /shop/.local:rw,noexec,nosuid,nodev,size=16m \
  -v "$work/tools/node:/usr/local/bin/node:ro" -v "$JAVA_HOME:/opt/java:ro" \
  -v "$PWD/.local/db:/db:ro" -v "$work/browsers:/browsers:ro" -v "$work/suite:/shop:ro" \
  loma-check --output=/tmp/results
