# Demo data

`omock.json` is the bundled input for `OVIS_IMPORT_MODE=demo`. The importer image
copies this file at build time. A file supplied through `OVIS_SITE_OMOCK_FILE`
takes precedence over the bundled copy.

## Single-view diagnosis history

Demo patient `12345902` (`Solar Arrow`) has a histology code and a unique
synthetic diagnosis `reportID` on each of its eight diagnoses. Six missing
histologies were filled with code/text pairs already used in the demo; the two
existing histologies are preserved. Report IDs use `DEMO-D-<six-digit tumorID>`,
for example `DEMO-D-004171`. Both fields are stored directly in `diagnosis`, as
requested by the single-view history table. The preprocessing sample contains
the same additions.

These are synthetic UI fixtures, not clinical findings or registry-issued IDs.
Dates and other diagnosis fields remain unchanged. Rebuild the bundled demo
importer and reimport the demo to update an existing database; a browser reload
alone does not refresh the stored records.

## Systemic therapy protocols

The 71 systemic demo records that duplicated the encoded substance list in
`protocol` now use readable names, for example `Carboplatin / Paclitaxel`.
These are descriptive demo labels derived from the existing substance names,
not inferred clinical regimen names. Each combination remains one protocol.
The original `substance` values retain their names, ATC codes and import
separators. Missing protocols and the three existing `Test` values are preserved.
The bundled preprocessing sample contains the same protocol corrections.

## Radiation therapies

All 1,057 radiation therapies now have at least one single-radiation detail.
The 39 original `singleRadiation` records are preserved exactly; 1,020 missing
details were appended using deterministic synthetic UI fixtures. No existing
therapy, diagnosis, patient or other collection was changed for this addition.

The added fixtures cover teletherapy and brachytherapy, photon and electron
radiation, IMRT, VMAT and conformal techniques, stereotactic and breath-controlled
examples, primary sites and regional lymph nodes. Anatomical target codes follow
the existing diagnosis localization and use the preprocessor's area catalogue.
Single and total doses are in `Gy`, with each total equal to the single dose
multiplied by 4, 5, 10, 20, 25 or 30 fractions. These are representative software
test combinations, not treatment recommendations or clinically validated plans.
They contain no values copied from a clinical or test-system export.

Existing start dates remain unchanged. All 1,020 affected parent therapies have
no end date, which remains missing; no treatment calendar or completion date is
invented. The brachytherapy dose-delivery `duration` stays null rather than being
used as a course duration. Original demo details can contain inconsistent dose
values and are retained for backwards compatibility.

After preprocessing, `/therapy-radiation` should show 1,058 detail rows across
1,057 therapies, with populated type, dose and target fields. The raw collection
has 1,059 records: the original detail for therapy `115` belongs to an existing
systemic therapy and is therefore absent from the radiation page. The original
therapy ID `133` is shared by a radiation and an operation record; its existing
detail is preserved. Every newly added detail has exactly one radiation parent,
and no new duplicate IDs or ambiguous references were introduced.

## Nuclear medicine and other therapies

The synthetic demo includes 229 nuclear medicine and 15 other therapy records:

- The 223 existing nuclear medicine records now include the nullable source-code,
  detail, radionuclide and radiopharmaceutical fields. The 18 records without a
  therapy type retain empty details to exercise missing-value handling.
- Six additional nuclear medicine records cover PSMA, radioiodine and
  radioimmunotherapy. Together with the existing PRRT, SIRT and other metabolic
  radionuclide therapies, they cover all six therapy types.
- Twelve additional other therapy records cover TACE, radiofrequency ablation,
  transarterial embolisation, microwave ablation, light/photodynamic therapy and
  the `A` code. For `A`, the source-code fallback is intentional: one example has
  detail `nbz` (nicht näher bezeichnet), and one has no additional detail.
- Radionuclides cover `Lu-177`, `Y-90`, `Ra-223`, `J-131` and `Sm-153`.
  Radiopharmaceuticals cover `DOTA-TATE`, `DOTA-TOC`, `IBRI` and `TOSI`.

New therapy IDs are `900001`–`900006` (nuclear medicine) and
`900007`–`900018` (other therapies), linked to existing demo tumours and patients.
They can also be found through organisational units `Demo Nuklearmedizin` and
`Demo Onkologie`. These are UI test values; these additions preserve existing
clinical fields and other input collections.

After import, use `/therapy-radiation`, `/therapy-nuclear` and `/therapy-other`
to test table columns, category charts, filters and CSV exports.

## Refreshing a local demo

