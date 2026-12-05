from django.db.models import F
from django.shortcuts import render
from django.views.decorators.http import require_http_methods

from crispriseq_browser.api import json_api
from downloads.lookups import get_guide_scores
from downloads.models import GuideObservation
from gene.data_loader import comparison_groups, get_comparison_rows, resolve_comparison, resolve_gene


def index(request):
    return render(request, 'guides/index.html', {
        'comparison_groups': comparison_groups(),
        'batches': sorted({row.batch for row in get_comparison_rows()}),
    })


@require_http_methods(['GET'])
@json_api
def get_data(request):
    """One row per full-match guide and comparison, so every exported value has an exact reference."""
    gene = resolve_gene(request.GET.get('gene'))
    comparison, batch = request.GET.get('condition', ''), request.GET.get('batch', '')
    rows = GuideObservation.objects.filter(guide__gene=gene, guide__guide_type='perfect')
    if comparison:
        comparison = resolve_comparison(comparison)
        rows = rows.filter(comparison=comparison)
    if batch:
        if batch not in {row.batch for row in get_comparison_rows()}:
            raise ValueError('Choose a batch from the list.')
        if comparison and comparison.batch != batch:
            raise ValueError('The selected comparison does not belong to this batch.')
        rows = rows.filter(comparison__batch=batch)
    records = list(rows.order_by('guide__spacer', 'comparison').values(
        'lfc_adj', PAO1_ID=F('guide__gene__pao1_id'), gene_name=F('guide__gene__gene_name'),
        spacer=F('guide__spacer'), comparison_label=F('comparison__display_label'),
        off_target_n=F('guide__off_target_n'), mean_abund_50m=F('guide__mean_abund_50m'),
    ))
    for record in records:
        record['comparison'] = record.pop('comparison_label')
        record.update(get_guide_scores(gene.pao1_id, record['spacer']))
    if comparison:
        scope = comparison.display_label
    else:
        scope = f'Individual comparisons in {batch.upper()}' if batch else 'Individual comparisons across all batches'
    return {'gene': gene.gene_name, 'PAO1_ID': gene.pao1_id, 'records': records,
            'scope': scope if records else 'No full-match guides measured in this selection.'}
