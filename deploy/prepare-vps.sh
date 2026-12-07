#!/usr/bin/env bash
set -euo pipefail
BASE=/opt/demo-panel
test "$(readlink -m "$BASE")" = /opt/demo-panel
if ! id demo-panel >/dev/null 2>&1; then
  useradd --system --home-dir "$BASE" --shell /usr/sbin/nologin demo-panel
fi
install -d -m 755 "$BASE" "$BASE/runtime" "$BASE/app" "$BASE/data/mongodb"
install -d -m 700 -o demo-panel -g demo-panel "$BASE/.secrets" "$BASE/.pm2" "$BASE/.cache"
if [ ! -x "$BASE/runtime/node/bin/node" ]; then
  cd "$BASE/runtime"
  curl --fail --location --max-time 180 -o node.tar.xz https://nodejs.org/dist/v24.14.0/node-v24.14.0-linux-x64.tar.xz
  curl --fail --location --max-time 60 -o SHASUMS256.txt https://nodejs.org/dist/v24.14.0/SHASUMS256.txt
  grep ' node-v24.14.0-linux-x64.tar.xz$' SHASUMS256.txt | sed 's/node-v24.14.0-linux-x64.tar.xz/node.tar.xz/' | sha256sum --check -
  install -d node
  tar -xJf node.tar.xz --strip-components=1 -C node
fi
chown -R demo-panel:demo-panel "$BASE/runtime" "$BASE/app"
"$BASE/runtime/node/bin/node" --version
echo "Demo Panel isolated runtime ready."
