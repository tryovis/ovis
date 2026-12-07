<script lang="ts">
  import { t, locale } from "../../store/languageStore";
  import { slide } from "svelte/transition";
  import { onMount } from "svelte";

  type Entry = {
    version: string;
    date: string;
    title?: string;
    changes: string[];
    id?: string;       // optional stabil
    expanded?: boolean;
  };


  let entries: Entry[] = [
          {
            id: "v1.6.0",
            version: "1.6.0",
            date: "07.12.2026",
            title: "Extended MTB Information and Usability Fixes",
            changes: [
              "Extended MTB information: new overview with DNPM recommendations, treatment history and molecular tumour-board details",
              "Administration: tracked exports can be reviewed in a dedicated export history section",
              "Tables: improved diagnosis and MTB panel widths, date spacing, column labels and histology code display",
              "Bug fixes: corrected DNPM import activation and MTB code recognition, and improved filtering and table refresh behaviour"
            ],
            expanded: true
          },
          {
            id: "v1.5.0",
            version: "1.5.0",
            date: "13.10.2026",
            title: "Export Builder, Adaptive Dashboards and Data Improvements",
            changes: [
              "Export builder: create CSV exports for the selected patient group, choose and reorder fields across clinical datasets, combine related records and preview the result before downloading",
              "Export history: downloads require a data-protection confirmation and record the user, export ID, file hash and result; administrators can review the history",
              "Export configuration: enabled in both example environment files; existing installations can set PUBLIC_NAV_EXPORT_ENABLED=true in their own .env and recreate the frontend",
              "Desktop layout: taller and narrower windows, including 4:3 displays, retain the dashboard arrangement while tables, charts and the filter area use the available height",
              "Navigation and filter editor: improved menu wrapping, submenu and tooltip positioning, and scrolling within the filter editor",
              "Charts: age and Kaplan-Meier charts follow their container size; maximizing the diagnosis chart no longer creates duplicate tables",
              "Systemic therapy and progress: corrected planned/performed cycle labels in German and English and removed the obsolete vital-status choice from the progress chart",
              "Demo data: report IDs for all 5,589 progress records, complete histology and report IDs for the eight diagnoses of the single-view example patient, and 71 corrected systemic therapy protocol labels; existing demo databases require a reimport",
              "Onkostar: included KIS information in the latest vital date, improved large JSON exports and connected optional Wuerzburg tumour-board detail columns to the existing configuration flag",
              "Updates and login: preserved administrator-uploaded documents across volume-reset updates, restored independent login language selection, refreshed the data-update timestamp after login and allowed more time for LDAP authentication"
            ],
            expanded: false
          },
          {
            id: "v1.4.0",
            version: "1.4.0",
            date: "16.09.2026",
            title: "Therapies, Filtering, Studies and Usability",
            changes: [
              "Nuclear medicine and other therapies: added dedicated pages with therapy descriptions, source codes, filtered charts and CSV exports; nuclear medicine also includes radionuclides and radiopharmaceuticals",
              "Therapy details: compact column headings and a focus on therapy-specific information, with start date, end date and days since diagnosis (TsD) retained",
              "Onkostar: corrected nuclear medicine therapy type mapping and added source codes and version-specific catalogue descriptions for nuclear medicine and other therapies",
              "Radiation therapy: restored sorting by treatment start and corrected row counts, including multiple or missing details; column filters, sorting and export counts now use the same radiation details, and total-dose units are included",
              "Navigation: distinct icons for radiation therapy and other therapies, with the radioactivity symbol reserved for nuclear medicine in the therapy menu",
              "Demo data: expanded nuclear medicine and other therapy examples and added 1,020 synthetic radiation details with doses, techniques and target areas, covering all 1,057 demo radiation therapies while preserving existing records",
              "Filtering: restored reliable selections from charts, body maps, tables and quick selections, including more specific selections within assigned patient groups",
              "Filter combinations: corrected patient, tumour and treatment results for combined conditions and exclusions, including multiple values, date and number ranges, and missing values; selected calendar dates are preserved and invalid dates no longer produce misleading ages",
              "Filter editing: reduced loading work for large selections, improved input validation and preserved conditions when editing, importing, removing values or using undo/redo",
              "Studies: restored charts, improved loading and German/English labels, and corrected participant lists and counts for the selected patient group and recruitment period",
              "Charts and tables: category charts now show clearer loading, empty-result and error messages with retry; maximized tables keep their rows and use the available space",
              "Column search: searches OPS codes, active substances, complications and other list columns by their displayed values; study participant columns use the displayed count; surgery and systemic therapy tables, counts and exports respect the same therapy type and selected patient group",
              "Cox documentation: improved the methodology page layout and scrolling within its panel",
              "Administrators: the user list now shows all accounts on one page; assigned-filter edits wait for a confirmed save, retain entries on failure and record the acting user",
              "Access: assigned patient groups are respected in patient details, timelines and studies without appearing as removable personal filters; anonymous demo visitors no longer receive administrator privileges",
              "Update note for administrators: date and age corrections for existing records take effect after a normal source data reimport; the new Onkostar therapy details require a source reimport and reprocessing of the affected therapy data"
            ],
            expanded: false
          },
          {
            id: "v1.3.0",
            version: "1.3.0",
            date: "04.09.2026",
            title: "Cox Regression Testing Release",
            changes: [
              "Added an exploratory Cox proportional-hazards model for overall survival to the Survival page, clearly marked as Testing",
              "Added automatic single-variable selection for age, gender, UICC stage, T stage, N stage, M stage, grading, ECOG, year of diagnosis, and metastasis at diagnosis",
              "Grouped age into readable ten-year categories, aligned UICC and TNM categories with the Kaplan-Meier view, and displayed diagnosis years as individual values",
              "Added a forest plot with hazard ratios, 95% confidence intervals, reference categories, and logarithmic or linear display",
              "Added a switch to the standard OVIS result table with hazard ratios, confidence intervals, and p-values",
              "Added automatic recalculation when the selected grouping variable or active cohort filter changes",
              "Removed the 50,000-patient limit for Cox regression and improved performance for large cohorts",
              "Added a translated timeout message after 60 seconds, with guidance to narrow the cohort or retry later",
              "Added visible summaries for complete cases, events, censored and omitted patients, and the concordance index, including explanations for omitted cases",
              "Added proportional-hazards diagnostics, model notices, loading and insufficient-data states, and safeguards against presenting unstable results",
              "Added a localized methodology page in German and English explaining the cohort, endpoint, grouping rules, result interpretation, and the R survival package used for calculation",
              "Improved information tooltips so they stay within the viewport and their documentation links remain clickable",
              "Fixed missing tumour, histology, TNM, status and survival data after a fresh import; reprocessing fills empty collections without duplicating existing records"
            ],
            expanded: false
          },
          {
            id: "v1.2.0",
            version: "1.2.0",
            date: "06.08.2026",
            title: "Responsive Layout, Features and Performance Patch",
            changes: [
              "Fixed several layout and overflow issues, including duplicate page scrollbars, unnecessary horizontal and vertical scrollbars, and content extending beyond the footer",
              "Fixed clipped tooltips and predefined catalogue submenus in the compact quicktools layout",
              "Added adaptive height handling so OVIS and its footer fit common browser configurations with toolbars, bookmarks bars, and other reduced-height viewports",
              "Expanded layout support beyond the original 1903 px maximum width and fixed 820 px content-height target to additional widescreen and laptop-sized viewports",
              "Added a mobile landscape layout and improved mobile usability for navigation, quicktools, charts, tables, SVG maps, and maximized views",
              "Improved responsive sizing of Chart.js charts, legends, tables, and SVG maps while preserving the established primary desktop layout",
              "Added configurable user defaults for chart or table display and Top 5/Top 10 chart summaries",
              "Added compact chart status lines that show how many result categories are currently visible",
              "Further improved stacked bar chart performance through linear server-side result processing, lazy table preparation, and proper chart lifecycle cleanup",
              "Added postal-code drill-down and demo coverage for Ulm and Wuerzburg, including updated geographic map source documentation",
              "Extended Wuerzburg tumor board import and export support",
              "Added a demo test account with reliable role bootstrapping for existing databases",
              "Expanded catalogue support for future ICD-10 tumor codes and added configurable ONKOSTAR patient master filters",
              "Improved study patient sorting by cohort count"
            ],
            expanded: false
          },
              {
            id: "v1.1.0",
            version: "1.1.0",
            date: "17.07.2026",
            title: "Performance Patch",
            changes: [
              "Kaplan-Meier performance drastically improved (~10x faster)",
              "Table loading performance drastically improved, resulting in a much smoother user experience",
              "Large tables are now supported without page slowdowns or practical size limitations",
              "Stacked bar chart performance drastically improved",
              "Server-side preprocessing time drastically reduced (~2 hours at LMU → ~5 minutes)",
              "Time chart performance improved",
              "Ovis can now handle very large cohorts; tested with 500k tumors",
              "Bugfix: surgeons are now displayed correctly and clickable",
              "Fixed multiple issues in the diagnosis bar chart; vital status and age groups are now clickable, with faster loading",
              "Added report ID for CREDOS and ONKOSTAR (oBDS TAN number)",
              "Added image license information for body map images to the footer, including references to inspirational source images"
            ],
            expanded: false
          },
            {
           id: "v1.0.0",
          version: "1.0.0",
          date: "21.04.2026",
          title: "Release Patch",
          changes: [
            "Disclaimer updated",
            "Wrong augmentation of mixed tumor histologies fixed",
            "Some internal changes preparing for publicaiton"
          ],
          expanded: false
        },
        {
           id: "v0.9.8",
          version: "0.9.8",
          date: "15.04.2026",
          title: "Beta round up patch",
          changes: [
            "SVG-Maps: There were still race conditions - meaning, sometimes data loaded faster than the graphics => some elements stayed 'white'. This should be fixed now.",
            "SVG-Maps: When filters were deactivated - SVG maps threw a warning for hidden tables and the table crashed. This should be fixed now.",
            "Feedback page has been added.",
            "Known Issues page has been updated.",
            "New filter category for 'received radiological diagnostics' has been added in diagnosis bar plot.",
            "Small bug fixes for 'TNM Picker' and some of the ICD10 group descriptions.",
            "Fixed some table layouting issues for diagnosis histology",
            "Fixed text overflow issue in diagnosis body map table",
            "Fixed 2 firefox display bugs in quicktools area",
            "Added translations for data tables: molecular marker, progress, supplementary, tumorboard, consultation, status",
            "ONKOSTAR connector:Added database extraction for following values as status values: 'kastrationsresistenz,hepatomegalie,blastenkrise,splenomegalie,mrecist,klassifikationleber,hautentitaet,sarkomentitaet,biochemischesrezidiv",
            "Added column for projects in molecular marker table with examples in omock.json",
            "ONKOSTAR connector: Add information like dnpm, zpm etc. to previous column"
          ],
          expanded: false
        },
                {
           id: "v0.9.7",
          version: "0.9.7",
          date: "04.03.2026",
          title: "Study + Patient Import fixes, TNM click improvements",
          changes: [
            "Major Bugfix: When selecting a filter, study modules always filtered on studies with at least one patient in the filtering. This has been fixed and only patients in the filtered cohort will be displayed as part of the current cohort (as for the rest of the system).", 
            "KM-Variant-Overhaul: KM DFS variant has been overhauled. All texts in tooltips and definition page fixed accordingly.",
            "Minor Improvement: When importing patients - leading zeroes in patIDs can be ignored. Before - import often failed as patIDs in DB might have leading zeroes but excel lists usually remove those.",
            "Major Improvement: When clicking on TNM values, for values 1-4 you get a special UI letting you choose between exact and grouped application.",
            "Performance Fix: When loading large patient cohorts, and after that entering the filter edit mode - performance issues occured leading to page freeze. This was due to checking every individual value vor validity. Now those validty checks are only performed for the values currently rendered (max. 20 values per attribute)"
            
          ],
          expanded: false
        },
            {
           id: "v0.9.6",
          version: "0.9.6",
          date: "18.02.2026",
          title: "KM variant - Beta release",
          changes: [
            "Added stratifications for KM curves (UICC and T stage)",
            "Added the following variants (in Beta/Testing): MFS, PFS, PPS, DFS, RFS",
            "Updated the survial definition page",
            "Localized survival and survival defintion page (english / german",
            "Updated KM Tooltip to include DFS",
            "Changed KM Preprocessing time from quadratic to linear (huge preprocessing time improvement for large datasets)",
            "Improved readability and hence customization in the environment file for parameters defining values for the KM variants (e.g. which events are considered for each variant)",
           ],
          expanded: false
        },
        {
          
          id: "v0.9.5",
          version: "0.9.5",
          date: "16.12.2025",
          title: "Performance, negation and patient import fixes",
          changes: [
            "Improved performance for large patient imports: instead of building long OR chains (OR, OR, OR, ...), patient IDs are now merged into a single OR block and matched via a compact list of patIDs.",
            "Added an import summary message showing how many patients were successfully imported.",
            "Fixed an issue where very large filters could be blocked by GraphQL.",
            "Fixed a UI crash in filter edit mode for very large filter trees by paginating inner OR blocks (showing 10 conditions at a time).",
            "Fixed negation handling for empty array cases (current interpretation: an empty value means all values for a given tumorID in the array must be empty — may be revised later).",
            "Adjusted Progesterone and Estrogen handling in the supplementary section of the ONKOSTAR import."
          ],
          expanded: false
        },
        {
        id: "v0.9.4",
        version: "0.9.4",
        date: "30.10.2025",
        title: "Several fixes for array fields",
        changes: [
          "Progress with language-localization of multiple items",
          "Following Array fields are now clickable (crashed site before)",
          "OPS => fixed and clickable",
          "Substances => fixed and clickable",
          "Complications => fixed and clickable",
          "Metastasis Resections => currently not clickable but not crashing any more",
          "Surgeons => currently not clickable but not crashing any more"
        ],
        expanded: false
      }, 
    {
        id: "v0.9.3",
        version: "0.9.3",
        date: "24.10.2025",
        title: "Bug Fixes",
        changes: [
          "(Major) Bugfix: Fixed negation of date,number and empty fields.",
          "(Major) Feature: Empty values can now be applied via advanced filter editor UI.",
          "Bugfix: District now clickable via Geographic Map Table",
          "Bugfix: Bool-Filter-Editor sometimes showed an empty row without any textfields => fixed",
          "Therapy Radiation Map: Some progress with graphics => Still bad ... Much TODO",
          "Added localization for TherapyRadiationMap",
          "Fixed issue where percentage display in molecularMarkerTable was showing wrong numbers",
          "FollowUp Assessment completly reworked => Filters didn't work + wrong numbers returned.",
          "Missing OPS three digit descriptions added",
          "Bugfix: Null values were not clickable in death chart",
          "Bugfix: Null values were not clickable in date fields",
          "Fixed pediatric category in DKH catalogue"
        ],
        expanded: false
      }, 
      {
      id: "v0.9.2",
      version: "0.9.2",
      date: "13.10.2025",
      title: "Multiple fixes for SVG graphics",
      changes: [
        "Race conditions for SVG graphics mostly fixed.",
        "Opening a table belonging to a SVG graphic in combination with switching page was broken => fixed.",
        "Table descriptions in SVG graphic related tables now clickable",
        "When filters inactive, SVG button was misaligned => fixed.",
        "TherapRadiationMap now working (WIP status removed)",
        "Pressing F5 ony some ovis subdomains crashed the site => fixed"
      ],
      expanded: false
    },  
  {
      id: "v0.9.1",
      version: "0.9.1",
      date: "07.10.2025",
      title: "Pre-Release",
      changes: [
        "Pre-Release Version. Up for testing"
      ],
      expanded: false
    }

  ];

  const STORAGE_KEY = "changelog-open-v1";

  // Hilfsfunktion: ID generieren, falls fehlt
  const ensureIds = (list: Entry[]) =>
    list.map((e, i) => ({ ...e, id: e.id ?? `${e.version}-${e.date}-${i}` }));

  // gespeicherten Zustand laden und auf entries anwenden
  onMount(() => {
    entries = ensureIds(entries);
    try {
      const saved: string[] = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (Array.isArray(saved) && saved.length) {
        const openSet = new Set(saved);
        entries = entries.map(e => ({ ...e, expanded: openSet.has(e.id as string) }));
      }
    } catch {
      // ignore
    }
  });

  function toggle(id: string) {
    // ⬅️ Immutabel neu zuweisen => Svelte rendert sicher neu
    entries = entries.map(e =>
      (e.id === id) ? { ...e, expanded: !e.expanded } : e
    );

    // offenen Zustand speichern
    try {
      const openIds = entries.filter(e => e.expanded).map(e => e.id) as string[];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(openIds));
    } catch {
      // ignore
    }
  }
