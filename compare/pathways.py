"""KEGG, COG and GO memberships used to add genes to the Custom heatmap list."""
from django.db.models import Q

from downloads.models import Gene, PathwayRecord

DATASETS = {'kegg': 'KEGG', 'cog': 'COG', 'go': 'Gene Ontology'}
RECORD_COLUMNS = {'pao1_id': 'PAO1 ID', 'gene_name': 'Gene Name', 'product_name': 'Product Description',
                  'accession': 'Accession', 'term_name': 'Name', 'category': 'Category'}
MAX_TERMS = 100


def records(dataset):
    if not isinstance(dataset, str) or dataset.strip().lower() not in DATASETS:
        raise ValueError('Choose KEGG, COG or Gene Ontology.')
    return PathwayRecord.objects.filter(dataset=dataset.strip().lower())


def term(payload):
    """Validated (dataset, accession, name) from a request payload."""
    values = [payload.get(key) for key in ('dataset', 'accession', 'name')]
    if not all(isinstance(value, str) and value.strip() for value in values):
        raise ValueError('Choose a KEGG, COG or GO term from the list.')
    records(values[0])
    return [value.strip() for value in values]


def dataset_records(dataset):
    rows = records(dataset).values_list(*RECORD_COLUMNS).distinct().order_by('accession', 'term_name', 'pao1_id')
    return [dict(zip(RECORD_COLUMNS.values(), row)) for row in rows]


def search_terms(dataset, query=''):
    rows = records(dataset)
    if query.strip():
        rows = rows.filter(Q(accession__icontains=query.strip()) | Q(term_name__icontains=query.strip()))
    terms = rows.values_list('accession', 'term_name').distinct().order_by('accession', 'term_name')[:MAX_TERMS]
    return [{'accession': accession, 'name': name, 'display': f'{accession} - {name}'} for accession, name in terms]


def term_genes(dataset, accession, name):
    rows = list(records(dataset).filter(accession=accession, term_name=name)
                .values_list('pao1_id', 'category').distinct())
    genes = {gene.pao1_id: gene for gene in Gene.objects.filter(pao1_id__in={row[0] for row in rows})}
    result = [{
        'PAO1_ID': pao1_id,
        'gene_name': getattr(genes.get(pao1_id), 'gene_name', ''),
        'product_name': getattr(genes.get(pao1_id), 'product_name', ''),
        'accession': accession, 'term_name': name, 'category': category,
    } for pao1_id, category in rows]
    return sorted(result, key=lambda gene: (gene['gene_name'] or gene['PAO1_ID'], gene['PAO1_ID']))
