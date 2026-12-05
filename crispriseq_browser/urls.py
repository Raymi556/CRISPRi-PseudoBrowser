from django.contrib import admin
from django.urls import include, path
from django.views.generic import RedirectView, TemplateView

urlpatterns = [
    path('admin/', admin.site.urls),
    path('', TemplateView.as_view(template_name='home.html'), name='home'),
    path('about/', TemplateView.as_view(template_name='about.html'), name='about'),
    path('gene/', include('gene.urls')),
    path('guides/', include('guides.urls')),
    path('condition/', include('condition.urls')),
    path('pathway/', RedirectView.as_view(pattern_name='compare:index')),  # Old bookmarks.
    path('compare/', include('compare.urls')),
    path('downloads/', include('downloads.urls')),
    path('mismatch/', include('mismatch.urls')),
]
