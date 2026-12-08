/* Condition Browser: measured effects, frozen calls, and separate recurrence markers. */
let currentData = null;
let volcanoRequest = 0;
let selectedLocus = null;
let volcanoSelection = null;
let highlightAutocomplete = null;

document.addEventListener('DOMContentLoaded', () => {
    const labelCount = document.getElementById('condition-label-count');
    const labelSlider = document.getElementById('condition-label-slider');
    highlightAutocomplete = new GeneAutocomplete(document.getElementById('condition-highlight'),
        {multiple: true, showName: true});
    new CustomSlider(labelSlider, labelCount, {
        min: 1, max: 100, step: 1, defaultValue: 20, storageKey: 'conditionLabelCount'
    });
    document.getElementById('condition-form').addEventListener('submit', event => {
        event.preventDefault();
        loadVolcanoData();
    });
    [labelCount, labelSlider].forEach(element => element.addEventListener('change', () => {
        if (!currentData) return;
        updateVolcanoLabels().catch(error => showMessage('condition-error', error));
    }));
    document.getElementById('condition-download-plot').addEventListener('click', () => {
        try {
            showPlotExportMenu(document.getElementById('condition-plot'), 'volcano_plot');
        } catch (error) {
            showMessage('condition-error', error);
        }
    });
    document.getElementById('condition-table-container').addEventListener('click', event => {
        const locus = event.target.closest('[data-add-locus]')?.dataset.addLocus;
        if (locus) addGenesToCompare([locus], 'condition-add-status');
    });
    if (!window.CONDITION_LINK_ERROR) loadVolcanoData();
});

function criteriaText(data) {
    const rule = data.rule;
    if (!rule) return `${data.condition} · Descriptive comparison; no significance rule for this view.`;
    const counts = Object.entries(data.counts).map(([name, count]) => `${count} ${name}`).join(', ');
    return `${data.condition} · Stouffer p < ${rule.p_cutoff}; median adjusted log₂FC ` +
        `≤ ${rule.lower_lfc.toFixed(2)} or ≥ ${rule.upper_lfc.toFixed(2)}. ${counts || 'No calls'}.`;
}

async function loadVolcanoData() {
    const requestId = ++volcanoRequest;
    const condition = document.getElementById('condition-select').value;
    const highlights = parseGeneList(document.getElementById('condition-highlight').value)
        .map(gene => highlightAutocomplete.resolve(gene));
    currentData = null;
    hideMessage('condition-error', 'condition-plots', 'condition-table-wrapper', 'condition-criteria');
    document.getElementById('condition-warning').textContent = '';
    if (!condition) return showMessage('condition-error', 'Choose a comparison.');
    document.getElementById('condition-loading').hidden = false;
    try {
        const data = await postBrowserJson(window.CONDITION_DATA_URL, {condition, highlight_genes: highlights});
        if (requestId !== volcanoRequest) return;
        currentData = {...data, highlights};
        selectedLocus = null;
        volcanoSelection = null;
        showMessage('condition-criteria', criteriaText(data));
        document.getElementById('condition-warning').textContent = data.warnings.join(' ');
        ['condition-plots', 'condition-table-wrapper'].forEach(id => { document.getElementById(id).hidden = false; });
        await createVolcanoPlot(currentData);
        if (requestId === volcanoRequest) createGenesTable(data.records);
    } catch (error) {
        if (requestId === volcanoRequest) showMessage('condition-error', error);
    } finally {
        if (requestId === volcanoRequest) document.getElementById('condition-loading').hidden = true;
    }
}

function plottedPoints(records) {
    return records.filter(record => Number.isFinite(record.lfc) && Number.isFinite(record.neg_log10_p));
}

function volcanoTrace(rows, name, marker) {
    return {
        x: rows.map(record => record.lfc),
        y: rows.map(record => record.neg_log10_p),
        type: 'scatter',
        mode: 'markers',
        name,
        marker,
        customdata: rows,
        text: rows.map(record => `${geneLabelWithLocus(record.gene_name, record.PAO1_ID)}<br>` +
            `Median adjusted log₂FC: ${record.lfc.toFixed(3)}<br>` +
            `Stouffer p: ${record.p_stouffer.toExponential(2)}<br>` +
            `This comparison: ${callLabel(record.call)}<br>` +
            `T1 recurrence: ${record.recurrence.join(', ') || '—'}`),
        hovertemplate: '%{text}<extra></extra>'
    };
}

