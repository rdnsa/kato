#!/usr/bin/env bash
# Prepares a fresh Ubuntu 24.04 VPS (amd64 or arm64) to run KATO, and is safe to re-run.
# From a checkout of this repository:  sudo deploy/bootstrap.sh
# The first run creates /opt/kato/.env and stops so you can fill in the external accounts.
set -euo pipefail

dir=${KATO_DIR:-/opt/kato}
here=$(cd "$(dirname "$0")" && pwd)

[[ $EUID -eq 0 ]] || { echo "Run as root (sudo)." >&2; exit 1; }

if ! command -v docker >/dev/null; then
  echo "Installing Docker Engine from download.docker.com"
  apt-get update
  apt-get install -y ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

install -d -m 0750 "$dir"
install -m 0644 "$here/docker-compose.yml" "$dir/docker-compose.yml"
[[ -f $dir/.env ]] || install -m 0600 "$here/.env.example" "$dir/.env"

# Internal secrets nobody has to type: generate them once, never overwrite.
for key in APP_SECRET POSTGRES_PASSWORD OPENWA_API_KEY OPENWA_WEBHOOK_SECRET; do
  if grep -qx "$key=" "$dir/.env"; then
    sed -i "s|^$key=\$|$key=$(head -c 48 /dev/urandom | base64 | tr -d '=+/\n')|" "$dir/.env"
  fi
done

missing=$(grep -E '^(PUBLIC_BASE_URL|KATO_API_IMAGE|GEMINI_API_KEYS|RESEND_API_KEY|MAIL_FROM|CLOUDFLARE_TUNNEL_TOKEN)=' "$dir/.env" \
  | grep -E '=$|example|your-org' | cut -d= -f1 || true)
if [[ -n $missing ]]; then
  echo "Fill in these values in $dir/.env, then run this script again:"
  echo "$missing" | sed 's/^/  - /'
  exit 0
fi

cd "$dir"
docker compose pull
docker compose up -d --no-build --remove-orphans
docker compose ps
echo "Done. Next: pair WhatsApp from Manajemen > Pengaturan in the web app (docs/deployment.md, step 7)."
