# OVis

OVIS is published on GitHub as the public open-source distribution of the project. Development happens in an internal GitLab repository, and validated public changes are synchronized here after sanitization.

See [CHANGELOG.md](CHANGELOG.md) for user-facing changes and public release notes.

## Getting Started

### Local DNPM demo

The DNPM branch includes an isolated demo with the bundled synthetic `omock.json`:

```bash
docker compose -f compose.dnpm-demo.yaml up --build -d
```

Open **http://localhost:5197/dnpm**. The demo uses its own MongoDB and catalogue
volumes and is bound to loopback only. It runs the normal preprocessor, GraphQL API
and frontend; the browser does not substitute API responses. Anonymous demo access
is read-only. Stop it with `docker compose -f compose.dnpm-demo.yaml stop`.

The additional source records in `Backend/Data-Import/demo/omock.json` demonstrate
30 molecular tumorboard meetings, multiple linked DNPM plans, first MV consent,
later withdrawal, and missing mappings/values. Patient `12345902`, tumour `3463`,
shows consent on the July 2024 board and withdrawal on the October 2024 board while
retaining the same first-consent date. These are synthetic examples, including the
referrer/rationale/NCT fields, and do not establish production Onkostar mappings.
The resulting overview fields are stored on the existing `tumorBoard` documents;
source records and consent history remain in `dnpm`.

An existing nonempty demo database is retained when restarting. After changing the
fixture, rebuild the affected demo collections using the existing preprocessing
workflow; simply restarting does not replace already imported data.

### Prerequisites

*   Docker and Docker Compose 2.30.0 or newer installed (required for the automatic shutdown backup hooks).
*   Git installed.
*   Credentials for the FHIR server (if applicable, see Configuration).

### Running the Project

