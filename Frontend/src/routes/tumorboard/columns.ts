// Both views share the original TB columns, including their order and labels.
export function tumorboardColumns(t: (key: string) => string) {
	return [
		{ data: 'patID', header: t('PID'), tooltip: t('patientIdentificationNumber') },
		{ data: 'tumorID', header: t('TID'), tooltip: t('tumorIdentificationNumber') },
		{
			data: 'tumorBoardOccurrenceDate',
			header: 'TB-' + t('date'),
			tooltip: t('tumorBoardDateLong'),
			date: true
		},
		{
			data: 'tumorBoardDaysSinceDiagnosis',
			header: t('daysSinceDiagnosisShort'),
			tooltip: t('daysSinceDiagnosis')
		},
		{ data: 'type', header: t('type'), tooltip: t('typeOfTumorBoard'), ccp: false },
		{
			data: 'presentationMode',
			header: t('presentationMode'),
			tooltip: t('tumorBoardPresentationMode'),
			ccp: false
		},
		{ data: 'praepost', header: t('prePost'), tooltip: t('tumorBoardPrePost'), ccp: false },
		{
			data: 'tbInternal',
			header: t('internalExternal'),
			tooltip: t('tumorBoardInternalExternal'),
			ccp: false
		},
		{ data: 'recommendation', header: t('recommendation'), tooltip: t('recommendation') }
	];
}
