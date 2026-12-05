from django.conf import settings


def browser(request):
    return {'browser_revision': settings.BROWSER_REVISION}
