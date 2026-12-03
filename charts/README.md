# OVIS on Kubernetes with Helm

This directory sits next to `compose.yaml` and `compose-image.yaml`. It contains
the supplied OVIS 1.0.0 chart, adapted for the current application and a demo on
a Linux k3s server. Compose remains available independently.

The original component templates, service names and values layout are retained.
There must be **one OVIS release per namespace**, because application defaults
use fixed service names. Use separate namespaces for independent installations.

## What is included

- Frontend, Apollo, COX, MongoDB, preprocessor and demo importer.
- Express authentication adapter, optional Keycloak and its PostgreSQL database.
- A small nginx gateway for one browser origin (`/`, `/express/`, `/keycloak/`).
- Persistent MongoDB, PostgreSQL and preprocessor input/catalogue storage.
- Optional Ingress. The first demo needs only `kubectl port-forward` and SSH.

`keycloak.enabled: false` omits the bundled identity provider, PostgreSQL,
realm configuration and generated secrets from the manifests. It keeps the OVIS authentication
adapter and connects it and Apollo to the site's Keycloak instead.

This is a demo/test deployment. The default is the anonymous, read-only demo,
with Keycloak available for the optional login test. The bundled Keycloak uses
the same **24.0.3** base version and `start-dev` mode as the current Compose
Dockerfile. It is not a production Keycloak setup. Production identity upgrades,
LDAP integration and clinical adapters need separate site validation.

Changes from the supplied chart are limited to deployment integration: Apollo
now uses port 4001 and its own resource settings, Express uses port 5000 and the
correct Apollo session URL, environment values are quoted, and real readiness
checks replace filesystem-only checks. The missing MongoDB headless Service is
included. Its initialization follows the current Compose source. The unused
`ops4` mount/ConfigMap is removed. Optional Keycloak/PostgreSQL, generated Secrets
and the gateway complete the previously external dependencies.

## First demo on a Linux k3s server

Prerequisites:

- A running k3s cluster, Helm 3 or 4 and `kubectl` configured for that cluster.
- A working default StorageClass (`local-path` in a normal k3s installation).
- Access to the configured container registries, or preloaded matching images.
- As a starting allocation, allow about 4 CPUs and 8 GiB RAM for the cluster and
  demo. This is planning guidance, not a measured minimum; imports need extra RAM.

Run from the repository root on the server. Helm and kubectl must use the same
kubeconfig; do not make `/etc/rancher/k3s/k3s.yaml` world-readable. Use an account
with appropriately configured cluster access.

```sh
kubectl config current-context
kubectl get nodes
kubectl get storageclass

helm lint ./charts/ovis -f ./charts/values-demo.yaml
helm upgrade --install ovis ./charts/ovis \
  --namespace ovis-demo --create-namespace \
  -f ./charts/values-demo.yaml \
  --wait --timeout 15m
```

`--wait` also waits for the demo importer's readiness check: it becomes Ready
after preprocessing reports a completed catalogue. The importer remains a
Deployment, as in the supplied chart and Compose; it uploads once and stays
running. Startup dependency checks wait for MongoDB and the preprocessor.

Keep a second server terminal open:

```sh
kubectl -n ovis-demo port-forward svc/ovis-gateway 8088:8080 --address 127.0.0.1
```

On your Windows workstation, open an SSH tunnel to that server:

```powershell
ssh -N -L 8088:127.0.0.1:8088 USER@TESTSERVER
```

Then open **http://localhost:8088**. The default `publicOrigin` includes this
port so frontend requests, CORS and the Keycloak issuer agree. For another
browser port or hostname, change `publicOrigin` and the forwarding commands
together. Only the gateway needs forwarding; backend ports stay internal.

The chart uses the same `ovisadmin` application image repositories as
`compose-image.yaml`. Helm does not build images. Use images built from a
compatible OVIS revision; `latest` follows the existing Compose convention and
does not guarantee that the newest source is already published. For repeatable
tests, pin `image.tag` per component. `imagePullPolicy: Always` refreshes mutable
tags when pods start; it does not itself restart existing pods.

If matching images have not been published, `build-demo-images.sh` builds the
seven application images locally and writes a matching values file. It does not
push or start containers. See the script's `--help` and the example below.

## Test the bundled login

The default `values-demo.yaml` keeps both login flags false, just like Compose.
Layer on the login configuration to test authentication:

