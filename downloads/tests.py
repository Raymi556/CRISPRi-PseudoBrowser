import gzip
import io
import json
from pathlib import Path
import tempfile
from zipfile import ZipFile

from django.core.management import call_command
from django.test import TestCase

from .backup import TABLES, export_directory, import_bundle
from .lookups import get_profile, pack_rows
from .models import (
    Comparison, DatasetMetadata, Gene, Guide, GuideObservation, MHConsensus, PathwayRecord, RepressionProfile,
)


class BackupTests(TestCase):
    def setUp(self):
        self.gene = Gene.objects.create(pao1_id='PA0001', gene_name='dnaA', product_name='quote "and"\ttab', start=1)
        self.comparison = Comparison.objects.create(batch='b1', comparison_id='b1_test', raw_condition='test',
                                                    display_label='B1: test', comparison_class='control',
                                                    comparison_order=1)
        guide = Guide.objects.create(identity_key='PA0001|AAA|perfect|AAA', gene=self.gene, spacer='AAA',
                                     guide_type='perfect', y_pred=0.1 + 0.2)
        GuideObservation.objects.create(guide=guide, comparison=self.comparison, lfc_adj=-1.25, pvalue=None)
        RepressionProfile.objects.create(comparison=self.comparison, pao1_id='PA9999', ek50=float('inf'),
                                         bins=pack_rows([[0.5, -1.0, 3.0], [1.0, None, 8.0]]),
                                         curve=pack_rows([[0.1, -0.2, -0.3, -0.1]]))
        PathwayRecord.objects.create(dataset='kegg', pao1_id='PA0001', accession='pae03030', term_name='DNA')

    def snapshot(self):
        return {table.name: [list(row) for row in table.rows()] for table in TABLES}

    def test_export_import_round_trip_is_lossless(self):
        before = self.snapshot()
        with tempfile.TemporaryDirectory() as directory:
            export_directory(directory)
            import_bundle(directory, replace=True, log=lambda message: None)
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(Guide.objects.get().y_pred, 0.1 + 0.2)

    def test_import_rejects_a_changed_file(self):
        with tempfile.TemporaryDirectory() as directory:
            export_directory(directory)
            path = Path(directory) / 'genes.tsv.gz'
            path.write_bytes(gzip.compress(gzip.decompress(path.read_bytes()).replace(b'dnaA', b'dnaB')))
            with self.assertRaisesMessage(ValueError, 'does not match manifest.json'):
                import_bundle(directory, replace=True, log=lambda message: None)
        self.assertEqual(Gene.objects.get().gene_name, 'dnaA')

    def test_import_refuses_to_mix_with_existing_data(self):
        with tempfile.TemporaryDirectory() as directory:
            export_directory(directory)
            with self.assertRaisesMessage(ValueError, '--replace'):
                import_bundle(directory, log=lambda message: None)

    def test_downloads_page_and_table_files(self):
        page = self.client.get('/downloads/')
        self.assertContains(page, 'Repression-profile curves')
        self.assertContains(page, '/downloads/guide_observations.tsv.gz')
        response = self.client.get('/downloads/profile_bins.tsv')
        lines = b''.join(response.streaming_content).decode().splitlines()
        self.assertEqual(lines, ['comparison_id\tpao1_id\ty_pred\tmed_lfc\tn',
                                 'b1_test\tPA9999\t0.5\t-1.0\t3.0', 'b1_test\tPA9999\t1.0\t\t8.0'])
        response = self.client.get('/downloads/genes.tsv.gz')
        self.assertEqual(response['Content-Disposition'], 'attachment; filename="genes.tsv.gz"')
        self.assertIn(b'dnaA', gzip.decompress(b''.join(response.streaming_content)))
        self.assertEqual(self.client.get('/downloads/unknown.tsv').status_code, 404)

    def test_backup_zip_matches_export_directory_and_restores(self):
        content = b''.join(self.client.get('/downloads/backup.zip').streaming_content)
        with tempfile.TemporaryDirectory() as directory:
            export_directory(directory)
            self.assertEqual(json.loads(ZipFile(io.BytesIO(content)).read('manifest.json')),
                             json.loads((Path(directory) / 'manifest.json').read_text()))
            path = Path(directory) / 'backup.zip'
            path.write_bytes(content)
            before = self.snapshot()
            import_bundle(path, replace=True, log=lambda message: None)
        self.assertEqual(self.snapshot(), before)