</script>

<div class="box_style box_level2 footer-content-box">
  <h1>Changelog</h1>

  <div class="changelog">
    {#each entries as e (e.id)}
      <section class="entry">
        <button
          type="button"
          class="entry__header"
          aria-expanded={e.expanded}
          aria-controls={`panel-${e.id}`}
          on:click={() => toggle(e.id || '')}
        >
          <div class="entry__left">
            <span class="entry__version">v{e.version}</span>
            <span class="entry__date">{e.date}</span>
          </div>
          <div class="entry__title">{e.title || 'Änderungen'}</div>
          <svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"
               style={`transform: rotate(${e.expanded ? 180 : 0}deg);`}>
            <path d="M7 10l5 5 5-5z"></path>
          </svg>
        </button>

        {#if e.expanded}
          <div id={`panel-${e.id}`} class="entry__panel" transition:slide>
            {#if e.changes?.length}
              <ul class="changes">
                {#each e.changes as c}
                  <li>{c}</li>
                {/each}
              </ul>
            {:else}
              <p class="empty">Keine Einträge.</p>
            {/if}
          </div>
        {/if}
      </section>
    {/each}
  </div>
</div>

<style>
  .changelog {
    display: grid;
    gap: 12px;
    margin-top: 8px;
  }

  .entry {
    background: var(--level4-bg);
    border: 1px solid var(--border-color);
    border-radius: 12px;
    box-shadow: 0 1px 3px rgba(0,0,0,.04);
    overflow: hidden;
  }

  .entry__header {
    width: 100%;
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 12px;
    padding: 10px 14px;
    background: var(--level3-bg);
    color: var(--font-color);
    cursor: pointer;
    border: 0;
    text-align: left;
  }

  .entry__left {
    display: grid;
    grid-auto-flow: column;
    gap: 8px;
    align-items: baseline;
    white-space: nowrap;
  }

  .entry__version { font-weight: 700; }
  .entry__date { font-size: .9rem; opacity: .7; }
  .entry__title { font-weight: 600; color: var(--font-color); }

  .chevron {
    width: 20px; height: 20px;
    transition: transform .18s ease;
    fill: currentColor; opacity: .7;
  }

  .entry__panel {
    padding: 12px 16px 16px;
    background: var(--level4-bg);
    border-top: 1px solid var(--border-color);
  }

  .changes {
    margin: 0;
    padding-left: 1.25rem;
    display: grid;
    gap: 6px;
  }

  .empty { margin: 0; opacity: .7; }
</style>
