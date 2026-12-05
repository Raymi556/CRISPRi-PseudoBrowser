from django.conf import settings
from django.http import Http404, StreamingHttpResponse
from django.shortcuts import render
from django.views.decorators.http import require_http_methods

from .backup import TABLES, TABLES_BY_NAME, gzip_chunks, tsv_chunks, zip_chunks


def index(request):
    return render(request, 'downloads/index.html', {'tables': TABLES})


def attachment(chunks, filename, content_type):
    response = StreamingHttpResponse(chunks, content_type=content_type)
    response['Content-Disposition'] = f'attachment; filename="{filename}"'
    return response


@require_http_methods(['GET'])
def download_table(request, name, extension):
    table = TABLES_BY_NAME.get(name)
    if table is None:
        raise Http404('Unknown table.')
    if extension == 'tsv.gz':
        return attachment(gzip_chunks(tsv_chunks(table)), table.filename, 'application/gzip')
    return attachment(tsv_chunks(table), f'{name}.tsv', 'text/tab-separated-values; charset=utf-8')


@require_http_methods(['GET'])
def download_backup(request):
    return attachment(zip_chunks(), f'pseudobrowser_backup_r{settings.BROWSER_REVISION}.zip', 'application/zip')
