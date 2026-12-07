import http from 'node:http';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, renameSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const PORT = Number(process.env.CATALOGUE_SERVICE_PORT || process.env.PREPROCESSOR_PORT || 9000);
const HOST = process.env.CATALOGUE_SERVICE_HOST || '0.0.0.0';

const OMOCK_PATH = process.env.OMOCK_PATH
	? path.resolve(process.env.OMOCK_PATH)
	: path.resolve('Preprocessing/omock.json');

const QUEUED_OMOCK_PATH = `${OMOCK_PATH}.queued`;

const CATALOGUE_PATH = process.env.CATALOGUE_PATH
	? path.resolve(process.env.CATALOGUE_PATH)
	: path.resolve('ovis-catalogue.json');

const noCacheHeaders = {
	'Cache-Control': 'no-cache, no-store, must-revalidate',
	Pragma: 'no-cache',
	Expires: '0'
};

const state = {
	status: 'waiting', // waiting | processing | ready | error
	lastUploadAt: null,
	lastProcessedAt: null,
	lastError: null,
	processingUploadId: null,
	queuedUploadId: null,
	lastProcessedUploadId: null,
	recentProcessedUploadIds: []
};

let processingPromise = null;
let currentUploadId = null;
let uploadInProgress = false;
let retryTimer = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function formatBytes(bytes) {
	if (!Number.isFinite(bytes) || bytes < 0) return 'unknown size';
	const units = ['bytes', 'KB', 'MB', 'GB'];
	let value = bytes;
	let unitIndex = 0;
	while (value >= 1024 && unitIndex < units.length - 1) {
		value /= 1024;
		unitIndex += 1;
	}
	const precision = unitIndex === 0 ? 0 : value >= 10 ? 1 : 2;
	return `${value.toFixed(precision)} ${units[unitIndex]}`;
}

