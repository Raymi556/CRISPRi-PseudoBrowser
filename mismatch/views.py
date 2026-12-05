from django.shortcuts import render
from django.views.decorators.http import require_http_methods

from crispriseq_browser.api import json_api, read_json, string_list
from gene.data_loader import comparison_groups, default_comparison, resolve_comparisons, resolve_gene
from .analysis import prepare_mismatch_panels

COLUMN_CHOICES = ('auto', '1', '2', '3', '4')


def index(request):
    requested = request.GET.getlist('condition') or [default_comparison()]
    columns = request.GET.get('columns', 'auto')
    try:
        selected = [row.comparison_id for row in resolve_comparisons(requested)]
        warning = '' if columns in COLUMN_CHOICES else 'Plots per row must be Auto or 1–4.'
    except ValueError as exc:
        selected, warning = [], str(exc)
    return render(request, 'mismatch/index.html', {
        'comparison_groups': comparison_groups(),
        'selected_comparisons': selected,
        'default_gene': request.GET.get('gene', 'dnaN'),
        'default_columns': columns if columns in COLUMN_CHOICES else 'auto',
        'auto_submit': 'gene' in request.GET and not warning,
        'link_error': warning,
    })


@require_http_methods(['POST'])
@json_api
def get_data(request):
    payload = read_json(request, 'Enter a gene and select a comparison.')
    values = string_list(payload.get('genes', [payload.get('gene', '')]),
                         'Enter gene symbols or locus IDs separated by commas.')
    genes = {}
    for value in filter(None, (value.strip() for value in values)):
        try:
            gene = resolve_gene(value)
            genes.setdefault(gene.pao1_id, gene)
        except (ValueError, LookupError):
            genes.setdefault(value.lower(), value)  # Its panel explains the error.
    if not genes:
        raise ValueError('Enter at least one gene symbol or PAO1 locus ID.')
    comparisons = resolve_comparisons(payload.get('conditions', [payload.get('condition', '')]))
    return prepare_mismatch_panels(list(genes.values()), comparisons)
