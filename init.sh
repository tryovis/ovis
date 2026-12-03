#!/bin/sh
set -eu
cd "$(dirname "$0")"

if [ -L .env ] || { [ -e .env ] && [ ! -f .env ]; }; then
  echo "Expected a regular .env file in the checkout." >&2
  exit 1
fi
if [ -f .env ]; then
  if [ "$(stat -c %h .env)" != 1 ]; then
    echo "Refusing to change a hard-linked .env file." >&2
    exit 1
  fi
  chmod 600 .env
fi

cp -R Setup/Certificates Frontend
cp -R Setup/Certificates Backend/Apollo
cp -R Setup/Certificates Backend/Authentication

# Certificate-only installs can run before the site has created its .env.
[ -f .env ] || exit 0

# Resolve only the public mode selectors with Compose's own dotenv rules.
# Never source .env as shell code or print its credentials.
unset OVIS_IMPORT_MODE OVIS_IMPORT_CREDENTIAL_MODE ONKOSTAR_DB_USER ONKOSTAR_DB_PASSWORD UTMS_DB_USER UTMS_DB_PASSWORD
selection=$(docker compose --project-directory "$PWD" --env-file .env -f Setup/Import/init-settings.yaml config --images)
case "$selection" in
  ovis-init:onkostar-age|ovis-init:onkostar-encrypted-file|ovis-init:onkostar-prompt-per-import)
    mode=${selection#ovis-init:onkostar-} ;;
  ovis-init:onkostar-env|ovis-init:onkostar-env-file)
    # Plain env installs have no credential store. Docker operators may not
    # be able to look inside an existing root-owned store themselves.
    [ -d /etc/ovis-import ] || exit 0
    mode=${selection#ovis-init:onkostar-} ;;
  *-env|*-env-file) exit 0 ;;
  *) echo "Unsupported import mode for init.sh: $selection" >&2; exit 1 ;;
esac

exec sh ./ovis-unlock.sh "init-$mode" "$@"
