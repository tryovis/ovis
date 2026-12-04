<script lang="ts">
	import AnalyticsDashboard from './AnalyticsDashboard.svelte';
	import { userStore } from '../../store/userStore';
</script>

{#if $userStore.currentRole !== 'user'}
	<div class="analytics-page">
		<div class="analytics-content">
			<AnalyticsDashboard />
		</div>
	</div>
{:else}
	As a normal "user" you do not have permission to enter this page.
{/if}

<style>
	.analytics-page {
		height: 100%;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.analytics-content {
		flex: 1;
		min-height: 0;
	}
</style>
