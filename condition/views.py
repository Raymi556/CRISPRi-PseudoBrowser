from django.shortcuts import render
from django.views.decorators.http import require_http_methods

from crispriseq_browser.api import json_api, read_json, string_list
from gene.data_loader import comparison_groups, default_comparison, resolve_comparison
from .condition_analysis import prepare_volcano_data


def index(request):
    condition = request.GET.get('condition', default_comparison('b1_TOB_0_4_T1_None_0_T1'))
    warning = ''
    try:
        condition = resolve_comparison(condition).comparison_id
    except ValueError as exc:
        warning, condition = str(exc), ''
    return render(request, 'condition/index.html', {
        'comparison_groups': comparison_groups(),
        'selected_comparisons': [condition],
        'default_highlight': request.GET.get('highlight', ''),
        'link_error': warning,
    })


@require_http_methods(['POST'])
@json_api
def get_volcano_data(request):
    data = read_json(request, 'Select a comparison.')
    highlights = string_list(data.get('highlight_genes', []), 'Enter gene symbols or locus IDs separated by commas.',
                             limit=100)
    return prepare_volcano_data(data.get('condition'), highlights)
