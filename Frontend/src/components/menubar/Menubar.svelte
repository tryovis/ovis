<script lang="ts">
	import { page } from '$app/stores';
	import { variantStore } from '../../store/variantStore.js';
	import { t } from '../../store/languageStore';
	import { userStore } from '../../store/userStore';
	import { getPatientCohortOverviewTable } from '../../graphQl/gql-patient-cohort.js';
	import { onDestroy, onMount, tick } from 'svelte';
	import type { LensDataPasser } from '@samply/lens';
	import { filterActiveStore } from '../../store/filterActiveStore.js';
	import { singlePatientStore } from '../../store/singlePatientStore.js';
	import { addUserFilter } from '../../components/UserFilter';
	import { navConfig } from '../../config/navigation';
	import { getNavigationAvailability } from '../../config/navigation-availability';
	import { bioMaterialDataStore, loadBioMaterialData } from '../../store/bioMaterialDataStore';
	import { appPath, iconPath } from '$lib/path-utils';
	import { subscribeFilterRefresh } from '../../store/reloadStore';

	type FilterActiveState = {
		filterActive: boolean;
	};

	type VariantState = {
		isCCP: boolean;
		loginEnabled: boolean;
	};

	type UserState = {
		currentRole: string;
	};

	type PatientOverviewRow = {
		_id?: string;
		patID: string;
	};

	let filterActive = true;

	filterActiveStore.subscribe((value: FilterActiveState) => {
		filterActive = value.filterActive;
	});

	let dataPasser: LensDataPasser;
	let patientData: PatientOverviewRow[] = [];
	let unsubscribeFilterRefresh: (() => void) | undefined;
	let requestGeneration = 0;

	async function loadPatientSelection() {
		const generation = ++requestGeneration;
		let nextPatientData: PatientOverviewRow[] = [];
		if (filterActive && dataPasser) {
			const filter = await addUserFilter(JSON.stringify(dataPasser.getAstAPI()));
			const serializedFilter = typeof filter === 'string' ? filter : JSON.stringify(filter);
			nextPatientData = await getPatientCohortOverviewTable(null, 5, serializedFilter);
		}
		if (generation !== requestGeneration) return;

		patientData = nextPatientData;
		showSinglePatient = patientData.length === 1;
		singlePatientStore.update((storeValues) => {
			storeValues.singlePatient = showSinglePatient ? patientData[0].patID : '';
			return storeValues;
		});
	}

	onMount(async () => {
		await import('@samply/lens');
		await tick();
		await loadPatientSelection();
		unsubscribeFilterRefresh = subscribeFilterRefresh(loadPatientSelection);
	});

	onDestroy(() => {
		requestGeneration += 1;
		unsubscribeFilterRefresh?.();
	});

	let currentRole = '';

	let isCCP = false;
	variantStore.subscribe((value: VariantState) => {
		({ isCCP } = value);
	});

	userStore.subscribe((value: UserState) => {
		({ currentRole } = value);
	});

	const patientCohortIcon = iconPath('patient-cohort.png');
	const singlePatientIcon = iconPath('patient-single.png');
	const caretDownIcon = iconPath('caret-down.png');
	const firstDiagnosisIcon = iconPath('diagnosis.png');
	const tnmIcon = iconPath('metastasis.png');
	const consultationIcon = iconPath('consultation.png');
	const therapyGeneralIcon = iconPath('physiotherapy.png');
	const therapyOperationIcon = iconPath('scalpel.png');
	const therapySysytemicIcon = iconPath('spritze.png');
	const therapyRadiationIcon = iconPath('radiotherapy.svg');
	const therapyNuclearIcon = iconPath('x-ray.png');
	const therapyOtherIcon = iconPath('therapy-other.svg');
	const statusIcon = iconPath('status.png');
	const progresIcon = iconPath('progress.png');
	const tumorboardIcon = iconPath('tumorboard.png');
	const survivalIcon = iconPath('km-kurve.png');
	const supplementaryIcon = iconPath('plus.png');
	const studyIcon = iconPath('study.png');
	const exportIcon = iconPath('download-icon.svg');
	const molecularDiagnosticIcon = iconPath('dna.png');
	const bioMaterialIcon = iconPath('bioMaterial.png');
	const adminIcon = iconPath('tools.svg');
	const userManagementIcon = iconPath('user-management.svg');
	const platformCustomizationIcon = iconPath('cog.svg');
	const analyticsIcon = iconPath('user-statistics.svg');
	const exportAuditIcon = iconPath('audit.svg');
	const lockedIcon = iconPath('locked.svg');
	const unlockedIcon = iconPath('unlocked.svg');

	type DropdownItem = {
		id: string;
		route: string;
		icon: string;
		labelKey: string;
		enabled: boolean;
		requiresSelection?: boolean;
		allowedRoles?: string[];
	};

	type LinkItem = {
		id: string;
		route: string;
		icon: string;
		enabled: boolean;
		labelKey?: string;
		labelType?: 'text' | 'tnm' | 'supplementary';
		text?: string;
		hideForRoles?: string[];
	};

	const patientItems: DropdownItem[] = [
		{
			id: 'patient-cohort',
			route: 'patient-cohort',
			icon: patientCohortIcon,
			labelKey: 'cohort',
			enabled: navConfig.patient.cohort
		},
		{
			id: 'patient-single',
			route: 'patient-single',
			icon: singlePatientIcon,
			labelKey: 'singleView',
			enabled: navConfig.patient.single,
			requiresSelection: true
		}
	];

	const therapyItems: DropdownItem[] = [
		{
			id: 'therapy-general',
			route: 'therapy-general',
			icon: therapyGeneralIcon,
			labelKey: 'general',
			enabled: navConfig.therapy.general
		},
		{
			id: 'therapy-operation',
			route: 'therapy-operation',
			icon: therapyOperationIcon,
			labelKey: 'surgery',
			enabled: navConfig.therapy.operation
		},
		{
			id: 'therapy-systemic',
			route: 'therapy-systemic',
			icon: therapySysytemicIcon,
			labelKey: 'systemic',
			enabled: navConfig.therapy.systemic
		},
		{
			id: 'therapy-radiation',
			route: 'therapy-radiation',
			icon: therapyRadiationIcon,
			labelKey: 'radiation',
			enabled: navConfig.therapy.radiation
		},
		{
			id: 'therapy-nuclear',
			route: 'therapy-nuclear',
			icon: therapyNuclearIcon,
			labelKey: 'nuclearMedicine',
			enabled: navConfig.therapy.nuclear
		},
		{
			id: 'therapy-other',
			route: 'therapy-other',
			icon: therapyOtherIcon,
			labelKey: 'otherTherapies',
			enabled: navConfig.therapy.other
		}
	];

	const timelineItems: DropdownItem[] = [
		{
			id: 'progress',
			route: 'progress',
			icon: progresIcon,
			labelKey: 'progress',
			enabled: navConfig.timeline.progress
		},
		{
			id: 'tumorboard',
			route: 'tumorboard',
			icon: tumorboardIcon,
			labelKey: 'tumorboards',
			enabled: navConfig.timeline.tumorboard
		},
		{
			id: 'dnpm',
			route: 'dnpm',
			icon: molecularDiagnosticIcon,
			labelKey: 'extendedMtbInformation',
			enabled: navConfig.timeline.dnpm
		},
		{
			id: 'consultation',
			route: 'consultation',
			icon: consultationIcon,
			labelKey: 'consultations',
			enabled: navConfig.timeline.consultation
		},
		{
			id: 'status',
			route: 'status',
			icon: statusIcon,
			labelKey: 'patientStatus',
			enabled: navConfig.timeline.status
		}
	];

	const adminItems: DropdownItem[] = [
		{
			id: 'user-management',
			route: 'user-management',
			icon: userManagementIcon,
			labelKey: 'userManagement',
			enabled: navConfig.userManagement.enabled
		},
		{
			id: 'platform-customization',
			route: 'platform-customization',
			icon: platformCustomizationIcon,
			labelKey: 'platformCustomization',
			enabled: navConfig.platformCustomization.enabled
		},
		{
			id: 'analytics',
			route: 'analytics',
			icon: analyticsIcon,
			labelKey: 'analytics',
			enabled: navConfig.analytics.enabled
		},
		{
			id: 'export-audit',
			route: 'export-audit',
			icon: exportAuditIcon,
			labelKey: 'exportAuditTitle',
			enabled: navConfig.exportAudit.enabled,
			allowedRoles: ['admin', 'super-admin']
		}
	];

	const mainLinks: LinkItem[] = [
		{
			id: 'diagnosis',
			route: 'diagnosis',
			icon: firstDiagnosisIcon,
			enabled: navConfig.diagnosis.enabled,
			labelKey: 'diagnosis'
		},
		{
			id: 'tnm',
			route: 'tnm',
			icon: tnmIcon,
			enabled: navConfig.tnm.enabled,
			labelType: 'tnm',
			labelKey: 'metastases'
		}
	];

	const topLinks: LinkItem[] = [
		{
			id: 'survival',
			route: 'survival',
			icon: survivalIcon,
			enabled: navConfig.survival.enabled,
			labelType: 'text',
			text: 'Survival'
		},
		{
			id: 'supplementary',
			route: 'supplementary',
			icon: supplementaryIcon,
			enabled: navConfig.supplementary.enabled,
			labelType: 'supplementary',
			labelKey: 'supplementary'
		},
		{
			id: 'molecular',
			route: 'molecular-marker',
			icon: molecularDiagnosticIcon,
			enabled: navConfig.molecular.enabled,
			labelKey: 'molecularDiagnostic'
		},
		{
			id: 'bio-material',
			route: 'bio-material',
			icon: bioMaterialIcon,
			enabled: navConfig.bioMaterial.enabled,
			labelKey: 'bioMaterial'
		},
		{
			id: 'study',
			route: 'study',
			icon: studyIcon,
			enabled: navConfig.study.enabled,
			labelKey: 'studies'
		},
		{
			id: 'export',
			route: 'export',
			icon: exportIcon,
			enabled: navConfig.export.enabled,
			labelKey: 'export'
		}
	];

	$: currentRouteText = $page.url.pathname;
	const routePath = (route: string) => appPath(route);

	let showSinglePatient = false;

	let visiblePatientItems: DropdownItem[] = [];
	let visibleTherapyItems: DropdownItem[] = [];
	let visibleTimelineItems: DropdownItem[] = [];
	let patientMenuVisible = false;
	let therapyMenuVisible = false;
	let timelineMenuVisible = false;
	let visibleAdminItems: DropdownItem[] = [];
	let adminMenuVisible = false;
	type OpenDropdown = 'patient' | 'therapy' | 'timeline' | 'admin' | null;
	let openDropdown: OpenDropdown = null;
	let mainLinksFiltered: LinkItem[] = [];
	let topLinksFiltered: LinkItem[] = [];

	const usesTouchDropdowns = () =>
		document.documentElement.dataset.ovisMobileLayout === 'landscape' ||
		window.matchMedia('(pointer: coarse)').matches;

	function toggleDropdown(menu: Exclude<OpenDropdown, null>, event: MouseEvent) {
		if (!usesTouchDropdowns()) return;

		event.preventDefault();
		openDropdown = openDropdown === menu ? null : menu;
	}

	function closeDropdownOnOutsidePointer(event: PointerEvent) {
		const target = event.target;
		if (target instanceof Element && target.closest('.navbar .dropdown')) return;
		openDropdown = null;
	}

	onMount(() => {
		document.addEventListener('pointerdown', closeDropdownOnOutsidePointer);
		return () => document.removeEventListener('pointerdown', closeDropdownOnOutsidePointer);
	});

	const isLinkVisible = (item: LinkItem, availability: Record<string, boolean>, role: string) => {
		if (!(availability[item.id] ?? item.enabled)) return false;
		if (item.hideForRoles?.includes(role)) return false;
		return true;
	};

	$: navigationAvailability = getNavigationAvailability(navConfig, isCCP, $bioMaterialDataStore);
	$: if (isCCP) void loadBioMaterialData();
	$: visiblePatientItems = patientItems.filter((item) => navigationAvailability[item.id]);
	$: patientMenuVisible = visiblePatientItems.length > 0;
	$: visibleTherapyItems = therapyItems.filter((item) => navigationAvailability[item.id]);
	$: therapyMenuVisible = visibleTherapyItems.length > 0;
	$: visibleTimelineItems = timelineItems.filter((item) => navigationAvailability[item.id]);
	$: timelineMenuVisible = visibleTimelineItems.length > 0;
	$: visibleAdminItems = adminItems.filter(
		(item) => item.enabled && (!item.allowedRoles || item.allowedRoles.includes(currentRole))
	);
	$: adminMenuVisible = currentRole !== 'user' && visibleAdminItems.length > 0;
	$: mainLinksFiltered = mainLinks.filter((item) => isLinkVisible(item, navigationAvailability, currentRole));
	$: topLinksFiltered = topLinks.filter((item) => isLinkVisible(item, navigationAvailability, currentRole));
