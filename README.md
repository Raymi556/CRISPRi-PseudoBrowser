# CRISPRi-seq Data Browser

A Django application for exploring CRISPR-interference screening data from *Pseudomonas aeruginosa* PAO1:
gene context, guide-level effects, mismatch repression profiles, condition-wide calls and custom heatmaps.
Citation, funding and credits are on the **About** page.

## Requirements

- Linux or macOS (on Windows, use WSL).
- Conda, which the setup scripts need to create the `pseudoBrowser` environment. We recommend
  [Miniforge](https://github.com/conda-forge/miniforge): it is free, minimal and uses the conda-forge channel by default.
  Any other Conda distribution (Miniconda, Anaconda) also works.
- Git, to clone the repository.

Python and all other dependencies are installed into the environment from `environment.yml`.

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

## Tabs

- **Gene**: pick a gene, a flanking window (bp per side) and one or more comparisons.
  - The chart shows the genes in the region (labels above each block) and every full-match guide's adjusted log₂FC.
    Dashed lines mark each gene's median.
  - Drag to pan or zoom; the region reloads as you move. You can zoom out to three times the original view, and the
    home button or a double-click returns to it.
  - Comparisons hidden by clicking the legend stay hidden while you move around. The legend has one row per comparison,
    with its guides on the left and its median on the right.
  - Click a gene to select it, or a guide to filter the table.
  - **Add gene to heatmap** sends the gene to the Custom heatmap list. **Mismatch guides** opens the Mismatch Data tab
    with the same gene and comparisons.
- **Guides**: full-match guides for one gene in the chosen comparisons, one row per guide and comparison, with
  efficacy scores. A spacer index numbers each distinct spacer so it can be followed across comparisons.
- **Mismatch Data**: guide efficacy versus adjusted log₂FC with the saved R repression profiles
  (up to 12 gene × comparison panels).
- **Condition**: volcano plot with the study's comparison-specific calls and recurrent hits.
  - Highlight genes by name.
  - Choose how many top hits to label (1–100) with the slider or number box. Labels are placed so they avoid each other
    where possible, and are placed again after zooming.
  - Box or lasso selection labels only the selected points.
- **Custom heatmap**: a gene list per browser session, filled in three ways:
  - by typing a gene (with autocomplete) and pressing Enter or **Add gene**;
  - from the Gene and Condition tabs;
  - from an annotation term (see below).

  Each gene is shown with an × to remove it. Next to the list, choose comparisons (none means all), optionally show
  each cell's Stouffer p, and press **Generate heatmap**. The clustered heatmap (up to 750 genes) appears below.

  Under **Add genes by pathway or function**, choose an annotation source (Gene Ontology by default, KEGG or COG).
  Search its table, press an accession to list the term's genes, tick them, then press **Add selected genes**.
- **Downloads**: every database table as TSV, and a complete backup ZIP.

### Shared controls

- **Comparisons** (Gene, Guides, Mismatch Data, Custom heatmap): selected comparisons are listed with an × to remove
  each one. **Select comparisons** opens a dialog with three columns of checkboxes (untreated fitness, antibiotic
  versus matched untreated, other). Nothing is selected by default. Gene, Guides and Mismatch Data need at least one
  comparison; the Custom heatmap uses all of them when none is selected.
- **Gene names**: autocomplete fields insert the gene name, or the PAO1 ID if there is none. The chosen locus is
  still the one searched, so ambiguous names are not re-resolved.
- **Download plot**: opens a dialog to choose PNG, JPEG or PDF, a quality (150, 300 or 600 dpi; the default is 300)
  and a white background (on by default). Images are 180 mm wide.
  - PNG and JPEG are drawn as images at the chosen dpi.
  - PDF is vector: Plotly's SVG is converted with jsPDF and svg2pdf.js, using the bundled Noto Sans fonts in
    `static/vendor/`.
- **Tables**: DataTables with a search box, per-column search where shown, and Copy/Excel buttons.

### Front end

Styles are in `static/css/main.css`. Colours, spacing, font sizes and weights are CSS variables in `:root`, and
charts read the same variables, so they follow the page theme. Shared scripts are in `static/js/`:
- `browser_helpers.js`: requests, messages, gene labels and the comparison picker;
- `browser_plots.js`: Plotly setup and plot downloads;
- `browser_tables.js`: DataTables setup;
- `gene_autocomplete.js` and `custom_slider.js`: the gene autocomplete and the slider with its number box.

Each tab has its own script alongside these.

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
