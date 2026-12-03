<script lang="ts">
	import TumorboardOverview from '../tumorboard/TumorboardOverview.svelte';
	import { t } from '../../store/languageStore';
	import { variantStore } from '../../store/variantStore';
	import { dnpmEnabled } from '../../config/dnpm';
	import { labels } from './model';
	import { locale } from '../../store/languageStore';
</script>

<svelte:head><title>{$t('extendedMtbInformation')} · OVis</title></svelte:head>
{#if !dnpmEnabled}
	<p>{labels[$locale === 'de' ? 'de' : 'en'].disabled}</p>
{:else if !$variantStore.isCCP}
	<TumorboardOverview extended={true} />
{:else}
	<p>{$t('extendedMtbUnavailableCcp')}</p>
{/if}