### Extended MTB information

The bundled omock contains 30 synthetic molecular tumour boards (43 tumour
boards in total) and 125 DNPM source records. They cover internal/external
meetings, presentation modes, targets, consent, withdrawal, renewed consent and
missing information. The extended view replaces its time chart with the Therapy history table;
the ordinary Tumorboard page retains its time chart.

The extended table omits internal/external and the diagnosis organisational unit.
Molecular report dates remain in the existing molecular diagnostics view and are omitted
from the extended MTB table.
The histology table shows the performing pathological institute and location, with
columns ordered as Mix, I/E, Patho. after the histology date. Synthetic
pathology origins and 28 additional marker results exercise these fields and repeated dates.
The legacy synthetic referrer/analysis-recommendation/targeting fields
are not displayed in this view. Rationale therapy recommendation is intentionally
empty until Würzburg clarifies whether it means a separate field or the existing
recommendation text. NCT-MASTER and molecular counselling demo values remain synthetic.
Rationale and NCT-MASTER retain red headings for the Munich schema comparison.
Molecular counselling has a normal heading and Ja/Nein demo values, matching its
existing Würzburg SQL connection. It remains separate from MV consent.

The extended table displays plausible synthetic MTB free text in `originalRecommendation`
(the import field for `dk_tumorkonferenz.empfehlung`). The ordinary TB table retains
the existing HO/OP/CH/ST combinations. DNPM protocol excerpts are kept separate.
Free text and report dates are not categorical chart choices.

Thirty synthetic `therapyLine` source rows (`930001`–`930030`) cover ten tumours,
with three documented lines per tumour and examples with missing start, end or
substances. They are displayed directly from the `dnpm` collection in Therapy history,
with PID/TID and the clinical columns Line, Start, End, Substances. The stored
line number is displayed unchanged. No standard
therapy rows, MTB dates or recommendations are used to reconstruct these entries.
The table follows the current cohort independently of the MTB-only scope below it.
Targets display Target gefunden / Kein Target gefunden. Human genetics displays
Ja / Nein. Both status columns omit date prefixes and deduplicate repeated values.

For the isolated DNPM demo, wait until preprocessing is idle, then refresh the
tumour board and DNPM collections, the diagnosis MTB flags and the catalogue:

```sh
docker compose -f compose.dnpm-demo.yaml exec -T ovis-backend-mongodb-data-preprocessing node ./Preprocessing/preprocessor.mjs tumorBoard dnpm diagnosis histology molecularMarker
docker compose -f compose.dnpm-demo.yaml exec -T ovis-backend-mongodb-data-preprocessing node ./createCatalog.mjs
```

This stack mounts the bundled omock directly. Reload the browser after the import;
the table's page size continues to follow the available panel height.

### Progress report IDs

All 5,589 progress records contain a unique synthetic `reportID`, from
`DEMO-V-000001` to `DEMO-V-005589`, in bundled input order. The preprocessing
sample uses the same IDs. Existing progress values are preserved. These IDs are
demo fixtures and are not registry-issued identifiers.

The `/progress` table already requests and displays this field in `R-ID`
(`M-ID` in German). For an existing local demo, wait until preprocessing is idle,
then refresh only its progress collection from the repository root:

```sh
docker compose cp Backend/Data-Import/demo/omock.json ovis-backend-mongodb-data-preprocessing:/app/Preprocessing/omock.json
docker compose exec -T ovis-backend-mongodb-data-preprocessing node ./Preprocessing/preprocessor.mjs progress
```

Reload the browser afterward. Rebuild the importer image as well so future
imports use the updated bundled file. An external `OVIS_SITE_OMOCK_FILE` still
takes precedence and must contain its own report IDs.

### Therapy fixtures

Rebuilding the importer updates its
bundled file; an existing database also needs its materialised therapy data and
dependent collections rebuilt. Restarting only the frontend or importer does
not replace populated MongoDB collections.

For an existing demo stack using the current application images, wait until
preprocessing is idle, then run these commands from the repository root:

```sh
docker compose cp Backend/Data-Import/demo/omock.json ovis-backend-mongodb-data-preprocessing:/app/Preprocessing/omock.json
docker compose exec -T ovis-backend-mongodb-data-preprocessing node ./Preprocessing/preprocessor.mjs therapy diagnosis followUp kaplanMeier
docker compose exec -T ovis-backend-mongodb-data-preprocessing node ./createCatalog.mjs
```

This replaces the demo's four named collections, rebuilds the catalogue and
retains other collections, including user accounts. Reload the browser afterward.