function parseMongoAddress() {
	const raw =
		process.env.ADDRESS || process.env.MONGO_URL || 'mongodb://ovis-backend-database-mongodb:27017';
	try {
		const url = new URL(raw);
		const host = url.hostname || 'localhost';
		const port = Number(url.port || 27017);
		return { host, port, raw };
	} catch {
		const cleaned = raw.replace(/^mongodb(\+srv)?:\/\//, '');
		const hostPort = cleaned.split('/')[0]?.split(',')[0] || 'ovis-backend-database-mongodb:27017';
		const [host, portStr] = hostPort.split(':');
		return { host: host || 'ovis-backend-database-mongodb', port: Number(portStr || 27017), raw };
	}
}

function canConnect(host, port, timeoutMs = 1000) {
	return new Promise((resolve) => {
		const socket = new net.Socket();
		let finished = false;
		const done = (ok) => {
			if (finished) return;
			finished = true;
			socket.destroy();
			resolve(ok);
		};

		socket.setTimeout(timeoutMs);
		socket.once('error', () => done(false));
		socket.once('timeout', () => done(false));
		socket.connect(port, host, () => done(true));
	});
}

async function waitForMongoReady() {
	const { host, port, raw } = parseMongoAddress();
	const timeoutMs = Number(process.env.MONGO_WAIT_TIMEOUT_MS || 60000);
	const intervalMs = Number(process.env.MONGO_WAIT_INTERVAL_MS || 2000);
	const start = Date.now();

	while (true) {
		const ok = await canConnect(host, port);
		if (ok) return;
		if (Date.now() - start >= timeoutMs) {
			throw new Error(`MongoDB not reachable at ${host}:${port} (${raw}) after ${timeoutMs}ms`);
		}
		await sleep(intervalMs);
	}
}

function scheduleRetry(reason) {
	if (retryTimer) return;
	const delayMs = Number(process.env.PROCESS_RETRY_SECONDS || 5) * 1000;
	console.warn(`[catalogue-service] Scheduling retry in ${delayMs}ms: ${reason}`);
	retryTimer = setTimeout(() => {
		retryTimer = null;
		if (existsSync(OMOCK_PATH)) {
			void processOmock();
		}
	}, delayMs);
}

function sendJson(res, statusCode, body, headers = {}) {
	const payload = JSON.stringify(body);
	res.writeHead(statusCode, {
		'Content-Type': 'application/json; charset=utf-8',
		'Content-Length': Buffer.byteLength(payload),
		...noCacheHeaders,
		...headers
	});
	res.end(payload);
}

async function safeStat(filePath) {
	try {
		return await fs.stat(filePath);
	} catch {
		return null;
	}
}

function nodeArgsFor(scriptPath) {
	const args = [];
	const heapMb = Number(
		process.env.PREPROCESSOR_NODE_HEAP_MB || process.env.NODE_MAX_OLD_SPACE_SIZE_MB || 0
	);
	if (heapMb > 0 && scriptPath.includes('preprocessor.mjs')) {
		args.push(`--max-old-space-size=${heapMb}`);
	}
	return args;
}

async function runNode(scriptPath, args = []) {
	return new Promise((resolve, reject) => {
		const nodeArgs = [...nodeArgsFor(scriptPath), scriptPath, ...args];
		if (nodeArgs.length > args.length + 1) {
			console.log('[catalogue-service] Large import mode enabled. This can take several minutes.');
		}
		const child = spawn(process.execPath, nodeArgs, {
			stdio: ['ignore', 'inherit', 'inherit'],
			env: process.env,
			cwd: process.cwd()
		});

		child.on('error', reject);
		child.on('close', (code) => {
			if (code === 0) resolve();
			else reject(new Error(`Command failed: node ${nodeArgs.join(' ')} (exit ${code})`));
		});
	});
}

async function processOmock() {
	if (processingPromise) return processingPromise;
	clearTimeout(retryTimer);
	retryTimer = null;

	processingPromise = (async () => {
		state.status = 'processing';
		state.processingUploadId = currentUploadId;
		state.lastError = null;
		console.log('[catalogue-service] Preparing imported data for OVIS...');

		const omockStat = await safeStat(OMOCK_PATH);
		if (!omockStat) {
			throw new Error(`Cannot process: omock.json not found at ${OMOCK_PATH}`);
		}
		console.log(`[catalogue-service] Input file size: ${formatBytes(omockStat.size)}`);

		await waitForMongoReady();

		// 1) Load & transform into MongoDB
		await runNode('./Preprocessing/preprocessor.mjs');

		// 2) Generate catalogue JSON from MongoDB
		await runNode('./createCatalog.mjs');

		const catStat = await safeStat(CATALOGUE_PATH);
		if (!catStat?.isFile()) {
			throw new Error(`Catalogue generation finished, but ${CATALOGUE_PATH} not found`);
		}

		// Keep the input for retries until both database import and catalogue generation succeed.
		await fs.unlink(OMOCK_PATH);
		console.log('[catalogue-service] Removed processed omock.json');

		state.status = 'ready';
		state.lastProcessedUploadId = state.processingUploadId;
		if (state.processingUploadId) {
			state.recentProcessedUploadIds = [...state.recentProcessedUploadIds.slice(-31), state.processingUploadId];
		}
		state.lastProcessedAt = catStat.mtime.getTime();
		console.log(
			`[catalogue-service] Done. OVIS catalogue is ready (${formatBytes(catStat.size)}).`
		);
	})()
		.catch((err) => {
			state.status = 'error';
			state.lastError = err?.message ?? String(err);
			console.error('[catalogue-service] Processing failed:', err);
			if (existsSync(OMOCK_PATH)) {
				scheduleRetry(state.lastError || 'unknown error');
			}
		})
		.finally(() => {
			processingPromise = null;
			state.processingUploadId = null;
			// Promotion and upload commits must not interleave between rename and ID assignment.
			if (existsSync(QUEUED_OMOCK_PATH)) {
				try {
					console.log('[catalogue-service] Detected queued upload; promoting and re-processing');
					renameSync(QUEUED_OMOCK_PATH, OMOCK_PATH);
					currentUploadId = state.queuedUploadId;
					state.queuedUploadId = null;
					void processOmock();
				} catch (err) {
					state.status = 'error';
					state.lastError = err.message;
					console.error('[catalogue-service] Failed to promote queued upload:', err);
				}
			}
		});

	return processingPromise;
}

async function serveCatalogue(req, res) {
	const stats = await safeStat(CATALOGUE_PATH);
	if (!stats?.isFile()) {
		return sendJson(
			res,
			404,
			{
				error: 'Catalogue not available',
				message: stats
					? `Catalogue path is not a file: ${CATALOGUE_PATH}`
					: `File not found: ${CATALOGUE_PATH}`,
				state
			},
			{}
		);
	}

	const etag = `"${stats.mtime.getTime()}-${stats.size}"`;
	if (req.headers['if-none-match'] === etag) {
		res.writeHead(304, { ETag: etag });
		res.end();
		return;
	}
	const raw = await fs.readFile(CATALOGUE_PATH, 'utf-8');
	const parsed = JSON.parse(raw);

	return sendJson(
		res,
		200,
		{
			source: 'preprocessing',
			timestamp: stats.mtime.getTime(),
			size: stats.size,
			data: parsed
		},
		{
			ETag: etag,
			'Last-Modified': stats.mtime.toUTCString()
		}
	);
}

async function handleUpload(req, res) {
	if (uploadInProgress || existsSync(QUEUED_OMOCK_PATH)) {
		return sendJson(res, 409, { error: 'Another upload is in progress or queued; retry shortly' });
	}
	uploadInProgress = true;
	try {
		return await acceptUpload(req, res);
	} finally {
		uploadInProgress = false;
	}
}

async function acceptUpload(req, res) {
	const uploadId = randomUUID();
	await fs.mkdir(path.dirname(OMOCK_PATH), { recursive: true });

	const tmpPath = `${OMOCK_PATH}.uploading`;
	const ws = createWriteStream(tmpPath, { flags: 'wx', mode: 0o600 });
	let isBusy;
	try {
		await pipeline(req, ws);
		isBusy = Boolean(processingPromise);
		renameSync(tmpPath, isBusy ? QUEUED_OMOCK_PATH : OMOCK_PATH);
	} catch (error) {
		await fs.rm(tmpPath, { force: true });
		throw error;
	}
	const bytes = ws.bytesWritten;
	if (isBusy) state.queuedUploadId = uploadId;
	else currentUploadId = uploadId;
	state.lastUploadAt = Date.now();

	console.log(
		`[catalogue-service] Upload complete (${formatBytes(bytes)}).${
			isBusy ? ' It will be processed after the current import finishes.' : ''
		}`
	);

	// Kick off processing asynchronously (or leave it queued if currently processing).
	if (!isBusy) void processOmock();

	return sendJson(res, 202, { ok: true, uploadId, queued: isBusy, uploadedBytes: bytes, state });
}

const server = http.createServer(async (req, res) => {
	try {
		const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

		if (req.method === 'GET' && url.pathname === '/health') {
			const catStat = await safeStat(CATALOGUE_PATH);
			const ready = state.status === 'ready' && !!catStat?.isFile();
			const ok = state.status !== 'error';
			return sendJson(res, ok ? 200 : 503, {
				ok,
				ready,
				state,
				catalogue: catStat
					? { timestamp: catStat.mtime.getTime(), size: catStat.size, path: CATALOGUE_PATH }
					: null
			});
		}

		if (
			req.method === 'GET' &&
			(url.pathname === '/catalogue' || url.pathname === '/ovis-catalogue.json')
		) {
			return await serveCatalogue(req, res);
		}

		if (req.method === 'POST' && (url.pathname === '/omock' || url.pathname === '/omock.json')) {
			return await handleUpload(req, res);
		}

		if (req.method === 'POST' && url.pathname === '/process') {
			if (!processingPromise && !existsSync(OMOCK_PATH)) {
				return sendJson(res, 409, {
					error: 'No import file available; upload a new omock.json to reprocess',
					state
				});
			}
			void processOmock();
			return sendJson(res, 202, { ok: true, state });
		}

		return sendJson(res, 404, { error: 'Not found' });
	} catch (err) {
		console.error('[catalogue-service] Request error:', err);
		return sendJson(res, 500, { error: 'Internal error', message: err?.message ?? String(err) });
	}
});

// These can only be incomplete streams from a previous process, never accepted imports.
await fs.rm(`${OMOCK_PATH}.uploading`, { force: true });
await fs.rm(`${QUEUED_OMOCK_PATH}.uploading`, { force: true });
if (!existsSync(OMOCK_PATH) && existsSync(QUEUED_OMOCK_PATH)) {
	await fs.rename(QUEUED_OMOCK_PATH, OMOCK_PATH);
}
if (!existsSync(OMOCK_PATH)) {
	const catalogue = await safeStat(CATALOGUE_PATH);
	if (catalogue?.isFile()) {
		state.status = 'ready';
		state.lastProcessedAt = catalogue.mtime.getTime();
	}
}

server.listen(PORT, HOST, () => {
	console.log(`[catalogue-service] Listening on http://${HOST}:${server.address().port}`);
	console.log(`[catalogue-service] OMOCK_PATH=${OMOCK_PATH}`);
	console.log(`[catalogue-service] CATALOGUE_PATH=${CATALOGUE_PATH}`);

	// If omock.json is already present (e.g., container restart), try processing immediately.
	if (existsSync(OMOCK_PATH)) {
		console.log('[catalogue-service] Found existing omock.json; triggering processing');
		void processOmock();
	}
});

process.on('SIGTERM', () => {
	console.log('[catalogue-service] SIGTERM received, shutting down...');
	server.close(() => process.exit(0));
});
