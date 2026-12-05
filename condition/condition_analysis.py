"""Gene effects and frozen study calls for the selected comparison."""
from collections import Counter
from math import log10

from downloads.lookups import get_call, get_call_rule, get_recurrence
from downloads.models import GeneConditionSummary
from gene.data_loader import resolve_comparison, resolve_gene


def prepare_volcano_data(condition, highlight_genes=()):
    comparison = resolve_comparison(condition)
    highlighted, warnings = set(), []
    for value in dict.fromkeys(highlight_genes):
        try:
            highlighted.add(resolve_gene(value).pao1_id)
        except (ValueError, LookupError) as exc:
            warnings.append(str(exc))

    rows = GeneConditionSummary.objects.filter(comparison=comparison, guide_type='perfect').values(
        'gene__pao1_id', 'gene__gene_name', 'gene__product_name', 'med_lfc', 'p_stouffer', 'log10_p_stouffer',
    )
    records = []
    for row in rows:
        pao1_id, lfc, pvalue = row['gene__pao1_id'], row['med_lfc'], row['p_stouffer']
        measured = lfc is not None and pvalue is not None
        if not measured and pao1_id not in highlighted:
            continue
        log_p = row['log10_p_stouffer']
        if measured and log_p is None:
            log_p = -log10(max(pvalue, 1e-300))
        call = get_call(comparison.comparison_id, pao1_id, measured)
        records.append({
            'PAO1_ID': pao1_id,
            'gene_name': row['gene__gene_name'],
            'product_name': row['gene__product_name'],
            'lfc': lfc,
            'p_stouffer': pvalue,
            'neg_log10_p': log_p,
            'call': call,
            'is_significant': call not in (None, 'not_significant'),
            'recurrence': get_recurrence(pao1_id),
            'highlighted': pao1_id in highlighted,
        })

    for pao1_id in sorted(highlighted - {record['PAO1_ID'] for record in records}):
        warnings.append(f'{pao1_id} has no measurements in this comparison.')
    counts = Counter(record['call'] for record in records)
    return {
        'condition': comparison.display_label,
        'comparison_id': comparison.comparison_id,
        'rule': get_call_rule(comparison.comparison_id),
        'records': records,
        'counts': {key: counts[key] for key in ('sensitizing', 'protective', 'depleted', 'enriched') if counts[key]},
        'warnings': warnings,
    }
