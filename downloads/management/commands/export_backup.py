from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand

from downloads.backup import export_directory


class Command(BaseCommand):
    help = 'Write every data table as gzipped TSV plus manifest.json (the bundle build.sh restores).'

    def add_arguments(self, parser):
        parser.add_argument('directory', nargs='?', default=Path(settings.BASE_DIR) / 'data_import' / 'backup')

    def handle(self, directory, **options):
        stats = export_directory(directory)
        for name, table in stats.items():
            self.stdout.write(f'{name}: {table["rows"]:,} rows')
        self.stdout.write(self.style.SUCCESS(f'Backup written to {directory}'))
