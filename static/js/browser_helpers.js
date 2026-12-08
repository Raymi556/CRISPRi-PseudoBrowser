/* Helpers shared by every page: escaping, gene labels, requests, messages and downloads. */
const LOCUS_PATTERN = /^PA[0-9]+(?:\.[0-9]+)?$/i;

function escapeBrowserText(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

function geneLabelHtml(name, locus) {
    const text = escapeBrowserText(name || locus);
    return name && !LOCUS_PATTERN.test(name) ? `<i>${text}</i>` : text;
}

function geneLabelWithLocus(name, locus) {
    const label = geneLabelHtml(name, locus);
    return name && name !== locus ? `${label} (${escapeBrowserText(locus)})` : label;
}

function parseGeneList(value) {
    return Array.from(new Set(value.split(/[,;\n]+/).map(item => item.trim()).filter(Boolean)));
}

function selectedComparisons(id) {
    return Array.from(document.querySelectorAll(`#${id} .comparison-dialog input:checked`), input => input.value);
}

function renderComparisonChips(picker) {
    const chips = picker.querySelector('.comparison-picker__chips');
    const checked = Array.from(picker.querySelectorAll('.comparison-dialog input:checked'));
    chips.innerHTML = checked.length ? checked.map(input => `<span class="chip">
        ${escapeBrowserText(input.dataset.label)}
        <button type="button" aria-label="Remove ${escapeBrowserText(input.dataset.label)}"
                data-value="${escapeBrowserText(input.value)}">×</button>
    </span>`).join('') : `<span class="form-hint">${escapeBrowserText(chips.dataset.empty)}</span>`;
}

function initComparisonPicker(picker) {
    const dialog = picker.querySelector('.comparison-dialog');
    const inputs = Array.from(dialog.querySelectorAll('input[type="checkbox"]'));
    picker.querySelector('.comparison-picker__add').addEventListener('click', () => dialog.showModal());
    picker.querySelector('.comparison-dialog__done').addEventListener('click', () => dialog.close());
    picker.querySelector('.comparison-dialog__clear').addEventListener('click', () => {
        inputs.filter(input => input.checked).forEach(input => {
            input.checked = false;
            input.dispatchEvent(new Event('change', {bubbles: true}));
        });
    });
    dialog.addEventListener('change', () => renderComparisonChips(picker));
    picker.querySelector('.comparison-picker__chips').addEventListener('click', event => {
        const value = event.target.closest('button')?.dataset.value;
        const input = inputs.find(item => item.value === value);
        if (!input) return;
        input.checked = false;
        input.dispatchEvent(new Event('change', {bubbles: true}));
    });
    renderComparisonChips(picker);
}

document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.comparison-picker').forEach(initComparisonPicker);
});

async function browserJson(response) {
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
        throw new Error(data?.error || `Request failed (${response.status}). Try again or reload the page.`);
    }
    return data;
}

async function getBrowserJson(url, params = {}) {
    return browserJson(await fetch(`${url}?${new URLSearchParams(params)}`));
}

async function postBrowserJson(url, payload) {
    return browserJson(await fetch(url, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-CSRFToken': window.CSRF_TOKEN},
        body: JSON.stringify(payload)
    }));
}

function showMessage(id, message) {
    const box = document.getElementById(id);
    box.textContent = message instanceof Error ? message.message : message;
    box.hidden = false;
}

function hideMessage(...ids) {
    ids.forEach(id => { document.getElementById(id).hidden = true; });
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function addGenesToCompare(genes, statusId) {
    const message = document.getElementById(statusId);
    try {
        const data = await postBrowserJson(window.COMPARE_ADD_URL, {genes});
        message.textContent = `Added ${data.added}; ${data.total_starred} in your Custom heatmap list. ` +
            data.warnings.join(' ');
    } catch (error) {
        message.textContent = error.message;
    }
}
