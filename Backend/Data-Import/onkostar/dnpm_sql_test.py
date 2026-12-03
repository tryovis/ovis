"""Execute the production DNPM SQL against synthetic data, never a clinical database.
Fixture column names were checked against the Munich schema export (2026-07-27).
SQLite covers relational semantics; a live MariaDB acceptance run is still required.
"""
from pathlib import Path
import sqlite3
import unittest

SCHEMA = {'dk_dnpm_therapieplan': 'datum datum_acc humangen_ber_begruendung humangen_beratung humangen_beratung_propcat_version id protokollauszug ref_dnpm_klinikanamnese ref_molekulargenetik ref_tumorkonferenz target target_propcat_version', 'dk_dnpm_uf_einzelempfehlung': 'datum datum_acc empfehlungsart empfehlungsart_propcat_version empfehlungskategorie empfehlungskategorie_propcat_version evidenzlevel evidenzlevel_propcat_version evidenzlevel_publication evidenzlevel_zusatz evidenzlevel_zusatz_propcat_version id prio ref_molekulargenetik ref_tumorkonferenz st_mol_alt_alle studie studie_nct studie_propcat_version wirkstoffe studien_alle studien_alle_json studie_ort studie_internextern wirkstoffe_json antrag_kue_erforderlich studie_internextern_propcat_version antrag_kue_erforderlich_propcat_version', 'dk_dnpm_therapielinie': 'abbruchgrund abbruchgrund_propcat_version anmerkungen beendigung beendigung_propcat_version beginn dosisdichte dosisdichte_propcat_version ende erfassungsdatum erfassungsdatum_acc ergebnis ergebnis_propcat_version id intention intention_propcat_version nummer ref_einzelempfehlung status status_propcat_version statusgrund statusgrund_propcat_version stellung stellung_propcat_version umsetzung umsetzung_propcat_version wirkstoffcodes wirkstoffe', 'dk_dnpm_followup': 'bestresponse bestresponse_propcat_version datumfollowup datumfollowup_acc empfehlungsumsetzung empfehlungsumsetzung_propcat_version grundnichtumsetzung grundnichtumsetzung_propcat_version id linktherapieempfehlung statustherapie statustherapie_propcat_version therapieende therapiestart therapieumsetzungmemo antragkostenuebernahme statuskostenuebernahme ablehnungkosten ablehnungkostenmemo antragsstadium ausstellungsdatumantrag datum_antwortkueantrag ausstellungsdatumantrag_acc datum_antwortkueantrag_acc antragkostenuebernahme_propcat_version statuskostenuebernahme_propcat_version ablehnungkosten_propcat_version antragsstadium_propcat_version', 'dk_dnpm_consentmv': 'caseidentification caseidentification_propcat_version date date_acc e_broadconsent_date e_broadconsent_present id reidentification reidentification_propcat_version sequencing sequencing_propcat_version', 'dk_dnpm_uf_consentmvverlauf': 'caseidentification caseidentification_propcat_version date date_acc id reidentification reidentification_propcat_version sequencing sequencing_propcat_version version', 'patient': 'id mpi_id personenstamm patienten_id', 'prozedur': 'id mpi_id hauptprozedur_id geloescht', 'erkrankung': 'id mpi_id', 'erkrankung_prozedur': 'erkrankung_id prozedur_id', 'dk_dnpm_kpa': 'id consentmv64e', 'property_catalogue_version_entry': 'code property_version_id shortdesc'}
SQL = (Path(__file__).parent / 'sql/dnpm.sql').read_text(encoding='utf-8')

class DnpmImportTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        for table, fields in SCHEMA.items():
            numeric = {'id','mpi_id','personenstamm','hauptprozedur_id','geloescht','prozedur_id','prio','nummer','consentmv64e','e_broadconsent_present'}
            columns = ', '.join('"'+f+'" '+('INTEGER' if f in numeric else 'TEXT') for f in fields.split())
            self.db.execute('CREATE TABLE '+table+' ('+columns+')')
        self.add('patient',id=1,mpi_id=1,personenstamm=4,patienten_id='SYN-P1')
        self.add('patient',id=2,mpi_id=2,personenstamm=7,patienten_id='EXCLUDED')
        self.add('patient',id=3,mpi_id=3,personenstamm=4,patienten_id='SYN-P3')
        self.add('erkrankung',id=100,mpi_id=1)
        self.proc(10)
        self.proc(11)
        self.add('erkrankung_prozedur',prozedur_id=10,erkrankung_id='100')
        self.add('erkrankung_prozedur',prozedur_id=11,erkrankung_id='100')
        self.add('dk_dnpm_kpa',id=10,consentmv64e=50)
        self.proc(20,10)
        self.add('dk_dnpm_therapieplan',id=20,datum='2026-05-01',target='J',target_propcat_version='v2',humangen_beratung=' ',ref_dnpm_klinikanamnese='10',ref_tumorkonferenz='11',protokollauszug='Synthetic <b>literal</b> recommendation')
        self.add('property_catalogue_version_entry',code='J',property_version_id='v1',shortdesc='Wrong catalogue version')
        self.add('property_catalogue_version_entry',code='J',property_version_id='v2',shortdesc='Target gefunden')
        for id in (21,22):
            self.proc(id,20)
            self.add('dk_dnpm_uf_einzelempfehlung',id=id,datum='2026-05-01',prio=id-20,ref_tumorkonferenz='11',evidenzlevel='UNKNOWN-CODE',wirkstoffe='Synthetic substance')
        self.proc(30,10)
        self.add('dk_dnpm_therapielinie',id=30,nummer=1,erfassungsdatum='2026-05-03',beginn='2026-04-01',ende=None,ref_einzelempfehlung='21',status='LAUFEND')
        self.proc(40)
        self.add('dk_dnpm_followup',id=40,datumfollowup='2026-06-01',linktherapieempfehlung='21',empfehlungsumsetzung='RAW')
        self.proc(50)
        self.add('dk_dnpm_consentmv',id=50,date='2026-01-01',sequencing='J',sequencing_propcat_version='consent',caseidentification='',e_broadconsent_present=0)
        self.add('property_catalogue_version_entry',code='J',property_version_id='consent',shortdesc='zugestimmt')
        for id,date in [(51,'2025-12-01'),(52,'2026-01-01')]:
            self.proc(id,50)
            self.add('dk_dnpm_uf_consentmvverlauf',id=id,date=date,version='v1',sequencing='J',sequencing_propcat_version='consent')

    def test_dnpm_studies_substances_and_coverage_come_from_their_source_forms(self):
        self.db.execute("UPDATE dk_dnpm_uf_einzelempfehlung SET studien_alle=?, studien_alle_json=?, studie_ort=?, studie_internextern=?, studie_internextern_propcat_version=?, wirkstoffe=?, wirkstoffe_json=? WHERE id=21",
                        ('Trial A; NCT001\nTrial B; NCT002', '[{"source":"dnpm"}]', 'Demo-Ort', 'E', 'site-v2', 'Recommended A / B', '["A","B"]'))
        self.add('property_catalogue_version_entry',code='E',property_version_id='site-v2',shortdesc='extern')
        self.db.execute("UPDATE dk_dnpm_followup SET antragkostenuebernahme='J', antragkostenuebernahme_propcat_version='app-v2', statuskostenuebernahme='R', statuskostenuebernahme_propcat_version='cost-v2', ablehnungkosten='UNKNOWN', ausstellungsdatumantrag='2026-05-10', datum_antwortkueantrag='2026-05-20' WHERE id=40")
        self.add('property_catalogue_version_entry',code='J',property_version_id='app-v2',shortdesc='Ja')
        self.add('property_catalogue_version_entry',code='R',property_version_id='cost-v1',shortdesc='Wrong version')
        self.add('property_catalogue_version_entry',code='R',property_version_id='cost-v2',shortdesc='abgelehnt')
        self.db.execute("UPDATE dk_dnpm_therapielinie SET wirkstoffe='Actual therapy only' WHERE id=30")
        rows={r['sourceID']:r for r in self.rows()}
        self.assertEqual(rows['21']['studiesAll'], 'Trial A; NCT001\nTrial B; NCT002')
        self.assertEqual(rows['21']['studySetting'], 'extern')
        self.assertEqual(rows['21']['studyLocation'], 'Demo-Ort')
        self.assertEqual(rows['21']['substances'], 'Recommended A / B')
        self.assertEqual(rows['21']['substancesJson'], '["A","B"]')
        self.assertEqual(rows['30']['substances'], 'Actual therapy only')
        self.assertIsNone(rows['21']['costCoverageStatus'])
        self.assertEqual(rows['40']['recommendationID'], '21')
        self.assertEqual(rows['40']['costCoverageApplication'], 'Ja')
        self.assertEqual(rows['40']['costCoverageStatus'], 'abgelehnt')
        self.assertEqual(rows['40']['costCoverageReason'], 'UNKNOWN')
        self.assertEqual(rows['40']['costCoverageRequestDate'], '2026-05-10')
        self.assertEqual(rows['40']['costCoverageDecisionDate'], '2026-05-20')
        self.assertIsNone(rows['40']['substances'])

    def tearDown(self):
        self.db.close()

    def add(self,table,**row):
        self.db.execute('INSERT INTO '+table+' ('+','.join(row)+') VALUES ('+','.join('?' for _ in row)+')',list(row.values()))

    def proc(self,id,parent=None,mpi=1,deleted=0):
        self.add('prozedur',id=id,mpi_id=mpi,hauptprozedur_id=parent,geloescht=deleted)

    def rows(self):
        return [dict(r) for r in self.db.execute(SQL)]

    def test_preserves_repeated_events_and_deduplicates_multiple_link_paths(self):
        rows=self.rows()
        self.assertEqual(len(rows),8)
        self.assertEqual(len({(r['sourceID'],r['tumorID']) for r in rows}),8)
        self.assertTrue(all(str(r['tumorID'])=='100' for r in rows))
        self.assertEqual(sum(r['eventType']=='recommendation' for r in rows),2)
        self.assertEqual(sum(r['eventType']=='consentHistory' for r in rows),2)

    def test_dates_codes_and_missing_values_keep_their_meaning(self):
        rows={r['sourceID']:r for r in self.rows()}
        self.assertEqual(rows['20']['target'],'Target gefunden')
        self.assertIsNone(rows['20']['humanGeneticRecommendation'])
        self.assertEqual(rows['20']['recommendationText'],'Synthetic <b>literal</b> recommendation')
        self.assertEqual(rows['21']['evidenceLevel'],'UNKNOWN-CODE')
        self.assertEqual(rows['30']['dnpmOccurrenceDate'],'2026-05-03')
        self.assertEqual(rows['30']['startDate'],'2026-04-01')
        self.assertIsNone(rows['30']['endDate'])
        self.assertEqual(rows['50']['sequencingConsent'],'zugestimmt')
        self.assertIsNone(rows['50']['caseIdentificationConsent'])
        self.assertEqual(rows['50']['broadConsentPresent'],'Nein')

    def test_scope_deleted_records_and_cross_patient_references(self):
        self.proc(60,mpi=2)
        self.add('dk_dnpm_consentmv',id=60,date='2026-01-01')
        self.proc(61,deleted=1)
        self.add('dk_dnpm_therapieplan',id=61)
        self.proc(62,mpi=3)
        self.add('dk_dnpm_followup',id=62,linktherapieempfehlung='21')
        rows={r['sourceID']:r for r in self.rows()}
        self.assertNotIn('60',rows)
        self.assertNotIn('61',rows)
        self.assertEqual(rows['62']['patID'],'SYN-P3')
        self.assertIsNone(rows['62']['tumorID'])

    def test_patient_consent_without_tumour_is_retained_without_inventing_links(self):
        self.proc(60,mpi=3)
        self.add('dk_dnpm_consentmv',id=60,date='2026-01-01')
        row=next(r for r in self.rows() if r['sourceID']=='60')
        self.assertIsNone(row['tumorID'])
        self.assertEqual(row['patID'],'SYN-P3')

    def test_cycles_terminate_and_patient_master_duplicates_do_not_duplicate_events(self):
        self.db.execute('UPDATE prozedur SET hauptprozedur_id=21 WHERE id=20')
        self.add('patient',id=4,mpi_id=1,personenstamm=4,patienten_id='SYN-P1-new')
        rows=self.rows()
        self.assertEqual(len(rows),8)
        self.assertTrue(all(r['patID']=='SYN-P1-new' for r in rows))

if __name__ == '__main__':
    unittest.main()
