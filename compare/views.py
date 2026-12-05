"""Custom heatmap: a per-session gene list, pathway term search and the clustered heatmap."""
from django.db.models import Count
from django.shortcuts import render
from django.views.decorators.http import require_http_methods

from crispriseq_browser.api import json_api, read_json, string_list
from downloads.models import Comparison, GeneConditionSummary
from gene.data_loader import comparison_groups, resolve_comparisons, resolve_gene
from . import pathways
from .heatmap_analysis import prepare_compare_heatmap_data

MAX_GENES = 750  # Larger heatmaps draw slowly and their labels become unreadable.
GENE_MESSAGE = 'Enter gene symbols or PAO1 locus IDs.'


def index(request):
    return render(request, 'compare/index.html', {
        'comparison_groups': comparison_groups(),
        'datasets': [{'key': key, 'label': label} for key, label in pathways.DATASETS.items()],
        'default_dataset': 'kegg',
        'max_genes': MAX_GENES,
    })


def selected_genes(request):
    return request.session.get('starred_genes', {})


def measured_ids(pao1_ids):
    return GeneConditionSummary.objects.filter(
        gene__pao1_id__in=pao1_ids, guide_type='perfect', med_lfc__isnull=False)


def add_genes(request, values, source=None):
    """Add genes to the session list; unknown entries become warnings, nothing is added past the limit."""
    if not string_list(values, GENE_MESSAGE, limit=MAX_GENES):
        raise ValueError(GENE_MESSAGE)
    existing = selected_genes(request).copy()
    previous, warnings = len(existing), []
    for value in dict.fromkeys(values):
        try:
            gene = resolve_gene(value)
        except (ValueError, LookupError) as exc:
            warnings.append(str(exc))
            continue
        existing.setdefault(gene.pao1_id, {'PAO1_ID': gene.pao1_id, 'gene_name': gene.gene_name, **(source or {})})
    if len(existing) > MAX_GENES:
        raise ValueError(f'Your list can contain up to {MAX_GENES} genes. Remove some before adding more.')
    request.session['starred_genes'] = existing
    return {'added': len(existing) - previous, 'total_starred': len(existing), 'warnings': warnings}


@require_http_methods(['POST'])
@json_api
def update_genes(request):
    """Apply the editable list atomically; a typo cannot silently remove genes."""
    values = string_list(read_json(request, GENE_MESSAGE).get('genes'), GENE_MESSAGE, limit=MAX_GENES)
    previous, resolved = selected_genes(request), {}
    for value in values:
        gene = resolve_gene(value)
        resolved[gene.pao1_id] = previous.get(gene.pao1_id, {'PAO1_ID': gene.pao1_id, 'gene_name': gene.gene_name})
    request.session['starred_genes'] = resolved
    return {'total_starred': len(resolved)}


@require_http_methods(['POST'])
@json_api
def add_starred_genes(request):
    return add_genes(request, read_json(request, GENE_MESSAGE).get('genes'))


@require_http_methods(['GET'])
@json_api
def get_starred_genes(request):
    selection = selected_genes(request)
    counts = dict(measured_ids(selection).values('gene__pao1_id')
                  .annotate(n=Count('comparison', distinct=True)).values_list('gene__pao1_id', 'n'))
    return {
        'genes': [{**gene, 'n_comparisons': counts.get(pao1_id, 0)} for pao1_id, gene in selection.items()],
        'total_comparisons': Comparison.objects.count(),
    }


@require_http_methods(['POST'])
@json_api
def get_heatmap(request):
    requested = read_json(request, 'Choose comparisons from the list.').get('conditions', [])
    comparisons = resolve_comparisons(requested) if requested != [] else None
    return prepare_compare_heatmap_data(list(selected_genes(request).values()), comparisons)


@require_http_methods(['GET'])
@json_api
def get_terms(request):
    return {'terms': pathways.search_terms(request.GET.get('dataset'), request.GET.get('q', ''))}


@require_http_methods(['GET'])
@json_api
def get_dataset_records(request):
    return {'records': pathways.dataset_records(request.GET.get('dataset'))}


@require_http_methods(['POST'])
@json_api
def get_term_genes(request):
    dataset, accession, name = pathways.term(read_json(request, 'Choose a term from the list.'))
    genes = pathways.term_genes(dataset, accession, name)
    selected = selected_genes(request)
    measured = set(measured_ids([gene['PAO1_ID'] for gene in genes]).values_list('gene__pao1_id', flat=True))
    for gene in genes:
        gene['starred'] = gene['PAO1_ID'] in selected
        gene['measured'] = gene['PAO1_ID'] in measured
    return {'genes': genes, 'selected_term': {'dataset': dataset, 'accession': accession, 'name': name}}


@require_http_methods(['POST'])
@json_api
def sync_starred_genes(request):
    """Add selected members of one term to the visitor's list."""
    payload = read_json(request, 'Select a pathway term and its genes.')
    dataset, accession, name = pathways.term(payload)
    selected = string_list(payload.get('selected_gene_ids'), 'Select genes from the current term.')
    members = {gene['PAO1_ID'] for gene in pathways.term_genes(dataset, accession, name)}
    if not set(selected) <= members:
        raise ValueError('The selection includes genes outside this term. Reload the term.')
    return add_genes(request, selected, {
        'source_dataset': dataset, 'source_accession': accession, 'source_term_name': name})
