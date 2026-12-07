const assert = require('node:assert/strict');
const test = require('node:test');
const { buildSchema, graphql } = require('graphql');
const { Query } = require('./resolver');

const schema = buildSchema(`
  type Board { patID: String, tumorID: String, histology: String, icd10: String }
  type Query { getTumorBoard: [Board!]! }
`);

async function loadBoard(source, input = {}) {
	const pipelines = [];
	const context = {
		collections: { tumorBoard: 'tumorBoard', diagnosis: 'diagnosis' },
		db: {
			collection(name) {
				assert.equal(name, 'tumorBoard');
				return {
					aggregate(pipeline) {
						pipelines.push(pipeline);
						return { toArray: async () => [], next: async () => ({ count: 10 }) };
					}
				};
			}
		}
	};
	const result = await graphql({
		schema,
		source,
		rootValue: {
			getTumorBoard: (_args, _context, info) =>
				Query.getTumorBoard(null, { limit: 10, ...input }, context, info)
		}
	});
	assert.equal(result.errors, undefined);
	return { pipeline: pipelines[0], context, pipelines };
}

test('ordinary tumorboard page does not join diagnoses it never displays', async () => {
	const { pipeline } = await loadBoard('{ getTumorBoard { patID tumorID } }', {
		offset: 20, sortField: 'tumorBoardOccurrenceDate', sortDirection: 'desc'
	});
	assert.deepEqual(pipeline, [
		{ $sort: { tumorBoardOccurrenceDate: -1, _id: -1 } },
		{ $skip: 20 },
		{ $limit: 10 }
	]);
});

test('extended board joins diagnoses only after selecting the visible page', async () => {
	const { pipeline } = await loadBoard('{ getTumorBoard { patID icd10 histology } }', {
		offset: 20, sortField: 'tumorBoardOccurrenceDate'
	});
	assert.deepEqual(pipeline.slice(0, 3), [
		{ $sort: { tumorBoardOccurrenceDate: -1, _id: -1 } },
		{ $skip: 20 },
		{ $limit: 10 }
	]);
	const lookup = pipeline[3].$lookup;
	assert.equal(lookup.from, 'diagnosis');
	assert.equal(lookup.localField, 'tumorID');
	assert.equal(lookup.foreignField, 'tumorID');
	assert.deepEqual(lookup.let, { patient: '$patID' });
	assert.deepEqual(lookup.pipeline[0].$match.$expr, { $eq: ['$patID', '$$patient'] });
	assert.ok(pipeline.some((stage) => stage.$set?.histology));
});

test('aliases and nested named/inline fragments retain diagnosis enrichment', async () => {
	const { pipeline } = await loadBoard(`
		{ getTumorBoard { ...BoardFields } }
		fragment BoardFields on Board { ... on Board { ...DiagnosisFields } }
		fragment DiagnosisFields on Board { code: icd10 }
	`);
	assert.ok(pipeline.findIndex((stage) => stage.$lookup) > pipeline.findIndex((stage) => stage.$limit));
	const ordinary = await loadBoard('{ getTumorBoard { histology: patID } }');
	assert.equal(ordinary.pipeline.some((stage) => stage.$lookup), false);
});

for (const field of ['histology', 'icd10']) {
	test(`sorting by ${field} enriches before sorting and pagination`, async () => {
		const { pipeline } = await loadBoard('{ getTumorBoard { patID } }', { sortField: field });
		const lookupIndex = pipeline.findIndex((stage) => stage.$lookup);
		const sortIndex = pipeline.findIndex((stage) => stage.$sort);
		assert.ok(lookupIndex >= 0 && lookupIndex < sortIndex);
		assert.ok(sortIndex < pipeline.findIndex((stage) => stage.$limit));
	});

	test(`filtering by ${field} enriches before filtering, including the count`, async () => {
		const columnFilters = [{ field, value: field === 'histology' ? '8140' : 'C50' }];
		const { pipeline, context, pipelines } = await loadBoard('{ getTumorBoard { patID } }', { columnFilters });
		const lookupIndex = pipeline.findIndex((stage) => stage.$lookup);
		const matchIndex = pipeline.findIndex((stage) => stage.$match);
		assert.ok(lookupIndex >= 0 && lookupIndex < matchIndex);
		assert.ok(matchIndex < pipeline.findIndex((stage) => stage.$limit));
		assert.equal(await Query.getTableCount(null, { collection: 'tumorBoard', columnFilters }, context), 10);
		const countPipeline = pipelines[1];
		assert.ok(countPipeline.findIndex((stage) => stage.$lookup) < countPipeline.findIndex((stage) => stage.$match));
		assert.deepEqual(countPipeline.at(-1), { $count: 'count' });
	});
}

test('ordinary board count does not perform diagnosis joins', async () => {
	const { context, pipelines } = await loadBoard('{ getTumorBoard { patID } }');
	await Query.getTableCount(null, { collection: 'tumorBoard', columnFilters: [] }, context);
	assert.deepEqual(pipelines[1], [{ $count: 'count' }]);
});
