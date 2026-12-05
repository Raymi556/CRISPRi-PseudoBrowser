from django.urls import path

from . import views

app_name = 'compare'

urlpatterns = [
    path('', views.index, name='index'),
    path('api/update-genes/', views.update_genes, name='update_genes'),
    path('api/starred-genes/', views.get_starred_genes, name='starred_genes'),
    path('api/add-starred-genes/', views.add_starred_genes, name='add_starred_genes'),
    path('api/heatmap/', views.get_heatmap, name='heatmap'),
    path('api/terms/', views.get_terms, name='terms'),
    path('api/dataset-records/', views.get_dataset_records, name='dataset_records'),
    path('api/term-genes/', views.get_term_genes, name='term_genes'),
    path('api/sync-starred/', views.sync_starred_genes, name='sync_starred'),
]
