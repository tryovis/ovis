import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const runtimeFile = '/run/ovis-import/credentials.json';
let unlocked;

export function dbLogin(source) {
	const mode = process.env.OVIS_IMPORT_CREDENTIAL_MODE || 'env-file';
	if (mode === 'env' || mode === 'env-file') {
		const prefix = source === 'onkostar' ? 'ONKOSTAR_DB' : 'UTMS_DB';
		return { user: process.env[prefix + '_USER'], password: process.env[prefix + '_PASSWORD'] };
	}
	if (mode === 'prompt-per-import') {
		if (!unlocked) {
			if (!process.stdin.isTTY) throw new Error('Run sh init.sh in a terminal to enter the database logins.');
			const script = fileURLToPath(new URL('prompt-logins.py', import.meta.url));
			try {
				const data = execFileSync('python3', ['-I', script], { stdio: ['inherit', 'pipe', 'inherit'] });
				try {
					unlocked = JSON.parse(data);
				} finally {
					data.fill(0);
				}
			} catch {
				throw new Error('Manual credential entry did not complete.');
			}
		}
	} else if (mode !== 'encrypted-file' && mode !== 'age') {
		throw new Error('Unsupported import credential mode.');
	} else if (!unlocked) {
		try {
			unlocked = JSON.parse(readFileSync(runtimeFile, 'utf8'));
		} catch {
			// JSON parser errors can contain plaintext excerpts.
			throw new Error('Import credentials are locked or invalid. Unlock them on the OVis host.');
		}
	}
	const login = unlocked?.[source];
	if (typeof login?.user !== 'string' || !login.user || typeof login.password !== 'string' || !login.password) {
		throw new Error('Missing import login for ' + source + '.');
	}
	return { user: login.user, password: login.password };
}
