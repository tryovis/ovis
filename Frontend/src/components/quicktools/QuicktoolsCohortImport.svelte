<script lang="ts">
    const uploadIcon = iconPath('upload-icon.svg');
    const infoIcon = iconPath('info-outlined.svg');

    import { t } from "../../store/languageStore";
    import type { LensDataPasser } from "@samply/lens";
    import { onDestroy, onMount } from 'svelte';
    import { reloadOnly } from '../../store/reloadStore.js';
    import { showToast } from '../../store/toastStore';
    import { iconPath } from '$lib/path-utils';
    import { looksLikeHeader, normalizeIdToken, parseIdsFromPasteEvent, parseIdsFromText } from './patientImport';

    import { addPatIDs } from './../extendedAstFunctions';
    import { resolvePatientImportIds } from '../../graphQl/gql-patient-cohort';

    let dataPasser: LensDataPasser;
    let importing = false;
    let mounted = true;
    onDestroy(() => { mounted = false; });

    const readIdsFromFile = async (file: File) => {
        const name = file.name.toLowerCase();
        if (name.endsWith('.csv') || name.endsWith('.txt')) {
            return parseIdsFromText(await file.text()).idsRaw;
        }
        if (!name.endsWith('.xlsx')) throw new Error('Unsupported file format');

        const [XLSX, contents] = await Promise.all([import('xlsx'), file.arrayBuffer()]);
        const workbook = XLSX.read(contents, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const firstSheet = workbook.Sheets[firstSheetName];
        const sheetData = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });

        const idsRaw: string[] = [];

        for (const row of sheetData as Array<Array<unknown>>) {
            const token = row?.[0];
            const id = normalizeIdToken(token);
            if (!id || looksLikeHeader(id)) continue;
            idsRaw.push(id);
        }

        return idsRaw;
    };

    const importPatients = async (input: File | readonly string[]) => {
        if (importing) return;
        importing = true;
        try {
            const idsRaw = input instanceof File ? await readIdsFromFile(input) : input;
            if (!mounted || !idsRaw.length) return;
            const ids = [...new Set(idsRaw)];
            const matches = await resolvePatientImportIds(ids);
            if (!mounted) return;
            const canonical = new Map(ids.map((id, index) => [id, matches[index]]));
            const validIds = [...new Set(matches.filter((id): id is string => id !== null))];
            const importedRows = idsRaw.filter((id) => canonical.get(id) != null).length;
            if (validIds.length) {
                const nextAst = addPatIDs(validIds, dataPasser.getAstAPI()) as Parameters<LensDataPasser['setQueryStoreFromAstAPI']>[0];
                dataPasser.setQueryStoreFromAstAPI(nextAst);
                reloadOnly();
            }
            showToast(`Patientenimport: ${idsRaw.length} IDs geprüft – ${importedRows} übernommen, ${idsRaw.length - importedRows} unbekannt oder mehrdeutig.`);
        } catch {
            if (mounted) showToast('Patientenimport fehlgeschlagen. Bitte erneut versuchen.');
        } finally {
            importing = false;
        }
    };

    const handlePaste = (event: ClipboardEvent) => {
        const parsed = parseIdsFromPasteEvent(event);
        if (!parsed) return;
        void importPatients(parsed.idsRaw);
    };

    function uploadCohort(event: Event) {
        const target = event.currentTarget as HTMLInputElement | null;
        const file = target?.files?.[0];
        if (!target || !file) return;
        target.value = '';

        void importPatients(file);
    }

    onMount(async () => {
        await import("@samply/lens");
    });
</script>

<lens-data-passer bind:this={dataPasser} />
<div class="quicktool-label-container">
    <b>{$t("patientSearch")} / Import:</b>
    <div>
        <label class="iconRoundButton tooltip">
            <span class="tooltiptext">{"Patientenkohorte als CSV, TXT oder Excel hochladen"}</span>
            <input type="file" accept=".csv,.txt,.xlsx" on:change={uploadCohort} disabled={importing} style="display: none;" />
            <img src={uploadIcon} alt="upload" class="iconRound" />
        </label>
        <button class="iconRoundButton tooltip" type="button">
            <span class="tooltiptext">{@html $t("tooltip_cohortUpload")}</span>
            <img src={infoIcon} alt="info" class="iconRound" />
        </button>
    </div>
</div>

<input
    class="search-input input-field"
    type="text"
    id="searchInput"
    placeholder={$t("searchForPatients")}
    on:paste={handlePaste}
    disabled={importing}
/>

<style>
    /* Komischerweise fehlt der Abstand zum Container rand wenn ich auf 100% belasse */
    .search-input {
        width: 95%;
    }

    .quicktool-label-container {
        display: flex;
        align-items: center;
        gap: 0.375rem;
        flex-wrap: nowrap;
    }

    .quicktool-label-container > b {
        white-space: nowrap;
    }

    .quicktool-label-container > div {
        display: flex;
        align-items: center;
        gap: 0.375rem;
    }

    .quicktool-label-container .iconRound {
        display: block;
    }
</style>