```sh
helm upgrade --install ovis ./charts/ovis -n ovis-demo \
  -f ./charts/values-demo.yaml -f ./charts/values-demo-login.yaml \
  --wait --timeout 15m
```

Sign in as **`ovis-root`**. Retrieve its generated password in your own terminal:

```sh
kubectl -n ovis-demo get secret ovis-keycloak-credentials \
  -o jsonpath='{.data.rootPassword}' | base64 --decode; printf '\n'
```

The Keycloak administration console is at `http://localhost:8088/keycloak/`.
Its administrator is `admin`; retrieve `adminPassword` from the same Secret.
The realm contains the OVIS root user, the OVIS login client and an administrative
service account with user-management permissions. It does not copy historical
users or credentials from the repository's realm export and creates no shared
`test/test` account. MongoDB and Keycloak use the same `mongodb.rootUsername`.

Passwords and client secrets are generated on first install. Helm uses `lookup`
to reuse them during upgrades. The two generated Secrets have Helm's `keep`
annotation, so uninstalling does not discard credentials for retained database
PVCs. For GitOps/offline apply, supply existing Secrets instead of relying on
random values from `helm template`.

The realm imports only when it does not already exist. Reboots and Helm upgrades
do not overwrite users or client settings. Changes to existing passwords,
client IDs/secrets, root usernames or realm settings require a corresponding
update in Keycloak/PostgreSQL; editing a Secret alone does not rotate them.
Changing `publicOrigin` later also requires updating the existing client's
redirect URIs/web origins if the browser redirect flow is used.

## Use the site's external Keycloak (Lukas' setup)

Start with `values-external-keycloak.example.yaml` and set the actual URL, realm
and issuer. `url` is the base URL reachable **from pods**, including any path such
as `/keycloak`; `issuer` must exactly match the `iss` claim in the issued tokens.
The generated gateway does not proxy an external identity provider.

Create the referenced Secret in the same namespace with these keys:

| Key | Meaning |
| --- | --- |
| `clientId` | Confidential OVIS login client, normally `ovis_client` |
| `clientSecret` | Its client secret |
| `adminClientId` | Client used by the Express user-management API |
| `adminClientSecret` | Its client secret |

The existing chart's `ovis-oidc` name and key contract are supported unchanged.
Supply the real secret through your established secret-management process.
The OVIS client needs direct access grants for the current username/password
login, `openid profile email` scopes, userinfo and token introspection. The admin
client needs service accounts and the relevant `realm-management` user-management
permissions. An external user's username must match an active OVIS MongoDB user;
for the initial administrator this is `mongodb.rootUsername` (`ovis-root`).

```sh
helm upgrade --install ovis ./charts/ovis -n ovis-demo --create-namespace \
  -f ./charts/values-demo.yaml \
  -f ./charts/values-external-keycloak.example.yaml \
  --wait --timeout 15m
```

Use a private override filename in place of the example for real settings.
`values-private*.yaml` is ignored by Git. Nothing needs to be deleted from the
chart to select external Keycloak. Switching an existing release removes the
bundled workloads; retained database PVCs and generated Secrets need deliberate
cleanup later if no longer required.

## Storage and site overrides

The default empty `storageClass` selects the cluster default. The supplied
Ceph-specific annotations have been removed from defaults; sites can restore
their own component `podAnnotations`, `nodeSelector`, tolerations and affinity.

Only the preprocessor mounts the catalogue PVC by default. The frontend fetches
the catalogue over the existing internal HTTP endpoint, so k3s does not need an
RWX filesystem. Input `omock.json` is stored on this PVC as well and linked to the
worker's legacy input path; a replacement pod can process it again. To restore
the original shared-volume arrangement, enable `frontend.catalogueVolume.enabled`
and choose a storage/access mode suitable for both pods (usually RWX across nodes).

The frontend retains documents bundled in its image. Set
`frontend.documents.existingClaim` only when a populated custom document PVC is
available; mounting an empty PVC would hide those bundled documents.

`import.importMode` is the source of truth for the importer image suffix,
frontend import mode and Apollo/MongoDB import mode. Non-demo modes require login
and site-specific importer settings through `import.extraEnv`/`extraEnvFrom`,
plus the `credos-exports` and `utms-exports` claims in `persistence`. These adapters
are not validated by the demo workflow. An external MongoDB remains possible by
disabling `mongodb.enabled` and providing the expected
`ovis-backend-database-mongodb:27017` service yourself.

