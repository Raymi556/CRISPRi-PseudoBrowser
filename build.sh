#!/usr/bin/env bash
# Create or update the Conda environment, then build db.sqlite3 from data_import/backup.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
source scripts/conda.sh

if conda env list | awk '{print $1}' | grep -qx pseudoBrowser; then
    conda env update -n pseudoBrowser -f environment.yml --prune
else
    conda env create -f environment.yml
fi
conda activate pseudoBrowser

database_ok() {
    python - "$1" <<'PY'
import sqlite3, sys
try:
    db = sqlite3.connect(f'file:{sys.argv[1]}?mode=ro', uri=True)
    ok = db.execute('PRAGMA quick_check').fetchone()[0] == 'ok'
    ok = ok and db.execute('SELECT COUNT(*) FROM downloads_comparison').fetchone()[0] > 0
except sqlite3.Error:
    ok = False
sys.exit(0 if ok else 1)
PY
}

if [[ -f db.sqlite3 ]] && database_ok db.sqlite3; then
    printf '%s\n' "Keeping the existing db.sqlite3."
    python manage.py migrate --noinput
else
    if [[ -f db.sqlite3 ]]; then
        mv db.sqlite3 "db.sqlite3.invalid-$(date +%Y%m%d%H%M%S)"
        printf '%s\n' "The existing db.sqlite3 failed its integrity check and was renamed."
    fi
    rm -f db.sqlite3.pending
    BROWSER_DB=db.sqlite3.pending python manage.py migrate --noinput
    BROWSER_DB=db.sqlite3.pending python manage.py import_backup data_import/backup
    database_ok db.sqlite3.pending
    mv db.sqlite3.pending db.sqlite3
fi

python manage.py test --noinput
printf '%s\n' "Build complete. Start the browser with: ./run_server.sh"