async function createVolcanoPlot(data) {
    const plot = document.getElementById('condition-plot');
    const points = plottedPoints(data.records);
    const groups = [
        ['not_significant', 'Not significant', '#777777'],
        [null, 'Not assessed', '#777777'],
        ['depleted', 'Depleted', '#3b82c4'],
        ['enriched', 'Enriched', '#991b1b'],
        ['sensitizing', 'Sensitizing', '#3b82c4'],
        ['protective', 'Protective', '#991b1b']
    ];
    const traces = groups.flatMap(([call, name, color]) => {
        const rows = points.filter(record => record.call === call);
        const size = call && call !== 'not_significant' ? 8 : 5;
        return rows.length ? [volcanoTrace(rows, name, {color, size})] : [];
    });
    for (const [direction, color] of [['sensitizing', '#72adff'], ['protective', '#ff7a86'], ['both', '#ad8bf0']]) {
        const rows = points.filter(record => direction === 'both' ? record.recurrence.length === 2
            : record.recurrence.length === 1 && record.recurrence[0] === direction);
        const marker = {symbol: 'circle-open', color, size: 13, line: {width: 2}};
        if (rows.length) traces.push(volcanoTrace(rows, `Recurrent: ${direction}`, marker));
    }
    const highlights = points.filter(record => record.highlighted);
    const highlightMarker = {symbol: 'diamond-open', color: '#f59e0b', size: 16, line: {width: 2}};
    if (highlights.length) traces.push(volcanoTrace(highlights, 'Highlighted', highlightMarker));
    const line = {color: '#888', width: 1, dash: 'dot'};
    const cutoff = data.rule && -Math.log10(data.rule.p_cutoff);
    const shapes = data.rule ? [
        ...[data.rule.lower_lfc, data.rule.upper_lfc].map(x => ({
            type: 'line', x0: x, x1: x, y0: 0, y1: 1, yref: 'paper', line
        })),
        {type: 'line', x0: 0, x1: 1, xref: 'paper', y0: cutoff, y1: cutoff, line}
    ] : [];
    await newBrowserPlot(plot, traces, {
        title: {text: escapeBrowserText(data.condition), font: {size: 16}},
        xaxis: {title: 'Median adjusted log₂FC', gridcolor: cssVar('--border-color')},
        yaxis: {title: '−log₁₀(Stouffer p)', gridcolor: cssVar('--border-color')},
        shapes,
        margin: {l: 70, r: 35, t: 60, b: 110},
        height: 620,
        legend: {orientation: 'h', y: -0.2}
    });
    // Labels are placed after the axes exist, and again after zooming, so they can avoid each other on screen.
    await updateVolcanoLabels();
    plot.on('plotly_relayout', event => {
        if (Object.keys(event).some(key => /^[xy]axis\.(range|autorange)/.test(key))) {
            updateVolcanoLabels().catch(error => showMessage('condition-error', error));
        }
    });
    // Box or lasso selection limits labels to the selected points; clearing it restores the default labels.
    const relabel = selection => {
        volcanoSelection = selection;
        updateVolcanoLabels().catch(error => showMessage('condition-error', error));
    };
    plot.on('plotly_selected', event => {
        if (event) relabel(new Set(event.points.map(point => point.customdata?.PAO1_ID).filter(Boolean)));
    });
    plot.on('plotly_deselect', () => relabel(null));
    plot.on('plotly_doubleclick', () => relabel(null));
    plot.on('plotly_click', event => {
        const record = event.points[0]?.customdata;
        if (!record || currentData !== data) return;
        selectedLocus = record.PAO1_ID;
        createGenesTable(data.records);
        filterTableFromPlot({tableSelector: '#condition-genes-table', columnIndex: 1,
            value: record.PAO1_ID, label: 'gene', messageId: 'condition-table-filter'});
    });
}

function callLabel(call) {
    if (call === null) return 'Not assessed';
    return call === 'not_significant' ? 'Not significant' : call;
}

function geneRowHtml(record) {
    const query = new URLSearchParams({gene: record.PAO1_ID, condition: currentData.comparison_id});
    const link = `${window.GENE_URL}?${query}`;
    return `<tr>
        <td><a href="${escapeBrowserText(link)}">${geneLabelHtml(record.gene_name, record.PAO1_ID)}</a></td>
        <td>${escapeBrowserText(record.PAO1_ID)}</td>
        <td>${record.lfc?.toFixed(3) ?? 'NA'}</td>
        <td data-order="${record.p_stouffer ?? ''}">${record.p_stouffer?.toExponential(2) ?? 'NA'}</td>
        <td>${escapeBrowserText(callLabel(record.call))}</td>
        <td>${escapeBrowserText(record.recurrence.join(', ') || '—')}</td>
        <td>${escapeBrowserText(record.product_name || '—')}</td>
        <td>
            <button type="button" class="btn btn-secondary btn--tight"
                    data-add-locus="${escapeBrowserText(record.PAO1_ID)}">Add</button>
        </td>
    </tr>`;
}

