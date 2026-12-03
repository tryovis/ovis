import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cwd = fileURLToPath(new URL('.', import.meta.url));
function statements(enabled, masters = '4') {
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
        "import {states} from './sqlStatements.mjs'; console.log(JSON.stringify(states))"
    ], { cwd, env: { ...process.env, OVIS_DNPM_ENABLED: enabled, ONKOSTAR_PATIENTENSTAEMME: masters }, encoding: 'utf8' }));
}
test('DNPM remains opt-in for installations without DNPM tables', () => {
    for (const flag of ['', 'false', '1']) {
        const states = statements(flag);
        assert.equal(Object.keys(states).length, 14);
        assert.equal(Object.hasOwn(states, 'dnpm'), false);
        assert.ok(Object.values(states).every(sql => !sql.includes('dk_dnpm_')));
    }
});
test('enabled DNPM uses the configured patient masters', () => {
    const { dnpm } = statements(' TRUE ', '4,7');
    assert.match(dnpm, /p.personenstamm IN \(4, 7\)/);
    assert.match(dnpm, /dk_dnpm_uf_consentmvverlauf/);
    assert.doesNotMatch(dnpm, /personenstamm = 4/);
});
