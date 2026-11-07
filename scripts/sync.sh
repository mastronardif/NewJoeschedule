#!/usr/bin/env bash
# Copies the project from this PC to the HP, where the containers mount it.
# Run it from Git Bash.
#
#   scripts/sync.sh          copy changes and rebuild the page; the server restarts by itself
#   scripts/sync.sh up       copy, then rebuild and restart the containers (after package changes)
#   scripts/sync.sh test     copy, then type check and run the tests in the container
#   scripts/sync.sh logs     follow the app's logs
#   scripts/sync.sh tunnel   open http://localhost:3000 on this PC until Ctrl+C
set -euo pipefail

HP="${JOESCHEDULE_HP:-frank@192.168.1.45}"
REMOTE_DIR=joeschedule

cd "$(dirname "$0")/.."

copy_files() {
  # Git's view of the project: everything except .gitignore's entries and deleted files.
  git ls-files --cached --others --exclude-standard \
    | while IFS= read -r file; do [ -f "$file" ] && printf '%s\n' "$file"; done \
    | tar -cf - -T - \
    | ssh "$HP" "set -e
        mkdir -p ~/$REMOTE_DIR
        cd ~/$REMOTE_DIR
        tee .incoming.tar | tar -xmf -
        # Remove files that were deleted on the PC. .env and the built page exist only on the HP.
        tar -tf .incoming.tar > .manifest
        find . -type f -not -name .env -not -name .incoming.tar -not -name .manifest \
            -not -path './public/build/*' -printf '%P\n' \
          | grep -Fxvf .manifest | xargs -r -d '\n' rm -f --
        rm -f .incoming.tar .manifest"
  echo "Copied to $HP:~/$REMOTE_DIR"
}

case "${1:-}" in
  "")
    copy_files
    ssh "$HP" "cd ~/$REMOTE_DIR && docker compose exec -T app npm run build"
    ;;
  up)
    copy_files
    # The password is created once on the HP and never leaves it.
    ssh "$HP" "set -e
        cd ~/$REMOTE_DIR
        if [ ! -f .env ]; then
          umask 077
          echo \"POSTGRES_PASSWORD=\$(openssl rand -hex 24)\" > .env
        fi
        # Shared with the AI gateway, which may not be running yet.
        docker network inspect ai-gateway >/dev/null 2>&1 || docker network create ai-gateway
        docker compose up -d --build
        # npm ci only runs when the app starts, so pick up any package changes.
        docker compose restart app"
    ;;
  test)
    copy_files
    ssh "$HP" "cd ~/$REMOTE_DIR && docker compose exec -T app npm test"
    ;;
  logs)
    ssh "$HP" "cd ~/$REMOTE_DIR && docker compose logs -f app"
    ;;
  tunnel)
    echo "Open http://localhost:3000 and press Ctrl+C here when done."
    ssh -N -L 3000:127.0.0.1:3000 "$HP"
    ;;
  *)
    sed -n '2,9p' "$0"
    exit 1
    ;;
esac
