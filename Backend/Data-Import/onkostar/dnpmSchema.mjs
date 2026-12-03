// These optional consent extensions exist in older/local forms but are absent
// from the November 2026 Munich DDL. Preserve them where available; absence is null.
export async function adaptDnpmSql(conn, sql) {
	const columns = await conn.query(
		`SELECT COLUMN_NAME AS columnName FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dk_dnpm_consentmv'
         AND COLUMN_NAME IN ('e_broadconsent_present', 'e_broadconsent_date')`
	);
	const available = new Set(columns.map((column) => column.columnName));
	if (!available.has('e_broadconsent_present')) {
		sql = sql.replace(
			"CASE s.e_broadconsent_present WHEN 1 THEN 'Ja' WHEN 0 THEN 'Nein' ELSE NULL END AS broadConsentPresent",
			'NULL AS broadConsentPresent'
		);
	}
	if (!available.has('e_broadconsent_date')) {
		sql = sql.replace('s.e_broadconsent_date AS broadConsentDate', 'NULL AS broadConsentDate');
	}
	return sql;
}
