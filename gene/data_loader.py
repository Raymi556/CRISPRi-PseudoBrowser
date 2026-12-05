"""Gene annotation, gene lookup and comparison helpers shared by the browser tabs."""
from functools import lru_cache

import pandas as pd

from downloads import lookups
from downloads.models import Comparison, Gene

MIN_WINDOW = 100
DEFAULT_WINDOW = 5000
ANNOTATION_FIELDS = ['pao1_id', 'pa14_id', 'gene_name', 'product_name', 'category', 'feature_type',
                     'start', 'end', 'strand', 'operon', 'tu']


@lru_cache(maxsize=None)
def load_pao1_annotation():
    """Cached annotation frame; callers must copy before modifying it."""
    frame = pd.DataFrame.from_records(Gene.objects.values(*ANNOTATION_FIELDS), columns=ANNOTATION_FIELDS)
    return frame.rename(columns={'pao1_id': 'PAO1_ID', 'pa14_id': 'PA14_ID', 'tu': 'TU'})


def clear_caches():
    load_pao1_annotation.cache_clear()
    lookups.clear_caches()


def get_gene_list():
    """Search by name, but insert a unique PAO1 ID from autocomplete."""
    return [{'value': pao1_id, 'gene_name': name, 'product_name': product}
            for pao1_id, name, product in Gene.objects.values_list('pao1_id', 'gene_name', 'product_name')]


def get_max_window():
    annotation = load_pao1_annotation()
    lengths = (annotation['end'] - annotation['start']).abs().dropna()
    return max(DEFAULT_WINDOW, int(lengths.max()) if len(lengths) else 0)


def resolve_gene(value):
    """An exact locus tag wins over a symbol; ambiguous symbols require a choice."""
    value = str(value or '').strip()
    if not value:
        raise ValueError('Enter a gene symbol or PAO1 locus ID.')
    exact = Gene.objects.filter(pao1_id__iexact=value).first()
    if exact:
        return exact
    matches = list(Gene.objects.filter(gene_name__iexact=value).order_by('pao1_id'))
    if not matches:
        raise LookupError(f'No gene found for "{value}". Check the symbol or PAO1 locus ID.')
    if len(matches) > 1:
        choices = '; '.join(f'{gene.pao1_id} ({gene.product_name or gene.gene_name})' for gene in matches)
        raise ValueError(f'"{value}" matches multiple loci. Choose a PAO1 ID: {choices}.')
    return matches[0]


def get_comparison_rows():
    return list(Comparison.objects.all())


def resolve_comparisons(values):
    """Accept comparison IDs or display labels; return unique Comparison rows in request order."""
    if not isinstance(values, list) or not values:
        raise ValueError('Select at least one comparison.')
    options = {}
    for comparison in get_comparison_rows():
        options[comparison.comparison_id] = options[comparison.display_label] = comparison
    result = {}
    for value in values:
        if not isinstance(value, str) or value not in options:
            raise ValueError(f'Unknown comparison: {value}. Choose a comparison from the list.')
        result[options[value].comparison_id] = options[value]
    return list(result.values())


def resolve_comparison(value):
    return resolve_comparisons([value])[0]


def comparison_groups():
    groups = {'Untreated fitness': [], 'Antibiotic vs matched untreated': [], 'Other comparisons': []}
    for comparison in get_comparison_rows():
        left, _, right = comparison.raw_condition.partition(' - ')
        if left.startswith('None_') and right.startswith('None_'):
            group = 'Untreated fitness'
        elif (left.startswith(('TOB_', 'AMK_')) and right.startswith('None_')
              and left.rsplit('_', 1)[-1] == right.rsplit('_', 1)[-1]):
            group = 'Antibiotic vs matched untreated'
        else:
            group = 'Other comparisons'
        groups[group].append({'id': comparison.comparison_id, 'label': comparison.display_label,
                              'raw_label': comparison.display_label, 'batch': comparison.batch})
    return [(name, rows) for name, rows in groups.items() if rows]


def default_comparison(preferred='b1_None_0_T1_None_0_T0'):
    ids = [row.comparison_id for row in get_comparison_rows()]
    return preferred if preferred in ids else (ids[0] if ids else '')
