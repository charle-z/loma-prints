set -euo pipefail
test "$(id -u)" -ne 0
test "$(node -p "require('playwright-core/package.json').version")" = '1.66.1'
work="$(mktemp -d)"
mkdir -p "$work/suite/.local" "$work/suite/node_modules"
docker build --tag loma-check - < scripts/Browser.Dockerfile
docker image inspect --format 'Image size (bytes) {{.Size}}' loma-check

trivy image --exit-code 1 --severity HIGH,CRITICAL --scanners vuln --image-src docker loma-check
export PLAYWRIGHT_BROWSERS_PATH="$work/browsers"
PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu26.04-x64 pnpm exec playwright install --only-shell chromium firefox webkit
cp -a dist scripts tests package.json playwright.config.cjs "$work/suite/"
docker run --rm --init --network none --read-only --user "$(id -u):$(id -g)" \
  --cap-drop=ALL --security-opt=no-new-privileges \
  --cpus=2 --memory=2g --memory-swap=2g --pids-limit=512 --shm-size=256m \
  --tmpfs /tmp:rw,exec,nosuid,nodev,size=384m --tmpfs "/shop/.local:rw,noexec,nosuid,nodev,size=16m,uid=$(id -u),gid=$(id -g),mode=0700" \
  -v "$(realpath "$(command -v node)"):/usr/local/bin/node:ro" -v "$JAVA_HOME:/opt/java:ro" \
  -v "$PWD/.local/db:/db:ro" -v "$work/browsers:/browsers:ro" -v "$work/suite:/shop:ro" \
  -v "$PWD/node_modules:/shop/node_modules:ro" \
  --entrypoint /bin/sh loma-check -ec '
    node scripts/local.cjs node_modules/@playwright/test/cli.js test --output=/tmp/results
    if test -r /sys/fs/cgroup/memory.peak; then
      echo "Peak memory (bytes) $(cat /sys/fs/cgroup/memory.peak)"
    fi'
