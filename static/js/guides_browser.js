/* Guides Browser: one row per full-match guide and comparison. */
let guidesRequest = 0;
let guidesAutocomplete = null;

document.addEventListener('DOMContentLoaded', () => {
    guidesAutocomplete = new GeneAutocomplete(document.getElementById('guides-gene'), {showName: true});
    document.getElementById('guides-form').addEventListener('submit', event => {
        event.preventDefault();
        loadGuideResults();
    });
});

function guideRowHtml(record, spacerIndex) {
    const number = (value, places) => Number.isFinite(value) ? value.toFixed(places) : 'NA';
    return `<tr>
        <td>${spacerIndex.get(record.spacer)}</td>
        <td><code class="code-chip">${escapeBrowserText(record.spacer)}</code></td>
        <td>${number(record.study_score, 3)}</td>
        <td>${number(record.pasteur_score, 3)}</td>
        <td>${number(record.ciao_score, 3)}</td>
        <td>${escapeBrowserText(record.off_target_n ?? 'NA')}</td>
        <td>${number(record.lfc_adj, 3)}</td>
        <td>${number(record.mean_abund_50m, 0)}</td>
        <td>${escapeBrowserText(record.comparison)}</td>
    </tr>`;
}

function renderGuideResults(data) {
    destroyDataTable('#guides-table');
    const spacers = [...new Set(data.records.map(record => record.spacer))].sort();
    const spacerIndex = new Map(spacers.map((spacer, index) => [spacer, index + 1]));
    document.querySelector('#guides-table tbody').innerHTML =
        data.records.map(record => guideRowHtml(record, spacerIndex)).join('');
    browserDataTable('#guides-table', {
        order: [[2, 'desc']],
        language: {emptyTable: 'No full-match guides measured in this selection.'}
    });
    document.getElementById('guides-context').innerHTML =
        `${geneLabelWithLocus(data.gene, data.PAO1_ID)} · ${escapeBrowserText(data.scope)}`;
    document.getElementById('guides-results').hidden = false;
}

async function loadGuideResults() {
    const requestId = ++guidesRequest;
    hideMessage('guides-error', 'guides-results');
    const gene = guidesAutocomplete.resolve(document.getElementById('guides-gene').value.trim());
    const conditions = selectedComparisons('guides-comparison');
    if (!gene) return showMessage('guides-error', 'Enter a gene symbol or PAO1 locus ID.');
    if (!conditions.length) return showMessage('guides-error', 'Choose at least one comparison.');
    const params = new URLSearchParams({gene});
    conditions.forEach(condition => params.append('condition', condition));
    try {
        const data = await browserJson(await fetch(`${window.GUIDES_DATA_URL}?${params}`));
        if (requestId !== guidesRequest) return;
        renderGuideResults(data);
    } catch (error) {
        if (requestId === guidesRequest) showMessage('guides-error', error);
    }
}
