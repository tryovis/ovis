import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { adaptDnpmSql } from './dnpmSchema.mjs';

const sql = readFileSync(new URL('./sql/dnpm.sql', import.meta.url), 'utf8');
test('DNPM supports both local consent extensions and the newer schema without inventing consent', async () => {
	for (const available of [
		[],
		['e_broadconsent_date'],
		['e_broadconsent_present', 'e_broadconsent_date']
	]) {
		const conn = {
			query: async (query) => {
				assert.match(query, /information_schema.COLUMNS/);
				assert.match(query, /TABLE_SCHEMA = DATABASE\(\)/);
				return available.map((columnName) => ({ columnName }));
			}
		};
		const adapted = await adaptDnpmSql(conn, sql);
		for (const field of ['e_broadconsent_present', 'e_broadconsent_date']) {
			assert.equal(adapted.includes('s.' + field), available.includes(field));
		}
		assert.match(adapted, /s\.statuskostenuebernahme/);
		assert.match(adapted, /s\.studien_alle/);
		if (available.length === 2) assert.equal(adapted, sql);
	}
});
