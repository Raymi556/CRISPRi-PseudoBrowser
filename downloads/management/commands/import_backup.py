from django.core.management.base import BaseCommand, CommandError

from downloads.backup import import_bundle


class Command(BaseCommand):
    help = 'Rebuild the data tables from a backup directory or ZIP (from export_backup or Downloads).'

    def add_arguments(self, parser):
        parser.add_argument('source')
        parser.add_argument('--replace', action='store_true', help='Delete existing data before importing.')

    def handle(self, source, replace, **options):
        try:
            import_bundle(source, replace=replace, log=self.stdout.write)
        except (OSError, KeyError, ValueError) as exc:
            raise CommandError(f'Import failed; the database was left unchanged. {exc}') from exc
        self.stdout.write(self.style.SUCCESS('Import complete; all files matched manifest.json.'))
