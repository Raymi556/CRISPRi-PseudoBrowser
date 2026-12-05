import json

from django.test import TestCase

from downloads.lookups import clear_caches, pack_rows
from downloads.models import Comparison, Gene, Guide, GuideObservation, RepressionProfile
from .analysis import prepare_mismatch_data


class MismatchAnalysisTests(TestCase):
    def setUp(self):
        clear_caches()
        self.addCleanup(clear_caches)
        self.gene = Gene.objects.create(pao1_id='PA2019', gene_name='mexX')
        self.comparison = Comparison.objects.create(
            batch='B1', comparison_id='B1_test', raw_condition='test', display_label='Test condition',
            comparison_class='treatment', comparison_order=1)
        perfect = Guide.objects.create(identity_key='PA2019|PERFECT|perfect|', gene=self.gene, spacer='PERFECT',
                                       guide_type='perfect', y_pred=1)
        mismatch = Guide.objects.create(identity_key='PA2019|MISMATCH|mismatch|PERFECT', gene=self.gene,
                                        spacer='MISMATCH', original='PERFECT', guide_type='mismatch', y_pred=0.5)
        GuideObservation.objects.create(guide=perfect, comparison=self.comparison, lfc_adj=-2)
        GuideObservation.objects.create(guide=mismatch, comparison=self.comparison, lfc_adj=-1)
        # The API shows supplied R results; it never refits them.
        RepressionProfile.objects.create(
            comparison=self.comparison, pao1_id='PA2019', severity=-2, sensitivity_y_pred=0.5, ek50=0.6, emax=-2.5,
            n_points=2, n_perfect_guides=1, n_mismatch_guides=1, bins=pack_rows([[0.5, -1, 3]]),
            curve=pack_rows([[1, -2.5, -3, -2]]))

    def post(self, payload):
        return self.client.post('/mismatch/api/data/', data=json.dumps(payload), content_type='application/json')

    def test_mismatch_data_returns_records_and_saved_profile(self):
        result = prepare_mismatch_data('PA2019', self.comparison)
        self.assertEqual(result['summary']['emax'], -2.5)
        self.assertEqual(result['predicted'][0], {'dose': 1, 'p': -2.5, 'pmin': -3, 'pmax': -2})
        self.assertEqual(result['bins'][0]['med_LFC'], -1)
        self.assertTrue(all(0.05 <= record['y_pred'] <= 1.0 for record in result['records']))

    def test_coverage_mismatch_is_reported(self):
        RepressionProfile.objects.update(n_perfect_guides=2, n_mismatch_guides=0)
        with self.assertRaisesMessage(ValueError, 'cover different guides'):
            prepare_mismatch_data('PA2019', self.comparison)

    def test_data_endpoint_validates_requests(self):
        self.assertEqual(self.post({'gene': '', 'condition': ''}).status_code, 400)
        self.assertEqual(self.post([]).status_code, 400)

    def test_invalid_gene_and_missing_profile_only_fail_their_panels(self):
        other = Gene.objects.create(pao1_id='PA0001', gene_name='dnaA')
        guide = Guide.objects.create(identity_key='PA0001|P|perfect|', gene=other, spacer='P', guide_type='perfect')
        GuideObservation.objects.create(guide=guide, comparison=self.comparison, lfc_adj=1)
        response = self.post({'genes': ['__missing_gene__', 'dnaA', 'mexX'], 'conditions': ['B1_test']})
        self.assertEqual(response.status_code, 200)
        panels = response.json()['panels']
        self.assertIn('No gene found', panels[0]['error'])
        self.assertIn('No saved R profile', panels[1]['error'])
        self.assertTrue(any(row['type'] == 'perfect' and row['y_pred'] == 1 for row in panels[2]['data']['records']))

    def test_ambiguous_symbol_is_not_pooled(self):
        Gene.objects.create(pao1_id='PA1234', gene_name='mexX')
        with self.assertRaisesMessage(ValueError, 'matches multiple loci'):
            prepare_mismatch_data('mexX', self.comparison)
