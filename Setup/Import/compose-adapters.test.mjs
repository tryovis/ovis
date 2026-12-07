import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cwd = fileURLToPath(new URL('../../', import.meta.url));
const service = 'ovis-backend-data-import';
const secrets = ['ONKOSTAR_DB_PASSWORD', 'UTMS_DB_PASSWORD', 'FHIR_PASSWORD',
	'LDAP_BIND_CREDENTIAL', 'KEYCLOAK_ADMIN_PASSWORD', 'POSTGRES_PASSWORD', 'OVIS_ROOT_PASSWORD'];
for (const file of ['compose.yaml', 'compose-image.yaml']) {
	test(file + ': DNPM opt-in reaches every Onkostar credential mode', () => {
		for (const mode of ['env-file', 'encrypted-file', 'prompt-per-import', 'env', 'age']) {
			for (const enabled of ['', 'false', 'true']) {
				const result = spawnSync('docker', ['compose', '--env-file', '.env.example',
					'-f', file, 'config', '--format', 'json'], {
					cwd, encoding: 'utf8', windowsHide: true, env: {
						...process.env, OVIS_IMPORT_MODE: 'onkostar',
						OVIS_IMPORT_CREDENTIAL_MODE: mode, OVIS_DNPM_ENABLED: enabled
					}
				});
				assert.ifError(result.error);
				assert.equal(result.status, 0, result.stderr);
				const services = JSON.parse(result.stdout).services;
				const expected = enabled || 'false';
				for (const name of [service, 'ovis-backend-mongodb-data-preprocessing']) {
					assert.equal(services[name].environment.OVIS_DNPM_ENABLED, expected,
						`${mode}, DNPM=${enabled || 'default'}: ${name}`);
				}
				assert.equal(services['ovis-frontend'].environment.PUBLIC_DNPM_ENABLED, expected);
			}
		}
	});
	test(file + ': only credentials for the selected source reach the importer', () => {
		const render = (source, mode, overrides = {}) => spawnSync('docker', ['compose', '--env-file', '.env.example',
			'-f', file, 'config', '--format', 'json'], {
			cwd, encoding: 'utf8', windowsHide: true, env: {
				...process.env, ...Object.fromEntries(secrets.map(key => [key, 'fixture-' + key])),
				OVIS_IMPORT_MODE: source, OVIS_IMPORT_CREDENTIAL_MODE: mode, ...overrides
			}
		});
		for (const [source, mode, expected] of [
			['demo', 'env', []], ['credos', 'env', []], ['ccp', 'env', ['FHIR_PASSWORD']],
			['onkostar', 'env', secrets.slice(0, 2)], ['onkostar', 'age', []],
			['demo', 'env-file', []], ['credos', 'env-file', []], ['ccp', 'env-file', ['FHIR_PASSWORD']],
			['onkostar', 'env-file', secrets.slice(0, 2)], ['onkostar', 'encrypted-file', []],
			['onkostar', 'prompt-per-import', []]
		]) {
			const result = render(source, mode);
			assert.ifError(result.error);
			assert.equal(result.status, 0, result.stderr);
			const services = JSON.parse(result.stdout).services;
			const importer = services[service];
			for (const key of secrets) {
				assert.equal(JSON.stringify(importer).includes('fixture-' + key), expected.includes(key), key);
			}
			if (mode === 'prompt-per-import') {
				assert.equal(importer.environment.OVIS_IMPORT_CREDENTIAL_MODE, mode);
				assert.equal(importer.command.at(-1), '--manual-standby');
				assert.equal(importer.restart, 'no');
				assert.ok(!importer.volumes.some(v => v.target.startsWith('/run/ovis-import') || v.target.startsWith('/etc/ovis-import')));
			}
			if (mode === 'age' || mode === 'encrypted-file') {
				assert.equal(importer.profiles, undefined);
				assert.equal(importer.command.at(-1), '--when-unlocked');
				assert.ok(importer.environment.OVIS_LEGACY_DB_PASSWORD_PRESENT);
				assert.equal(importer.restart, 'no');
				assert.deepEqual(Object.keys(services).filter(name =>
					services[name].volumes?.some(v => v.target === '/run/ovis-import')), [service]);
				const mount = importer.volumes.find(v => v.target === '/run/ovis-import');
				assert.equal(mount.read_only, true);
				assert.equal(mount.source, '/run/ovis-import');
			}
		}
		const clean = render('onkostar', 'age', { ONKOSTAR_DB_PASSWORD: '', UTMS_DB_PASSWORD: '' });
		assert.equal(JSON.parse(clean.stdout).services[service].environment.OVIS_LEGACY_DB_PASSWORD_PRESENT, '');
		assert.notEqual(render('onkostar', 'typo').status, 0, 'unknown mode must not use env');
		for (const [source, mode, target, folder] of [
			['credos', 'env', '/input/CREDOSExportFiles', 'credos/CREDOSExportFiles'],
			['credos', 'env', '/input/UTMSExportFiles', 'credos/UTMSExportFiles'],
			['onkostar', 'env', '/app/UTMSData', 'onkostar/UTMSData'],
			['onkostar', 'age', '/app/UTMSData', 'onkostar/UTMSData']
		]) {
			for (const policy of ['', 'delete']) {
				const result = render(source, mode, { OVIS_IMPORT_FILE_POLICY: policy });
				assert.equal(result.status, 0, result.stderr);
				const importer = JSON.parse(result.stdout).services[service];
				const mount = importer.volumes.find(v => v.target === target);
				assert.ok(mount.source.replaceAll('\\', '/').endsWith('/Backend/Data-Import/' + folder));
				assert.equal(Boolean(mount.read_only), policy !== 'delete');
				assert.equal(importer.environment.OVIS_IMPORT_FILE_POLICY, policy || 'keep');
			}
		}
		assert.notEqual(render('credos', 'env', { OVIS_IMPORT_FILE_POLICY: 'typo' }).status, 0);
	});
}
