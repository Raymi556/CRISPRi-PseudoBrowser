"""Load an authoritative R export (AMG_export_PseudoBrowser_profiles.R) into the database.

No values are fitted, rounded or combined here; existing profiles are replaced in one transaction.
"""
import csv
import gzip
import hashlib
import io
from itertools import groupby
import json
from pathlib import Path
from zipfile import ZipFile

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from downloads.lookups import clear_caches, pack_rows
from downloads.models import Comparison, DatasetMetadata, MHConsensus, RepressionProfile

NUMBER_FIELDS = {'severity': 'severity', 'sensitivity_y_pred': 'sensitivity_y_pred',
                 'protection_y_pred': 'protection_y_pred', 'ek50': 'EK50', 'emax': 'Emax'}
COUNT_FIELDS = ('n_points', 'n_perfect_guides', 'n_mismatch_guides', 'n_bins')
TEXT_FIELDS = {'sensitivity_status': 'sensitivity_status', 'ek50_status': 'EK50_status', 'fit_message': 'fit_message'}
PACKED = {'bins': ('vulnerability_bins.tsv.gz', ('y_bin_mid', 'med_LFC_bin', 'n_bin')),
          'curve': ('vulnerability_curves.tsv.gz', ('dose', 'p', 'pmin', 'pmax'))}
CONSENSUS = {'severity': 'control_median_severity', 'sensitivity': 'control_median_sensitivity',
             'ek50': 'control_median_EK50', 'n_severity': 'n_control_severity_estimates',
             'n_sensitivity': 'n_control_sensitivity_estimates', 'n_ek50': 'n_control_EK50_estimates'}


def number(value):
    return float(value) if value not in ('', 'NA', None) else None


def count(value):
    return None if number(value) is None else int(number(value))


class Command(BaseCommand):
    help = __doc__

    def add_arguments(self, parser):
        parser.add_argument('source', help='ZIP produced by the R exporter')

    def handle(self, source, **options):
        source = Path(source)
        with ZipFile(source) as archive:
            def rows(name):
                stream = archive.open(name)
                if name.endswith('.gz'):
                    stream = gzip.GzipFile(fileobj=stream)
                return csv.DictReader(io.TextIOWrapper(stream, encoding='utf-8'), delimiter='\t')

            checks = list(rows('agreement_summary.tsv'))
            if any(row['status'] == 'FAIL' for row in checks):
                raise CommandError('The R export contains failed agreement checks; resolve them first.')
            manifest = list(rows('browser_comparisons.tsv'))
            known = dict(Comparison.objects.values_list('comparison_id', 'pk'))
            mapping = {row['comparison_id']: known.get(row['browser_comparison_id']) for row in manifest}
            if None in mapping.values():
                raise CommandError('The R export names comparisons that are not in the database.')

            packed = {}
            for attribute, (filename, fields) in PACKED.items():
                packed[attribute] = {
                    key: pack_rows([[number(row[name]) for name in fields] for row in group])
                    for key, group in groupby(rows('profiles/' + filename),
                                              key=lambda row: (row['comparison_id'], row['PAO1_ID']))
                }
            profiles = []
            for row in rows('profiles/gene_vulnerability_long.tsv.gz'):
                key = (row['comparison_id'], row['PAO1_ID'])
                profiles.append(RepressionProfile(
                    comparison_id=mapping[key[0]], pao1_id=key[1],
                    **{field: number(row[column]) for field, column in NUMBER_FIELDS.items()},
                    **{field: count(row[field]) for field in COUNT_FIELDS},
                    **{field: row[column] for field, column in TEXT_FIELDS.items()},
                    **{attribute: groups.pop(key, None) for attribute, groups in packed.items()},
                ))
            if any(packed.values()):
                raise CommandError('Some bins or curves have no matching profile row.')
            consensus = [MHConsensus(pao1_id=row['PAO1_ID'],
                                     **{field: (count if field.startswith('n_') else number)(row[column])
                                        for field, column in CONSENSUS.items()})
                         for row in rows('profiles/MH_vulnerability.tsv')]
            metadata = {'comparisons': manifest, 'agreement': checks,
                        'analysis_settings': list(rows('profiles/Analysis_settings.tsv')),
                        'export_settings': list(rows('export_settings.tsv'))}

        with transaction.atomic():
            RepressionProfile.objects.all().delete()
            MHConsensus.objects.all().delete()
            RepressionProfile.objects.bulk_create(profiles, batch_size=5000)
            MHConsensus.objects.bulk_create(consensus, batch_size=5000)
            metadata['source_zip_sha256'] = hashlib.sha256(source.read_bytes()).hexdigest()
            for name, value in metadata.items():
                DatasetMetadata.objects.update_or_create(
                    name=name, defaults={'value': value if isinstance(value, str) else json.dumps(value)})
        clear_caches()
        self.stdout.write(self.style.SUCCESS(
            f'Imported {len(profiles):,} profiles and {len(consensus):,} consensus rows. '
            'Run export_backup to refresh data_import/backup.'))
