const assert = require('node:assert/strict');
const test = require('node:test');
const { columnFilterStages } = require('./tableColumnSearch');
const { Query } = require('./resolver/resolver');

function getValue(value, path) {
	if (!path) return value;
	const [key, ...rest] = path.split('.');
	if (Array.isArray(value)) return value.map((item) => getValue(item, path));
	return getValue(value?.[key], rest.join('.'));
}

function evaluate(expr, doc, variables = {}) {
	if (typeof expr === 'string' && expr.startsWith('$$')) return getValue(variables, expr.slice(2));
	if (typeof expr === 'string' && expr.startsWith('$')) return getValue(doc, expr.slice(1));
	if (Array.isArray(expr)) return expr.map((item) => evaluate(item, doc, variables));
	if (expr == null || typeof expr !== 'object') return expr;
	const read = (value) => evaluate(value, doc, variables);
	const [operator, value] = Object.entries(expr)[0];
	if (operator === '$convert') {
		const input = read(value.input);
		if (input == null) return value.onNull;
		if (value.to === 'date') {
			const date = new Date(input);
			return Number.isNaN(date.getTime()) ? value.onError : date;
		}
		return typeof input === 'object' ? value.onError : String(input);
	}
	if (operator === '$dateToString') {
		const date = read(value.date);
		return date == null
			? value.onNull
			: new Intl.DateTimeFormat('de-DE', {
					timeZone: value.timezone,
					day: '2-digit',
					month: '2-digit',
					year: 'numeric'
			  }).format(date);
	}
	if (operator === '$isArray') return Array.isArray(read(value));
	if (operator === '$type') return Array.isArray(read(value)) ? 'array' : typeof read(value);
	if (operator === '$cond') return read(read(value[0]) ? value[1] : value[2]);
	if (operator === '$eq') return read(value[0]) === read(value[1]);
	if (operator === '$in') return read(value[1]).includes(read(value[0]));
	if (operator === '$ne') return read(value[0]) !== read(value[1]);
	if (operator === '$and') return value.every((item) => read(item));
	if (operator === '$ifNull') return read(value[0]) ?? read(value[1]);
	if (operator === '$concat') return value.map(read).join('');
	if (operator === '$trim') return read(value.input).trim();
	if (operator === '$size') return read(value).length;
	if (operator === '$substr') return read(value[0]).substr(value[1], value[2]);
	if (operator === '$map')
		return (
			read(value.input)?.map((item) =>
				evaluate(value.in, doc, { ...variables, [value.as]: item })
			) ?? null
		);
	if (operator === '$filter')
		return read(value.input).filter((item) =>
			evaluate(value.cond, doc, { ...variables, [value.as]: item })
		);
	if (operator === '$reduce')
		return read(value.input).reduce(
			(acc, item) => evaluate(value.in, doc, { ...variables, value: acc, this: item }),
			read(value.initialValue)
		);
	if (operator === '$regexMatch')
		return new RegExp(value.regex, value.options).test(read(value.input));
	assert.fail(`Unsupported synthetic expression ${operator}`);
}

function matches(doc, query) {
	return Object.entries(query).every(([field, condition]) => {
		if (field === '$expr') return evaluate(condition, doc);
		if (field === '$and') return condition.every((item) => matches(doc, item));
		if (field === '$or') return condition.some((item) => matches(doc, item));
		const value = getValue(doc, field);
		if ('$regex' in condition)
			return [value]
				.flat()
				.some(
					(item) =>
						typeof item === 'string' && new RegExp(condition.$regex, condition.$options).test(item)
				);
		if ('$eq' in condition) return value === condition.$eq;
		if ('$in' in condition) return [value].flat().some((item) => condition.$in.includes(item));
		assert.fail(`Unsupported synthetic predicate ${JSON.stringify(condition)}`);
	});
}

const search = (field, value, doc, collection = 'therapy') =>
	columnFilterStages([{ field, value }], collection).every((stage) => matches(doc, stage.$match));

test('DNPM history ID searches match stored numeric and string IDs without interpreting regex patterns', () => {
	assert.equal(search('tumorID', '3463', { tumorID: 3463 }, 'dnpm'), true);
	assert.equal(search('tumorID', '3463', { tumorID: '3463' }, 'dnpm'), true);
	assert.equal(search('patID', '123', { patID: '12345902' }, 'dnpm'), true);
	assert.equal(search('tumorID', '3463', { tumorID: 3470 }, 'dnpm'), false);
	assert.equal(search('tumorID', '.*', { tumorID: 3463 }, 'dnpm'), false);
	assert.equal(search('tumorID', '3463', { tumorID: null }, 'dnpm'), false);
	assert.equal(search('lineNumber', '2', { lineNumber: 2 }, 'dnpm'), true);
	assert.equal(search('lineNumber', '2', { lineNumber: 1 }, 'dnpm'), false);
});

