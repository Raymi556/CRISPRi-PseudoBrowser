"""Clustered heatmap of median log₂FC for the selected genes."""
import numpy as np
import pandas as pd
from django.db.models import F
from scipy.cluster.hierarchy import leaves_list, linkage, to_tree
from scipy.spatial.distance import pdist

from downloads.lookups import get_call
from downloads.models import GeneConditionSummary
from gene.data_loader import get_comparison_rows


def dendrogram_lines(linkage_matrix, leaf_order):
    """One polyline for a single Plotly trace: x = gene position in heatmap order, y = linkage distance."""
    if linkage_matrix is None or len(leaf_order) <= 1:
        return {'x': [], 'y': [], 'max_distance': 1.0}
    position = {leaf: index for index, leaf in enumerate(leaf_order)}
    xs, ys = [], []

    def walk(node):
        if node.is_leaf():
            return float(position[node.id]), 0.0
        left_x, left_y = walk(node.left)
        right_x, right_y = walk(node.right)
        height = float(node.dist)
        xs.extend([left_x, left_x, right_x, right_x, None])
        ys.extend([left_y, height, height, right_y, None])
        return (left_x + right_x) / 2, height

    _, top = walk(to_tree(linkage_matrix))
    return {'x': xs, 'y': ys, 'max_distance': max(1e-9, top)}


def finite(matrix):
    return [[float(value) if np.isfinite(value) else None for value in row] for row in matrix]


def prepare_compare_heatmap_data(selected_genes, comparisons=None):
    """Only complete profiles are clustered; incomplete ones follow in list order. Missing cells stay null."""
    comparisons = get_comparison_rows() if comparisons is None else comparisons
    if not selected_genes:
        raise ValueError('The gene list is empty. Add genes above first.')
    if not comparisons:
        raise ValueError('No comparisons are available in the database.')
    names = {str(gene['PAO1_ID']): str(gene.get('gene_name') or '').strip() for gene in selected_genes}
    ids = list(names)
    rows = pd.DataFrame.from_records(GeneConditionSummary.objects.filter(
        gene__pao1_id__in=ids, guide_type='perfect', comparison__in=comparisons, med_lfc__isnull=False,
    ).values('med_lfc', 'p_stouffer', pao1_id=F('gene__pao1_id'), comparison_key=F('comparison__comparison_id')))
    if rows.empty:
        raise ValueError('No log₂FC values were found for the genes in your list.')

    comparison_ids = [row.comparison_id for row in comparisons]
    def matrix(column):
        return rows.pivot(index='pao1_id', columns='comparison_key', values=column).reindex(
            index=ids, columns=comparison_ids).to_numpy(dtype=float)

    effects, pvalues = matrix('med_lfc'), matrix('p_stouffer')
    is_complete = np.isfinite(effects).all(axis=1)
    complete, incomplete = np.where(is_complete)[0], np.where(~is_complete)[0]
    linkage_matrix, leaf_order = None, list(range(len(complete)))
    if len(complete) > 1 and len(comparisons) > 1:
        distances = pdist(effects[complete], metric='correlation')
        linkage_matrix = linkage(np.where(np.isfinite(distances), distances, 1.0), method='average')
        leaf_order = leaves_list(linkage_matrix).tolist()
    order = [*complete[leaf_order], *incomplete]
    ordered_ids = [ids[index] for index in order]
    effects, pvalues = effects[order], pvalues[order]
    return {
        'gene_names': [names[pao1_id] for pao1_id in ordered_ids],
        'pao1_ids': ordered_ids,
        'conditions': [row.display_label for row in comparisons],
        'comparison_ids': comparison_ids,
        'median_lfc': finite(effects),
        'p_stouffer': finite(pvalues),
        'significant': [[get_call(comparison_id, pao1_id, np.isfinite(effects[i, j])) not in (None, 'not_significant')
                         for j, comparison_id in enumerate(comparison_ids)] for i, pao1_id in enumerate(ordered_ids)],
        'lfc_color_max': float(max(1e-9, np.nanmax(np.abs(effects)))),
        'n_complete': len(complete),
        'n_missing': int(np.isnan(effects).sum()),
        'dendrogram': dendrogram_lines(linkage_matrix, leaf_order),
    }
