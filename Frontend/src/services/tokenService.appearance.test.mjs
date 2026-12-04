import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { colorArrays } from '../components/ColorArray.js';

function declarations(path, names) {
	const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
	const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
	return ast.statements
		.filter((node) => names.includes(node.name?.text))
		.map((node) => node.getText(ast))
		.join('\n')
		.replace(/^export /gm, '');
}
const code = ts.transpileModule(
	[
		declarations('../store/platformConfigStore.ts', ['resolveUserAppearance', 'hexToRgb']),
		declarations('./tokenService.ts', ['TokenService']),
		'globalThis.service = new TokenService();'
	].join('\n'),
	{
		compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
	}
).outputText;

function fixture(configuration, storedUser = null) {
	let user;
	let authenticated = true;
	let invalidations = 0;
	let cacheClears = 0;
	const context = vm.createContext({
		colorArrays,
		platformConfigStore: configuration,
		environmentPlatformConfiguration: configuration,
		get: (store) => store,
		normalizeLanguage: (value) => (value?.startsWith('de') ? 'de' : 'en'),
		userStore: {
			set: (value) => {
				user = value;
			}
		},
		authStore: {
			set: (value) => {
				authenticated = value;
			}
		},
		localStorage: {
			getItem: () => storedUser,
			removeItem: () => {
				storedUser = null;
			}
		},
		invalidateAuthenticatedRequests: () => invalidations++,
		clearRequestCaches: () => cacheClears++,
		console: { log() {}, error() {} }
	});
	vm.runInContext(code, context);
	return {
		service: context.service,
		state: () =>
			JSON.parse(JSON.stringify({ user, authenticated, storedUser, invalidations, cacheClears }))
	};
}

test('opening login without a stored session retains the configured OVIS link color', async () => {
	const h = fixture({ colorTheme: 'CCCMunich', systemLanguage: 'en' });
	await h.service.initializeTokenValidation();
	const { user, authenticated } = h.state();
	assert.equal(authenticated, false);
	assert.equal(user.primaryColor, '#017c40');
	assert.deepEqual(user.primaryColorRGB, { r: 1, g: 124, b: 64 });
	assert.equal(user.currentLanguage, 'en');
});

test('logout clears the session and restores a custom site palette for login links', () => {
	const palette = ['#245b91', '#138a72'];
	const h = fixture(
		{ colorTheme: 'Site palette', colorPalette: palette, systemLanguage: 'de' },
		JSON.stringify({
			currentUser: 'test-user',
			keycloakTokens: { access_token: 'synthetic-token' }
		})
	);
	h.service.handleLogout();
	const { user, authenticated, storedUser, invalidations, cacheClears } = h.state();
	assert.equal(authenticated, false);
	assert.equal(storedUser, null);
	assert.equal(user.currentUser, '');
	assert.equal(user.currentFilter, '');
	assert.equal(user.keycloakTokens, undefined);
	assert.equal(user.primaryColor, palette[0]);
	assert.deepEqual(user.colorPalette, palette);
	assert.equal(user.paletteName, 'Site palette');
	assert.equal(user.currentLanguage, 'de');
	assert.equal(invalidations, 1);
	assert.equal(cacheClears, 1);
});
