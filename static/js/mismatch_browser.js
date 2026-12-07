/* Mismatch Data: saved R repression–fitness profiles, one panel per gene × comparison. */
let mismatchData = [];
let mismatchRequest = 0;
let mismatchSelection = null;

// One legend serves the full grid and is included once in image exports.
const MISMATCH_LEGEND = [
    {name: 'Guides', color: '#999', marker: true, description: 'colour denotes the parent-guide score'},
    {name: 'Binned median', color: '#a0a0a0', line: true, marker: true,
        description: 'median adjusted log₂FC in each efficacy bin'},
    {name: 'R fit', color: '#eee', line: true, description: 'saved fitted response'},
    {name: 'Sev', color: '#dc2626', line: true, dash: 'dashdot', description: 'median full-match adjusted log₂FC'},
    {name: 'Sens', color: '#eab308', line: true, dash: 'dot',
        description: 'efficacy threshold for a sustained log₂FC ≤ −1'},
    {name: 'Prot', color: '#f97316', line: true, dash: 'dot',
        description: 'efficacy threshold for a sustained log₂FC ≥ +2'},
    {name: 'EK₅₀', color: '#b84ee1', line: true, dash: 'dot',
        description: 'efficacy giving half the fitted Emax relative to zero'},
    {name: 'Emax', color: '#38bdf8', line: true, dash: 'dash', description: 'fitted adjusted log₂FC at efficacy 1'}
];

document.addEventListener('DOMContentLoaded', () => {
    const input = document.getElementById('mismatch-gene');
    new GeneAutocomplete(input, {multiple: true});
    input.addEventListener('input', updateMismatchCount);
    document.getElementById('mismatch-comparisons').addEventListener('change', updateMismatchCount);
    document.getElementById('mismatch-columns').addEventListener('change', () => {
        applyMismatchColumns();
        updateMismatchLink();
    });
    document.getElementById('mismatch-form').addEventListener('submit', event => {
        event.preventDefault();
        loadMismatchData();
    });
    document.getElementById('mismatch-download-plot').addEventListener('click', downloadMismatchPlot);
    document.getElementById('mismatch-download-data').addEventListener('click', downloadMismatchView);
    document.getElementById('mismatch-table-select').addEventListener('change', event => {
        selectMismatchTable(Number(event.target.value));
    });
    renderMismatchLegend();
    updateMismatchCount();
    if (window.MISMATCH_AUTO_SUBMIT) loadMismatchData();
});

function panelPlot(index) {
    return document.getElementById(`mismatch-panel-${index}-plot`);
}

function downloadMismatchPlot() {
    const grid = document.getElementById('mismatch-plot');
    try {
        showPlotExportMenu(mismatchData.map(({index}) => panelPlot(index)), 'mismatch_profiles', {
            columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
            legend: MISMATCH_LEGEND,
            narrowXAxisTitle: 'Predicted relative<br>guide efficacy'
        });
    } catch (error) {
        showMessage('mismatch-error', error);
    }
}

function downloadMismatchView() {
    downloadViewCsv('mismatch_view.csv', mismatchData.flatMap(({data}) => data.records.map(record => ({
        ...record,
        comparison_id: data.comparison_id,
        severity: data.summary.severity,
        sensitivity: data.summary.sensitivity,
        protection: data.summary.protection,
        EK50: data.summary.ek50,
        Emax: data.summary.emax
    }))));
}

function applyMismatchColumns() {
    const container = document.getElementById('mismatch-plot');
    const selected = document.getElementById('mismatch-columns').value;
    const columns = Math.min(Number(selected), container.children.length || 1);
    container.style.gridTemplateColumns = selected === 'auto' ? '' : `repeat(${columns}, minmax(0, 1fr))`;
    mismatchData.forEach(({index}) => {
        if (panelPlot(index)?.data) Plotly.Plots.resize(panelPlot(index));
    });
}

function updateMismatchLink() {
    if (!mismatchSelection) return;
    setViewLink('mismatch-share', {
        gene: mismatchSelection.genes.join(', '),
        condition: mismatchSelection.conditions,
        columns: document.getElementById('mismatch-columns').value
    });
}

function renderMismatchLegend() {
    const container = document.getElementById('mismatch-legend');
    container.replaceChildren(...MISMATCH_LEGEND.map(item => {
        const entry = document.createElement('div');
        const swatch = svgElement('svg', {width: 30, height: 16, viewBox: '0 0 30 16'});
        appendLegendSwatch(swatch, item, 0, 8, false);
        const label = document.createElement('span');
        label.textContent = `${item.name}: ${item.description}.`;
        entry.append(swatch, label);
        return entry;
    }));
}

function parentSpacer(record) {
    return record.type === 'perfect' ? record.spacer : record.original;
}

function formatMetric(value) {
    return Number.isFinite(value) ? value.toFixed(2) : 'NA';
}

