#!/usr/bin/env bash
set -euo pipefail
if [[ "$RENEWED_LINEAGE" = "/etc/letsencrypt/live/demo-panel-vps" || "$RENEWED_LINEAGE" = "/etc/letsencrypt/live/searchcraft-demo" ]]; then
  /usr/sbin/nginx -t && /bin/systemctl reload nginx
fi
