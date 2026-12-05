"""Lossless TSV backup of every data table.

The same files serve the Downloads page, the bundle in data_import/backup used by build.sh,
and `manage.py import_backup`. Floats use Python's round-trip repr; blank means missing.
"""
import csv
import gzip
import hashlib
import io
import json
import math
from pathlib import Path
from zipfile import ZIP_STORED, ZipFile
import zlib

from django.db import models, transaction

from .lookups import clear_caches, pack_rows, unpack_rows
from .models import (
    CallRule, Comparison, DatasetMetadata, Gene, GeneCall, GeneConditionSummary, Guide, GuideObservation,
    GuideScore, MHConsensus, PathwayRecord, Recurrence, RepressionProfile,
)

FORMAT_VERSION = 1
NATURAL_KEYS = {Comparison: 'comparison_id', Gene: 'pao1_id', Guide: 'identity_key'}
PROFILE_KEY = ('comparison__comparison_id', 'pao1_id')


class Table:
    def __init__(self, name, model, fields, order, label, description):
        self.name, self.model, self.fields, self.order = name, model, fields, order
        self.label, self.description = label, description
        self.filename = f'{name}.tsv.gz'

    def field(self, name):
        return self.model._meta.get_field(name)

    @property
    def columns(self):
        return [NATURAL_KEYS[self.field(name).related_model] if self.field(name).is_relation else name
                for name in self.fields]

    def rows(self):
        paths = [f'{name}__{column}' if self.field(name).is_relation else name
                 for name, column in zip(self.fields, self.columns)]
        return self.model.objects.order_by(*self.order).values_list(*paths).iterator(chunk_size=5000)


class PackedTable(Table):
    """Long-format view of the float rows packed into RepressionProfile.bins or .curve."""

    def __init__(self, name, attribute, values, label, description):
        super().__init__(name, RepressionProfile, [], PROFILE_KEY, label, description)
        self.attribute, self.values = attribute, values

    @property
    def columns(self):
        return ['comparison_id', 'pao1_id', *self.values]

    def rows(self):
        profiles = (RepressionProfile.objects.exclude(**{f'{self.attribute}__isnull': True})
                    .order_by(*self.order).values_list(*PROFILE_KEY, self.attribute))
        for comparison_id, pao1_id, payload in profiles.iterator(chunk_size=2000):
            for row in unpack_rows(payload, len(self.values)):
                yield (comparison_id, pao1_id, *row)


