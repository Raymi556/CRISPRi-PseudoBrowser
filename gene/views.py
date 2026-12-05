from django.shortcuts import render
from django.views.decorators.http import require_http_methods

from crispriseq_browser.api import json_api, read_json
from .data_loader import (
    DEFAULT_WINDOW, MIN_WINDOW, comparison_groups, default_comparison, get_gene_list, get_max_window,
    resolve_comparisons,
)
from .gene_analysis import prepare_gene_plot_data


def whole_number(value, message):
    if isinstance(value, bool) or not isinstance(value, (str, int)) or not str(value).isdigit():
        raise ValueError(message)
    return int(value)


def parse_window(value):
    value = whole_number(value, 'Window size must be a whole number of base pairs.')
    if not MIN_WINDOW <= value <= get_max_window():
        raise ValueError(f'Window size must be {MIN_WINDOW}–{get_max_window()} bp.')
    return value


def index(request):
    """Links may carry gene, condition (repeatable), window and a panned start/end region."""
    warnings = []
    try:
        window = parse_window(request.GET.get('window', DEFAULT_WINDOW))
    except ValueError as exc:
        window = DEFAULT_WINDOW
        warnings.append(str(exc))
    region_start = region_end = None
    if 'start' in request.GET or 'end' in request.GET:
        try:
            region_start = whole_number(request.GET.get('start'), 'Region start and end must be whole numbers.')
            region_end = whole_number(request.GET.get('end'), 'Region start and end must be whole numbers.')
        except ValueError as exc:
            warnings.append(str(exc))
    requested = request.GET.getlist('condition')
    try:
        comparisons = resolve_comparisons(requested) if requested else []
        selected = [row.comparison_id for row in comparisons] or [default_comparison()]
    except ValueError as exc:
        selected = []
        warnings.append(str(exc))
    return render(request, 'gene/index.html', {
        'comparison_groups': comparison_groups(),
        'default_gene': request.GET.get('gene', 'dnaN'),
        'default_window': window,
        'region_start': region_start,
        'region_end': region_end,
        'selected_comparisons': selected,
        'link_error': ' '.join(warnings),
        'auto_submit': bool(requested) and not warnings,
        'min_gene_length': MIN_WINDOW,
        'max_gene_length': get_max_window(),
    })


@require_http_methods(['GET'])
@json_api
def get_gene_list_api(request):
    return {'genes': get_gene_list()}


@require_http_methods(['POST'])
@json_api
def get_gene_data(request):
    data = read_json(request, 'Send a gene and at least one comparison.')
    window = parse_window(data.get('window', DEFAULT_WINDOW))
    comparisons = resolve_comparisons(data.get('conditions'))
    region = [data.get('region_start'), data.get('region_end')]
    if any(value is not None and type(value) is not int for value in region):
        raise ValueError('Region coordinates must be whole numbers.')
    result = prepare_gene_plot_data(data.get('gene'), window, comparisons, *region)
    result['comparisons'] = [{'id': row.comparison_id, 'label': row.display_label} for row in comparisons]
    return result
