from django.test import TestCase

from downloads.models import Comparison, Gene, Guide, GuideObservation


class GuidesViewTests(TestCase):
    def setUp(self):
        gene = Gene.objects.create(pao1_id="PA2019", gene_name="mexX")
        comparison = Comparison.objects.create(
            batch="B1",
            comparison_id="B1_test",
            raw_condition="test",
            display_label="Test",
            comparison_class="treatment",
            comparison_order=1,
        )
        guide = Guide.objects.create(
            identity_key="PA2019|ACGT|perfect|",
            gene=gene,
            spacer="ACGT",
            guide_type="perfect",
            predicted_efficacy_score=0.9,
            off_target_n=1,
            mean_abund_50m=100,
        )
        GuideObservation.objects.create(
            guide=guide,
            comparison=comparison,
            lfc_adj=-2,
        )

    def test_guides_page_and_ranked_data_endpoint(self):
        page = self.client.get("/guides/")
        self.assertEqual(page.status_code, 200)

        response = self.client.get("/guides/api/data/?gene=mexX")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertGreater(len(payload["records"]), 0)
        self.assertEqual(set(payload["records"][0]), {
            "PAO1_ID", "gene_name", "spacer", "comparison", "off_target_n", "lfc_adj", "mean_abund_50m",
            "study_score", "pasteur_score", "ciao_score"})

    def test_guides_endpoint_requires_gene(self):
        response = self.client.get("/guides/api/data/")
        self.assertEqual(response.status_code, 400)

    def test_guides_endpoint_reports_unknown_gene(self):
        response = self.client.get("/guides/api/data/?gene=__missing_gene__")
        self.assertEqual(response.status_code, 400)

    def test_unfiltered_rows_keep_each_comparison_separate(self):
        comparison = Comparison.objects.create(
            batch='B1', comparison_id='B1_second', raw_condition='second',
            display_label='B1: TOB_0.4_T1 vs MH_control_T1',
            comparison_class='treatment', comparison_order=2)
        GuideObservation.objects.create(guide=Guide.objects.get(spacer='ACGT'),
                                        comparison=comparison, lfc_adj=4)
        rows = self.client.get('/guides/api/data/?gene=PA2019').json()['records']
        self.assertEqual(len(rows), 2)
        self.assertEqual({row['comparison']: row['lfc_adj'] for row in rows},
                         {'Test': -2, comparison.display_label: 4})

    def test_comparison_filter_returns_its_exact_label(self):
        rows = self.client.get('/guides/api/data/?gene=PA2019&condition=B1_test').json()['records']
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['comparison'], 'Test')

    def test_several_comparisons_are_combined(self):
        comparison = Comparison.objects.create(
            batch='B1', comparison_id='B1_second', raw_condition='second', display_label='Second',
            comparison_class='treatment', comparison_order=2)
        GuideObservation.objects.create(guide=Guide.objects.get(spacer='ACGT'), comparison=comparison, lfc_adj=4)
        payload = self.client.get('/guides/api/data/?gene=PA2019&condition=B1_test&condition=B1_second').json()
        self.assertEqual({row['comparison'] for row in payload['records']}, {'Test', 'Second'})
        self.assertEqual(payload['scope'], 'Test; Second')
