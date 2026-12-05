from django.urls import path, re_path

from . import views

app_name = 'downloads'

urlpatterns = [
    path('', views.index, name='index'),
    path('backup.zip', views.download_backup, name='backup'),
    re_path(r'^(?P<name>[a-z_]+)\.(?P<extension>tsv|tsv\.gz)$', views.download_table, name='table'),
]
