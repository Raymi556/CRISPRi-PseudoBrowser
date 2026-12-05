"""Cached read-only lookups for the frozen study results stored in the database."""
from functools import lru_cache
import math
import struct
import zlib

from .models import CallRule, GeneCall, GuideScore, MHConsensus, Recurrence, RepressionProfile

BIN_FIELDS = ('y_pred', 'med_LFC', 'n')
CURVE_FIELDS = ('dose', 'p', 'pmin', 'pmax')
SCORE_FIELDS = ('study_score', 'pasteur_score', 'ciao_score')
CONSENSUS_FIELDS = ('severity', 'sensitivity', 'ek50', 'n_severity', 'n_sensitivity', 'n_ek50')


def pack_rows(rows):
    """Store rows of floats losslessly as zlib-compressed little-endian float64; None becomes NaN."""
    flat = [math.nan if value is None else value for row in rows for value in row]
    return zlib.compress(struct.pack('<' + 'd' * len(flat), *flat), level=9) if flat else None


def unpack_rows(payload, width):
    if not payload:
        return []
    raw = zlib.decompress(payload)
    values = [value if math.isfinite(value) else None for value in struct.unpack('<' + 'd' * (len(raw) // 8), raw)]
    return [values[i:i + width] for i in range(0, len(values), width)]


@lru_cache(maxsize=None)
def guide_scores():
    return {(row[0], row[1]): dict(zip(SCORE_FIELDS, row[2:]))
            for row in GuideScore.objects.values_list('pao1_id', 'spacer', *SCORE_FIELDS)}


def get_guide_scores(pao1_id, spacer):
    return guide_scores().get((pao1_id, spacer), dict.fromkeys(SCORE_FIELDS))


@lru_cache(maxsize=None)
def call_rules():
    return {rule.comparison.comparison_id: {'source': rule.source, 'p_cutoff': rule.p_cutoff,
                                            'lower_lfc': rule.lower_lfc, 'upper_lfc': rule.upper_lfc}
            for rule in CallRule.objects.select_related('comparison')}


def get_call_rule(comparison_id):
    return call_rules().get(comparison_id)


@lru_cache(maxsize=None)
def gene_calls():
    return {(comparison_id, pao1_id): call for comparison_id, pao1_id, call
            in GeneCall.objects.values_list('comparison__comparison_id', 'pao1_id', 'call')}


def get_call(comparison_id, pao1_id, evaluated=True):
    """Study call; None when unmeasured or the comparison has no published rule."""
    if not evaluated or comparison_id not in call_rules():
        return None
    return gene_calls().get((comparison_id, pao1_id), 'not_significant')


@lru_cache(maxsize=None)
def recurrence():
    return {row.pao1_id: [key for key in ('sensitizing', 'protective') if getattr(row, key)]
            for row in Recurrence.objects.all()}


def get_recurrence(pao1_id):
    return recurrence().get(pao1_id, [])


@lru_cache(maxsize=4096)
def get_consensus(pao1_id):
    return MHConsensus.objects.filter(pao1_id=pao1_id).values(*CONSENSUS_FIELDS).first()


@lru_cache(maxsize=256)
def get_profile(pao1_id, comparison_id):
    profile = RepressionProfile.objects.filter(pao1_id=pao1_id, comparison__comparison_id=comparison_id).first()
    if profile is None:
        raise LookupError(f'No saved R profile for {pao1_id} in this comparison.')
    return {
        'metrics': profile,
        'bins': [dict(zip(BIN_FIELDS, row)) for row in unpack_rows(profile.bins, len(BIN_FIELDS))],
        'curve': [dict(zip(CURVE_FIELDS, row)) for row in unpack_rows(profile.curve, len(CURVE_FIELDS))],
    }


def clear_caches():
    """Call after importing data (tests, import commands) so cached lookups are rebuilt."""
    for cached in (guide_scores, call_rules, gene_calls, recurrence, get_consensus, get_profile):
        cached.cache_clear()
