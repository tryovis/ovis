Data import requires a set of SQL files. These files are available only to users with a valid ONCOstar license and must be stored in this folder.

## DNPM overview and optional import

The `/dnpm` page appears as **Erweiterte MTB-Informationen**, immediately after Tumorboard.
It is excluded from CCP navigation and the export catalogue; direct CCP access does
not mount the DNPM views. The new histology origin fields and diagnosis-history
I/E and OE columns are also excluded from CCP tables, including table exports.
Its MTB table uses the existing `tumorBoard` collection and its normal filtering,
paging, sorting and export. The columns are PID, TID, TB date, days since diagnosis,
MTB recommendation (free text), rationale therapy recommendation,
NCT-MASTER, target found, molecular counselling, MV first consent date, MV status and
human genetic counselling recommended. Internal/external, OE, Art, Prä/Post and
presentation mode are omitted from this view. Recommendation and rationale are adjacent.

`originalRecommendation` comes from the TEXT column `dk_tumorkonferenz.empfehlung`,
which exists in Munich and is already extracted by both standard tumour-board queries.
It is displayed without the structured HO/OP/CH/ST codes or DNPM protocol excerpts.
The ordinary tumour-board view keeps its existing `recommendation` field. Pure legacy
UKW rows currently have no mapped original recommendation: do not substitute their
composite `recommendation` or infer a link to a standard board without a verified reference.

Rationale therapy recommendation was explicitly requested in Ms Hofer's email,
without an example screenshot. It remains separate until its meaning is clarified.
Pathology and standard therapies stay in their existing views.
Diagnosis history in the cohort and single-patient views reuses `diagnosis.internal`
and `diagnosis.organizationalUnit` as I/E and OE. These were already imported from
`dk_diagnose.internextern` and the performing institution/department references.
They describe the diagnosis location, not a verified referring physician or MTB site.
The upper-left Therapy history table reads the existing `dnpm` collection with
`eventType = therapyLine`. One stored row is displayed per imported entry, with
PID/TID, `lineNumber`, `startDate`, `endDate` and `substances`. The line number comes
from `dk_dnpm_therapielinie.nummer`; missing numbers stay empty and are not generated
from table order. It replaces the extended page’s
time chart; the ordinary Tumorboard page keeps that chart. No new lines, dates or
MTB associations are inferred, and source rows are not merged with standard therapies.

Set `OVIS_DNPM_ENABLED=true` in the deployment `.env` to include `dnpm.sql` in the
Onkostar export. The default is `false`: no DNPM table is queried on installations
without the module. Compose forwards the flag as `PUBLIC_DNPM_ENABLED`; only
`true` enables the DNPM page and its menu entry. A direct `/dnpm` visit while
disabled shows a disabled message without mounting the data tables/charts.
`PUBLIC_NAV_DNPM_ENABLED=false` separately hides the navigation entry.
Neither flag removes already imported records or replaces API access control.
The exporter checks the two optional `dk_dnpm_consentmv.e_broadconsent_*`
columns through `information_schema.COLUMNS`: it preserves them where available
and emits null where absent in the newer schema. The remaining DNPM fields are required.

The upper panel defaults to **Recommendations**, with **Treatment history** as
the second tab. One row represents one DNPM recommendation and linked tumour.
Studies and recommended substances come exclusively from
`dk_dnpm_uf_einzelempfehlung`; neither UTMS/study nor therapy documents are used
to fill them. `studien_alle` preserves the complete documented study list;
the single study/NCT/location fields are used only when that list is empty.
The JSON source fields are retained in the raw API/export without guessing their
undocumented structure. Empty DNPM values remain empty.

Coverage fields come from `dk_dnpm_followup`, resolving versioned catalogue
labels with raw-code fallback. Follow-ups are attached only through
`linktherapieempfehlung` and an exact patient/tumour match. The summary shows the
latest dated follow-up with a recorded coverage status. A later empty status
does not erase a documented decision; undated records appear only in history.
Conflicting statuses on the same date are all shown and flagged in the history.
The **History** button opens every linked follow-up, including application,
decision dates, rejection reason and implementation. No recommendation rows
are multiplied or collapsed by these follow-ups.

After upgrading, regenerate the Onkostar export and rebuild the `dnpm` collection
to populate the new fields and `dnpmRecommendationVersion: 1`. Existing nonempty
collections are retained by the preprocessor; redeployment alone is insufficient.

The mapping was checked against the **Munich test schema export dated 2026-11-02**
(MariaDB 10.6.18, 698 objects, 34 DNPM tables, no reported query errors), in addition
to the earlier LLMImporter schema. This is DDL, not a live data or form-catalogue export. Confirm
actual records, references, catalogue labels, consent terminology and query
performance on a test installation before production use. No clinical import or
existing deployment configuration was changed during implementation.

