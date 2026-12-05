"""Shared JSON API helpers: request parsing, input validation and error responses."""
from functools import wraps
import json
import math

from django.http import JsonResponse
from django.views.decorators.gzip import gzip_page


def read_json(request, message):
    """Return the request body as a dict, or raise ValueError(message)."""
    try:
        payload = json.loads(request.body or b'{}')
    except ValueError:
        raise ValueError(message) from None
    if not isinstance(payload, dict):
        raise ValueError(message)
    return payload


def string_list(values, message, limit=None):
    if not isinstance(values, list) or any(not isinstance(value, str) for value in values):
        raise ValueError(message)
    if limit is not None and len(values) > limit:
        raise ValueError(f'Enter up to {limit} genes at a time.')
    return values


def clean_nan_values(value):
    """JSON has no NaN/Infinity; send them as null."""
    if isinstance(value, dict):
        return {key: clean_nan_values(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [clean_nan_values(item) for item in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def json_api(view):
    """Return the view's dict as gzipped JSON; invalid input (ValueError/LookupError) becomes a 400 with its message."""
    @gzip_page
    @wraps(view)
    def wrapper(request, *args, **kwargs):
        try:
            return JsonResponse(clean_nan_values(view(request, *args, **kwargs)))
        except (ValueError, LookupError) as exc:
            return JsonResponse({'error': str(exc)}, status=400)
    return wrapper