function updateMismatchCount() {
    const genes = parseGeneList(document.getElementById('mismatch-gene').value);
    const conditions = selectedComparisons('mismatch-comparisons');
    const count = genes.length * conditions.length;
    document.getElementById('mismatch-panel-count').textContent = `${count} requested panels (maximum 12).`;
    return {genes, conditions, count};
}

async function loadMismatchData() {
    const requestId = ++mismatchRequest;
    const {genes, conditions, count} = updateMismatchCount();
    hideMessage('mismatch-error');
    if (!genes.length || !conditions.length || count > 12) {
        return showMessage('mismatch-error', 'Select genes and comparisons for 1–12 panels.');
    }
    document.getElementById('mismatch-loading').hidden = false;
    document.getElementById('mismatch-results').hidden = true;
    try {
        const response = await postBrowserJson(window.MISMATCH_DATA_URL, {genes, conditions});
        if (requestId !== mismatchRequest) return;
        document.getElementById('mismatch-results').hidden = false;
        mismatchSelection = {genes, conditions};
        updateMismatchLink();
        await renderMismatchPanels(response.panels, requestId);
    } catch (error) {
        if (requestId === mismatchRequest) showMessage('mismatch-error', error);
    } finally {
        if (requestId === mismatchRequest) document.getElementById('mismatch-loading').hidden = true;
    }
}

function panelHtml(panel, index) {
    if (panel.error) {
        return `<div class="mismatch-panel">
            <h3>${escapeBrowserText(panel.gene_input)} · ${escapeBrowserText(panel.condition)}</h3>
            <p class="message message-error">${escapeBrowserText(panel.error)}</p>
        </div>`;
    }
    const {gene, PAO1_ID, condition} = panel.data;
    return `<div class="mismatch-panel">
        <h3>${geneLabelWithLocus(gene, PAO1_ID)} · ${escapeBrowserText(condition)}</h3>
        <div id="mismatch-panel-${index}-plot"></div>
    </div>`;
}

function mismatchRowHtml(row) {
    return `<tr>
        <td>${geneLabelHtml(row.gene_name, row.PAO1_ID)}</td>
        <td>${escapeBrowserText(row.PAO1_ID)}</td>
        <td>${escapeBrowserText(row.spacer)}</td>
        <td>${row.type === 'perfect' ? 'Full-match' : 'Mismatch'}</td>
        <td>${escapeBrowserText(parentSpacer(row))}</td>
        <td>${formatMetric(row.y_pred)}</td>
        <td>${formatMetric(row['LFC.adj'])}</td>
    </tr>`;
}

function mismatchTableHtml({data, index}) {
    const id = `mismatch-panel-${index}`;
    return `<div id="${id}-table">
        <div id="${id}-filter" class="table-filter-message" hidden></div>
        <table id="${id}-data" class="table">
            <thead><tr>
                <th>Gene</th><th>PAO1 ID</th><th>Guide</th><th>Type</th><th>Parent</th>
                <th>Predicted efficacy</th><th>Adjusted log₂FC</th>
            </tr></thead>
            <tbody>${data.records.map(mismatchRowHtml).join('')}</tbody>
        </table>
    </div>`;
}

async function renderMismatchPanels(panels, requestId) {
    mismatchData.forEach(({index}) => destroyDataTable(`#mismatch-panel-${index}-data`));
    mismatchData = panels.flatMap((panel, index) => panel.data ? [{data: panel.data, index}] : []);
    const container = document.getElementById('mismatch-plot');
    container.className = 'mismatch-panel-grid' + (panels.length === 1 ? ' mismatch-panel-grid--single' : '');
    container.innerHTML = panels.map(panelHtml).join('');
    const select = document.getElementById('mismatch-table-select');
    select.innerHTML = mismatchData.map(({data, index}) =>
        `<option value="${index}">${escapeBrowserText(data.gene)} · ${escapeBrowserText(data.condition)}</option>`
    ).join('');
    document.getElementById('mismatch-table').innerHTML = mismatchData.map(mismatchTableHtml).join('');
    mismatchData.forEach(({index}) => browserDataTable(`#mismatch-panel-${index}-data`, {
        order: [[5, 'asc']], layout: {topStart: 'buttons', topEnd: 'search'}
    }));
    if (mismatchData.length) selectMismatchTable(mismatchData[0].index);
    applyMismatchColumns();
    for (const {data, index} of mismatchData) {
        if (requestId !== mismatchRequest) return;
        await renderMismatchPanel(data, index, panels.length === 1);
    }
}

function selectMismatchTable(index) {
    document.querySelectorAll('#mismatch-table > div').forEach(div => {
        div.hidden = div.id !== `mismatch-panel-${index}-table`;
    });
}