The optional raw `dnpm` collection/API preserves the following source records;
these are not separate frontend tabs:

| Raw `eventType` | Onkostar source | Main fields |
| --- | --- | --- |
| Treatment plans / `plan` | `dk_dnpm_therapieplan` | Target, human genetics recommendation/reason, protocol excerpt and source references |
| Recommendations / `recommendation` | `dk_dnpm_uf_einzelempfehlung` | Priority, category/type, substances, evidence, molecular alterations, study and NCT study ID |
| Treatment lines / `therapyLine` | `dk_dnpm_therapielinie` | Line number, recording date, start/end, substances/codes, status, outcome, termination and recommendation reference |
| Implementation / `followUp` | `dk_dnpm_followup` | Recommendation reference, implementation/non-implementation, treatment dates, response, status and notes |
| Consent / `consent` | `dk_dnpm_consentmv` | Current documented MV/sequencing, case identification, re-identification, electronic Broad Consent flag/date |
| Consent history / `consentHistory` | `dk_dnpm_uf_consentmvverlauf` | Individual consent states, date and form version |

One `dnpm` record is retained per source form and linked tumour. Multiple
recommendations, lines and consent history entries are not collapsed to the latest
entry. `sourceID`, `sourceTable`, `parentSourceID` and explicit form references
preserve provenance. `dnpmOccurrenceDate` for a treatment line is its recording
date; `startDate`/`endDate` remain separate. The source date precision code is
preserved as `datePrecision` in the API and full-field export.

Tumour assignment follows `erkrankung_prozedur`, `prozedur.hauptprozedur_id` and
the explicit DNPM references in the query (including `dk_dnpm_kpa.consentmv64e`).
Deleted procedures, procedures outside the selected patient masters and references
to another patient are excluded. `UNION` removes duplicate paths and terminates
cycles. A form with no evidenced tumour assignment remains attached to its
patient with `tumorID = null`. Patient filters can include it via `patID`;
diagnosis/other tumour filters still require an evidenced tumour association.
Authentication and assigned-cohort restrictions also apply to DNPM and its export.