1.  **Clone and Configure:**
    ```bash
    git clone https://github.com/tryovis/ovis.git
    cd ovis
    cp .env.example .env
    ```
    Edit `.env` for your environment. On a Linux server run `sh init.sh` as the owner of the checkout to restrict `.env` to its owner (mode `600`), copy the certificates and apply the selected import credential mode. Use an account that can run Docker Compose. See [Configuration](#configuration) for all variables.

2.  **Start Services:**
    ```bash
    # Production mode (optimized, pre-built)
    docker compose up --build -d
    
    # Development mode (hot reload, Vite dev server)
    docker compose --profile dev up --scale ovis-frontend=0 --build -d
    ```

3.  **Access Application:**
    - **Frontend:** `http://localhost/`
    - **Keycloak:** `http://localhost/keycloak`
    
    **Direct Mode** (NGINX_PROXY_MODE=false):
    - **Frontend:** `http://localhost:5173`
    - **Keycloak:** `http://localhost:8252/keycloak`

    > GraphQL is an internal API route used by the frontend/backend integration and is not a user-facing entrypoint.

4.  **Stop Services:**

    Keep `Setup/Backups/mongodb` on the host. With the stack running, the updated Compose files automatically save a final MongoDB backup during `down -v`; see [MongoDB Backups & Restore](#mongodb-backups--restore) for recovery and shutdown limits.

    ```bash
    # Production mode
    docker compose down
    
    # Development mode
    docker compose --profile dev down
    
    # Clean restart (removes volumes)
    docker compose down -v
    # OR for development with volumes
    docker compose --profile dev down -v
    ```

### Public mirror scope

The public GitHub repository is the user-facing open-source distribution of OVIS. It is synchronized from the canonical GitLab `main` branch and intentionally omits internal operator assets that are not required for the default demo-mode setup:

- `Backend/Data-Import/onkostar/sql/*.sql`
- `Backend/Apollo/Certificates/lmu.pem`
- top-level `scripts/`
- top-level `docs/`
- top-level `ccp/`
- generated or placeholder CCP omock outputs under `Backend/Data-Import/ccp/`

The default public setup uses `OVIS_IMPORT_MODE=demo`, which is already set in `.env.example`. ONKOSTAR mode requires private SQL statements and database access that are not included in the public mirror. Image publishing helpers are maintained in the canonical source repository and are not part of the public checkout.

### Image-only runtime

If prebuilt images are available for your deployment, you can use the image-only compose file:

```bash
cp .env.example .env
docker compose -f compose-image.yaml pull
docker compose -f compose-image.yaml up -d
```

`compose.yaml` and `compose-image.yaml` deliver the same runtime experience when the frontend image was built for the deployment's base path and proxy mode. The published `ovisadmin/ovis-frontend:latest` image is built for a root-path deployment (`OVIS_PUBLIC_BASE_PATH=`) behind nginx (`NGINX_PROXY_MODE=true`). Public UI settings such as import mode, language, theme, navigation flags, and site text are read from the container environment at runtime and do not require rebuilding that image.

`OVIS_PUBLIC_BASE_PATH` and the frontend's Express URL are build-time settings. For a subpath deployment or direct frontend-to-Express mode, use `compose.yaml` or publish a custom frontend image with matching `OVIS_PUBLIC_BASE_PATH`, `NGINX_PROXY_MODE`, `APP_DOMAIN`, and `EXPRESS_PORT` build arguments. Byte-identical frontend bundles or identical image digests are not required when comparing supported configurations, but normalized frontend HTML/public config and behavior should match.

### Kubernetes / Helm (k3s demo)

The optional [Helm deployment](charts/README.md) lives in `charts/` alongside
the Compose files. It includes demo settings, optional bundled Keycloak with
PostgreSQL, an external-Keycloak configuration and a Linux k3s start guide.
The chart has offline validation; the full k3s runtime test is still pending.

## Architecture Overview

OVIS follows a containerized microservices architecture with core application services orchestrated using Docker Compose:

1. **nginx** - Reverse proxy for unified access (optional)
2. **ovis-frontend** (Port 5173) - SvelteKit UI application with production/development modes
3. **ovis-backend-apollo** (Port 4001) - Apollo GraphQL API server
4. **ovis-backend-cox** (Port 8000, internal) - R `survival` service for Cox regression
5. **ovis-backend-database-mongodb** - MongoDB database
6. **ovis-backend-mongodb-data-preprocessing** - Data processing pipeline and catalog generation
7. **ovis-backend-data-import** - Data adapter (CCP/DEMO/ONKOSTAR/CREDOS)

### Access Modes

**Proxy Mode** (NGINX_PROXY_MODE=true - default):
- All services accessed through nginx on ports 80/443
- Simplified URLs without port numbers
- Easy SSL/HTTPS configuration
- Recommended for production

**Direct Mode** (NGINX_PROXY_MODE=false):
- Services accessed directly on their individual ports
- Useful for development and debugging
- No SSL support in direct mode

### Data Flow Pipeline
```
Data Source → Data-Import → omock.json → Data-Preprocessing → ovis-catalogue.json
(FHIR/DEMO/ONKOSTAR/CREDOS)                ↓
                        MongoDB ← GraphQL Resolvers ← Frontend Components
                                      ↕          ↓
                              R Cox service   nginx (optional reverse proxy)
```

Import files are temporary working data. CREDOS, ONKOSTAR and CCP remove their generated
`omock.json` after the preprocessing service confirms receipt of its own copy. ONKOSTAR
also removes its generated `out.txt` and temporary OMock file. The preprocessing service
keeps the accepted input for retries and deletes it only after the database import and
catalogue generation both succeed. Failed processing retains the input until a successful
retry or an operator resolves the failure. Interrupted upload fragments are removed.

A preprocessing-service restart can reuse the existing catalogue without retaining the
raw import. To explicitly reprocess deleted input, upload it again. Externally mounted
`OVIS_SITE_OMOCK_FILE` files and CREDOS/UTMS source exports remain under site control and
must be cleaned up on the host according to the site's retention policy. The synthetic
demo input bundled in the demo image is unchanged. File deletion does not securely erase
older copies from images, backups or storage snapshots.

Run the import-file lifecycle tests with `npm --prefix Backend/MongoDB run test:import`
(requires a POSIX shell; on Windows the tests use Git Bash).

### Key Components:

*   **Frontend:** A SvelteKit-based user interface for medical data visualization.
*   **Backend:**
    *   **Apollo GraphQL:** Handles API requests and interacts with the database.
    *   **R Cox service:** Fits exploratory overall-survival models for one selected grouping variable with the R `survival` package.
    *   **MongoDB Database:** Stores application data and serves as the data persistence layer.
    *   **Data Import Pipeline:** Services responsible for fetching, preprocessing, and cataloging medical data.
        *   **CCP Adapter:** Fetches data from FHIR servers and outputs omock.json.
        *   **Data Preprocessing:** Processes the fetched data and creates the data catalog.

## Folder Structure

The project is organized into the following main directories:

```
├── Backend/
│   ├── Apollo/           # GraphQL API resolver service (Apollo Server)
│   ├── CoxRegression/    # Internal R survival/Cox model service
│   ├── Authentication/
│   │   ├── express/      # Express-based authentication API
│   │   ├── Keycloak/     # Keycloak realm configuration
│   │   └── data/         # Authentication data storage
│   ├── Data-Import/
│   │   ├── ccp/          # FHIR server data adapter
│   │   ├── credos/       # CREDOS .txt export adapter
│   │   ├── demo/         # Demo data with omock.json
│   │   └── onkostar/     # ONKOSTAR database adapter
│   └── MongoDB/          # MongoDB initialization and data preprocessing
│       └── Preprocessing/ # Data transformation scripts
├── Frontend/             # SvelteKit frontend application
├── Setup/
│   ├── nginx/            # Nginx configuration templates
│   └── Certificates/     # SSL certificates directory
├── charts/               # Helm chart, demo profiles and k3s deployment guide
├── compose.yaml          # Docker Compose configuration
├── .env.example          # Environment variables template (30 variables)
└── README.md             # This file
```

### New Structure

The new architecture consolidates the frontend and backend into a single repository while separating the backend into distinct, specialized microservices. This approach makes the system more maintainable, scalable, and allows for independent development of each component.

The mapping between old and new components:
- **Frontend**: Previously `ovis-svelte`, now in the `Frontend` directory
- **Backend**: Replaces `adt-mon-gql` with a more modular structure:
  - **Database**:
    - **MongoDB**: Contains the database initialization script (`initdb.js`)
  - **Data-Import**: Handles all data import operations, separated into:
    - **CCP-Adapter**: Fetches data from CCP/FHIR sources
    - **Credos-Adapter**: Fetches data from Credos
    - **Data-Processing**: Performs data preprocessing operations (e.g., using scripts in a `prep` subdirectory) and creates the catalog (e.g., using `prep/createCatalog.mjs`).
    - **ONKOSTAR-Adapter**: Fetches data from ONKOSTAR
  - **Resolver**:
    - **GraphQL**: Contains all GraphQL implementation including resolvers, schema, and utilities:
      - `resolver & schema`: GraphQL schema and resolvers
      - `js-Dateien`: JavaScript data structures and utilities
      - `index.js`: Main entry point for the GraphQL service
      - `utils.js`: Utility functions
      - `monConnector.js`: MongoDB connection utilities

Each service now has a clearer responsibility and can be developed, tested, and deployed independently while still working together through Docker Compose orchestration. Shared code and utilities have been organized to reduce duplication and improve consistency.

## Services (compose.yaml)

The `compose.yaml` file defines the following services:

1.  **`nginx`** (optional - only runs when NGINX_PROXY_MODE=true)
    *   **Purpose:** Reverse proxy providing unified access to all services.
    *   **Image:** `nginx:1`
    *   **Ports:** `80:80` and `443:443` (configurable via NGINX_HTTP_PORT/NGINX_HTTPS_PORT)
    *   **Features:**
        *   Routes `/` and `/api/graphql` to the frontend app, which proxies GraphQL upstream, plus `/keycloak` to Keycloak
        *   SSL/HTTPS support with certificates from `Setup/Certificates/`
        *   Dynamic configuration based on environment variables
    *   **Configuration:** Uses template at `Setup/nginx/nginx.conf.template`

2.  **`ovis-frontend`** (Production)
    *   **Purpose:** Serves the optimized SvelteKit frontend application.
    *   **Build Context:** `./Frontend`
    *   **Port:** Loopback-only on `127.0.0.1:5173` for direct/local access; nginx remains the public entrypoint in proxy mode
    *   **Environment:** URLs and VITE variables configured at build time
    *   **Volumes:** Mounts the generated catalog file for frontend consumption.

3.  **`ovis-frontend-dev`** (Development - profile: dev)
    *   **Purpose:** Serves the SvelteKit frontend with Vite dev server and hot reload.
    *   **Build Context:** `./Frontend` (development target)
    *   **Port:** `5173:5173`
    *   **Environment:** VITE variables configured at runtime
    *   **Volumes:** Mounts source code for live updates
    *   **Network:** Uses alias `ovis-frontend` for nginx compatibility

4.  **`ovis-backend-apollo`**
    *   **Purpose:** The main backend API endpoint using Apollo GraphQL.
    *   **Build Context:** `./Backend/Apollo`
    *   **Port:** Internal service on port `4001` (the frontend reaches it through `/api/graphql`)
    *   **Environment:** Defines ports, database connection (`ADDRESS`, `DB`), CORS settings.
    *   **Depends On:** Database, Data Preprocessing service.
    *   **Source updates:** Rebuild the Apollo image after source changes. Source and dependencies run together from the image; old host dependencies and persistent dependency volumes cannot override them.

5.  **`ovis-backend-database-mongodb`**
    *   **Purpose:** Provides the MongoDB database instance.
    *   **Image:** `mongo:8.0.4` by default. Set `OVIS_MONGODB_IMAGE` to use another registry or pinned image. Bridgehead CCP deployments keep their dedicated image selection in `ccp/modules/ovis-compose.yml`.
    *   **Initialization:** Uses `./Backend/MongoDB/initdb.js` to initialize the database on first run.

6.  **`ovis-backend-mongodb-data-preprocessing`**
    *   **Purpose:** Preprocesses data fetched by CCP adapter and generates the data catalog.
    *   **Image:** `node:23`
    *   **Depends On:** `ovis-backend-data-import`.
    *   **Logic:** Waits for `/shared/omock.json` (output from the CCP adapter), copies it to `./Preprocessing/omock.json`, runs `./Preprocessing/preprocessor.mjs` for data preprocessing, and then runs `./createCatalog.mjs` to generate `ovis-catalogue.json`. Uses a shared volume `shared_data`.
    *   **Healthcheck:** Checks if `/app/ovis-catalogue.json` has been created.
    *   **Volumes:** Mounts `./Backend/MongoDB` for access to preprocessing scripts.

7.  **`ovis-backend-data-import`**
    *   **Purpose:** Imports data based on `OVIS_IMPORT_MODE` (`demo`/`ccp`/`onkostar`/`credos`).
    *   **Build Context:** `./Backend/Data-Import/${OVIS_IMPORT_MODE}`
    *   **Modes:**
        *   **CCP:** Fetches from FHIR server (requires FHIR_* variables)
        *   **CREDOS:** Generates OMOCK from mounted CREDOS `.txt` export files, or uploads a mounted `omock.json` override
        *   **DEMO:** Uses demo data with omock.json
        *   **ONKOSTAR:** Connects to ONKOSTAR database (requires ONKOSTAR_DB_* variables)
    *   **Output:** Uploads the selected `omock.json` payload to the preprocessing service.

### Volumes

*   **`shared_data`:** Used for sharing data between the data import services
*   **Apollo dependencies:** Installed from the lockfile inside the image; no persistent `node_modules` volume is mounted over them.
*   **`mongo_db`:** MongoDB data persistence
*   **`mongo_conf`:** MongoDB configuration persistence

### MongoDB Backups & Restore

Two helper services keep your MongoDB data resilient:

*   **`mongodb-backup`** executes `Setup/Backups/scripts/mongodb-backup.sh` on a schedule. It always connects to `ovis-backend-database-mongodb` and backs up the fixed `onc_test` database. A snapshot becomes available to restore only after all existing configured collections are successfully dumped; incomplete dumps stay outside the published snapshot directories. A collection not yet created in an older database may be skipped only after MongoDB confirms it is absent. Configure these deployment choices in `.env` as needed:
    *   **`MONGO_BACKUP_COLLECTIONS`** – Comma-separated collections to export (default `user,platformConfiguration,platformDocument`).
    *   **`MONGO_BACKUP_RETENTION`** – Number of scheduled snapshots to retain; set to `0` to disable pruning (default `0`). The latest verified shutdown archive is retained separately.
    *   **`MONGO_BACKUP_INTERVAL_SECONDS`** – Delay between backups in seconds (default `21600`, i.e. six hours).
*   **`mongodb-restore`** is a one-shot init container. At stack startup it restores each empty target collection in `onc_test` independently, while preserving collections that already contain data. Configure it with:
    *   **`MONGO_RESTORE_COLLECTIONS`** – Comma-separated collections eligible for restore (default `user,platformConfiguration,platformDocument`).
    *   **`MONGO_RESTORE_IGNORE_IDS`** – Seed-record IDs ignored only in the `user` collection when deciding whether restore is necessary (default `ovis-root`).

Both scripts always include `user`, `usageEvent`, `platformConfiguration` and `platformDocument`, even when an older `.env` explicitly lists only `user` and `usageEvent`. This protects the platform settings and PDFs uploaded through the admin area. `MONGO_BACKUP_REQUIRED_COLLECTIONS` and `MONGO_RESTORE_REQUIRED_COLLECTIONS` can add collections but cannot exclude these four. Older snapshots without platform documents remain usable for the collections they contain. The example `.env` files set a 10-second interval and retain three snapshots; the defaults above apply when those variables are unset.

Snapshots live in the host directory `Setup/Backups/mongodb`, which survives `docker compose down -v`. Keep this directory when updating or replacing the checkout. With Docker Compose 2.30.0 or newer, the updated Compose files run a final backup before stopping the database, including on the first shutdown of an existing running installation after `git pull`. The hooks are supplied by the current Compose configuration, so the backup container does not need a separate recreation step. The API stops accepting writes first, and MongoDB verifies that its protected collections match the saved shutdown snapshot before allowing shutdown. A failed backup or verification aborts this shutdown instead of proceeding with database removal.

Both update paths keep the usual commands: update the checkout, remove the database volume in the evening, and start again the next day. No separate backup command is needed:

```bash
# Local build: shut down in the evening, rebuild/start the next day
git pull
docker compose down -v
docker compose up --build -d

# Prebuilt images: use this Compose file for both shutdown and startup
git pull
docker compose -f compose-image.yaml down -v
docker compose -f compose-image.yaml pull
docker compose -f compose-image.yaml up -d
```

Shutdown hooks require running containers. If an older MongoDB container is already stopped or has crashed before this update, bring the stack up normally before using `down -v` so the hooks can capture its existing data. Hard kills and host failures cannot guarantee a final snapshot; the last successful saved backup remains available. On a fresh database, restoration runs before the API starts. Documents already missing from both MongoDB and the saved snapshots must be uploaded again; an update cannot reconstruct them.

For regression checks, run `node --test Setup/Backups/scripts/mongodb-backup-restore.test.mjs Setup/Backups/scripts/mongodb-lifecycle.test.mjs`. These checks exercise the Bash scripts and shutdown hooks with mocked MongoDB tools and render both Compose configurations; they require Bash and the Docker Compose CLI, but no Docker daemon.

Manual restores remain available when you want to seed staging or experiment locally:

```bash
# Restore the user collection from a specific snapshot
mongorestore \
  --host ovis-backend-database-mongodb \
  --db onc_test \
  --collection user \
  Setup/Backups/mongodb/<TIMESTAMP>/onc_test/user.bson

# Restore the full onc_test database
mongorestore \
  --host ovis-backend-database-mongodb \
  --db onc_test \
  --drop \
  Setup/Backups/mongodb/<TIMESTAMP>/onc_test
```

Always stop (or at least quiesce) dependent services before restoring production data manually, and periodically verify snapshots by restoring into a staging instance.

## Configuration

OVIS uses environment variables for deployment choices and secrets. Fixed internal service contracts are intentionally not configurable. Copy `.env.example` to `.env` and configure the remaining values as needed.

### Core Settings
*   **`APP_DOMAIN`**: Hostname where the application is hosted (default: `localhost`)
*   **`OVIS_IMPORT_MODE`**: Data import mode - `demo`, `ccp`, `onkostar`, or `credos`
*   **`OVIS_IMPORT_CREDENTIAL_MODE`** defaults to `env-file`. ONKOSTAR also supports `encrypted-file` for unattended imports after unlocking and `prompt-per-import` for interactive imports. Apply either mode with `sh init.sh`. [Import setup](Setup/Import/README.md)
*   **`PUBLIC_LOGIN_ENABLED`**: Require login in demo mode (`true` or `false`). Clinical import modes always require login. Anonymous demo access is read-only.

### Service Ports
Port numbers for direct access (when `NGINX_PROXY_MODE=false`):
*   **`FRONTEND_PORT`**: Frontend service (default: `5173`)
*   **`EXPRESS_PORT`**: Express auth service (default: `8251`)
*   **`KEYCLOAK_PORT`**: Keycloak service (default: `8252`)

Apollo always listens on internal port `4001`; it is reached through the frontend proxy and is not exposed directly.

### Authentication
*   **`KEYCLOAK_ADMIN`**: Keycloak admin username
*   **`KEYCLOAK_ADMIN_PASSWORD`**: Keycloak admin password
*   **`KEYCLOAK_CLIENT_SECRET`**: OAuth client secret
*   **`KEYCLOAK_ADMIN_CLIENT_SECRET`**: Admin client secret

Apollo verifies access tokens with the configured Keycloak realm and checks the active OVIS user record on each request. Roles and assigned cohort filters are enforced on the server. The Keycloak realm and client IDs are fixed to `ovis`, `ovis_client`, and `admin-cli`; client secrets remain server-side. `KEYCLOAK_ISSUER` can optionally pin the exact public realm issuer.

Deploy the updated frontend, Apollo API, Express authentication service and Compose configuration together. See [SECURITY.md](SECURITY.md) for the access policy, local test commands and remaining deployment checks. Password recovery now uses Keycloak email links; configure Keycloak SMTP and service-account permissions. The former code-check/reset endpoints return HTTP 410.

### Database Configuration
*   **`POSTGRES_PASSWORD`**: Password for the fixed `keycloak` PostgreSQL database and user

The MongoDB database is fixed to `onc_test`.

### Nginx Proxy Configuration
*   **`OVIS_PUBLIC_ORIGIN`**: Optional public browser origin (for example `https://ovis.example.org`) when an external reverse proxy uses a different public port or protocol than the internal OVIS nginx. Do not include a path such as `/demo`.
*   **`NGINX_PROXY_MODE`**: Enable nginx reverse proxy - `true` (recommended) or `false`
*   **`NGINX_SSL_ENABLED`**: Enable HTTPS - `true` or `false`
*   **`NGINX_HTTP_PORT`**: HTTP port (default: `80`)
*   **`NGINX_HTTPS_PORT`**: HTTPS port (default: `443`)
*   **`NGINX_WORKER_PROCESSES`**: Worker processes (default: `auto`)
*   **Certificates directory**: `./Setup/Certificates/` with `cert.pem` and `privkey.pem`

### External Integrations

#### FHIR Server (for CCP mode)
*   **`FHIR_SERVER_URL`**: FHIR server endpoint URL
*   **`FHIR_USERNAME`**: FHIR authentication username
*   **`FHIR_PASSWORD`**: FHIR authentication password
*   **`ICD10_FILTER`**: Optional ICD-10 code filter

#### ONKOSTAR Database (for ONKOSTAR mode)
*   **`ONKOSTAR_DB_HOST`**: Database host
*   **`ONKOSTAR_DB_PORT`**: Database port (default: `3306`)
*   **`ONKOSTAR_DB_USER`**: Database username
*   **`ONKOSTAR_DB_PASSWORD`**: Database password

#### CREDOS Exports (for `credos` mode)
*   Source- and image-compose read CREDOS `.txt` exports from `Backend/Data-Import/credos/CREDOSExportFiles`, mounted at `/input/CREDOSExportFiles`.
*   The importer fails early when no `.txt` export files are present.
*   **`OVIS_SITE_OMOCK_FILE`**: Optional generic `omock.json` override. When this file is mounted, CREDOS generation and export-file validation are skipped.
*   Use lowercase `OVIS_IMPORT_MODE=credos`; uppercase `CREDOS` is not a valid Docker import mode.

#### Keeping or deleting file exports after import

Set `OVIS_IMPORT_FILE_POLICY` in the site's `.env`. The default, `keep`, mounts the export folders read-only and keeps the same delivery available for repeat imports. With `delete`, OVis removes the source files it read once MongoDB preprocessing and catalogue generation confirm that delivery. Apply the setting with `docker compose up -d --build` for a source installation. Image deployments need updated importer and preprocessor images.

This setting covers CREDOS exports, the optional UTMS/Ulm exports in `Backend/Data-Import/credos/UTMSExportFiles` (`STUDY_SYSTEM=ULM`), and UTMS/TUM exports in `Backend/Data-Import/onkostar/UTMSData` (`STUDY_SYSTEM=TUM` under ONKOSTAR). These adapters read dollar-delimited `.txt` files. An external `omock.json` bypasses source cleanup. Database imports, generated OMOCK files and unrelated files are outside the cleanup scope.

#### Large `omock.json` stress testing
Use `scripts/generate-large-omock.py` to create a large demo-derived `omock.json` for import and preprocessing tests. By default, the generator duplicates all demo collections and remaps `patID`, `tumorID`, and `therapyID` values consistently across copies, so the generated file behaves like a larger linked export rather than only a large patient table.

```bash
python3 scripts/generate-large-omock.py \
  --source Backend/Data-Import/demo/omock.json \
  --output /tmp/ovis-large-omock.json \
  --target-gib 2.1

# Or scale every top-level collection to at least 100k rows:
python3 scripts/generate-large-omock.py \
  --source Backend/Data-Import/demo/omock.json \
  --output /tmp/ovis-100k-linked-omock.json \
  --min-rows-per-collection 100000

OVIS_IMPORT_MODE=demo \
OVIS_SITE_OMOCK_FILE=/tmp/ovis-large-omock.json \
docker compose up --build ovis-backend-data-import
```

The preprocessing service streams large input files and writes MongoDB inserts in batches, so this test is intended to catch regressions that reintroduce full-file buffering or collection-wide catalogue reads.
Use `--min-rows-per-collection 100000` when you want each top-level array to contain at least 100k rows. Use `--mode patient-payload` only when you intentionally want the older patient-only payload stress test.

#### UTMS Database
*   **`UTMS_DB_HOST`**: Database host
*   **`UTMS_DB_PORT`**: Database port (default: `3306`)
*   **`UTMS_DB_USER`**: Database username
*   **`UTMS_DB_PASSWORD`**: Database password
*   **`UTMS_DB_NAME`**: Database name

### Optional: Proxy Configuration for Restricted Networks
Only set proxy variables if your server needs an outbound corporate proxy. Otherwise leave them empty.

*   **`OVIS_HTTP_PROXY`**: HTTP proxy URL (example: `http://proxy.example.org:8080`)
*   **`OVIS_HTTPS_PROXY`**: HTTPS proxy URL (example: `http://proxy.example.org:8080`)
*   **`OVIS_NO_PROXY`**: Comma-separated hosts/domains that should bypass the proxy (example: `localhost,127.0.0.1,::1,keycloak,postgres,nginx,express-auth,ovis-frontend,ovis-frontend-dev,ovis-backend-apollo,ovis-backend-database-mongodb,ovis-backend-mongodb-data-preprocessing,ovis-backend-data-import,mongodb-restore,mongodb-backup,.example.org,.example.net,.svc,.cluster.local`)

These values are consumed by build/runtime-sensitive services (frontend, apollo, express-auth, data-import, preprocessing, keycloak). No proxy is used unless you explicitly set them.

### GraphQL Route Handling
Standard setups do not require any manual GraphQL endpoint configuration. OVIS resolves the internal GraphQL route automatically by deployment mode.

### Removed Variables
The following variables are no longer needed in the main OVIS compose stack:
- `VITE_EXPRESS_BASEURL` - Constructed based on proxy mode and SSL settings
- `ADDRESS` - Always `mongodb://ovis-backend-database-mongodb:27017`; rename any legacy misspelled Mongo override to this key
- All `NGINX_*_UPSTREAM` variables - Hardcoded to container names

## Development

### Quick Start
```bash
# Copy and configure environment
cp .env.example .env
# Edit .env with your settings

# Development mode (for active development)
docker compose --profile dev up --scale ovis-frontend=0 --build -d
```

### Development vs Production Modes

**Production Mode:**
- Pre-built, optimized SvelteKit application
- Faster startup, smaller memory footprint
- Use for testing, staging, production deployments
- Command: `docker compose up --build -d`

**Development Mode:**
- Vite dev server with hot reload
- Live code updates without restart
- Slower startup, higher memory usage
- Use for active frontend development
- Command: `docker compose --profile dev up --scale ovis-frontend=0 --build -d`

### Development Tips
*   **Frontend Hot Reload:** Development mode mounts source code for live updates
*   **Backend Restart:** Uses `node --watch` for automatic restarts on code changes
*   **Demo Mode:** Use `OVIS_IMPORT_MODE=demo` for development without external dependencies
*   **SSL Setup:** Place certificates in `Setup/Certificates/` and set `NGINX_SSL_ENABLED=true`

### Authentication Setup

OVIS creates a pre-configured root user for immediate access, but the password must be supplied via `.env`.

#### Default User Credentials (without LDAP)

The system includes a pre-configured admin user:
- **Username**: value of `OVIS_ROOT_USERNAME` (default: `ovis-root`)
- **Password**: value of `OVIS_ROOT_PASSWORD` in `.env` (**required**, no built-in default)

Set `OVIS_ROOT_PASSWORD` in `.env` before the first start. Compose will fail fast if it is missing or empty.

#### Login Access

1. **Start Services**
   ```bash
   docker compose up --build -d
   ```

2. **Wait for Services to Initialize** (2-3 minutes)
   ```bash
   # Check if Keycloak is ready
   docker logs ovis-keycloak
   # Look for "Started" messages
   ```

3. **Login to Application**
   - Go to `http://localhost/` (or `http://localhost:5173` in direct mode)
   - **Username**: value of `OVIS_ROOT_USERNAME` in `.env`
   - **Password**: value of `OVIS_ROOT_PASSWORD` in `.env`

#### Manual Keycloak Admin Access (Optional)

If you need to access Keycloak admin console:

1. **Access Keycloak Admin Console**
   - **Proxy Mode**: `http://localhost/keycloak/admin`
   - **Direct Mode**: `http://localhost:8252/keycloak/admin`
   - **Login**: use `KEYCLOAK_ADMIN` / `KEYCLOAK_ADMIN_PASSWORD` from `.env`

2. **Switch to OVIS Realm**
   - Click dropdown (top-left, shows "master")
   - Select **"ovis"**

To add a new user to OVIS, follow these steps:

#### **A. Create the User in OVIS Frontend**

1. **Navigate to User Management:**
   - In the OVIS frontend, go to the **User Management** section.
2. **Create the User:**
   - Scroll to the **Create User** area.
   - Enter the desired **username** for the new user.
   - Click **Submit**.
   - The user will be created in both OVIS and Keycloak, but will be **inactive** by default.

#### **B. Set Up the User in Keycloak**

1. **Open Keycloak Admin Console:**
   - Go to the Keycloak admin console.
   - Navigate to **Users** and click **Add User**.
2. **Fill in User Details:**
   - **Username:** Enter the exact username you used in OVIS.
   - **Email Verified:** Check this box.
   - **Email/First Name/Last Name:** You can use dummy values if needed.
   - Click **Create**.
3. **Set User Password:**
   - After creating the user, select them from the list.
   - Go to the **Credentials** tab.
   - Set a password for the user.
   - Click **Save**.
4. **Clear Required Actions:**
   - Go to the **Required Actions** tab.
   - Uncheck any pending actions (such as `UPDATE_PASSWORD`).
   - Click **Save**.

#### **C. Activate the User in OVIS**

1. Return to the OVIS frontend **User Management** section.
2. Find the new user and use the **Status** button to change their status to **active**.

The user can now log in with their credentials.

#### Common Issues

**"Invalid user credentials" Error:**
- Cause: Incorrect username/password combination
- Fix: Use `OVIS_ROOT_USERNAME` / `OVIS_ROOT_PASSWORD` from `.env` (`OVIS_ROOT_PASSWORD` is required)

**Connection Errors:**
- Ensure all services are running: `docker ps`
- Check service logs: `docker logs ovis-keycloak`

**Keycloak Not Ready:**
- Wait for initialization to complete (2-3 minutes)
- Check logs for "Started" messages

## User Creation and Role Management

OVIS uses a dual-system approach: **OVIS handles application-level user management** while **Keycloak handles authentication**. This requires coordinated setup across both systems.

### User Creation Process

#### Step 1: Create User in OVIS Frontend
1. **Login as admin/super-admin** to OVIS
2. **Navigate to User Management** section
3. **Enter user identifier** (usually email address)
4. **Click Submit** → Creates user in MongoDB with:
   - Role: `"user"` (default)
   - Status: `"inactive"` (must be activated later)

#### Step 2: Create User in Keycloak (Manual)
1. **Access Keycloak Admin Console**:
   - URL: `http://localhost/keycloak/admin` (proxy mode)
   - Login: `Ovis_kyclk_admin` / `test`

2. **Switch to OVIS Realm**:
   - Click dropdown (top-left, shows "master")
   - Select **"ovis"**

3. **Create New User**:
   - Navigate: **Users** → **Create**
   - Fill required details:
     - **Username**: Same as OVIS identifier
     - **Email**: User's email address
     - **First/Last Name**: User's name
     - **Email Verified**: ON
     - **Enabled**: ON
   - Click **Save**

4. **Set Password**:
   - Go to **Credentials** tab
   - Click **Set Password**
   - Enter secure password
   - **CRITICAL**: Set **"Temporary"** to **OFF**
   - Click **Save**

5. **Clear Required Actions** (if any appear):
   - Go to **Required Actions** tab
   - **Uncheck** all pending actions
   - Click **Save**

#### Step 3: Activate User in OVIS
1. **Return to OVIS User Management**
2. **Find the new user** in the table
3. **Click status button** to change "inactive" → "active"
4. **User can now login** with their credentials

### Role Management System

#### Role Hierarchy (lowest to highest):
```
user → manager → admin → super-admin
```

#### Permission Matrix:
| Current Role | Can Promote | Can Demote | Can Delete |
|-------------|-------------|------------|------------|
| **super-admin** | manager→admin | admin→manager, manager→user | admin, manager, user |
| **admin** | user→manager | manager→user | manager, user |
| **manager** | none | none | none |
| **user** | none | none | none |

#### Role Assignment:
1. **In OVIS Interface**:
   - Use ▲ (promote) and ▼ (demote) buttons in User Management table
   - Buttons appear based on your current role permissions

2. **Role Promotion Examples**:
   - Admin can promote: user → manager
   - Super-admin can promote: user → manager → admin
   - Cannot skip role levels

3. **In Keycloak** (optional):
   - Users → Select user → **Role Mapping**
   - Assign realm roles: `default-roles-ovis`
   - Add custom roles as needed

### Why Manual Setup is Required

- **Security by Design**: Prevents unauthorized account creation
- **Separation of Concerns**: OVIS manages app permissions, Keycloak handles authentication
- **No Automatic Sync**: Database users and Keycloak users are managed separately
- **Fine-grained Control**: Admins control exactly who gets access

### Common Issues and Solutions

**User exists in OVIS but can't login:**
- Cause: Missing Keycloak account
- Fix: Create corresponding Keycloak user (Step 2 above)

**Role promotion buttons not visible:**
- Cause: Insufficient permissions
- Fix: Check your role level and permission matrix

**User status shows "inactive":**
- Cause: User not activated in OVIS
- Fix: Click status button to activate user

**Can't see user management interface:**
- Cause: Not logged in as admin/super-admin
- Fix: Login with admin credentials or request role promotion

### Best Practices

1. **Always set passwords as non-temporary** in Keycloak
2. **Activate users immediately** after creation
3. **Follow role hierarchy** - don't skip levels
4. **Test login** immediately after user setup
5. **Document user roles** for your organization
6. **Regular cleanup** of inactive/unused accounts

## Dynamic Catalogue System

OVIS features a dynamic catalogue loading system that automatically updates search criteria and filtering options without requiring container restarts.

### How It Works

1. **Data Processing**: The `ovis-backend-mongodb-data-preprocessing` service generates the catalogue from MongoDB data
2. **Shared Volume**: A Docker volume (`catalogue_volume`) shares the catalogue between containers
3. **Automatic Detection**: Frontend polls for changes every 30 seconds and updates reactively
4. **Access Control**: `/api/catalogue` verifies the current backend session and applies the account's data restrictions before returning suggestions. Authentication is required outside an explicitly anonymous demo.

### Manual Catalogue Updates

You can edit the catalogue directly while containers are running:

```bash
# Edit catalogue content directly in container
docker exec ovis-ovis-backend-mongodb-data-preprocessing-1 bash -c \
  "sed -i 's/\"name\": \"TODO\"/\"name\": \"CUSTOM_LABEL\"/1' /app/generated/ovis-catalogue.json"

# Trigger new catalogue generation
docker exec ovis-ovis-backend-mongodb-data-preprocessing-1 node ./createCatalog.mjs

# Any file modification method works:
# - Direct editing with sed, awk, etc.
# - Copying new catalogue files
# - External scripts updating the file
```

### Verification

Check if updates are working:

```bash
# Inspect /api/catalogue in the browser network panel after signing in.
# Responses include timestamp and source, and are not publicly cached.

# After making changes, timestamp will automatically update
# Frontend will detect changes within 30 seconds
```

### Features

- ✅ **Zero Downtime Updates**: No container restarts required
- ✅ **Real-Time Sync**: Changes propagate within 30 seconds  
- ✅ **Works in All Modes**: Development and production modes
- ✅ **Any Edit Method**: Direct file edits, script updates, or regeneration
- **Protected fallback**: If the shared file is unavailable, the authenticated route requests the preprocessing service. The former public static catalogue has been removed.

### Troubleshooting
*   **Port Conflicts:** Change ports in `.env` if defaults are in use
*   **SSL Issues:** Ensure certificate files exist and have correct permissions
*   **Authentication:** Anonymous development is supported only with synthetic data in `OVIS_IMPORT_MODE=demo` and `PUBLIC_LOGIN_ENABLED=false`. Clinical modes always require a valid login.
*   **Data Import:** Check logs with `docker logs ovis-backend-data-import` for import issues
*   **Catalogue Not Updating:** Check API endpoint `/api/catalogue` for timestamps and errors


### Preprocessing Service Self-Contained Build

The preprocessing service (`ovis-backend-mongodb-data-preprocessing`) is built as a self-contained image with all dependencies baked in at build time. This avoids race conditions from shared `node_modules` volumes.

For a fresh public demo-mode restart, use:

```bash
OVIS_IMPORT_MODE=demo docker compose down -v && OVIS_IMPORT_MODE=demo docker compose up --build -d
```

ONKOSTAR fresh-start smoke tests require private SQL statements and database access that are not included in the public GitHub mirror.
