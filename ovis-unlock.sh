#!/bin/sh
set -eu
cd "$(dirname "$0")"
service=ovis-backend-data-import
action=prepare
case "${1:-}" in
  init-age|init-env|init-env-file|init-encrypted-file|init-prompt-per-import)
    mode=${1#init-}
    shift
    umask 077
    # Only these four resolved values cross into the temporary helper. Keep
    # them out of Docker metadata, command arguments, logs and disk files.
    case "$(stat -f -c %T /dev/shm)" in tmpfs|ramfs) ;; *) echo "Expected tmpfs at /dev/shm." >&2; exit 1 ;; esac
    settings=$(mktemp -d /dev/shm/ovis-init.XXXXXXXX)
    trap 'rm -f "$settings/logins" "$settings/checksum"; rmdir "$settings"' 0
    trap 'exit 1' HUP INT TERM
    sha256sum .env > "$settings/checksum"
    docker compose --project-directory "$PWD" --env-file .env -f Setup/Import/init-settings.yaml config --format json > "$settings/logins"
    # Build the importer from source on a fresh checkout (image-only stacks
    # use the configured image). The setup helper never receives env passwords.
    OVIS_IMPORT_CREDENTIAL_MODE=encrypted-file docker compose "$@" run --rm --build --no-deps \
      --entrypoint python3 -e OVIS_UNLOCK_HELPER=1 \
      -v /etc/ovis-import:/etc/ovis-import:rw -v /run/ovis-import:/run/ovis-unlock:rw \
      -v "$PWD:/site:rw" -v "$settings:/opt/ovis-init:ro" \
      "$service" -I /site/Setup/Import/credentials.py init "$mode"
    rm -f "$settings/logins" "$settings/checksum"
    docker compose "$@" up -d "$service"
    if [ "$mode" = prompt-per-import ]; then
      docker compose "$@" run --rm --no-deps "$service" sh /app/import.sh --once
    fi
    exit 0 ;;
esac
case "${1:-}" in lock|configure) action=$1; shift ;; esac

# Check inside the container. The calling Docker operator cannot necessarily
# read the host's root-only runtime directory.
if docker compose "$@" run --rm --no-deps -T "$service" sh -ec '
  case "${OVIS_IMPORT_CREDENTIAL_MODE:-env-file}" in
    encrypted-file|age) ;;
    *) echo "Set OVIS_IMPORT_CREDENTIAL_MODE=encrypted-file for ONKOSTAR in .env." >&2; exit 1 ;;
  esac
  if [ "$1" = prepare ]; then
    if [ -n "${OVIS_LEGACY_DB_PASSWORD_PRESENT:-}" ]; then
      echo "Clear ONKOSTAR_DB_PASSWORD and UTMS_DB_PASSWORD in .env and the Compose shell before unlocking." >&2
      exit 1
    fi
    if [ ! -s /run/ovis-import/credentials.json ]; then exit 10; fi
    echo "Source access is already unlocked."
  fi' sh "$action"; then
  if [ "$action" = prepare ]; then exit 0; fi
else
  status=$?
  if [ "$status" -ne 10 ]; then exit "$status"; fi
  # Start the waiting importer before publishing the key, including after reboot.
  docker compose "$@" up -d "$service"
fi

# Only this temporary helper can write the store. The importer mounts RAM read-only.
exec docker compose "$@" run --rm --no-deps \
  -e OVIS_UNLOCK_HELPER=1 \
  -v /etc/ovis-import:/etc/ovis-import:rw \
  -v /run/ovis-import:/run/ovis-unlock:rw \
  -v "$PWD/Setup/Import/credentials.py:/opt/ovis-credentials.py:ro" \
  "$service" python3 -I /opt/ovis-credentials.py "$action"
