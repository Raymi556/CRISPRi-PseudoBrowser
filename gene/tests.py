import json

from django.test import TestCase

from downloads.models import Comparison, Gene
from .data_loader import clear_caches, resolve_gene


class GeneViewTests(TestCase):
    def setUp(self):
        clear_caches()
        self.addCleanup(clear_caches)
        Gene.objects.create(pao1_id='PA1552.1', gene_name='ccoQ1', start=1000, end=1300, strand='+')
        Comparison.objects.create(
            batch='b1', comparison_id='test', raw_condition='None_0_T1 - None_0_T0',
            display_label='Test', comparison_class='control', comparison_order=1,
        )

    def test_exact_locus_and_empty_region(self):
        self.assertEqual(resolve_gene('pa1552.1').gene_name, 'ccoQ1')
        response = self.client.post('/gene/api/get-gene-data/', data=json.dumps({
            'gene': 'PA1552.1', 'window': 100, 'conditions': ['test'],
        }), content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['guides'], [])
        self.assertEqual(response.json()['target_gene']['PAO1_ID'], 'PA1552.1')

    def test_unknown_link_keeps_warning_instead_of_substitution(self):
        response = self.client.get('/gene/?gene=PA1552.1&condition=retired&window=oops')
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Unknown comparison')
        self.assertContains(response, 'window.GENE_AUTO_SUBMIT = false')

    def test_invalid_window_is_actionable(self):
        response = self.client.post('/gene/api/get-gene-data/', data=json.dumps({
            'gene': 'PA1552.1', 'window': None, 'conditions': ['test'],
        }), content_type='application/json')
        self.assertEqual(response.status_code, 400)
        self.assertIn('whole number', response.json()['error'])

    def test_link_region_is_passed_to_the_page(self):
        response = self.client.get('/gene/?gene=PA1552.1&condition=test&start=900&end=1400')
        self.assertEqual((response.context['region_start'], response.context['region_end']), (900, 1400))
        self.assertTrue(response.context['auto_submit'])
