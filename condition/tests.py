import json

from django.test import TestCase

from downloads.lookups import clear_caches
from downloads.models import CallRule, Comparison, Gene, GeneCall, GeneConditionSummary
from .condition_analysis import prepare_volcano_data


class ConditionAnalysisTests(TestCase):
    def setUp(self):
        clear_caches()
        self.addCleanup(clear_caches)
        self.gene = Gene.objects.create(pao1_id='PA3574', gene_name='example')
        self.comparison = Comparison.objects.create(
            batch='b4', comparison_id='b4_TOB_0_025_T1_None_0_T1', raw_condition='TOB_0.025_T1 - None_0_T1',
            display_label='Test antibiotic', comparison_class='treatment', comparison_order=1)
        CallRule.objects.create(comparison=self.comparison, source='Stouffer', p_cutoff=0.01, lower_lfc=-1, upper_lfc=1)
        GeneCall.objects.create(comparison=self.comparison, pao1_id='PA3574', call='sensitizing')
        GeneConditionSummary.objects.create(gene=self.gene, comparison=self.comparison, guide_type='perfect',
                                            med_lfc=-2, p_stouffer=0.001, log10_p_stouffer=3)

    def test_frozen_call_and_comparison_specific_threshold(self):
        result = prepare_volcano_data(self.comparison.comparison_id)
        self.assertEqual(result['records'][0]['call'], 'sensitizing')
        self.assertEqual(result['rule']['p_cutoff'], 0.01)
        self.assertEqual(result['counts'], {'sensitizing': 1})

    def test_no_published_rule_and_unknown_highlight(self):
        CallRule.objects.all().delete()
        clear_caches()
        result = prepare_volcano_data(self.comparison.comparison_id, ['not_a_gene'])
        self.assertIsNone(result['rule'])
        self.assertIsNone(result['records'][0]['call'])
        self.assertFalse(result['records'][0]['is_significant'])
        self.assertIn('not_a_gene', result['warnings'][0])

    def test_unknown_condition_is_a_400(self):
        response = self.client.post('/condition/api/get-volcano-data/', data=json.dumps({'condition': 'missing'}),
                                    content_type='application/json')
        self.assertEqual(response.status_code, 400)
        self.assertIn('Unknown comparison', response.json()['error'])