class ImportProfilesTests(TestCase):
    def tsv(self, rows):
        return '\n'.join('\t'.join(map(str, row)) for row in rows) + '\n'

    def test_r_export_zip_replaces_profiles(self):
        Comparison.objects.create(batch='b1', comparison_id='b1_None_0_T1_None_0_T0', raw_condition='x',
                                  display_label='x', comparison_class='x', comparison_order=1)
        key = ['B1_None_T1_vs_T0', 'PA0001']
        files = {
            'agreement_summary.tsv': [['metric', 'status'], ['EK50', 'PASS']],
            'browser_comparisons.tsv': [['comparison_id', 'browser_comparison_id'],
                                        ['B1_None_T1_vs_T0', 'b1_None_0_T1_None_0_T0']],
            'profiles/gene_vulnerability_long.tsv.gz': [
                ['comparison_id', 'PAO1_ID', 'severity', 'sensitivity_y_pred', 'protection_y_pred', 'EK50', 'Emax',
                 'n_points', 'n_perfect_guides', 'n_mismatch_guides', 'n_bins', 'sensitivity_status', 'EK50_status',
                 'fit_message'],
                key + ['-2.5', '0.5', 'NA', '0.6', '-3', '10', '2', '8', '4', 'estimated', 'estimated', '']],
            'profiles/vulnerability_bins.tsv.gz': [['comparison_id', 'PAO1_ID', 'y_bin_mid', 'med_LFC_bin', 'n_bin'],
                                                   key + ['0.5', '-1', '3']],
            'profiles/vulnerability_curves.tsv.gz': [['comparison_id', 'PAO1_ID', 'dose', 'p', 'pmin', 'pmax'],
                                                     key + ['0.1', '0', 'NA', '0.1'], key + ['1', '-3', '-3.5', '-2.5']],
            'profiles/MH_vulnerability.tsv': [
                ['PAO1_ID', 'control_median_severity', 'control_median_sensitivity', 'control_median_EK50',
                 'n_control_severity_estimates', 'n_control_sensitivity_estimates', 'n_control_EK50_estimates'],
                ['PA0001', '-2', '', '0.6', '4', '0', '2']],
            'profiles/Analysis_settings.tsv': [['section', 'item', 'value'], ['setting', 'Y_FLOOR', '0.05']],
            'export_settings.tsv': [['section', 'item', 'value'], ['export', 'R', '4.5.2']],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'export.zip'
            with ZipFile(path, 'w') as archive:
                for name, rows in files.items():
                    data = self.tsv(rows).encode()
                    archive.writestr(name, gzip.compress(data) if name.endswith('.gz') else data)
            call_command('import_profiles', str(path), stdout=io.StringIO())
        profile = get_profile('PA0001', 'b1_None_0_T1_None_0_T0')
        self.assertEqual((profile['metrics'].ek50, profile['metrics'].n_points), (0.6, 10))
        self.assertIsNone(profile['metrics'].protection_y_pred)
        self.assertEqual(profile['curve'][0], {'dose': 0.1, 'p': 0.0, 'pmin': None, 'pmax': 0.1})
        self.assertEqual(profile['bins'], [{'y_pred': 0.5, 'med_LFC': -1.0, 'n': 3.0}])
        self.assertEqual(MHConsensus.objects.get().n_ek50, 2)
        self.assertTrue(DatasetMetadata.objects.filter(name='source_zip_sha256').exists())
