/* Guides Browser: one row per full-match guide and comparison. */
let guidesRequest = 0;
let guideResults = null;

document.addEventListener('DOMContentLoaded', () => {
    const input = document.getElementById('guides-gene');
    const batch = document.getElementById('guides-batch');
    const comparison = document.getElementById('guides-comparison');
    new GeneAutocomplete(input);
    batch.addEventListener('change', () => {
        Array.from(comparison.options).forEach(option => {
            option.disabled = Boolean(option.value && batch.value && option.dataset.batch !== batch.value);
        });
        if (comparison.selectedOptions[0]?.disabled) comparison.value = '';
    });
    document.getElementById('guides-form').addEventListener('submit', event => {
        event.preventDefault();
        loadGuideResults();
    });
    document.getElementById('guides-download-data').addEventListener('click', downloadGuidesView);
    const params = new URLSearchParams(window.location.search);
    if (!params.has('gene')) return;
    input.value = params.get('gene');
    for (const [key, select] of [['batch', batch], ['condition', comparison]]) {
        const value = params.get(key) || '';
        if (value && !Array.from(select.options).some(option => option.value === value)) {
            return showMessage('guides-error', `Unknown ${key} in this link. Choose a current option.`);
        }
        select.value = value;
    }
    loadGuideResults();
});

function downloadGuidesView() {
    if (!guideResults) return;
    downloadViewCsv('guide_ranking.csv', guideResults.records.map(record => ({
        PAO1_ID: guideResults.PAO1_ID,
        gene_name: guideResults.gene,
        spacer: record.spacer,
        study_score: record.study_score,
        pasteur_score: record.pasteur_score,
        ciao_score: record.ciao_score,
        off_target_n: record.off_target_n,
        adjusted_log2FC: record.lfc_adj,
        mean_abundance_T0: record.mean_abund_50m,
        comparison: record.comparison
    })));
}

function guideRowHtml(record) {
    const number = (value, places) => Number.isFinite(value) ? value.toFixed(places) : 'NA';
    return `<tr>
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
    document.querySelector('#guides-table tbody').innerHTML = data.records.map(guideRowHtml).join('');
    browserDataTable('#guides-table', {
        order: [[1, 'desc']],
        language: {emptyTable: 'No full-match guides measured in this selection.'}
    });
    document.getElementById('guides-context').innerHTML =
        `${geneLabelWithLocus(data.gene, data.PAO1_ID)} · ${escapeBrowserText(data.scope)}`;
    document.getElementById('guides-results').hidden = false;
    document.getElementById('guides-download-data').disabled = !data.records.length;
}

async function loadGuideResults() {
    const requestId = ++guidesRequest;
    hideMessage('guides-error', 'guides-results');
    const gene = document.getElementById('guides-gene').value.trim();
    const batch = document.getElementById('guides-batch').value;
    const condition = document.getElementById('guides-comparison').value;
    if (!gene) return showMessage('guides-error', 'Enter a gene symbol or PAO1 locus ID.');
    try {
        const data = await getBrowserJson(window.GUIDES_DATA_URL, {gene, batch, condition});
        if (requestId !== guidesRequest) return;
        guideResults = data;
        renderGuideResults(data);
        setViewLink('guides-share', {gene: data.PAO1_ID, batch, condition});
    } catch (error) {
        if (requestId === guidesRequest) showMessage('guides-error', error);
    }
}