For Ingress, set `ingress.enabled`, `ingress.host`, `publicOrigin` and, for HTTPS,
`ingress.tls` with an existing TLS Secret. The ingress controller terminates TLS
and routes to the gateway. A typical k3s cluster supplies Traefik. The gateway
passes the configured public scheme/host/port consistently. This chart currently
supports root-path frontend images (`OVIS_PUBLIC_BASE_PATH` empty).

## Build unpublished demo images on the Linux server

This optional path needs Docker **for building images only**. Runtime uses k3s
containerd; it does not start a Compose stack. Run on the server from the repo:

```sh
bash ./charts/build-demo-images.sh demo-local
# Load every image into the k3s node that will run the pods:
docker save \
  ovis-local/ovis-frontend:demo-local \
  ovis-local/ovis-backend-apollo:demo-local \
  ovis-local/ovis-backend-cox:demo-local \
  ovis-local/ovis-backend-mongodb:demo-local \
  ovis-local/ovis-backend-preprocessor:demo-local \
  ovis-local/ovis-backend-data-import-demo:demo-local \
  ovis-local/ovis-express-auth:demo-local | sudo k3s ctr images import -

helm upgrade --install ovis ./charts/ovis -n ovis-demo --create-namespace \
  -f ./charts/values-demo.yaml -f ./charts/values-local-images.yaml \
  --wait --timeout 15m
```

For multiple nodes, preload every applicable node or publish the images to a
registry reachable by all nodes. The official Keycloak/PostgreSQL/nginx images
still need registry access or separate preloading. The generated file uses
`IfNotPresent` and matches the local tags exactly. Rebuild/restart with a new tag
when source changes, so Kubernetes sees the image update.

## Checks and troubleshooting

Offline checks (Windows or Linux, no cluster required):

```sh
helm lint ./charts/ovis -f ./charts/values-demo.yaml
helm template ovis ./charts/ovis -n ovis-demo -f ./charts/values-demo.yaml > charts/rendered-demo.yaml
python -m pip install -r charts/tests/requirements.txt
python -m unittest discover -s charts/tests -v
# Optional Kubernetes API schema validation, using kubeconform:
kubeconform -strict -summary -kubernetes-version 1.34.0 charts/rendered-demo.yaml
```

Set environment variable `HELM` to an absolute executable path if Helm is not
on PATH. Rendered output contains generated demo secrets and is ignored by Git.

On the server, inspect a failed install without deleting its state:

```sh
kubectl -n ovis-demo get pods,pvc
kubectl -n ovis-demo get events --sort-by=.lastTimestamp
kubectl -n ovis-demo logs deployment/ovis-mongodb-data-preprocessing
kubectl -n ovis-demo logs deployment/ovis-import
kubectl -n ovis-demo logs deployment/ovis-keycloak
```

`Pending` PVCs usually indicate a missing/default StorageClass or unsuitable
access mode. `ImagePullBackOff` requires checking registry credentials, image
names and tags. `imagePullSecrets` applies to all chart workloads. A demo
importer that stays unready means preprocessing has not completed; inspect its
logs and the preprocessor logs. Restart the importer to upload the bundled demo
again when intentionally refreshing demo data.

The Compose backup/restore and shutdown hooks are **not** implemented here.
`helm uninstall ovis -n ovis-demo` removes workloads and the catalogue claim;
StatefulSet MongoDB/PostgreSQL PVCs and generated Secrets remain. Back up required
data before removing PVCs or the namespace. A namespace deletion removes even
retained Secrets/PVCs. For a new disposable demo, a new namespace is simpler
than combining old database volumes with new credentials.

The archive's chart is the starting point, not a validated in-place migration
for an existing installation. Before upgrading a site, compare storage settings
and inspect `helm diff`/rendered changes, especially PVC access modes.

Validation completed locally: lint, offline wiring tests and Kubernetes schema
checks for anonymous demo, login demo, external Keycloak and Ingress. The actual
k3s install, data import, login and browser checks remain to be run on the Linux
test server when it is reachable.

References: [k3s storage](https://docs.k3s.io/add-ons/storage),
[Keycloak realm import](https://www.keycloak.org/server/importExport),
[Helm charts](https://helm.sh/docs/topics/charts/).
