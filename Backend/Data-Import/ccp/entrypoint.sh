#!/bin/sh
set -eu

generated_omock=false
if [ -f "$OVIS_OMOCK_FILE" ]; then
  echo "Detected external omock.json at $OVIS_OMOCK_FILE; skipping FHIR connectivity check and generation."
  OMOCK_TO_UPLOAD="$OVIS_OMOCK_FILE"
else
  echo "Generating CCP omock.json from source (FHIR server: ${FHIR_SERVER_URL:-unset})..."
  python main.py
  OMOCK_TO_UPLOAD=/shared/omock.json
  generated_omock=true
fi

echo 'Uploading CCP omock.json to preprocessing service...'
i=0
until curl -sSf --noproxy ovis-backend-mongodb-data-preprocessing \
  -X POST -H 'Content-Type: application/json' \
  --data-binary "@$OMOCK_TO_UPLOAD" "$OVIS_PREPROCESSOR_URL" >/dev/null; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then
    echo 'ERROR: Failed to upload CCP omock.json after 60 attempts' >&2
    exit 1
  fi
  echo "Upload attempt $i failed; retrying in 2s..."
  sleep 2
done

# The preprocessor now owns the accepted copy and handles processing/retries.
if [ "$generated_omock" = true ]; then
  rm -f -- "$OMOCK_TO_UPLOAD"
  echo 'Removed generated CCP import file'
fi

echo 'CCP data imported (uploaded)'
exec tail -f /dev/null
