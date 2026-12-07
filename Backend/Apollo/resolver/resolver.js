const { aggregationArry, countAggregationArry } = require('../utils');
const { filter2match } = require('../astTranslator');
const { getTherapyRadiationCount } = require('./therapyRadiationTable');
const { getTableColumnSuggestions } = require('./tableColumnSuggestions');
const {
	getStudyCategoryChart,
	getStudyOverview,
	getStudyOverviewCount,
	getStudyPatientChart,
	getStudyPatientCount,
	getStudyPatientTable
} = require('./studyPatientTable');

// Match the diagnosis by both IDs so a board never inherits another patient's findings.
const tumorDiagnosisStages = (context) => [
	{
		$lookup: {
			from: context.collections.diagnosis,
			localField: 'tumorID',
			foreignField: 'tumorID',
			let: { patient: '$patID' },
			pipeline: [
				{ $match: { tumorID: { $ne: null }, patID: { $ne: null }, $expr: { $eq: ['$patID', '$$patient'] } } },
				{ $limit: 1 },
				{ $project: { _id: 0, icd10: '$ICD.ICD10', code: '$ICDO_histologyCode', text: '$ICDO_histologyCodeText' } }
			],
			as: 'boardDiagnosis'
		}
	},
	{ $set: { boardDiagnosis: { $first: '$boardDiagnosis' } } },
	{
		$set: {
			icd10: '$boardDiagnosis.icd10',
			histology: {
				$reduce: {
					input: { $filter: { input: ['$boardDiagnosis.code', '$boardDiagnosis.text'], cond: { $ne: [{ $ifNull: ['$$this', ''] }, ''] } } },
					initialValue: '',
					in: { $concat: ['$$value', { $cond: [{ $eq: ['$$value', ''] }, '', ' – '] }, '$$this'] }
				}
			}
		}
	},
	{ $unset: 'boardDiagnosis' }
];

const diagnosisFields = new Set(['icd10', 'histology']);

// Inspect field names (not aliases), including fragments. Keeping skipped fields
// is conservative: it may do extra work but cannot omit requested diagnosis data.
const requestsTumorDiagnosis = (info) => {
	if (!info?.fieldNodes) return true;
	const visited = new Set();
	const includesDiagnosis = (selectionSet) =>
		(selectionSet?.selections ?? []).some((selection) => {
			if (selection.kind === 'Field') return diagnosisFields.has(selection.name.value);
			if (selection.kind === 'InlineFragment') return includesDiagnosis(selection.selectionSet);
			if (selection.kind === 'FragmentSpread' && !visited.has(selection.name.value)) {
				visited.add(selection.name.value);
				return includesDiagnosis(info.fragments?.[selection.name.value]?.selectionSet);
			}
			return false;
		});
	return info.fieldNodes.some((node) => includesDiagnosis(node.selectionSet));
};

const tumorDiagnosisOptions = (input, context, info) => {
	// Filtering/sorting derived values must still happen across all matching rows.
	if (diagnosisFields.has(input.sortField) ||
		input.columnFilters?.some(({ field }) => diagnosisFields.has(field))) {
		return { rowStages: tumorDiagnosisStages(context) };
	}
	// Ordinary boards do not request these fields. Extended boards only need the
	// diagnosis for their visible page, after sorting and pagination.
	return requestsTumorDiagnosis(info) ? { pageStages: tumorDiagnosisStages(context) } : {};
};

const genericGetAll = async (db, colname, args, options) => {
	return db
		.collection(colname)
		.aggregate(await aggregationArry(args, colname, db, options))
		.toArray();
};

const collectionNameForCount = (context, collection) => {
	const collectionMap = {
		bioMaterial: context.collections.bioMaterial,
		molecularMarker: context.collections.molecularmarker,
		operation: context.collections.therapy,
		systemic: context.collections.therapy,
		radiation: context.collections.therapy
	};
	return collectionMap[collection] ?? context.collections[collection] ?? collection;
};

const tableCount = async (db, colname, args, options) => {
	const result = await db
		.collection(colname)
		.aggregate(await countAggregationArry(args, colname, db, options))
		.next();
	return result?.count ?? 0;
};

const toStringArray = (value) => {
	if (Array.isArray(value))
		return value.filter((entry) => typeof entry === 'string' && entry.trim());
	if (typeof value === 'string' && value.trim()) return [value];
	return value ?? null;
};

const genericCount = async (collection, selectedType, flaten, filter) => {
	let agg = [];
	if (filter) agg = await filter;
	if (flaten) {
		agg.push(
			{ $match: { generalType: 'radiation' } },
			{ $unwind: { path: '$radiation', preserveNullAndEmptyArrays: true } },
			{ $set: { 'radiation.therapyID': '$therapyID' } },
			{ $replaceRoot: { newRoot: '$radiation' } }
		);
	}
	agg.push({
		$group: {
			_id: { label: '$' + selectedType },
			count: { $count: {} }
		}
	});

	const res = await collection.aggregate(agg).toArray();
	const formattedResult = { label: [], count: [] };
	res.forEach((item) => {
		formattedResult.label.push(item._id.label);
		formattedResult.count.push(item.count);
	});
	return formattedResult;
};