test('OPS search matches displayed codes, including joined values, but not descriptions or IDs', () => {
	const doc = {
		ops: [
			{ code: '5-552.1', text: 'Hidden description', procedureID: 'hidden-id' },
			{ code: '8-123' }
		]
	};
	assert.equal(search('ops', '5-5', doc), true);
	assert.equal(search('ops', '5-552.1, 8-123', doc), true);
	assert.equal(search('ops', 'Hidden', doc), false);
	assert.equal(search('ops', 'hidden-id', doc), false);
	assert.equal(search('ops', '5-552X1', doc), false);
});

test('array-column search treats regex metacharacters literally', () => {
	assert.equal(search('substance', 'A+B (x).', { substance: [{ substance: 'A+B (x).' }] }), true);
	assert.equal(search('substance', 'A+B (x).', { substance: [{ substance: 'AAAB xZ' }] }), false);
	assert.equal(search('ops', '.*', { ops: [{ code: '5-552' }] }), false);
});

test('substance and complication searches use their visible names and grades', () => {
	const doc = {
		substance: [{ substance: 'Carboplatin', ATCCode: 'L01XA02' }],
		complication: [
			{ complication: 'Müdigkeit', grade: 2, code: 'hidden-code', category: 'hidden-category' }
		]
	};
	assert.equal(search('substance', 'CARBO', doc), true);
	assert.equal(search('substance', 'L01XA02', doc), false);
	assert.equal(search('complication', 'MÜDIGKEIT:2', doc), true);
	assert.equal(search('complication', '2', doc), true);
	assert.equal(search('complication', 'hidden', doc), false);
	assert.equal(
		search('complication', ':', { complication: [{ complication: 'Übelkeit', grade: null }] }),
		false
	);
	for (const grade of [0, '0'])
		assert.equal(
			search('complication', 'Übelkeit:0', { complication: [{ complication: 'Übelkeit', grade }] }),
			true
		);
});

test('visible primitive arrays and legacy strings retain the displayed string normalization', () => {
	const doc = {
		surgeon: ['Dr. A', '', 123, { id: 'hidden' }, 'Dr. B'],
		metastasisResection: ['Leber', 'Lunge']
	};
	assert.equal(search('surgeon', 'Dr. A, Dr. B', doc), true);
	assert.equal(search('surgeon', '123', doc), false);
	assert.equal(search('surgeon', 'hidden', doc), false);
	assert.equal(search('metastasisResection', 'leber, lunge', doc), true);
	assert.equal(search('surgeon', 'Dr. A', { surgeon: 'Dr. A' }), true);
});

test('missing arrays are safe and scalar or dot-path search remains unchanged', () => {
	for (const field of ['ops', 'substance', 'complication', 'surgeon', 'metastasisResection']) {
		for (const value of [undefined, null, []])
			assert.equal(search(field, 'test', { [field]: value }), false);
	}
	assert.equal(search('ICD.ICD10', 'C34.', { ICD: { ICD10: 'C34.1' } }, 'diagnosis'), true);
	assert.equal(search('number', '12', { number: 123 }), false);
	assert.deepEqual(columnFilterStages([{ field: 'ops', value: '   ' }], 'therapy'), []);
});

test('server searches match displayed dates, numbers and booleans', () => {
	const timeZone = 'America/New_York';
	const date = new Date('2024-02-01T01:00:00.000Z');
	for (const stored of [date, date.getTime()]) {
		const [stage] = columnFilterStages(
			[{ field: 'recruitmentDate', value: '31.01.2024', timeZone }],
			'studyPatient'
		);
		assert.ok(matches({ recruitmentDate: stored }, stage.$match));
		assert.ok(!matches({ recruitmentDate: null }, stage.$match));
	}
	assert.ok(search('ageAtDiagnosis', '0', { ageAtDiagnosis: 0 }, 'diagnosis'));
	assert.ok(search('ICDO_mixedTumor', 'FALSE', { ICDO_mixedTumor: false }, 'histology'));
	assert.ok(search('therapyID', '20', { therapyID: 1203 }));
	assert.ok(search('postalCode', '031', { postalCode: 60311 }, 'patient'));
	assert.ok(search('status', 'alse', { status: false }, 'consultation'));
});

