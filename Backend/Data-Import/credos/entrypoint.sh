#!/bin/sh
set -eu
unset OVIS_SOURCE_MANIFEST

: "${OVIS_PREPROCESSOR_URL:=http://ovis-backend-mongodb-data-preprocessing:9000/omock}"
: "${OVIS_OMOCK_FILE:=/input/omock.json}"
: "${CREDOS_EXPORT_DIR:=/input/CREDOSExportFiles}"
: "${CREDOS_OMOCK_OUTPUT:=/shared/omock.json}"

export OVIS_PREPROCESSOR_URL
export OVIS_OMOCK_FILE
export CREDOS_EXPORT_DIR
export CREDOS_OMOCK_OUTPUT
generated_omock=false

if [ -f "$OVIS_OMOCK_FILE" ]; then
  echo "Detected external omock.json at $OVIS_OMOCK_FILE; skipping CREDOS generation..."
  export OMOCK_TO_UPLOAD="$OVIS_OMOCK_FILE"
else
  if [ "${OVIS_IMPORT_FILE_POLICY:-keep}" = delete ]; then
    OVIS_SOURCE_MANIFEST=$(mktemp)
    export OVIS_SOURCE_MANIFEST
    trap 'rm -f "$OVIS_SOURCE_MANIFEST"' EXIT
  fi
  echo "Validating CREDOS export files in $CREDOS_EXPORT_DIR..."
  node credosImportMode.mjs validate "$CREDOS_EXPORT_DIR"

  echo "Generating CREDOS omock.json from source files..."
  if [ -n "${CREDOS_IMPORTER_NODE_HEAP_MB:-}" ]; then
    echo "CREDOS importer heap limit: ${CREDOS_IMPORTER_NODE_HEAP_MB} MB"
    node "--max-old-space-size=$CREDOS_IMPORTER_NODE_HEAP_MB" credosImporter.mjs
  else
    node credosImporter.mjs
  fi

  export OMOCK_TO_UPLOAD="$CREDOS_OMOCK_OUTPUT"
  generated_omock=true
fi

if [ ! -f "$OMOCK_TO_UPLOAD" ]; then
  echo "ERROR: omock.json to upload not found at $OMOCK_TO_UPLOAD" >&2
  exit 1
fi

echo "Uploading CREDOS omock.json to preprocessing service..."
node upload-omock.mjs

# The preprocessor has accepted its own copy and retains it until processing succeeds.
# Site-provided input files are read-only mounts and remain under site control.
if [ "$generated_omock" = true ]; then
  rm -f -- "$OMOCK_TO_UPLOAD" "$OMOCK_TO_UPLOAD.tmp"
  echo "Removed generated CREDOS import files"
fi

echo "CREDOS data imported (uploaded)"
if [ -n "${OVIS_SOURCE_MANIFEST:-}" ]; then rm -f "$OVIS_SOURCE_MANIFEST"; fi
exec tail -f /dev/null
