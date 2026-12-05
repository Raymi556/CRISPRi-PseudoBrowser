/* Helpers shared by every page: escaping, gene labels, requests, messages, links and CSV views. */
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
    return Array.from(document.getElementById(id).selectedOptions, option => option.value).filter(Boolean);
}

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

function setViewLink(id, params) {
    const link = document.getElementById(id);
    const url = new URL(window.location.pathname, window.location.origin);
    Object.entries(params).forEach(([key, values]) => {
        (Array.isArray(values) ? values : [values]).forEach(value => {
            if (value !== undefined && value !== null && value !== '') url.searchParams.append(key, value);
        });
    });
    link.href = url.href;
    link.hidden = false;
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadViewCsv(filename, rows) {
    if (!rows.length) return;
    const keys = Array.from(new Set(rows.flatMap(row => Object.keys(row))));
    const csvCell = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
    const csv = [
        [...keys, 'dataset_version'].map(csvCell).join(','),
        ...rows.map(row => [...keys.map(key => row[key]), window.BROWSER_DATASET_VERSION].map(csvCell).join(','))
    ].join('\r\n');
    downloadBlob(new Blob([csv], {type: 'text/csv;charset=utf-8'}), filename);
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
