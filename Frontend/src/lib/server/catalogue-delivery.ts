import { stat, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { getBackendSession } from './backend-auth';
import { protectCatalogue, catalogueRevision } from './catalogue-access';

const compress = promisify(gzip);
const fingerprint = (value: string) => createHash('sha256').update(value).digest('hex');
const noCacheHeaders = {
	'Cache-Control': 'private, no-cache, no-store, must-revalidate',
	Pragma: 'no-cache',
	Expires: '0',
	Vary: 'Accept-Encoding, Authorization'
};

export function acceptsGzip(header: string | null): boolean {
	const encodings = (header ?? '')
		.toLowerCase()
		.split(',')
		.map((part) => {
			const [name, ...parameters] = part.trim().split(';');
			const quality = parameters.find((parameter) => parameter.trim().startsWith('q='));
			return { name, quality: quality ? Number(quality.trim().slice(2)) : 1 };
		});
	const selected =
		encodings.find(({ name }) => name === 'gzip') ?? encodings.find(({ name }) => name === '*');
	return !!selected && selected.quality > 0 && selected.quality <= 1;
}

function matchesEtag(value: string | null, etag: string) {
	return (value ?? '')
		.split(',')
		.some((tag) => tag.trim().replace(/^W\//, '') === etag.replace(/^W\//, ''));
}

type Source = {
	key: string;
	kind: 'dynamic' | 'upstream';
	upstreamEtag?: string | null;
	source: string;
	timestamp: number;
	size: number;
	data: unknown;
};

/** One current source and one protected representation per process; never cache authentication. */
export function createCatalogueDelivery({
	authorize = getBackendSession,
	statFile = stat,
	readText = (path: string) => readFile(path, 'utf8'),
	fetchUpstream = (url: string, init: RequestInit) => fetch(url, init),
	dynamicPath = '/app/dynamic-catalogue/ovis-catalogue.json',
	upstreamUrl = process.env.OVIS_CATALOGUE_UPSTREAM_URL ||
		'http://ovis-backend-mongodb-data-preprocessing:9000/catalogue'
} = {}) {
	let sourceCache: Source | undefined;
	let sourcePending: Promise<Source> | undefined;
	let representation: { revision: string; body: Buffer; compressed?: Promise<Buffer> } | undefined;

	async function readSource(): Promise<Source> {
		try {
			const stats = await statFile(dynamicPath);
			if (stats.isFile()) {
				const key = fingerprint(
					`dynamic:${stats.mtimeMs}:${stats.ctimeMs}:${stats.size}:${stats.ino}`
				);
				if (sourceCache?.kind === 'dynamic' && sourceCache.key === key) return sourceCache;
				const data = JSON.parse(await readText(dynamicPath));
				if (!Array.isArray(data)) throw new Error('Unsupported local catalogue format');
				return {
					key,
					kind: 'dynamic',
					source: 'dynamic',
					timestamp: stats.mtimeMs,
					size: stats.size,
					data
				};
			}
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
				console.warn('Local catalogue unavailable; checking preprocessing service.');
		}
		const previous = sourceCache?.kind === 'upstream' ? sourceCache : undefined;
		const headers: Record<string, string> = { accept: 'application/json' };
		if (previous?.upstreamEtag) headers['if-none-match'] = previous.upstreamEtag;
		// Browser credentials and policy-specific validators never go to preprocessing.
		const response = await fetchUpstream(upstreamUrl, { headers });
		if (response.status === 304 && previous) return previous;
		if (!response.ok) throw new Error('Catalogue upstream unavailable');
		const raw = await response.text();
		const parsed = JSON.parse(raw);
		const key = fingerprint(raw);
		if (previous?.key === key) return { ...previous, upstreamEtag: response.headers.get('etag') };
		const wrapped = !Array.isArray(parsed) && Array.isArray(parsed?.data);
		const modified = Date.parse(response.headers.get('last-modified') ?? '');
		return {
			key,
			kind: 'upstream',
			upstreamEtag: response.headers.get('etag'),
			source: 'upstream',
			timestamp:
				wrapped && Number.isFinite(parsed.timestamp)
					? parsed.timestamp
					: Number.isFinite(modified)
					? modified
					: Date.now(),
			size: Buffer.byteLength(raw),
			data: wrapped ? parsed.data : parsed
		};
	}

	async function loadSource() {
		if (!sourcePending) {
			sourcePending = readSource()
				.then((source) => {
					if (sourceCache?.key !== source.key) representation = undefined;
					sourceCache = source;
					return source;
				})
				.catch((error) => {
					sourceCache = undefined;
					representation = undefined;
					throw error;
				})
				.finally(() => {
					sourcePending = undefined;
				});
		}
		return sourcePending;
	}

	return async ({ request }: { request: Request }) => {
		const timing: Record<string, number> = {};
		let started = performance.now();
		const session = await authorize(request);
		timing.catalogue_auth = performance.now() - started;
		// Always authorize BEFORE serving a cached body or a 304 response.
		if (session instanceof Response) return session;
		const timingHeader = () =>
			Object.entries(timing)
				.map(([name, duration]) => `${name};dur=${duration.toFixed(1)}`)
				.join(', ');
		try {
			started = performance.now();
			const source = await loadSource();
			timing.catalogue_source = performance.now() - started;
			const revision = `${catalogueRevision(source.timestamp, session)}:delivery2:${source.key}`;
			// Weak validators identify the same JSON with/without gzip.
			const etag = `W/"${fingerprint(revision)}"`;
			const headers = new Headers({ ...noCacheHeaders, ETag: etag });
			if (matchesEtag(request.headers.get('if-none-match'), etag)) {
				headers.set('Server-Timing', timingHeader());
				return new Response(null, { status: 304, headers });
			}
			started = performance.now();
			if (representation?.revision !== revision) {
				representation = {
					revision,
					body: Buffer.from(
						JSON.stringify({
							source: source.source,
							timestamp: source.timestamp,
							revision,
							size: source.size,
							data: protectCatalogue(source.data, session)
						})
					)
				};
			}
			const current = representation;
			timing.catalogue_prepare = performance.now() - started;
			let body = current.body;
			if (body.length >= 1024 && acceptsGzip(request.headers.get('accept-encoding'))) {
				started = performance.now();
				current.compressed ??= compress(body, { level: 4 });
				body = await current.compressed;
				timing.catalogue_compress = performance.now() - started;
				headers.set('Content-Encoding', 'gzip');
			}
			headers.set('Content-Type', 'application/json; charset=utf-8');
			headers.set('Content-Length', String(body.length));
			headers.set('X-OVIS-Catalogue-Bytes', String(current.body.length));
			headers.set('Server-Timing', timingHeader());
			return new Response(body, { headers });
		} catch {
			return new Response(
				JSON.stringify({
					status: 'processing',
					severity: 'warning',
					message: 'Catalogue data is not available yet.',
					upstreamAvailable: false
				}),
				{
					status: 202,
					headers: {
						...noCacheHeaders,
						'Content-Type': 'application/json',
						'Server-Timing': timingHeader()
					}
				}
			);
		}
	};
}