function guideTraces(records) {
    return [true, false].flatMap(scored => {
        const rows = records.filter(row => Number.isFinite(row.parent_score) === scored);
        if (!rows.length) return [];
        return [{
            type: 'scatter',
            mode: 'markers',
            name: scored ? 'Guides' : 'Unscored parent',
            x: rows.map(row => row.y_pred),
            y: rows.map(row => row['LFC.adj']),
            customdata: rows,
            marker: {
                size: 7, opacity: 0.45, color: scored ? rows.map(row => row.parent_score) : '#999',
                colorscale: [[0, '#7182ac'], [0.5, '#eee'], [1, '#991b3b']], cmin: -1, cmax: 2
            },
            text: rows.map(row => `Guide: ${escapeBrowserText(row.spacer)}<br>` +
                `Parent: ${escapeBrowserText(parentSpacer(row))}<br>` +
                (row.type === 'perfect' ? 'Full-match' : 'Mismatch')),
            hovertemplate: '%{text}<br>Predicted efficacy: %{x:.3f}<br>Adjusted log₂FC: %{y:.3f}<extra></extra>'
        }];
    });
}

function descriptorShapes(metrics) {
    // Prot replaces Sens when a protection estimate exists; missing estimates stay missing.
    const hasProtection = Number.isFinite(metrics.protection);
    const threshold = hasProtection ? metrics.protection : metrics.sensitivity;
    const horizontal = (y, color, dash, width = 1) => ({type: 'line', xref: 'paper', x0: 0, x1: 1,
        y0: y, y1: y, line: {color, width, dash}});
    const vertical = (x, color) => ({type: 'line', x0: x, x1: x, yref: 'paper', y0: 0, y1: 1,
        line: {color, width: 1.5, dash: 'dot'}});
    const shapes = [];
    if (Number.isFinite(metrics.severity)) shapes.push(horizontal(metrics.severity, '#dc2626', 'dashdot'));
    if (Number.isFinite(metrics.emax)) shapes.push(horizontal(metrics.emax, '#38bdf8', 'dash', 1.5));
    if (Number.isFinite(threshold)) shapes.push(vertical(threshold, hasProtection ? '#f97316' : '#eab308'));
    if (Number.isFinite(metrics.ek50)) shapes.push(vertical(metrics.ek50, '#b84ee1'));
    const labels = [
        `Sev=${formatMetric(metrics.severity)}`,
        hasProtection ? `Prot=${formatMetric(metrics.protection)}` : `Sens=${formatMetric(metrics.sensitivity)}`,
        `EK₅₀=${formatMetric(metrics.ek50)}`,
        `Emax=${formatMetric(metrics.emax)}`
    ];
    return {shapes, labels};
}

async function renderMismatchPanel(data, index, single) {
    const plot = panelPlot(index);
    const traces = guideTraces(data.records);
    traces.push({
        x: data.bins.map(row => row.y_pred),
        y: data.bins.map(row => row.med_LFC),
        type: 'scatter',
        mode: 'lines+markers',
        name: 'Binned median',
        line: {color: '#a0a0a0', width: 1},
        marker: {color: '#fff', line: {color: '#444', width: 1}, size: data.bins.map(row => 3 + Math.sqrt(row.n) * 2)}
    });
    if (data.predicted.length) {
        traces.push({
            x: data.predicted.map(row => row.dose),
            y: data.predicted.map(row => row.p),
            type: 'scatter',
            mode: 'lines',
            name: 'R fit',
            line: {color: '#eee', width: 2}
        });
    }
    const {shapes, labels} = descriptorShapes(data.summary);
    await newBrowserPlot(plot, traces, {
        xaxis: {title: 'Predicted relative guide efficacy', range: [0.025, 1.035], gridcolor: cssVar('--border-color')},
        yaxis: {title: 'Adjusted log₂FC', gridcolor: cssVar('--border-color')},
        shapes,
        annotations: [{
            xref: 'paper', yref: 'paper', x: 0.02, y: 0.04, xanchor: 'left', yanchor: 'bottom',
            text: labels.join('<br>'), align: 'left', showarrow: false,
            bgcolor: 'rgba(26,26,26,0.9)', bordercolor: '#888', borderpad: 5
        }],
        height: single ? 440 : 460,
        margin: {l: 62, r: 20, t: 15, b: 60},
        showlegend: false,
        hovermode: 'closest'
    });
    plot._exportTitle = `${geneLabelHtml(data.gene, data.PAO1_ID)} · ${escapeBrowserText(data.condition)}`;
    plot.on('plotly_click', event => {
        const row = event.points[0]?.customdata;
        if (!row) return;
        document.getElementById('mismatch-table-select').value = index;
        selectMismatchTable(index);
        filterTableFromPlot({tableSelector: `#mismatch-panel-${index}-data`, columnIndex: 4,
            value: parentSpacer(row), label: 'parent guide', messageId: `mismatch-panel-${index}-filter`});
    });
}