function createGenesTable(records) {
    const container = document.getElementById('condition-table-container');
    document.getElementById('condition-table-filter').hidden = true;
    destroyDataTable('#condition-genes-table');
    const rows = records.filter(record => record.is_significant || record.highlighted
        || record.PAO1_ID === selectedLocus);
    if (!rows.length) {
        container.innerHTML = '<p class="empty-state">No called or highlighted genes. ' +
            'Click a point to inspect it here.</p>';
        return;
    }
    container.innerHTML = `<p id="condition-add-status" role="status"></p>
        <table id="condition-genes-table" class="table">
            <thead><tr>
                <th>Gene</th><th>PAO1 ID</th><th>Median adjusted log₂FC</th><th>Stouffer p</th>
                <th>This comparison</th><th>T1 recurrence</th><th>Product</th><th>Custom heatmap</th>
            </tr></thead>
            <tbody>${rows.map(geneRowHtml).join('')}</tbody>
        </table>`;
    browserDataTable('#condition-genes-table', {order: [[3, 'asc']]});
}

function volcanoAnnotations(points) {
    const limit = Number(document.getElementById('condition-label-count').value);
    const ranked = rows => rows.slice()
        .sort((a, b) => a.p_stouffer - b.p_stouffer || Math.abs(b.lfc) - Math.abs(a.lfc));
    const called = points.filter(row => row.is_significant && !row.highlighted);
    const selected = volcanoSelection === null
        ? [...points.filter(row => row.highlighted), ...ranked(called).slice(0, limit)]
        : ranked(points.filter(row => volcanoSelection.has(row.PAO1_ID))).slice(0, limit);
    const offsets = placeVolcanoLabels(selected);
    return selected.map((row, index) => ({
        x: row.lfc,
        y: row.neg_log10_p,
        text: geneLabelHtml(row.gene_name, row.PAO1_ID),
        showarrow: true,
        ax: offsets[index].ax,
        ay: offsets[index].ay,
        arrowhead: 0,
        arrowcolor: cssVar('--text-secondary'),
        font: {size: 11}
    }));
}

// Greedy placement in screen pixels: each label, in priority order, takes the nearest position around
// its point that overlaps the fewest already placed labels and labelled points and stays inside the plot.
function placeVolcanoLabels(rows) {
    const layout = document.getElementById('condition-plot')._fullLayout;
    const xa = layout?.xaxis;
    const ya = layout?.yaxis;
    if (!xa?._length || !ya?._length) return rows.map(() => ({ax: 20, ay: -25}));
    const pixel = row => ({x: xa.l2p(row.lfc), y: ya.l2p(row.neg_log10_p)});
    const points = rows.map(pixel);
    const placed = points.map(point => ({x0: point.x - 4, x1: point.x + 4, y0: point.y - 4, y1: point.y + 4}));
    const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
        Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const candidates = [28, 42, 58, 76, 98].flatMap(radius => Array.from({length: 12}, (_, step) => {
        const angle = Math.PI / 2 + step * Math.PI / 6;
        return {ax: Math.round(radius * Math.cos(angle)), ay: Math.round(-radius * Math.sin(angle))};
    }));
    return rows.map((row, index) => {
        const width = String(row.gene_name || row.PAO1_ID).length * 6.5 + 6;
        const height = 15;
        let best = null;
        for (const offset of candidates) {
            const x = points[index].x + offset.ax;
            const y = points[index].y + offset.ay;
            const box = {x0: x - width / 2, x1: x + width / 2, y0: y - height / 2, y1: y + height / 2};
            const outside = (Math.max(0, -box.x0) + Math.max(0, box.x1 - xa._length)) * height +
                (Math.max(0, -box.y0) + Math.max(0, box.y1 - ya._length)) * width;
            const score = placed.reduce((sum, other) => sum + overlap(box, other), outside);
            if (!best || score < best.score) best = {...offset, box, score};
            if (score === 0) break;
        }
        placed.push(best.box);
        return {ax: best.ax, ay: best.ay};
    });
}

async function updateVolcanoLabels() {
    if (!currentData) return;
    await Plotly.relayout('condition-plot', {annotations: volcanoAnnotations(plottedPoints(currentData.records))});
}