TABLES = [
    Table('comparisons', Comparison,
          ['comparison_id', 'batch', 'raw_condition', 'display_label', 'comparison_class', 'comparison_order'],
          ['comparison_id'], 'Comparisons', 'Comparison IDs, batches, raw conditions and display labels.'),
    Table('genes', Gene,
          ['pao1_id', 'pa14_id', 'gene_name', 'product_name', 'category', 'feature_type', 'start', 'end',
           'strand', 'operon', 'tu'],
          ['pao1_id'], 'Gene annotation', 'PAO1 and PA14 identifiers, names, products, coordinates, operons and TUs.'),
    Table('guides', Guide,
          ['identity_key', 'gene', 'spacer', 'original', 'guide_type', 'y_pred', 'offset', 'tu', 'pam',
           'downstream', 'off_target_n', 'mean_abund_50m', 'gc', 'predicted_efficacy_score', 'score_status'],
          ['identity_key'], 'Measured guides',
          'Sequence, type, predicted efficacy, T0 abundance, PAM and off-target counts for guides with '
          'measurements (not the complete designed library).'),
    Table('guide_observations', GuideObservation,
          ['guide', 'comparison', 'lfc', 'pvalue', 'lfc_adj', 'shift', 'base'],
          ['guide__identity_key', 'comparison__comparison_id'], 'Guide observations',
          'log₂FC, p-value and adjusted log₂FC for every measured guide and comparison. Largest file.'),
    Table('gene_summaries', GeneConditionSummary,
          ['gene', 'comparison', 'guide_type', 'med_lfc', 'p_stouffer', 'log10_p_stouffer', 'shift', 'base'],
          ['gene__pao1_id', 'comparison__comparison_id', 'guide_type'], 'Gene summaries',
          'Median adjusted log₂FC and Stouffer p for each gene, comparison and guide type.'),
    Table('call_rules', CallRule, ['comparison', 'source', 'p_cutoff', 'lower_lfc', 'upper_lfc'],
          ['comparison__comparison_id'], 'Call rules',
          'Stouffer p cutoff and directional log₂FC cutoffs behind the study calls.'),
    Table('gene_calls', GeneCall, ['comparison', 'pao1_id', 'call'],
          ['comparison__comparison_id', 'pao1_id'], 'Study calls',
          'Called genes per comparison; measured genes not listed are not significant.'),
    Table('recurrence', Recurrence, ['pao1_id', 'sensitizing', 'protective'], ['pao1_id'],
          'Recurrent aminoglycoside hits',
          'Sensitizing or protective recurrence across the five matched T1 aminoglycoside comparisons (1 = member).'),
    Table('guide_scores', GuideScore, ['pao1_id', 'spacer', 'study_score', 'pasteur_score', 'ciao_score'],
          ['pao1_id', 'spacer'], 'Guide efficacy scores',
          'Study, CRISPRi-Pasteur and MERF/CIAO scores for full-match guides, on their original scales.'),
    Table('repression_profiles', RepressionProfile,
          ['comparison', 'pao1_id', 'severity', 'sensitivity_y_pred', 'protection_y_pred', 'ek50', 'emax',
           'n_points', 'n_perfect_guides', 'n_mismatch_guides', 'n_bins', 'sensitivity_status', 'ek50_status',
           'fit_message'],
          PROFILE_KEY, 'Repression-profile descriptors',
          'Saved R severity, sensitivity, protection, EK₅₀ and Emax for each gene and comparison.'),
    PackedTable('profile_bins', 'bins', ('y_pred', 'med_lfc', 'n'), 'Repression-profile bins',
                'Median adjusted log₂FC per predicted-efficacy bin, with guide counts.'),
    PackedTable('profile_curves', 'curve', ('dose', 'p', 'pmin', 'pmax'), 'Repression-profile curves',
                'Fitted R curves: predicted efficacy, response and confidence bounds.'),
    Table('mh_consensus', MHConsensus, ['pao1_id', 'severity', 'sensitivity', 'ek50', 'n_severity',
                                        'n_sensitivity', 'n_ek50'],
          ['pao1_id'], 'MH consensus', 'Four-batch T1 MH consensus of severity, sensitivity and EK₅₀.'),
    Table('pathway_records', PathwayRecord,
          ['dataset', 'pao1_id', 'gene_name', 'product_name', 'accession', 'term_name', 'category'],
          ['dataset', 'accession', 'term_name', 'pao1_id', 'category'], 'Pathway annotation',
          'KEGG, COG and Gene Ontology memberships used by Custom heatmap.'),
    Table('metadata', DatasetMetadata, ['name', 'value'], ['name'], 'Provenance',
          'R analysis settings, agreement checks and source checksums (JSON values).'),
]
TABLES_BY_NAME = {table.name: table for table in TABLES}
PACKED = {table.attribute: table for table in TABLES if isinstance(table, PackedTable)}


def text(value):
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return ''
    if isinstance(value, bool):
        return '1' if value else '0'
    return repr(value) if isinstance(value, float) else str(value)


def tsv_chunks(table, stats=None):
    """Yield the table as UTF-8 TSV; fill `stats` with the row count and SHA-256 when done."""
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter='\t', lineterminator='\n')
    digest, rows = hashlib.sha256(), 0
    writer.writerow(table.columns)
    for row in table.rows():
        writer.writerow([text(value) for value in row])
        rows += 1
        if rows % 5000 == 0:
            block = buffer.getvalue().encode()
            buffer.seek(0)
            buffer.truncate()
            digest.update(block)
            yield block
    block = buffer.getvalue().encode()
    digest.update(block)
    yield block
    if stats is not None:
        stats.update(file=table.filename, rows=rows, sha256=digest.hexdigest(), columns=table.columns)


def gzip_chunks(chunks):
    compressor = zlib.compressobj(6, zlib.DEFLATED, 31)
    for chunk in chunks:
        if compressed := compressor.compress(chunk):
            yield compressed
    yield compressor.flush()


def manifest(stats):
    return json.dumps({'format': FORMAT_VERSION, 'tables': stats}, indent=1).encode()


def export_directory(directory):
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    stats = {}
    for table in TABLES:
        stats[table.name] = {}
        pending = directory / (table.filename + '.pending')
        with pending.open('wb') as output:
            for chunk in gzip_chunks(tsv_chunks(table, stats[table.name])):
                output.write(chunk)
        pending.replace(directory / table.filename)
    (directory / 'manifest.json').write_bytes(manifest(stats))
    return stats