test('suggestions cross duplicate windows, narrow literally and keep the cohort and other columns', async () => {
	const therapy = [
		...Array.from({ length: 620 }, () => ({
			tumorID: 'allowed',
			generalType: 'operation',
			ops: [{ code: '5-5.1' }]
		})),
		{ tumorID: 'allowed', generalType: 'operation', ops: [{ code: '5-5.2' }] },
		{ tumorID: 'allowed', generalType: 'operation', ops: [{ code: '5-5X1' }] },
		{ tumorID: 'outside', generalType: 'operation', ops: [{ code: '5-5.private' }] },
		{ tumorID: 'allowed', generalType: 'systemic', ops: [{ code: '5-5.wrong' }] }
	];
	const calls = [];
	const context = {
		collections: { therapy: 'therapy' },
		db: {
			collection: () => ({
				distinct: async () => ['allowed', 'outside'],
				aggregate(pipeline, { maxTimeMS }) {
					assert.ok(maxTimeMS > 0 && maxTimeMS <= 3000);
					calls.push(pipeline);
					const rows = pipeline.reduce((rows, stage) => {
						if (stage.$match?.value) {
							const { $regex, $options, $nin = [] } = stage.$match.value;
							return rows.filter(
								({ value }) => new RegExp($regex, $options).test(value) && !$nin.includes(value)
							);
						}
						if (stage.$match) return rows.filter((row) => matches(row, stage.$match));
						if (stage.$project)
							return rows.map((row) => ({ value: evaluate(stage.$project.value, row) }));
						if (stage.$limit) return rows.slice(0, stage.$limit);
						if (stage.$group) {
							const counts = new Map();
							for (const { value } of rows) counts.set(value, (counts.get(value) ?? 0) + 1);
							return Array.from(counts, ([_id, occurrences]) => ({ _id, occurrences }));
						}
						if (stage.$sort) return rows.toSorted((a, b) => a._id.localeCompare(b._id));
						assert.fail(`Unsupported synthetic stage ${JSON.stringify(stage)}`);
					}, therapy);
					return { toArray: async () => rows };
				}
			})
		}
	};
	const args = {
		collection: 'therapy',
		field: 'ops',
		search: '5-5.',
		columnFilters: [{ field: 'generalType', value: 'oper' }],
		filter: JSON.stringify({
			operand: 'AND',
			children: [{ system: 'therapy', key: 'tumorID', type: 'EQUALS', value: 'allowed' }]
		})
	};
	assert.deepEqual(await Query.getTableColumnSuggestions(null, args, context), ['5-5.1', '5-5.2']);
	assert.equal(calls.length, 2);
	for (const pipeline of calls)
		assert.ok(
			pipeline.findIndex((stage) => stage.$limit === 256) <
				pipeline.findIndex((stage) => stage.$group)
		);
	therapy.push(
		...Array.from({ length: 100 }, (_, i) => ({
			tumorID: 'allowed',
			generalType: 'operation',
			ops: [{ code: `code-${i}` }]
		}))
	);
	const many = await Query.getTableColumnSuggestions(null, { ...args, search: 'CODE-' }, context);
	assert.equal(many.length, 30);
	assert.equal(new Set(many).size, 30);
	const overlapping = await Query.getTableColumnSuggestions(
		null,
		{
			...args,
			columnFilters: [...args.columnFilters, { field: 'ops', value: '.2' }]
		},
		context
	);
	assert.deepEqual(overlapping, ['5-5.2']);
	await assert.rejects(
		Query.getTableColumnSuggestions(null, { ...args, field: 'ops.text' }, context),
		/not available/
	);
	await assert.rejects(
		Query.getTableColumnSuggestions(
			null,
			{ ...args, columnFilters: [{ field: 'ops.text', value: 'x' }] },
			context
		),
		/not available/
	);
});

