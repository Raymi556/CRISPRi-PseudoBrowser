from django.db import migrations


def restore_loci(apps, schema_editor):
    Gene = apps.get_model('downloads', 'Gene')
    Guide = apps.get_model('downloads', 'Guide')
    using = schema_editor.connection.alias
    # Reference annotation: annotation_input/PAO1_curated.tsv.
    records = (
        ('PA1718', 'PA14_42320', 'pscE', 'type III export protein PscE',
         1862558, 1862761, 'exsD-pscB-pscC-pscD-pscE-pscF-pscG-pscH-pscI-pscJ-pscK-pscL'),
        ('PA4134', 'PA14_10490', 'PA4134', 'hypothetical protein',
         4624323, 4624565, 'PA4133-PA4134'),
    )
    for locus, pa14, name, product, start, end, operon in records:
        guides = Guide.objects.using(using).filter(
            guide_type='mismatch', gene__isnull=True, identity_key__startswith=locus + '|'
        )
        if guides.exists():
            gene, _ = Gene.objects.using(using).get_or_create(
                pao1_id=locus, defaults={
                    'pa14_id': pa14, 'gene_name': name, 'product_name': product,
                    'start': start, 'end': end, 'strand': '+', 'category': 'E',
                    'feature_type': 'CDS', 'operon': operon, 'tu': operon,
                }
            )
            guides.update(gene_id=gene.pk)


class Migration(migrations.Migration):
    dependencies = [('downloads', '0003_gene_operon_tu')]
    operations = [migrations.RunPython(restore_loci, migrations.RunPython.noop)]
