import { createPool } from 'mariadb';
import { dbLogin } from './dbLogin.mjs';
import { states } from './sqlStatements.mjs';
import fs from 'node:fs/promises';
import { saveSourceManifest } from '../import-common/sourceFiles.mjs';
import { argv } from 'node:process';
import { appendQueryResult } from './jsonExport.mjs';
import { adaptDnpmSql } from './dnpmSchema.mjs';

// Optional: für lokale Runs ohne Docker (harmlos, wenn dotenv nicht installiert ist)
try {
	await import('dotenv/config');
} catch {
	// ignore
}

const OUT_TXT = '/shared/out.txt';
const OMOCK_JSON = '/shared/omock.json';
const OMOCK_JSON_TMP = '/shared/omock.json.tmp';

let omockHasEntries = false;

const pool = createPool({
	host: process.env.ONKOSTAR_DB_HOST,
	port: parseInt(process.env.ONKOSTAR_DB_PORT || '3306', 10),
	...dbLogin('onkostar'),
	database: 'onkostar',
	connectionLimit: 5
});

function normalizeStudySystem(v) {
	const x = (v ?? '').toString().trim().toUpperCase();
	if (!x) return null;
	if (x === 'LMU' || x === 'UTMS_LMU') return 'UTMS_LMU';
	if (x === 'TUM' || x === 'UTMS_TUM') return 'UTMS_TUM';
	return 'INVALID';
}

function resolveCollections(args, allKeys) {
	// args = argv.slice(2)
	// Default wie früher: ohne args => all
	if (!args.length) return allKeys;

	// "all" => all
	if (args.includes('all')) return allKeys;

	// sonst: nur die genannten Keys
	return args;
}

function stripTrailingComma(s) {
	return s.replace(/,\s*$/s, '');
}

async function startOmockTmp() {
	omockHasEntries = false;
	await fs.writeFile(OMOCK_JSON_TMP, '\n{\n', 'utf8');
}

async function finishOmockTmp() {
	await fs.writeFile(OMOCK_JSON_TMP, '\n}\n', { flag: 'a' });
}

async function runQuery(conn, key) {
	const sql = states[key];
	if (!sql) throw new Error(`Unbekannter Query-Key: ${key}`);

	console.log(`ONKOSTAR export started: ${key}`);
	try {
		const query = key === 'dnpm' ? await adaptDnpmSql(conn, sql) : sql;
		const rows = await conn.query(query);
		await appendQueryResult({
			outTxtPath: OUT_TXT,
			omockPath: OMOCK_JSON_TMP,
			key,
			rows,
			hasExistingEntries: omockHasEntries
		});
		omockHasEntries = true;
		console.log(`ONKOSTAR export completed: ${key} (${rows.length} rows)`);
	} catch (error) {
		throw new Error(`ONKOSTAR export failed: ${key}`, { cause: error });
	}
}

/**
 * WICHTIG: Wir schreiben die Basis-omock zuerst als .tmp,
 * damit der Preprocessor nicht zu früh losläuft.
 */
async function writeBaseOmockTmp() {
	await finishOmockTmp();
	console.log('omock.json.tmp erstellt (ohne UTMS).');
}

/**
 * Optional: UTMS merge, schreibt ebenfalls in die .tmp Datei.
 */
async function maybeMergeUtmsIntoTmp() {
	const utms = normalizeStudySystem(process.env.STUDY_SYSTEM);
	if (!utms) return;

	if (utms === 'INVALID') {
		console.warn(
			`WARN: STUDY_SYSTEM='${process.env.STUDY_SYSTEM}' ungültig (erlaubt: '', LMU, TUM). UTMS deaktiviert.`
		);
		return;
	}

	const modPath = utms === 'UTMS_TUM' ? './UTMS_TUM.mjs' : './UTMS_LMU.mjs';
	const mod = await import(modPath);

	if (typeof mod.runUtmsAndMerge !== 'function') {
		throw new Error(
			`${modPath} exportiert keine Funktion runUtmsAndMerge({outTxtPath, omockPath}).`
		);
	}

	const result = await mod.runUtmsAndMerge({
		outTxtPath: OUT_TXT,
		omockPath: OMOCK_JSON_TMP,
		appendToExistingOmock: true,
		hasExistingEntries: omockHasEntries
	});
	if (result?.appended) omockHasEntries = true;
	console.log(`omock.json.tmp um ${utms} Study-Daten ergänzt.`);
}

/**
 * Atomisches Finalisieren: erst hier wird /shared/omock.json "sichtbar".
 */
async function finalizeOmock() {
	await fs.rm(OMOCK_JSON, { force: true });
	await fs.rename(OMOCK_JSON_TMP, OMOCK_JSON);
	console.log('omock.json final geschrieben.');
}

async function main() {
	// Fail before querying ONKOSTAR or touching exports if the second login is locked.
	if (normalizeStudySystem(process.env.STUDY_SYSTEM) === 'UTMS_LMU') dbLogin('utms');
	const allKeys = Object.keys(states);

	// Collections bestimmen (wie früher)
	const args = argv.slice(2);
	const cols = resolveCollections(args, allKeys);

	// Cleanup
	await fs.rm(OUT_TXT, { force: true });
	await fs.rm(OMOCK_JSON_TMP, { force: true });
	await fs.rm(OMOCK_JSON, { force: true });
	await startOmockTmp();

	let conn;
	try {
		conn = await pool.getConnection();

		for (const key of cols) {
			await runQuery(conn, key);
		}
	} finally {
		if (conn) {
			console.log('Releasing ONKOSTAR database connection...');
			await conn.release();
			console.log('ONKOSTAR database connection released.');
		}
	}

	// Optional: UTMS merge in TMP
	await maybeMergeUtmsIntoTmp();

	// IMMER Basis-omock als TMP finalisieren
	await writeBaseOmockTmp();

	// Atomisch finalisieren (Preprocessor sieht erst jetzt omock.json)
	await finalizeOmock();
}

try {
	await main();
	await saveSourceManifest();
	console.log('Programm erfolgreich beendet.');
} catch (err) {
	console.error('Fehler aufgetreten:', err);
	process.exitCode = 1;
} finally {
	console.log('Closing ONKOSTAR database pool...');
	await pool.end();
	console.log('ONKOSTAR database pool closed.');
}
