# OVIS Helm chart

This chart adapts the supplied OVIS 1.0.0 chart while preserving its component
templates and fixed service names. Use one release per namespace.

See [the Kubernetes guide](../README.md) in the source checkout for k3s setup,
demo/login profiles, external Keycloak, local image builds and validation.

Defaults include an anonymous demo, bundled Keycloak with PostgreSQL and an
internal nginx gateway. The browser origin is `http://localhost:8088`; use
`kubectl -n <namespace> port-forward svc/ovis-gateway 8088:8080` and, for a remote
server, an SSH tunnel. The gateway service name changes with `fullnameOverride`.

For an external identity provider, set `keycloak.enabled=false`, `keycloak.url`,
`keycloak.realm`, `keycloak.issuer` and `keycloak.existingSecret`. The Secret must
contain `clientId`, `clientSecret`, `adminClientId` and `adminClientSecret`.

The bundled Keycloak uses the Compose base version 24.0.3 in development mode.
Credentials are generated on install and retained with database PVCs. This chart
does not implement the Compose backup/restore hooks. Actual k3s runtime and login
validation are pending the Linux test server's availability.
