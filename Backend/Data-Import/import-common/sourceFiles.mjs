import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

// Each opt-in import gets a private manifest from its entrypoint.
const inputs = new Map();

async function fingerprint(file) {
	const stat = await fs.lstat(file, { bigint: true });
	return stat.isFile() ? {
		version: [stat.dev, stat.ino, stat.size, stat.mtimeNs].join(':'),
		ctime: String(stat.ctimeNs)
	} : null;
}

export async function recordSourceFile(file) {
	if (!process.env.OVIS_SOURCE_MANIFEST) return;
	const absolute = path.resolve(file);
	if (inputs.has(absolute)) return;
	const stamp = await fingerprint(absolute);
	if (stamp) inputs.set(absolute, stamp);
}

export async function saveSourceManifest() {
	if (process.env.OVIS_SOURCE_MANIFEST) {
		await fs.writeFile(process.env.OVIS_SOURCE_MANIFEST, JSON.stringify([...inputs]));
	}
}

export async function cleanProcessedSources(response, uploadUrl) {
	const manifest = process.env.OVIS_SOURCE_MANIFEST;
	if (!manifest) return;
	const files = JSON.parse(await fs.readFile(manifest, 'utf8'));
	if (!files.length) return;

	const { uploadId } = await response.json();
	if (!uploadId) throw new Error('Preprocessor did not identify this upload. Update the preprocessor. Source files retained.');
	const healthUrl = new URL('health', uploadUrl);
	for (;;) {
		const health = await fetch(healthUrl, { signal: AbortSignal.timeout(30000) });
		const { state } = await health.json();
		if (state?.lastProcessedUploadId === uploadId || state?.recentProcessedUploadIds?.includes(uploadId)) break;
		if (!health.ok || (state?.processingUploadId !== uploadId && state?.queuedUploadId !== uploadId)) {
			throw new Error('Processing failed or this upload is no longer pending. Source files retained.');
		}
		await sleep(2000);
	}

	async function unchanged(file, stamp) {
		try {
			const current = await fingerprint(file);
			return current?.version === stamp.version && current.ctime === stamp.ctime;
		} catch (error) {
			if (error.code === 'ENOENT') return false;
			throw error;
		}
	}
	// A replacement may belong to the next delivery. Keep the batch if it changed.
	for (const [file, stamp] of files) {
		if (!await unchanged(file, stamp)) {
			console.warn('Source delivery changed during import. Retaining the files.');
			return;
		}
	}
	let removed = 0;
	for (const [file, stamp] of files) {
		if (!await unchanged(file, stamp)) continue;
		// Claim this directory entry before unlinking. A producer can replace it
		// between lstat and rename, or deliver the next file during cleanup.
		const holding = await fs.mkdtemp(path.join(path.dirname(file), '.ovis-cleanup-'));
		const claimed = path.join(holding, path.basename(file));
		try {
			await fs.rename(file, claimed);
			const moved = await fingerprint(claimed);
			// A rename can change ctime. Device, inode, size and mtime identify the claimed input.
			if (moved?.version === stamp.version) {
				await fs.unlink(claimed);
				removed++;
			} else {
				// Restore without overwriting a newer delivery. On conflict preserve both files.
				try {
					await fs.link(claimed, file);
				} catch (error) {
					throw new Error(`Source replaced during cleanup. Recover the retained file at ${claimed}.`, { cause: error });
				}
				await fs.unlink(claimed);
			}
		} finally {
			await fs.rmdir(holding).catch(error => { if (error.code !== 'ENOTEMPTY') throw error; });
		}
	}
	console.log(`Removed ${removed} of ${files.length} processed source files.`);
	if (removed !== files.length) console.warn('Changed source files were retained.');
}