</script>
<lens-data-passer bind:this={dataPasser} />
<div>

</div>
<div class="navbar box_style box_level2">
	{#if patientMenuVisible}
		<div
			class="dropdown {visiblePatientItems.some(item => currentRouteText === '/' + item.route)
				? 'current_selection'
				: ''}"
			class:touch-open={openDropdown === 'patient'}
		>
			<button
				type="button"
				class="dropbtn"
				aria-expanded={openDropdown === 'patient'}
				on:click={(event) => toggleDropdown('patient', event)}
			>
			<img src={patientCohortIcon} alt="patient-cohort" class="menuebar-icon" />{$t("patient")}
			<img src={caretDownIcon} alt="carretDown" class="caret-down-icon" />
		</button>
			<div class="dropdown-content">
				{#each visiblePatientItems as item (item.id)}
					{#if item.requiresSelection}
						{#if showSinglePatient}
							<a href={item.route}>
									<img src={item.icon} alt={item.id} class="menuebar-icon no-invert" />{$t(item.labelKey)}
								<img style="margin-left: 15px" src={unlockedIcon} alt="patient-single" class="menuebar-icon" />
							</a>
						{:else}
							<span class="tooltip notallowed disabled-menu-item" aria-disabled="true">
								<span class="tooltiptext">Einzelnen Patient auswählen um Seite zu betreten.</span>
								<img src={item.icon} alt={item.id} class="menuebar-icon no-invert" />{$t(item.labelKey)}
								<img style="margin-left: 15px" src={lockedIcon} alt="patient-single" class="menuebar-icon" />
							</span>
						{/if}
					{:else}
						<a href={item.route}>
							<img src={item.icon} alt={item.id} class="menuebar-icon no-invert" />{$t(item.labelKey)}
						</a>
					{/if}
				{/each}
			</div>
		</div>
	{/if}
	{#each mainLinksFiltered as link (link.id)}
		<a href={link.route} class={currentRouteText === `/${link.route}` ? 'current_selection' : ''}>
			<img src={link.icon} alt={link.id} class="menuebar-icon" />
			{#if link.labelType === 'tnm'}
				TNM / {$t(link.labelKey ?? '')}
			{:else}
				{$t(link.labelKey ?? '')}
			{/if}
		</a>
	{/each}

	{#if therapyMenuVisible}
		<div
			class="dropdown {visibleTherapyItems.some(item => currentRouteText === '/' + item.route)
				? 'current_selection'
				: ''}"
			class:touch-open={openDropdown === 'therapy'}
		>
			<button
				type="button"
				class="dropbtn"
				aria-expanded={openDropdown === 'therapy'}
				on:click={(event) => toggleDropdown('therapy', event)}
			>
				<img src={therapyGeneralIcon} alt="therapy-general" class="menuebar-icon" />{$t("therapies")}
				<img src={caretDownIcon} alt="carretDown" class="caret-down-icon" />
			</button>
			<div class="dropdown-content">
				{#each visibleTherapyItems as item (item.id)}
					<a href={item.route}>
						<img src={item.icon} alt={item.id} class="menuebar-icon no-invert" />{$t(item.labelKey)}
					</a>
				{/each}
			</div>
		</div>
	{/if}
	{#if timelineMenuVisible}
		<div
			class="dropdown {visibleTimelineItems.some(item => currentRouteText === '/' + item.route)
				? 'current_selection'
				: ''}"
			class:touch-open={openDropdown === 'timeline'}
		>
			<button
				type="button"
				class="dropbtn"
				aria-expanded={openDropdown === 'timeline'}
				on:click={(event) => toggleDropdown('timeline', event)}
			>
				<img src={progresIcon} alt="timeLine" class="menuebar-icon" />Time-Lines
				<img src={caretDownIcon} alt="carretDown" class="caret-down-icon" />
			</button>

			<div class="dropdown-content">
				{#each visibleTimelineItems as item (item.id)}
					<a href={item.route}>
						<img src={item.icon} alt={item.id} class="menuebar-icon no-invert" />
						{item.id === 'tumorboard'
							? `${$t("tumorboards")} / ${$t("recommendations")}`
							: $t(item.labelKey)}
					</a>
				{/each}
			</div>
		</div>
	{/if}
	{#each topLinksFiltered as link (link.id)}
		<a href={link.route} class={currentRouteText === `/${link.route}` ? 'current_selection' : ''}>
			<img src={link.icon} alt={link.id} class="menuebar-icon" />
			{#if link.labelType === 'text'}
				{link.text}
			{:else if link.labelType === 'supplementary'}
				{$t("staging")} / {$t("supplementary")}
			{:else}
				{$t(link.labelKey ?? '')}
			{/if}
		</a>
	{/each}
	{#if adminMenuVisible}
		<div
			class="dropdown {visibleAdminItems.some(item => currentRouteText === routePath(item.route))
				? 'current_selection'
				: ''}"
			class:touch-open={openDropdown === 'admin'}
		>
			<button
				type="button"
				class="dropbtn"
				aria-expanded={openDropdown === 'admin'}
				on:click={(event) => toggleDropdown('admin', event)}
			>
				<img src={adminIcon} alt="admin" class="menuebar-icon admin-tools-icon" />{$t('admin')}
				<img src={caretDownIcon} alt="carretDown" class="caret-down-icon" />
			</button>
			<div class="dropdown-content">
				{#each visibleAdminItems as item (item.id)}
					<a href={routePath(item.route)}>
						<img src={item.icon} alt={item.id} class="menuebar-icon no-invert" />{$t(item.labelKey)}
					</a>
				{/each}
			</div>
		</div>
	{/if}
</div>

<style>
	/* The dropdown container */
	.dropdown {
		float: left;
		position: relative;
		overflow: visible;
	}

	.navbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		box-sizing: border-box;
		overflow: visible;
	}

	/* The global .dropdown rule grows and spaces dropdowns; size them to their label like the links. */
	.navbar > .dropdown {
		flex: 0 1 auto;
		margin: 0;
	}

	.navbar > a,
	.navbar > .dropdown > .dropbtn {
		white-space: nowrap;
	}
	/* Navbar container */

	.caret-down-icon {
		width: 0.7em; /* Breite anpassen */
		height: 0.7em; /* Höhe anpassen */
		margin-left: 5px;
	}

	.admin-tools-icon {
		width: 0.82em;
		height: 0.82em;
		margin-left: -0.2em;
		margin-right: 0.55em;
	}

	:global(.dark-mode) .caret-down-icon {
		filter: brightness(0) invert(1);
	}

	:global(.dark-mode) .dropdown-content .menuebar-icon {
		filter: brightness(0) invert(1);
	}


	/* Dropdown button */
	.dropdown .dropbtn {
		font-size: 15px;
		border: none;
		outline: none;
		color: var(--font-color);
		padding: 14px 16px;
		background-color: inherit;
		font-family: inherit; /* Important for vertical align on mobile phones */
		margin: 0; /* Important for vertical align on mobile phones */

	}

	/* Dropdown content (hidden by default) */
	.dropdown-content {
		display: none;
		position: absolute;
		background-color: var(--dropdown-bg);
		min-width: 160px;
		box-shadow: 0px 8px 16px 0px rgba(0, 0, 0, 0.2);
		z-index: 1;
		top: 100%;
		left: 0;
		margin-top: 0;
	}

	.notallowed{
		cursor: not-allowed; /* zeigt den durchgestrichenen Kreis als Cursor an */
		opacity: 0.6; /* optional, um das Element etwas "disabled" aussehen zu lassen */
	}

	/* Links inside the dropdown */
	.dropdown-content a,
	.dropdown-content .disabled-menu-item {
		float: none;
		color: var(--font-color);
		padding: 12px 16px;
		text-decoration: none;
		display: block;
		text-align: left;

	}

	/* Add a grey background color to dropdown links on hover */
	.dropdown-content a:hover,
	.dropdown-content .disabled-menu-item:hover {
		background-color: var(--dropdown-hover);
	}

	/* Show the dropdown menu on hover */
	.dropdown:hover .dropdown-content,
	.dropdown.touch-open .dropdown-content {
		display: block;
	}

	@container ovis-layout (max-width: 1800px) {
		.navbar > a,
		.navbar > .dropdown > .dropbtn {
			font-size: 14px;
			padding-left: 10px;
			padding-right: 10px;
		}
	}

	@container ovis-layout (max-width: 1650px) {
		.navbar > a,
		.navbar > .dropdown > .dropbtn {
			font-size: 13px;
			padding-left: 8px;
			padding-right: 8px;
		}
	}
	/* Keep the whole menu on one row down to 1440px-wide screens. */
	@container ovis-layout (max-width: 1500px) {
		.navbar > a,
		.navbar > .dropdown > .dropbtn {
			padding-left: 5px;
			padding-right: 5px;
		}
		.navbar .menuebar-icon {
			margin-right: 3px;
		}
	}
</style>
