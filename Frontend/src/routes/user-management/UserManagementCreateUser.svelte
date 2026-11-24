<script lang="ts">
	import Headline from '../../components/Headline.svelte';
	import { createUser } from '../../graphQl/gql-userManagement';
	import { userStore } from '../../store/userStore';
	import { platformConfigStore } from '../../store/platformConfigStore';
	import { t } from '../../store/languageStore';
	import { iconPath } from '$lib/path-utils';

	const addUserIcon = iconPath('user-management.svg');

	let currentUser = '';

	userStore.subscribe((value: { currentUser: string }) => {
		({ currentUser } = value);
	});

	let identifier = '';

	async function createNewUser() {
		console.log('Input Value:', identifier);

		// Aufruf der createUser-Funktion mit der Benutzer-ID
		let creator = currentUser;
		try {
			const response = await createUser(identifier, 'user', null, null, null, creator, {
				colorTheme: $platformConfigStore.colorTheme,
				colorPalette: $platformConfigStore.colorPalette,
				language: $platformConfigStore.systemLanguage
			});
			// Handle response if needed
			console.log('Response:', response);
			// Emit an event globally to inform the other component
			window.dispatchEvent(new CustomEvent('userCreated'));
		} catch (error) {
			// Handle error if needed
			console.error('Error:', error);
		}
	}
</script>

<Headline
	headlineTitle={$t('userCreateTitle')}
	headlineIcon={addUserIcon}
	headlineTooltip={'TOOLTIP'}
	headlineMaximize={null}
	headlineShowChart={null}
	headlineIsChart={null}
	headlineInitialTop5={null}
	headlineInitialLogarithm={null}
	headlineInputTableData={null}
	headlineChartJSElement={null}
	headlineD3Element={null}
/>

<input bind:value={identifier} placeholder={$t('userCreatePlaceholder')} />

<button on:click={createNewUser}>{$t('userCreateSubmit')}</button>
