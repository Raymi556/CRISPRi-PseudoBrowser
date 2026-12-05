"""Genomic region, guide effects and gene medians for the Gene tab."""
import numpy as np
import pandas as pd
from django.db.models import F

from downloads.lookups import get_consensus, get_guide_scores
from downloads.models import GuideObservation
from .data_loader import load_pao1_annotation, resolve_gene

MAX_REGION = 250000
GUIDE_LENGTH = 20


def get_annotation_end():
    return int(load_pao1_annotation()[['start', 'end']].max().max())


def get_genes_in_region(start, end):
    pao1 = load_pao1_annotation()
    return pao1[(pao1['end'] >= start) & (pao1['start'] <= end)].sort_values(['start', 'end', 'PAO1_ID']).copy()


def get_guides_for_genes(pao1_ids, comparisons):
    """Full-match guide effects positioned on the genome."""
    rows = GuideObservation.objects.filter(
        guide__gene__pao1_id__in=pao1_ids, guide__guide_type='perfect', comparison__in=comparisons,
    ).values(
        'lfc_adj', PAO1_ID=F('guide__gene__pao1_id'), gene_name=F('guide__gene__gene_name'), spacer=F('guide__spacer'),
        condition=F('comparison__display_label'), mean_abund_50M=F('guide__mean_abund_50m'),
        offset=F('guide__offset'), start=F('guide__gene__start'), end=F('guide__gene__end'),
        strand=F('guide__gene__strand'),
    )
    guides = pd.DataFrame.from_records(rows).rename(columns={'lfc_adj': 'LFC.adj'})
    if guides.empty:
        return guides
    guides['forward'] = guides['strand'] == '+'
    guide_start = np.where(guides['forward'], guides['start'] + guides['offset'],
                           guides['end'] - guides['offset'] - GUIDE_LENGTH)
    guides['guide_center'] = guide_start + GUIDE_LENGTH / 2
    return guides.drop(columns=['start', 'end', 'strand'])


def prepare_gene_plot_data(gene_input, window, comparisons, region_start=None, region_end=None):
    gene = resolve_gene(gene_input)
    if gene.start is None or gene.end is None:
        raise ValueError(f'No genomic coordinates are available for {gene.pao1_id}.')
    if (region_start is None) != (region_end is None):
        raise ValueError('Both region coordinates are required.')
    if region_start is None:
        region_start = min(gene.start, gene.end) - window
        region_end = max(gene.start, gene.end) + window
    region = {'start': max(0, region_start), 'end': min(get_annotation_end(), region_end)}
    if region['end'] <= region['start']:
        raise ValueError('The requested region is outside the available coordinates.')
    if region['end'] - region['start'] > MAX_REGION:
        raise ValueError(f'Zoom in to a region no wider than {MAX_REGION:,} bp.')

    genes = get_genes_in_region(region['start'], region['end'])
    genes['is_target'] = genes['PAO1_ID'].eq(gene.pao1_id)
    guides = get_guides_for_genes(genes['PAO1_ID'].tolist(), comparisons)
    medians = [] if guides.empty else (
        guides.groupby(['PAO1_ID', 'gene_name', 'condition'], dropna=False)['LFC.adj'].median()
        .reset_index().rename(columns={'LFC.adj': 'median_lfc'}).to_dict('records'))
    guide_records = guides.to_dict('records')
    for record in guide_records:
        record.update(get_guide_scores(record['PAO1_ID'], record['spacer']))
    target = load_pao1_annotation().loc[lambda rows: rows['PAO1_ID'] == gene.pao1_id].iloc[0]
    return {
        'genes': genes.to_dict('records'),
        'guides': guide_records,
        'region': region,
        'target_gene': target.to_dict(),
        'mh_consensus': get_consensus(gene.pao1_id),
        'gene_median_lfc': medians,
    }