module.exports = {
	Query: {
		getAllPatient: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.patient, input),

		getTableColumnSuggestions: (_parent, input, context) => getTableColumnSuggestions(input, context),

		getTableCount: (_parent, input, context) =>
			input.collection === 'studyPatient'
				? getStudyPatientCount(input, context)
				: input.collection === 'study'
				? getStudyOverviewCount(input, context)
				: input.collection === 'radiation'
				? getTherapyRadiationCount(input, context)
				: tableCount(context.db, collectionNameForCount(context, input.collection), input,
					input.collection === 'tumorBoard' && input.columnFilters?.some(({ field }) => ['icd10', 'histology'].includes(field))
						? { rowStages: tumorDiagnosisStages(context) }
						: undefined),

		getFirstAssessment: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.diagnosis, input),

		getDiagnosisDiagnosticTable: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.diagnostic, input),

		getTNMMetastasisTable: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.metastasis, input),

		getConsultation: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.consultation, input),

		getTumorBoard: (_parent, input, context, info) =>
			genericGetAll(context.db, context.collections.tumorBoard, input, tumorDiagnosisOptions(input, context, info)),
		getDnpm: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.dnpm, input),

		getCourses: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.progress, input),

		getAllTherapies: async (_parent, input, context) => {
			const res = await genericGetAll(context.db, context.collections.therapy, input);
			for (const it of res) {
				it.ops = it.ops?.map((op) => ({
					ops: op.code,
					text: op.text,
					ops4: op.ops4 ?? op.code.substring(0, 4),
					text4: op.text4
				}));
				it.surgeon = toStringArray(it.surgeon);
				it.metastasisResection = toStringArray(it.metastasisResection);
			}
			return res;
		},

		getQuicktoolsCountOverview: async (_parent, input, context) => {
			let dbCalls = [];
			for (const col of input.collection) {
				let db = null;
				let agg = [{ $count: 'count' }, { $set: { collection: col } }];
				if ('radiation' === col)
					agg.unshift({ $unwind: { path: '$radiation', preserveNullAndEmptyArrays: true } });
				if (['systemic', 'operation', 'radiation'].includes(col)) {
					agg.unshift({ $match: { generalType: col } });
					db = context.db.collection(context.collections.therapy);
				}

				db ??= context.db.collection(context.collections[col] ?? col);
				if (input.filter)
					agg.unshift(
						...(await filter2match({ value: input.filter, column: col, db: context.db }))
					);
				dbCalls.push(db.aggregate(agg).next());
			}
			return Promise.all(dbCalls);
		},

		getTnmMetastases: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.tnm, input),

		getCategoryChart: async (_parent, { selectedType, collection, filter }, context) => {
			if (collection === 'study') {
				return getStudyCategoryChart({ selectedType, filter }, context);
			}
			const ccol = context.collections[collection];
			let flaten = false;
			if (selectedType.startsWith('radiation')) {
				flaten = true;
				selectedType = `${selectedType.substring(10)}`;
			}
			let f2m = filter ? filter2match({ value: filter, column: ccol, db: context.db }) : null;
			return genericCount(context.db.collection(ccol), selectedType, flaten, f2m);
		},

		getAllStudies: (_parent, input, context) => getStudyOverview(input, context),

		getStudyPatientChart: (_parent, input, context) => getStudyPatientChart(input, context),

		getStudyPatientTable: (_parent, input, context) => getStudyPatientTable(input, context),

		getSupplementary: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.supplementary, input),

		getMolecularMarker: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.molecularmarker, input),

		getBioMaterial: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.bioMaterial, input),

		getStatus: (_parent, input, context) =>
			genericGetAll(context.db, context.collections.status, input),

		getUser: (_parent, input, context) => genericGetAll(context.db, context.collections.usr, input)
	},

	Mutation: {
		createUser: (_parent, { input }, context) => {
			if (!input.createdAt) input.createdAt = new Date(Date.now());
			return context.db.collection(context.collections.usr).insertOne(input);
		},
		updateUser: (_parent, { id, input }, context) => {
			if (!input.lastModifiedAt) input.lastModifiedAt = new Date(Date.now());
			return context.db
				.collection(context.collections.usr)
				.updateOne({ _id: id }, { $set: input }, { upsert: false });
		},
		deleteUser: (_parent, { users }, context) =>
			context.db.collection(context.collections.usr).deleteMany({ _id: { $in: users } })
	}
};
