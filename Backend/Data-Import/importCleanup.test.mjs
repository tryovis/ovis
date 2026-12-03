import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.dirname(fileURLToPath(import.meta.url));
const shell =
	process.env.OVIS_TEST_SHELL ||
	(process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'sh');
const shellPath = (value) => value.replaceAll('\\', '/');

async function runImporter(
	t,
	adapter,
	{ external = false, uploadFails = false, generationFails = false } = {}
) {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ovis-importer-cleanup-'));
	t.after(() => fs.rm(dir, { recursive: true, force: true }));
	const bin = path.join(dir, 'bin');
	const shared = path.join(dir, 'shared');
	const generated = path.join(shared, 'omock.json');
	const input = path.join(dir, 'site-input.json');
	const uploadLog = path.join(dir, 'uploaded.log');
	await fs.mkdir(bin);
	await fs.mkdir(shared);
	if (external) await fs.writeFile(input, '{"patient":[]}');
	// Map container-absolute /shared paths into this test's isolated temporary directory.
	const source = await fs.readFile(path.join(root, adapter, adapter === 'onkostar' ? 'import.sh' : 'entrypoint.sh'), 'utf8');
	await fs.writeFile(
		path.join(dir, 'entrypoint.sh'),
		source.replaceAll('/shared/', `${shellPath(shared)}/`).replaceAll('\r\n', '\n')
	);
	const generate = `
if [ "$TEST_GENERATION_FAILS" = true ]; then exit 23; fi
printf '{"patient":[]}' > "$TEST_GENERATED"
if [ "$TEST_ADAPTER" = onkostar ]; then
  printf 'raw export' > "$TEST_SHARED/out.txt"
  printf 'temporary export' > "$TEST_GENERATED.tmp"
fi
`;
	const upload = `
printf 'attempt\\n' >> "$TEST_UPLOAD_LOG"
if [ "$TEST_UPLOAD_FAILS" = true ]; then exit 24; fi
test -s "$TEST_PAYLOAD" || exit 25
`;
	const stubs = {
		node: `#!/bin/sh
case "$*" in
  *credosImportMode.mjs*) exit 0 ;;
  *credosImporter.mjs*|*mdbConnect.mjs*) ${generate} ;;
  *upload-omock.mjs*) ${upload} ;;
  *) exit 26 ;;
esac
`,
		python: `#!/bin/sh\n${generate}`,
		curl: `#!/bin/sh\n${upload}`,
		tail: '#!/bin/sh\nexit 0\n',
		sleep: '#!/bin/sh\nexit 0\n'
	};
	for (const [name, script] of Object.entries(stubs)) {
		await fs.writeFile(path.join(bin, name), script, { mode: 0o755 });
	}
	const command =
		process.platform === 'win32'
			? 'export PATH="$(cygpath -u "$TEST_BIN"):$PATH"; exec sh ./entrypoint.sh'
			: 'export PATH="$TEST_BIN:$PATH"; exec sh ./entrypoint.sh';
	const result = await new Promise((resolve, reject) => {
		const child = spawn(shell, ['-c', command], {
			cwd: dir,
			env: {
				...process.env,
				TEST_BIN: shellPath(bin),
				TEST_GENERATED: shellPath(generated),
				TEST_SHARED: shellPath(shared),
				TEST_ADAPTER: adapter,
				TEST_PAYLOAD: shellPath(external ? input : generated),
				TEST_UPLOAD_LOG: shellPath(uploadLog),
				TEST_UPLOAD_FAILS: String(uploadFails),
				TEST_GENERATION_FAILS: String(generationFails),
				OVIS_OMOCK_FILE: shellPath(input),
				CREDOS_OMOCK_OUTPUT: shellPath(generated),
				CREDOS_EXPORT_DIR: shellPath(dir),
				OVIS_PREPROCESSOR_URL: 'http://preprocessor.invalid/omock'
			},
			stdio: ['ignore', 'pipe', 'pipe']
		});
		let output = '';
		child.stdout.on('data', (data) => (output += data));
		child.stderr.on('data', (data) => (output += data));
		child.on('error', reject);
		child.on('close', (code) => resolve({ code, output }));
	});
	return { ...result, generated, input, shared, uploadLog };
}

for (const adapter of ['credos', 'onkostar', 'ccp']) {
	test(`${adapter}: deletes generated payload only after successful handoff`, async (t) => {
		const result = await runImporter(t, adapter);
		assert.equal(result.code, 0, result.output);
		assert.ok(existsSync(result.uploadLog));
		assert.equal(existsSync(result.generated), false);
		assert.equal(existsSync(`${result.generated}.tmp`), false);
		assert.equal(existsSync(path.join(result.shared, 'out.txt')), false);
	});

	test(`${adapter}: preserves generated payload when upload fails`, async (t) => {
		const result = await runImporter(t, adapter, { uploadFails: true });
		assert.notEqual(result.code, 0, result.output);
		assert.ok(existsSync(result.generated));
		assert.ok(existsSync(result.uploadLog));
	});

	test(`${adapter}: preserves external site input after successful upload`, async (t) => {
		const result = await runImporter(t, adapter, { external: true });
		assert.equal(result.code, 0, result.output);
		assert.ok(existsSync(result.uploadLog));
		assert.equal(await fs.readFile(result.input, 'utf8'), '{"patient":[]}');
	});

	test(`${adapter}: does not upload or report success after generation fails`, async (t) => {
		const result = await runImporter(t, adapter, { generationFails: true });
		assert.notEqual(result.code, 0, result.output);
		assert.equal(existsSync(result.uploadLog), false);
	});
}
