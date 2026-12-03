#!/bin/sh
set -eu

generated_omock=false
if [ -f "$OVIS_OMOCK_FILE" ]; then
  echo "Detected external omock.json at $OVIS_OMOCK_FILE; skipping generation..."
  export OMOCK_TO_UPLOAD="$OVIS_OMOCK_FILE"
else
  echo 'Generating ONKOSTAR omock.json from source...'
  node mdbConnect.mjs all
  export OMOCK_TO_UPLOAD=/shared/omock.json
  generated_omock=true
fi

echo 'Uploading ONKOSTAR omock.json to preprocessing service...'
node upload-omock.mjs

# Only generated files belong to this container; external input mounts are site-owned.
# The accepted preprocessor copy remains available for processing retries.
if [ "$generated_omock" = true ]; then
  rm -f -- "$OMOCK_TO_UPLOAD" /shared/omock.json.tmp /shared/out.txt
  echo 'Removed generated ONKOSTAR import files'
fi

echo 'ONKOSTAR data imported (uploaded)'
exec tail -f /dev/null
