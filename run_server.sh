#!/usr/bin/env bash
# Start the browser for local use at http://127.0.0.1:8000/.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
if [[ "${CONDA_DEFAULT_ENV:-}" != pseudoBrowser ]]; then
    source scripts/conda.sh
    conda activate pseudoBrowser
fi
if [[ ! -f db.sqlite3 ]]; then
    printf '%s\n' "Database not found. Run bash build.sh first." >&2
    exit 1
fi
python manage.py migrate --noinput
printf '%s\n' "Open: http://127.0.0.1:8000/  (stop with Ctrl+C)"
python manage.py runserver 127.0.0.1:8000
