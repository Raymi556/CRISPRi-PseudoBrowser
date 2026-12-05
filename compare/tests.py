import json
from django.test import Client, TestCase

from downloads.models import Comparison, Gene, GeneConditionSummary, PathwayRecord

from .heatmap_analysis import prepare_compare_heatmap_data


class CompareHeatmapTests(TestCase):
    def setUp(self):
        self.gene = Gene.objects.create(
            pao1_id="PA2019",
            gene_name="mexX",
        )
        comparison = Comparison.objects.create(
            batch="B1",
            comparison_id="B1_test",
            raw_condition="test",
            display_label="Test condition",
            comparison_class="treatment",
            comparison_order=1,
        )
        GeneConditionSummary.objects.create(
            gene=self.gene,
            comparison=comparison,
            guide_type="perfect",
            med_lfc=1.5,
        )

    def test_heatmap_uses_database_gene_summaries(self):
        result = prepare_compare_heatmap_data(
            [{"PAO1_ID": "PA2019", "gene_name": "mexX"}]
        )

        self.assertEqual(result["conditions"], ["Test condition"])
        self.assertEqual(result["pao1_ids"], ["PA2019"])
        self.assertEqual(result["median_lfc"], [[1.5]])

    def test_heatmap_requires_starred_genes(self):
        with self.assertRaisesMessage(ValueError, "The gene list is empty."):
            prepare_compare_heatmap_data([])

    def test_missing_cell_is_not_a_measured_zero(self):
        comparison = Comparison.objects.create(
            batch='B1', comparison_id='other', display_label='Other',
            comparison_class='control', comparison_order=2,
        )
        result = prepare_compare_heatmap_data([{'PAO1_ID': 'PA2019'}])
        self.assertIn(None, result['median_lfc'][0])
        self.assertEqual(result['n_missing'], 1)
        self.assertEqual(result['n_complete'], 0)
        GeneConditionSummary.objects.create(
            gene=self.gene, comparison=comparison, guide_type='perfect', med_lfc=0,
        )
        result = prepare_compare_heatmap_data([{'PAO1_ID': 'PA2019'}])
        self.assertIn(0.0, result['median_lfc'][0])
        self.assertEqual(result['n_missing'], 0)

    def test_compare_lists_are_private_to_each_session(self):
        other_client = Client()
        response = self.client.post('/compare/api/add-starred-genes/',
                                    data=json.dumps({'genes': ['PA2019']}),
                                    content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get('/compare/api/starred-genes/').json()['genes'][0]['PAO1_ID'], 'PA2019')
        self.assertEqual(other_client.get('/compare/api/starred-genes/').json()['genes'], [])

    def test_editable_list_rejects_unknown_gene_without_erasing_selection(self):
        for genes in (['PA2019'], ['invalid_gene']):
            response = self.client.post('/compare/api/update-genes/', data=json.dumps({'genes': genes}),
                                        content_type='application/json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get('/compare/api/starred-genes/').json()['genes'][0]['PAO1_ID'], 'PA2019')

    def test_heatmap_includes_pvalues_and_study_calls(self):
        result = prepare_compare_heatmap_data([{'PAO1_ID': 'PA2019', 'gene_name': 'mexX'}])
        self.assertEqual(result['p_stouffer'], [[None]])
        self.assertEqual(result['significant'], [[False]])

    def test_selection_accepts_750_genes_and_rejects_751_without_changes(self):
        extra = [Gene(pao1_id=f'TEST{i:04}') for i in range(750)]
        Gene.objects.bulk_create(extra)
        genes = ['PA2019'] + [gene.pao1_id for gene in extra[:749]]
        for endpoint in ['update-genes', 'add-starred-genes']:
            response = self.client.post(f'/compare/api/{endpoint}/',
                data=json.dumps({'genes': genes}), content_type='application/json')
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()['total_starred'], 750)
            response = self.client.post(f'/compare/api/{endpoint}/',
                data=json.dumps({'genes': genes + [extra[-1].pao1_id]}),
                content_type='application/json')
            self.assertEqual(response.status_code, 400)
            self.assertIn('750', response.json()['error'])
        self.assertEqual(len(self.client.get('/compare/api/starred-genes/').json()['genes']), 750)


class PathwayApiTests(TestCase):
    def setUp(self):
        Gene.objects.create(pao1_id='PA0001', gene_name='dnaA', product_name='DnaA')
        PathwayRecord.objects.create(dataset='kegg', pao1_id='PA0001', accession='pae03030',
                                     term_name='DNA replication', category='')

    def post(self, url, payload):
        return self.client.post(url, data=json.dumps(payload), content_type='application/json')

    def test_term_search_and_members(self):
        terms = self.client.get('/compare/api/terms/?dataset=kegg&q=replication').json()['terms']
        self.assertEqual(terms[0]['accession'], 'pae03030')
        genes = self.post('/compare/api/term-genes/', {'dataset': 'kegg', 'accession': 'pae03030',
                                                       'name': 'DNA replication'}).json()['genes']
        self.assertEqual((genes[0]['PAO1_ID'], genes[0]['gene_name']), ('PA0001', 'dnaA'))
        records = self.client.get('/compare/api/dataset-records/?dataset=kegg').json()['records']
        self.assertEqual(records[0]['PAO1 ID'], 'PA0001')

    def test_malformed_or_unknown_input_is_a_400(self):
        for response in (
            self.post('/compare/api/term-genes/', []),
            self.post('/compare/api/term-genes/', {'dataset': 5, 'accession': 'x', 'name': 'y'}),
            self.client.get('/compare/api/terms/?dataset=unknown'),
            self.client.get('/compare/api/dataset-records/'),
        ):
            self.assertEqual(response.status_code, 400)
            self.assertIn('error', response.json())

    def test_old_pathway_page_redirects(self):
        self.assertRedirects(self.client.get('/pathway/'), '/compare/')
