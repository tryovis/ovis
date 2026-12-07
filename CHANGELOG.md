# Changelog

All notable public changes to OVIS are documented here.

This GitHub repository is the public open-source distribution of OVIS. Development happens in an internal GitLab repository, and public updates are published here after the source tree is sanitized for open-source release.

## Unreleased

- Standard Compose importers receive only their adapter's settings. Linux ONKOSTAR
  installations can opt in to encrypted source logins, including UTMS/LMU, and
  unlock them once per boot with `sh init.sh`. The script also protects `.env` and can transfer existing logins into age or restore them after passphrase entry. The import starts automatically. See the [operator guide](Setup/Import/README.md).

## 1.6.0 - 2026-12-07

- **Extended MTB information:** new overview with DNPM recommendations, treatment history and molecular tumour-board details.
- **Administration:** tracked exports can be reviewed in a dedicated export history section.
- **Tables:** improved diagnosis and MTB panel widths, date spacing, column labels and histology code display.
- **Bug fixes:** corrected DNPM import activation and recognition of lowercase MTB codes; improved filtering and table refresh behaviour.

## 1.5.0 - 2026-10-13

### Export

- **Export builder:** create CSV exports from the selected patient group, choose and reorder fields across clinical datasets, combine related records and preview the result before downloading. Available fields follow the imported data and enabled modules.
- **Export history:** downloads require a data-protection confirmation and record the authenticated user, export ID, file hash and result. Administrators can review the export history.
- **Configuration:** both `.env.example` files now enable the export menu with `PUBLIC_NAV_EXPORT_ENABLED=true`. Existing installations can enable it in their own `.env` and recreate the frontend.

### Layout and usability

- **Desktop layout:** taller and narrower desktop windows, including 4:3 displays, retain the established dashboard arrangement while tables, charts and the filter area use the available height.
- **Navigation and filter editor:** improved menu wrapping, submenu and tooltip positioning, and scrolling within the filter editor.
- **Charts:** age and Kaplan-Meier charts follow their container size; maximizing the diagnosis chart no longer creates duplicate tables.
- **Systemic therapy and progress:** corrected the German and English labels for planned and performed cycles and removed the obsolete vital-status choice from the progress chart.

### Data and administration

- **Demo data:** added unique report IDs to all 5,589 progress records, completed histology and report IDs for all eight diagnoses of the single-view example patient, and corrected 71 systemic therapy protocol labels.
- **Onkostar:** included KIS information when selecting the latest vital date and improved large JSON exports. Optional Wuerzburg tumour-board detail columns follow the existing configuration flag.
- **Updates and login:** preserved administrator-uploaded documents across volume-reset updates, restored independent language selection on the login screen, refreshed the data-update timestamp after login, and allowed more time for LDAP authentication.

Existing demo databases require a reimport and preprocessing to receive the updated demo records.

## 1.4.0 - 2026-09-16

### Therapies and demo data

- **Nuclear medicine and other therapies:** added dedicated pages with therapy descriptions, source codes, filtered distributions and CSV exports. Nuclear medicine details also include radionuclides and radiopharmaceuticals.
- **Therapy details:** compact column headings improve readability, while the new pages focus on therapy-specific information and retain start date, end date and days since diagnosis (TsD).
- **Onkostar:** corrected the nuclear medicine therapy type mapping and added source codes and version-specific catalogue descriptions for nuclear medicine and other therapies.
- **Radiation therapy:** restored the default order by treatment start and corrected the row count, including therapies with multiple or missing details. Column filters, sorting and export counts now use the same radiation details; total-dose units are included.
- **Navigation:** added distinct icons for radiation therapy and other therapies; nuclear medicine uses the radioactivity symbol.
- **Demo data:** extended nuclear medicine and other therapy examples and added 1,020 synthetic radiation details with doses, techniques and target areas, covering all 1,057 demo radiation therapies while preserving existing records.

Existing records receive the new Onkostar therapy details after a source reimport and reprocessing of the affected therapy data.

### Filtering, studies and usability