Versioned catalogue labels fall back to the original code when no label exists.
Missing values remain null, never an inferred “No”. The electronic Broad Consent
flag reflects the stored checkbox (including the schema's default zero), not a
separate legal or clinical determination. “Target found” does not imply treatment
implementation. `studyNct` is a study registration identifier, **not NCT-MASTER**.
The treatment line's `terminationReason` maps `abbruchgrund`; the separate
`abbruchsgrund` column is not silently substituted without confirmation.

The preprocessor enriches each existing TB row once. `sourceIDs` retains all
source procedures contributing to that row; DNPM associations follow explicit
TB, parent and recommendation references within the same patient and tumour.
Dates alone never establish a link. Multiple linked status values remain chronological
within the same row, deduplicated and without date prefixes. Patient-level consent history is
evaluated only up to the TB date (undated and future states are excluded). The MV
summary shows one first documented positive consent date and the latest documented
MV status. Withdrawal or re-consent never resets the first date. Identification
permissions do not change the MV summary. Only explicit positive labels (`Ja`,
`zugestimmt`) establish the first date; unknown codes stay visible without inferring
a first consent date. Conflicting statuses on the latest date are explicitly unclear.
The complete history remains available in the raw DNPM collection. Rebuild existing
TB documents to populate coverage version 2; older MV summaries are marked missing.

The NCT-MASTER and Rationale Therapieempfehlung headings are red:
`dk_ukw_tb_mol.empfnctmaster` and `dk_ukw_tb_mol.rationaletherempfehlung` are already
mapped by the Würzburg importer, as is `dk_ukw_tb_mol.mol_aufklaer`; that table/these fields are absent from the Munich schema.
Molekulare Aufklärung has a normal heading because its Würzburg SQL connection
already exists; the demo shows Ja/Nein instead of explanatory placeholder text.
The header tooltips ask for confirmation of actual documentation in Würzburg;
it is not a patient-level missing-value indication and contains no TODO prefix.
Data cells have no missing-mapping colours or boxes; empty values show a neutral
dash. Table headings use abbreviations (Rat. Empf., MV Datum, MV Status,
Empf. humang.) with full labels in their tooltips. Chart choices retain full labels.
The extended table no longer displays diagnosis OE, internal/external or molecular report dates.
Report dates remain in the molecular diagnostics view. The following derived API field
is retained for compatibility but is no longer queried by the extended table:
`dnpmMolecularReportDates` reuses `molecularMarkerOccurrenceDate` from existing molecular
markers (source `dk_molekulargenetik.datum`). Dates are scoped to the same tumour/patient,
limited to the TB date, sorted and deduplicated. Reports without imported marker results
are not covered by this reuse; an empty value does not prove that no analysis occurred.
DNPM supplies target-found, human genetics recommendation and dated MV consent
states. A target found does not prove that a targeted therapy occurred.
The MV fields exist in Munich; confirm the `sequencing` form label and catalogue
values with the source system. Rationale therapy recommendation remains a distinct
field with an unresolved source in Munich; request an example and intended meaning from Würzburg.
Molecular counselling (`mol_aufklaer`) must not be equated with MV consent. Munich
also contains `dk_mr_consent` with distinct `consentstatusmtb`, `consentdatummtb`,
`einwilligungmtb`, `datumeinwilligungmtb`, and `datumwiderrufmtb` fields, referenced
by `dk_dnpm_kpa.consentmtb`. Confirm whether the Würzburg field denotes that consent
or a different counselling event before assigning the same semantics.
Both charts use the reduced categorical column set; dates and free text are excluded
from categorical grouping. The extended page has no time chart; the ordinary
Tumorboard page continues to provide the timeline.

Deploy the importer, preprocessor, Apollo backend and frontend together. Recreate
the frontend after flag changes, regenerate the Onkostar export, and rebuild the
`tumorBoard` and `dnpm` collections/catalogue through the existing import/reset workflow. The
preprocessor deliberately retains nonempty collections; redeployment alone does
not refresh existing data. Do not enable DNPM on a schema without all queried
tables. The clinical database and Docker import pipeline were not available for
an end-to-end import here.

Focused checks (use the project's supported Node runtime):

```sh
# Backend/Data-Import/onkostar
node --test dnpm.test.mjs dnpmSchema.test.mjs sqlStatements.test.mjs
python dnpm_sql_test.py
python tumorboard_sql_test.py
# Backend/MongoDB/Preprocessing
node --test dnpmTumorboard.test.mjs dnpmRecommendations.test.mjs
# Backend/Apollo
node --test accessControl.test.js astTranslator.test.js resolver/clinicalExport.test.js
# Frontend
node --test src/config/dnpm.test.mjs src/graphQl/gql-dnpm.test.mjs src/graphQl/gql-tumorboard.test.mjs src/tableCellLifecycle.test.mjs
npm run build
```

`Frontend/e2e/dnpmRecommendations.mjs` checks the built frontend with synthetic
DNPM responses: separate recommendations, complete studies and follow-up history,
literal text escaping, filtering, tab switching, retry and layout at 1920/1280px.
Run with `OVIS_TEST_URL` pointing at a loopback preview server and the installed
`OVIS_PLAYWRIGHT_MODULE`/`OVIS_CHROMIUM` paths. Also run with
`OVIS_TEST_DNPM_DISABLED=true` against a preview started without
`PUBLIC_DNPM_ENABLED`; the page and menu must stay disabled and no DNPM data
requests may be sent. These browser fixtures do not replace live MariaDB acceptance.

The Python check executes the actual DNPM SQL against synthetic in-memory SQLite
fixtures, covering repeated records, versioned labels, nulls, master selection,
deleted/cross-patient references, cycles and unassigned consent. It does not
validate MariaDB execution. The current hosted UI check is `Frontend/e2e/dnpmHosted.mjs`.
Start the isolated `compose.dnpm-demo.yaml` stack, set `OVIS_PLAYWRIGHT_MODULE` and
optionally `OVIS_CHROMIUM` to installed module/browser paths, then run
`node e2e/dnpmHosted.mjs` from Frontend. Use `OVIS_TEST_URL` for the loopback URL and
`OVIS_TEST_OUTPUT` for screenshots. This check uses the real synthetic omock -> MongoDB
-> GraphQL pipeline. It covers the MTB category chart, therapy-history source rows,
patient/tumour filters, missing values, paging, maximizing/restoring and both viewport sizes.

## Würzburg tumorboard columns

Set `wuerzburgTBExtension=true` in the deployment `.env` to select
`tumorBoardWuerzburg.sql` and show its ten additional columns in the tumorboard
table. Compose forwards this same setting to the frontend at runtime as
`PUBLIC_WUERZBURG_TB_EXTENSION`; no second setting is needed. The default is
`false`, which selects the standard SQL and hides the additional columns.

The extra fields cover referrer, human genetics consultation, pathology report,
therapy proposals, rationale, molecular analysis, NCT-MASTER, targeting, remarks
and molecular counseling. They extend the existing UKW events. Standard events
have null extension fields; the existing event selection and combined
`recommendation` text are preserved.

Deploy the updated importer, Apollo backend and frontend together. Recreate the
frontend after changing the flag and rerun the tumorboard import and preprocessing
to populate the new fields in existing installations.

Run `python tumorboard_sql_test.py` from the importer directory to check synthetic
standard/UKW events and field mappings. The check uses SQLite with MySQL scalar
helpers and adapts ordered `GROUP_CONCAT`; it does not validate a live MariaDB
import. The frontend query/flag contract can be checked from `Frontend` with
`node --test src/graphQl/gql-tumorboard.test.mjs` (backend dependencies required).

## Progress report IDs

`progress.sql` already exports `reportID` from `lkr_meldung.tan`, linked through
`lkr_meldungsteil.prozedur_id` to `dk_verlauf.id`. Only reports with `art IN (3, 5)`
and a non-null TAN are included. Multiple TANs for one procedure are deduplicated,
sorted and joined with commas. A progress record without a matching report keeps
a null `reportID`.

The preprocessor preserves this field in the `progress` collection. GraphQL
`getCourses` exposes it as `course.reportID`, and `/progress` displays it in `R-ID`
(`M-ID` in German). Existing database records require a refreshed Onkostar export
and progress preprocessing to show newly available IDs. This mapping does not
establish whether a particular live installation has matching registry reports.

## Patient vital date

`patient.sql` includes `patient.letzte_information` as an additional candidate for
the last vital date. It uses the latest value across rows with the same
`patienten_id` within the configured `ONKOSTAR_PATIENTENSTAEMME`. Demographics
continue to come from the most recently created selected patient row.

When this date is newer than all existing Abschluss and Best-of-Tumor candidates,
or is the only available candidate, the source label is `Am Leben (KIS)`.
Existing sources retain priority on equal dates. A known death date retains its
existing priority over all contact/information dates.

This mapping intentionally treats the KIS information date as a vital-date
candidate for evaluation; the schema alone does not establish whether a site's
KIS supplies a contact date or an administrative update date.

Run `python patient_sql_test.py` from the importer directory for focused synthetic
checks. The test executes the actual SQL using SQLite, ISO date strings and a
MariaDB-compatible `CONCAT` helper; it does not validate a live MariaDB import.
To observe the changed values in OVis, regenerate the Onkostar export and rebuild
the preprocessed collections through the existing import/reset workflow.

## Nuclear medicine and other therapies

`therapy.sql` imports these as `generalType = nuclear` and `generalType = other`.
Common therapy fields (dates, intention, status, department, treatment setting,
termination reason and linked procedures) retain their existing mappings.

| Output field | Nuclear medicine (`dk_nuklearmedtherapie`) | Other (`dk_sonstigetherapie`) |
| --- | --- | --- |
| `subType`, `subTypeCode` | `therapieart` | `art` |
| `subTypeDetail`, `subTypeDetailCode` | `sonstigetherapieart`, only when `therapieart = M` | `arterweitert`, only when `art = A` |
| `radioNuclid`, `radioNuclidCode` | `radionuklid` | null |
| `radiopharmaceutical`, `radiopharmaceuticalCode` | `radiopharmakon` | null |

Each label is resolved through `property_catalogue_version_entry` using both the
source code and its corresponding `*_propcat_version`. Missing, null or blank
labels fall back to the trimmed source code; unanswered values remain null.
The separate `*Code` fields preserve the source codes. Additional fields are null
for the four other therapy types. Detail fields follow Onkostar's conditional
visibility so values left over from a different therapy type are not presented.

Nuclear medicine uses `therapieart` (for example MPRRT or MPSMA), not the separate
`adtapplikationsart` reporting field. `radioNuclid` deliberately matches the existing
OVis radiation field spelling. The optional radiopharmaceutical is distinct from
the radionuclide, for example DOTA-TATE versus Lu-177.

After deploying these changes, rerun the Onkostar therapy import and preprocessing
to populate new fields and correct existing nuclear therapy labels. An application
deployment alone does not rewrite previously imported records.

Focused checks, run from `Backend/Data-Import/onkostar`:

```sh
node --test sqlStatements.test.mjs
python therapy_sql_test.py
```

The Python check uses only the standard library and synthetic in-memory fixtures.
It executes the actual nuclear/other SELECT branches, verifies versioned labels,
code fallbacks, conditional details and common fields, and checks projection order
across all six UNION branches. It does not connect to a live Onkostar database or
validate MariaDB-specific aggregation expressions elsewhere in the query.

## Pathology report origin in Histology

`histology.sql` imports `pathologyInstitute` from `dk_pathologie.durchfuehrendeoe`
and `durchfuehrendeoe_fachabteilung`, resolved through `organisationunit.description`.
`pathologyLocation` resolves `dk_pathologie.ort` with its matching catalogue version,
falling back to the raw code if a label is absent. These columns exist in the Munich
schema and represent the performing institute/location, not the separate specimen sender.
The Histology table places `Mix` before `I/E` and `Patho.`; the extended MTB table does not.
The existing Histology date remains `histologiedatum` (histology/sample date).

Pathology-derived histology rows retain their own origin. Diagnosis-only histology rows
stay empty rather than inheriting a diagnosis OE as an unverified pathology institute.
Refresh the histology export and materialized collection to populate these fields.
