# CRISPRi-seq Data Browser

A Django application for exploring CRISPR-interference screening data from *Pseudomonas aeruginosa* PAO1:
gene context, guide-level effects, mismatch repression profiles, condition-wide calls and custom heatmaps.
Citation, funding and credits are on the **About** page.

## Tabs

- **Gene**: genomic context, guide positions and full-match guide effects for chosen comparisons.
- **Guides**: full-match guides for one gene, one row per guide and comparison, with efficacy scores.
- **Mismatch Data**: guide efficacy versus adjusted log₂FC with the saved R repression profiles
  (up to 12 gene × comparison panels).
- **Condition**: volcano plot with the study's comparison-specific calls and recurrent hits.
- **Custom heatmap**: an editable gene list (filled directly or from KEGG, COG and GO terms) and a clustered heatmap
  of up to 750 genes.
- **Downloads**: every database table as TSV, and a complete backup ZIP.

## Setup (Linux or macOS with Conda)

```bash
./build.sh        # create or update the pseudoBrowser environment and build db.sqlite3
./run_server.sh   # open http://127.0.0.1:8000/ ; stop with Ctrl+C
```

`build.sh` installs `environment.yml` (Python 3.12), builds `db.sqlite3`
from `data_import/backup/` and runs the tests. An existing valid `db.sqlite3` is kept. The server is meant for local
use; it binds to 127.0.0.1.

Manual equivalent:

```bash
conda env create -f environment.yml && conda activate pseudoBrowser
python manage.py migrate
python manage.py import_backup data_import/backup
python manage.py runserver
```

## Data

All data live in `db.sqlite3`. The repository ships them as `data_import/backup/`: one gzipped TSV per table and
`manifest.json` with row counts and SHA-256 checksums. The Downloads page serves the same files.

| Task | Command |
| --- | --- |
| Rebuild the database from a backup folder or ZIP | `python manage.py import_backup <folder or .zip> [--replace]` |
| Write the current database to `data_import/backup/` | `python manage.py export_backup [folder]` |
| Load a new R export (`AMG_export_PseudoBrowser_profiles.R`) | `python manage.py import_profiles <export.zip>` |

Imports run in one transaction and stop if any file differs from the manifest. Numbers are written with full
precision, so export → import → export reproduces identical files. After `import_profiles`, run `export_backup`
to refresh the shipped bundle.

Tables are linked by `comparison_id`, `pao1_id` and the guide `identity_key`; blank cells are missing values.
The `metadata` table records the R analysis settings, agreement checks and source-table checksums.

## Settings

Defaults suit local use. A hosted copy must set:

| Variable | Purpose |
| --- | --- |
| `DJANGO_DEBUG=0` | Production mode (static files then need a web server or `collectstatic`) |
| `DJANGO_SECRET_KEY` | Required when debug is off |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated host names |
| `DJANGO_SECURE=1`, `DJANGO_HSTS_SECONDS` | HTTPS redirect, secure cookies and HSTS behind TLS |
| `BROWSER_DB` | Alternative database path |
