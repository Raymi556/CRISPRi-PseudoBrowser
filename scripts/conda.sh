# Sourced by build.sh and run_server.sh to make `conda activate` available.
if command -v conda >/dev/null 2>&1; then
    conda_base="$(conda info --base)"
else
    for candidate in "$HOME/miniforge3" "$HOME/miniconda3" "$HOME/anaconda3" /opt/conda; do
        if [[ -f "$candidate/etc/profile.d/conda.sh" ]]; then
            conda_base="$candidate"
            break
        fi
    done
fi
if [[ -z "${conda_base:-}" || ! -f "$conda_base/etc/profile.d/conda.sh" ]]; then
    printf '%s\n' "Error: Conda installation was not found." >&2
    exit 1
fi
# shellcheck source=/dev/null
source "$conda_base/etc/profile.d/conda.sh"