test('suggestions query the same logical study and radiation rows as the tables', async () => {
	let pipeline;
	let source;
	const collections = { therapy: 'therapy', study: 'study', studyPatient: 'studyPatient' };
	const context = {
		collections,
		db: {
			collection: (name) => ({
				aggregate(stages) {
					source = name;
					pipeline = stages;
					return { toArray: async () => [] };
				}
			})
		}
	};
	const run = (collection, field, columnFilters = []) =>
		Query.getTableColumnSuggestions(
			null,
			{ collection, field, search: '', columnFilters },
			context
		);
	await run('study', 'studyPatients');
	assert.equal(source, 'study');
	assert.ok(pipeline.some((stage) => stage.$lookup?.from === 'studyPatient'));
	assert.equal(
		evaluate(pipeline.find((stage) => stage.$project?.value).$project.value, {
			studyPatients: [{}, {}]
		}),
		'2'
	);
	await run('study', 'shortname');
	assert.ok(!pipeline.some((stage) => stage.$lookup));
	await run('studyPatient', 'shortname');
	assert.equal(source, 'studyPatient');
	assert.equal(pipeline[0].$project.shortname, 1);
	await run('radiation', 'radiation_type', [{ field: 'radiation_radioNuclid', value: 'Iod' }]);
	assert.equal(source, 'therapy');
	assert.deepEqual(pipeline[0], { $match: { generalType: 'radiation' } });
	assert.ok(pipeline.some((stage) => stage.$unwind?.path === '$radiation'));
	assert.ok(pipeline.some((stage) => stage.$match?.$expr?.$regexMatch?.regex === 'Iod'));
	const projection = pipeline.find((stage) => stage.$project?.value).$project.value;
	assert.equal(evaluate(projection, { type: 'A' }), 'A');
	assert.equal(evaluate(projection, { type: ['A', { internal: 'secret' }] }), '');
});

function createContext() {
	const therapy = [
		{ _id: 'a', tumorID: 'allowed', generalType: 'operation', ops: [{ code: '5-552' }] },
		{
			_id: 'b',
			tumorID: 'allowed',
			generalType: 'operation',
			ops: [{ code: '5-553' }, { code: '8-123' }]
		},
		{ _id: 'c', tumorID: 'outside', generalType: 'operation', ops: [{ code: '5-555' }] },
		{ _id: 'd', tumorID: 'allowed', generalType: 'systemic', ops: [{ code: '5-554' }] },
		{
			_id: 'e',
			tumorID: 'allowed',
			generalType: 'operation',
			ops: [{ code: '8-999', text: '5-5 hidden text' }]
		}
	];
	return {
		collections: { therapy: 'therapy' },
		db: {
			collection(name) {
				assert.equal(name, 'therapy');
				return {
					distinct: async () => ['allowed', 'outside'],
					aggregate(pipeline) {
						const result = pipeline.reduce((rows, stage) => {
							if (stage.$match) return rows.filter((row) => matches(row, stage.$match));
							if (stage.$set)
								return rows.map((row) => ({
									...row,
									...Object.fromEntries(
										Object.entries(stage.$set).map(([field, expr]) => [field, evaluate(expr, row)])
									)
								}));
							if (stage.$lookup) return rows.map((row) => ({ ...row, [stage.$lookup.as]: [] }));
							if (stage.$sort) return rows.toSorted((a, b) => b._id.localeCompare(a._id));
							if (stage.$skip) return rows.slice(stage.$skip);
							if (stage.$limit) return rows.slice(0, stage.$limit);
							if (stage.$count) return rows.length ? [{ count: rows.length }] : [];
							assert.fail(`Unsupported synthetic stage ${JSON.stringify(stage)}`);
						}, structuredClone(therapy));
						return { toArray: async () => result, next: async () => result[0] };
					}
				};
			}
		}
	};
}

test('therapy rows, filtered counts and paged exports share array search inside the original cohort', async () => {
	const context = createContext();
	const input = {
		filter: JSON.stringify({
			operand: 'AND',
			children: [
				{ system: 'therapy', key: 'tumorID', type: 'EQUALS', value: 'allowed' },
				{ system: 'therapy', key: 'generalType', type: 'EQUALS', value: 'operation' }
			]
		}),
		columnFilters: [{ field: 'ops', value: '5-5' }]
	};
	const rows = await Query.getAllTherapies(null, input, context);
	const count = await Query.getTableCount(null, { ...input, collection: 'therapy' }, context);
	assert.equal(count, 2);
	assert.deepEqual(
		rows.map((row) => row._id),
		['b', 'a']
	);
	assert.deepEqual(
		rows[0].ops.map((op) => op.ops),
		['5-553', '8-123']
	);
	const exported = [];
	for (let offset = 0; offset < count; offset++)
		exported.push(...(await Query.getAllTherapies(null, { ...input, limit: 1, offset }, context)));
	assert.deepEqual(
		exported.map((row) => row._id),
		['b', 'a']
	);
});
