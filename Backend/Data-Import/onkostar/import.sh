#!/bin/sh
set -eu
unset OVIS_SOURCE_MANIFEST
generated_omock=false

if [ -n "${OVIS_LEGACY_DB_PASSWORD_PRESENT:-}" ]; then
  echo 'Run sh init.sh to clear the database login fields in .env. Also clear any password exported in the Compose shell.' >&2
  exit 1
fi

if [ "${OVIS_IMPORT_CREDENTIAL_MODE:-env-file}" = prompt-per-import ]; then
  if [ "${1:-}" = --manual-standby ]; then
    echo 'Manual database imports are enabled. Run sh init.sh in a terminal for each import.'
    exit 0
  fi
  if [ ! -t 0 ]; then
    echo 'Manual imports require a terminal. Run sh init.sh on the Docker host.' >&2
    exit 1
  fi
  # Keep the import a one-off even when the script is invoked without arguments.
  set -- --once
fi

if [ -f "$OVIS_OMOCK_FILE" ]; then
  if [ -n "${1:-}" ]; then
    echo 'Protected database import requested, but an external omock.json is mounted. Select the intended source.' >&2
    exit 1
  fi
  echo "Detected external omock.json at $OVIS_OMOCK_FILE; skipping generation..."
  OMOCK_TO_UPLOAD="$OVIS_OMOCK_FILE"
else
  if [ "${1:-}" = "--when-unlocked" ] && [ ! -s /run/ovis-import/credentials.json ]; then
    echo 'Source access is locked. Run sh init.sh on the Docker host to start this import.'
    until [ -s /run/ovis-import/credentials.json ]; do sleep 2; done
  fi
  echo 'Generating ONKOSTAR omock.json from source...'
  if [ "${OVIS_IMPORT_FILE_POLICY:-keep}" = delete ]; then
    OVIS_SOURCE_MANIFEST=$(mktemp)
    export OVIS_SOURCE_MANIFEST
    trap 'rm -f "$OVIS_SOURCE_MANIFEST"' EXIT
  fi
  node mdbConnect.mjs all
  OMOCK_TO_UPLOAD=/shared/omock.json
  generated_omock=true
fi
export OMOCK_TO_UPLOAD
echo 'Uploading ONKOSTAR omock.json to preprocessing service...'
node upload-omock.mjs
# Remove only generated intermediates after the accepted upload.
if [ "$generated_omock" = true ]; then
  rm -f -- "$OMOCK_TO_UPLOAD" /shared/omock.json.tmp /shared/out.txt
  echo 'Removed generated ONKOSTAR import files'
fi
echo 'ONKOSTAR data imported (uploaded)' 
if [ -n "${OVIS_SOURCE_MANIFEST:-}" ]; then rm -f "$OVIS_SOURCE_MANIFEST"; fi
if [ -z "${1:-}" ]; then exec tail -f /dev/null; fi