- **Filter selection:** charts, body maps, tables and quick selections respond reliably, including more specific selections within assigned patient groups.
- **Combined filters:** corrected patient, tumour and treatment results for combined conditions and exclusions, including multiple values, date and number ranges, and missing values. Selected calendar dates are preserved and invalid dates no longer produce misleading ages.
- **Filter editing:** reduced loading work for large selections, improved input validation and preserved conditions when editing, importing, removing values or using undo/redo.
- **Studies:** restored charts, improved loading and German/English labels, and corrected participant lists and counts for the selected patient group and recruitment period.
- **Charts and tables:** category charts now show clearer loading, empty-result and error messages with retry. Maximized tables keep their rows and use the available space.
- **Column search:** searches OPS codes, active substances, complications and other list columns by their displayed values; study participant columns use the displayed count. Surgery and systemic therapy tables, counts and exports consistently respect the therapy type and selected patient group.
- **Cox documentation:** improved the methodology page layout and scrolling within its panel.

### For administrators

- **User management:** all accounts are visible on one page. Assigned-filter edits wait for a confirmed save, retain entries on failure and record the acting user.
- **Access:** assigned patient groups are respected in patient details, timelines and studies without appearing as removable personal filters. Anonymous demo visitors no longer receive administrator privileges.

Date and age corrections for existing records take effect after a normal source data reimport.

## 1.3.0 - 2026-09-04

### Added

- Added an exploratory Cox proportional-hazards model for overall survival to the Survival page, clearly marked as Testing.
- Added automatic single-variable selection for age, gender, UICC stage, T stage, N stage, M stage, grading, ECOG, year of diagnosis, and metastasis at diagnosis.
- Added a forest plot with hazard ratios, 95% confidence intervals, reference categories, and logarithmic or linear display.
- Added a switch to the standard OVIS result table with hazard ratios, confidence intervals, and p-values.
- Added visible summaries for complete cases, events, censored and omitted patients, and the concordance index, including exclusion details and proportional-hazards diagnostics.
- Added a localized methodology page in German and English explaining the cohort, endpoint, grouping rules, result interpretation, and the R `survival` package used for calculation.

### Changed

- Grouped age into readable ten-year categories, aligned UICC and TNM categories with the Kaplan-Meier view, and displayed diagnosis years as individual values.
- Cox results now recalculate automatically when the selected grouping variable or active cohort filter changes.
- Cox regression now supports complete cohorts above 50,000 patients and processes large cohorts more efficiently.
- Cox calculations that exceed 60 seconds show a translated timeout message with guidance to narrow the cohort or retry later.
- Improved information tooltips so they stay within the viewport and their documentation links remain clickable.

### Fixed

- Fixed missing tumour, histology, TNM, status and survival data after a fresh import. Reprocessing now fills empty collections while retaining existing records without duplication.

### Notes for users and administrators

- The Cox analysis currently examines one grouping variable at a time and is intended for exploratory use; estimates are not adjusted for the other selectable variables.
- Tumour entities can be restricted through the existing cohort filters.
- Insufficient or unstable cohorts are reported instead of presenting a misleading model result.

## 1.2.0 - 2026-08-05

### Added

- Added adaptive height handling for browser configurations with reduced viewport height, including visible toolbars and bookmarks bars.
- Added a mobile landscape layout with mobile-specific navigation, quicktools, chart, table, SVG-map, and maximized-view behavior.
- Added a localized portrait-orientation guard with an animated rotate-device cue for smartphone users.
- Expanded responsive layout support beyond the original 1903 px maximum width and fixed 820 px content-height target to additional widescreen and laptop-sized viewports.

### Changed

- Improved responsive sizing and density for Chart.js charts, legends, data tables, and SVG maps while preserving the established primary desktop layout.
- Made navigation, patient-cohort controls, and quicktools adapt their density to the available viewport height.
- Made the quicktools filter area flexible and moved patient import actions inline so available vertical space is used more consistently.

### Fixed

- Fixed duplicate page scrollbars, unnecessary horizontal and vertical scrollbars, and content extending beyond the footer.
- Fixed maximized charts and tables overlapping the footer or leaving excessive unused space.
- Fixed clipped quicktools tooltips and predefined catalogue submenus.
- Fixed missing, clipped, or overly bold Chart.js legends, including wrapped vital-status labels and consistent Generic and Time Chart legend styling.