class _Sink(io.RawIOBase):
    def __init__(self):
        self.parts = []

    def writable(self):
        return True

    def write(self, data):
        self.parts.append(bytes(data))
        return len(data)

    def drain(self):
        parts, self.parts = self.parts, []
        return parts


def zip_chunks():
    """Stream a ZIP holding exactly the files of export_directory()."""
    sink, stats = _Sink(), {}
    with ZipFile(sink, 'w', ZIP_STORED) as archive:
        for table in TABLES:
            stats[table.name] = {}
            with archive.open(table.filename, 'w', force_zip64=True) as member:
                for chunk in gzip_chunks(tsv_chunks(table, stats[table.name])):
                    member.write(chunk)
                    yield from sink.drain()
        archive.writestr('manifest.json', manifest(stats))
    yield from sink.drain()


class Bundle:
    """A backup directory or ZIP; every file is checked against the manifest while it is read."""

    def __init__(self, path):
        self.path = Path(path)
        self.archive = ZipFile(self.path) if self.path.suffix == '.zip' else None
        self.manifest = json.loads(self.open('manifest.json').read())
        if self.manifest.get('format') != FORMAT_VERSION:
            raise ValueError(f'Unsupported backup format: {self.manifest.get("format")}.')

    def open(self, name):
        return self.archive.open(name) if self.archive else (self.path / name).open('rb')

    def rows(self, table):
        expected = self.manifest['tables'][table.name]
        digest, count = hashlib.sha256(), -1

        def lines():
            with gzip.open(self.open(expected['file'])) as source:
                for line in source:
                    digest.update(line)
                    yield line.decode()

        reader = csv.reader(lines(), delimiter='\t')
        header = next(reader)
        if header != table.columns:
            raise ValueError(f'{table.filename}: expected columns {table.columns}, found {header}.')
        for count, row in enumerate(reader):
            yield row
        if count + 1 != expected['rows'] or digest.hexdigest() != expected['sha256']:
            raise ValueError(f'{table.filename} does not match manifest.json (rows or checksum differ).')


def parse(field, value):
    if value == '' and (field.null or not isinstance(field, (models.FloatField, models.IntegerField))):
        return None if field.null else ''
    if isinstance(field, models.BooleanField):
        return value == '1'
    if isinstance(field, models.FloatField):
        return float(value)
    if isinstance(field, models.IntegerField):
        return int(value)
    return value


def read_packed(bundle, table):
    """Group long-format rows back into one packed payload per (comparison_id, pao1_id)."""
    groups, key, rows = {}, None, []
    for row in bundle.rows(table):
        if (row[0], row[1]) != key:
            if key:
                groups[key] = pack_rows(rows)
            key, rows = (row[0], row[1]), []
        rows.append([float(value) if value else None for value in row[2:]])
    if key:
        groups[key] = pack_rows(rows)
    return groups


def import_bundle(path, replace=False, log=print):
    bundle = Bundle(path)
    with transaction.atomic():
        if replace:
            for table in reversed(TABLES):
                table.model.objects.all().delete()
        elif any(table.model.objects.exists() for table in TABLES):
            raise ValueError('The database already contains data; use --replace to overwrite it.')
        packed = {}
        for table in TABLES:
            if isinstance(table, PackedTable):
                continue
            if table.model is RepressionProfile:
                packed = {attribute: read_packed(bundle, packed_table) for attribute, packed_table in PACKED.items()}
            fields = [table.field(name) for name in table.fields]
            keys = {field.name: dict(field.related_model.objects.values_list(NATURAL_KEYS[field.related_model], 'pk'))
                    for field in fields if field.is_relation}

            def build(row):
                values = {}
                for field, value in zip(fields, row):
                    if field.is_relation:
                        values[field.attname] = keys[field.name][value] if value else None
                    else:
                        values[field.name] = parse(field, value)
                if table.model is RepressionProfile:
                    key = (row[0], row[1])
                    values.update({attribute: groups.pop(key, None) for attribute, groups in packed.items()})
                return table.model(**values)

            batch, count = [], 0
            for row in bundle.rows(table):
                batch.append(build(row))
                if len(batch) == 5000:
                    table.model.objects.bulk_create(batch)
                    count, batch = count + len(batch), []
            table.model.objects.bulk_create(batch)
            log(f'{table.name}: {count + len(batch):,} rows')
        leftover = sum(len(groups) for groups in packed.values())
        if leftover:
            raise ValueError(f'{leftover} bin/curve groups have no matching repression profile.')
    clear_caches()
    return bundle.manifest
