import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

async function configuration(env) {
	const result = await build({
		entryPoints: [fileURLToPath(new URL('./navigation.ts', import.meta.url))],
		bundle: true,
		write: false,
		format: 'esm',
		platform: 'node',
		plugins: [
			{
				name: 'environment',
				setup(build) {
					build.onResolve({ filter: /^\$env\/dynamic\/public$/ }, () => ({
						path: 'env',
						namespace: 'fixture'
					}));
					build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
						contents: `export const env = ${JSON.stringify(env)}`
					}));
				}
			}
		]
	});
	return (
		await import(
			'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64')
		)
	).navConfig;
}

test('DNPM requires explicit import/UI opt-in even when the menu override is enabled', async () => {
	for (const value of [undefined, '', 'false', '0', '1']) {
		assert.equal(
			(await configuration({ PUBLIC_DNPM_ENABLED: value, PUBLIC_NAV_DNPM_ENABLED: 'true' }))
				.timeline.dnpm,
			false
		);
	}
	assert.equal((await configuration({ PUBLIC_DNPM_ENABLED: ' TRUE ' })).timeline.dnpm, true);
	assert.equal(
		(await configuration({ PUBLIC_DNPM_ENABLED: 'true', PUBLIC_NAV_DNPM_ENABLED: 'false' }))
			.timeline.dnpm,
		false
	);
});
