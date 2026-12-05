"""Guide observations plus the saved R repression profile for each gene × comparison panel."""
import pandas as pd
from django.db.models import F

from downloads.lookups import get_guide_scores, get_profile
from downloads.models import Gene, GuideObservation
from gene.data_loader import resolve_gene

MAX_PANELS = 12
Y_FLOOR = 0.05


def load_mismatch_data(gene, comparison):
    rows = GuideObservation.objects.filter(
        guide__gene=gene, comparison=comparison, guide__guide_type__in=['perfect', 'mismatch'],
    ).values(
        'lfc_adj', PAO1_ID=F('guide__gene__pao1_id'), gene_name=F('guide__gene__gene_name'), spacer=F('guide__spacer'),
        original=F('guide__original'), type=F('guide__guide_type'), efficacy=F('guide__y_pred'),
        batch=F('comparison__batch'), condition=F('comparison__display_label'),
    )
    return pd.DataFrame.from_records(rows).rename(columns={'efficacy': 'y_pred', 'lfc_adj': 'LFC.adj'})


def prepare_mismatch_data(gene, comparison):
    """One panel; any problem raises ValueError/LookupError with a message for that panel only."""
    gene = gene if isinstance(gene, Gene) else resolve_gene(gene)
    selected = load_mismatch_data(gene, comparison)
    if selected.empty:
        raise LookupError(f'No guide measurements for {gene.pao1_id} in this comparison.')
    # Match the R input transformation; full-match parents stay at efficacy 1.
    selected['y_pred'] = selected['y_pred'].where(selected['type'].ne('perfect'), 1.0).clip(Y_FLOOR, 1.0)
    selected = selected.dropna(subset=['y_pred', 'LFC.adj']).sort_values(['y_pred', 'type', 'spacer'])
    if selected.empty:
        raise LookupError(f'{gene.pao1_id} has no guide records with both log₂FC and efficacy.')

    profile = get_profile(gene.pao1_id, comparison.comparison_id)
    metrics = profile['metrics']
    counts = selected['type'].value_counts()
    if (counts.get('perfect', 0), counts.get('mismatch', 0)) != (metrics.n_perfect_guides, metrics.n_mismatch_guides):
        raise ValueError('Guide measurements and the saved R profile cover different guides. '
                         'Rebuild the database from one backup.')
    records = selected.fillna({'original': ''}).to_dict('records')
    for record in records:
        parent = record['spacer'] if record['type'] == 'perfect' else record['original']
        record['parent_score'] = get_guide_scores(gene.pao1_id, parent)['study_score']
    return {
        'gene': gene.gene_name,
        'PAO1_ID': gene.pao1_id,
        'condition': comparison.display_label,
        'comparison_id': comparison.comparison_id,
        'records': records,
        'bins': profile['bins'],
        'predicted': profile['curve'],
        'summary': {
            'severity': metrics.severity,
            'sensitivity': metrics.sensitivity_y_pred,
            'protection': metrics.protection_y_pred,
            'ek50': metrics.ek50,
            'emax': metrics.emax,
        },
    }


def prepare_mismatch_panels(genes, comparisons):
    if len(genes) * len(comparisons) > MAX_PANELS:
        raise ValueError(f'Request up to {MAX_PANELS} gene × comparison panels at a time.')
    panels = []
    for gene in genes:
        for comparison in comparisons:
            try:
                panels.append({'data': prepare_mismatch_data(gene, comparison)})
            except (ValueError, LookupError) as exc:
                label = gene.pao1_id if isinstance(gene, Gene) else gene
                panels.append({'gene_input': label, 'condition': comparison.display_label, 'error': str(exc)})
    return {'panels': panels}
