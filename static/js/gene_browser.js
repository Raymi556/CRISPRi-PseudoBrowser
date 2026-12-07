/* Gene Browser: genomic context, guide-level effects and per-gene medians for selected comparisons. */
const COMPARISON_COLORS = [
    '#dc2626', '#2563eb', '#16a34a', '#ea580c', '#0891b2', '#4f46e5', '#9333ea', '#db2777', '#ca8a04'
];
let currentData = null;
let geneRequest = 0;
let geneRangeTimer = null;
const hiddenTraces = new Set();
let originalRegion = null;
let mismatchUrl = '';

document.addEventListener('DOMContentLoaded', () => {
    const windowInput = document.getElementById('gene-window-input');
    document.getElementById('gene-form').addEventListener('submit', event => {
        event.preventDefault();
        loadGeneData();
    });
    new GeneAutocomplete(document.getElementById('gene-input'));
    new CustomSlider(document.getElementById('gene-window-slider'), windowInput, {
        min: window.GENE_MIN_WINDOW,
        max: window.GENE_MAX_WINDOW,
        step: 1000,
        inputStep: 1,
        defaultValue: Number(windowInput.value),
        storageKey: 'geneWindowSize',
        useSavedValue: !window.GENE_AUTO_SUBMIT
    });
    document.getElementById('gene-download-plot').addEventListener('click', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
            await exportPlotImages([document.getElementById('gene-plot')], 'gene_plot', 'png', true);
        } catch (error) {
            showMessage('gene-error', error);
        } finally {
            button.disabled = false;
        }
    });
    document.getElementById('gene-mismatch-link').addEventListener('click', () => {
        if (mismatchUrl) window.location.href = mismatchUrl;
    });
    document.getElementById('gene-add-compare').addEventListener('click', () => {
        if (currentData) addGenesToCompare([currentData.target_gene.PAO1_ID], 'gene-action-status');
    });
    if (window.GENE_AUTO_SUBMIT) loadGeneData();
});

function eventRange(event) {
    const range = event['xaxis.range'] || event['xaxis2.range'];
    return [
        Number(range?.[0] ?? event['xaxis.range[0]'] ?? event['xaxis2.range[0]']),
        Number(range?.[1] ?? event['xaxis.range[1]'] ?? event['xaxis2.range[1]'])
    ];
}

function resetGeneView() {
    if (originalRegion) loadGeneData({region_start: originalRegion.start, region_end: originalRegion.end});
}

async function loadGeneData(region = null) {
    clearTimeout(geneRangeTimer);
    const requestId = ++geneRequest;
    // Panning keeps the current gene, window and comparisons; a new search reads the form.
    const panning = Boolean(region && currentData);
    const gene = panning ? currentData.target_gene.PAO1_ID : document.getElementById('gene-input').value.trim();
    const windowSize = panning ? currentData.windowSize : Number(document.getElementById('gene-window-input').value);
    const conditions = panning ? currentData.comparisons.map(row => row.id) : selectedComparisons('gene-comparisons');
    hideMessage('gene-loading', 'gene-error');
    if (!gene) return showMessage('gene-error', 'Enter a gene symbol or PAO1 locus ID.');
    if (!Number.isInteger(windowSize) || windowSize < window.GENE_MIN_WINDOW || windowSize > window.GENE_MAX_WINDOW) {
        return showMessage('gene-error', 'Enter a valid flanking window in base pairs.');
    }
    if (!conditions.length) return showMessage('gene-error', 'Choose at least one comparison.');
    if (!panning) hiddenTraces.clear();
    document.getElementById('gene-loading').hidden = false;
    try {
        const data = await postBrowserJson(window.GENE_DATA_URL, {gene, window: windowSize, conditions, ...region});
        if (requestId !== geneRequest) return;
        currentData = {...data, windowSize};
        if (!panning) originalRegion = data.region;
        showGeneSummary(data, conditions);
        await createGenePlot(data.genes, data.guides, data.region);
        if (requestId !== geneRequest) return;
        createGuidesTable(data.guides);
        if (!panning) {
            filterTableFromPlot({
                tableSelector: '#gene-guides-table', columnIndex: 1, value: data.target_gene.PAO1_ID,
                label: 'gene', messageId: 'gene-table-filter', scroll: false
            });
        }
    } catch (error) {
        if (requestId === geneRequest) showMessage('gene-error', error);
    } finally {
        if (requestId === geneRequest) document.getElementById('gene-loading').hidden = true;
    }
}

function showGeneSummary(data, conditions) {
    const locus = data.target_gene.PAO1_ID;
    const measured = new Set(data.guides.filter(guide => guide.PAO1_ID === locus).map(guide => guide.spacer));
    document.getElementById('gene-context').textContent =
        `${data.region.start.toLocaleString()}–${data.region.end.toLocaleString()} bp · ` +
        `${measured.size} measured full-match guides for ${locus} · ` +
        data.comparisons.map(row => row.label).join('; ');
    document.getElementById('gene-action-status').textContent = '';
    const params = new URLSearchParams({gene: locus});
    conditions.forEach(condition => params.append('condition', condition));
    mismatchUrl = `${window.MISMATCH_URL}?${params}`;
    displayGeneInfo(data.target_gene, data.mh_consensus);
    document.getElementById('gene-plots').hidden = false;
    document.getElementById('gene-table-wrapper').hidden = false;
}

function scheduleGeneRangeLoad(start, end) {
    if (!currentData) return;
    clearTimeout(geneRangeTimer);
    geneRangeTimer = setTimeout(() => loadGeneData({
        region_start: Math.round(start), region_end: Math.round(end)
    }), 250);
}

function displayGeneInfo(gene, consensus) {
    const row = (label, value) =>
        `<tr><td class="gene-info-label">${label}</td><td class="gene-info-value">${value}</td></tr>`;
    const rows = [
        row('PAO1 ID', escapeBrowserText(gene.PAO1_ID)),
        row('Gene name', geneLabelHtml(gene.gene_name, gene.PAO1_ID)),
        row('Location', `${gene.start.toLocaleString()}–${gene.end.toLocaleString()}`),
        row('Strand', gene.strand === '+' ? 'Forward (+)' : 'Reverse (-)'),
        row('Product', escapeBrowserText(gene.product_name || '—')),
        row('Operon', escapeBrowserText(gene.operon || '—'))
    ];
    if (gene.TU && gene.TU !== gene.operon) rows.push(row('Transcriptional unit (TU)', escapeBrowserText(gene.TU)));
    const content = document.getElementById('gene-info-content');
    content.innerHTML = `<table class="gene-info-table">${rows.join('')}</table>`;
    if (consensus && [consensus.severity, consensus.sensitivity, consensus.ek50].some(value => value !== null)) {
        const metric = (value, n) => value === null ? 'NA' : `${value.toFixed(2)} (${n} batches)`;
        const note = document.createElement('p');
        note.className = 'form-hint';
        note.textContent = 'Four-batch MH T1 consensus: ' +
            `severity ${metric(consensus.severity, consensus.n_severity)}, ` +
            `sensitivity ${metric(consensus.sensitivity, consensus.n_sensitivity)}, ` +
            `EK₅₀ ${metric(consensus.ek50, consensus.n_ek50)}.`;
        content.appendChild(note);
    }
    document.getElementById('gene-info-card').hidden = false;
}

async function createGenePlot(genes, guides, region) {
    const plot = document.getElementById('gene-plot');
    const geneLayer = buildGeneContextLayer(genes);
    const center = (region.start + region.end) / 2;
    const note = (text, y, xref) => ({x: center, y, xref, yref: 'paper', text, showarrow: false,
        font: {size: 12, color: cssVar('--text-secondary')}});
    const annotations = [...geneLayer.annotations];
    if (!genes.length) annotations.push(note('No genes in this region', 0.84, 'x2'));
    if (!guides.length) annotations.push(note('No guide data available for the selected comparisons', 0.28, 'x'));
    const axis = {color: cssVar('--text-secondary'), gridcolor: cssVar('--border-color')};
    const bottom = 110 + 20 * currentData.comparisons.length;
    const spots = buildLfcTraces(guides);
    const medians = buildGeneMedianTraces(genes);
    const traces = currentData.comparisons.flatMap(row => [spots.get(row.label), ...medians.get(row.label)]);
    await newBrowserPlot(plot, [...traces, ...geneLayer.traces], {
        xaxis: {...axis, range: [region.start, region.end], title: 'Genomic position (bp)', anchor: 'y'},
        yaxis: {...axis, title: 'Adjusted log₂FC', zerolinecolor: cssVar('--text-secondary'), zerolinewidth: 1.5, domain: [0, 0.62]},
        xaxis2: {...axis, range: [region.start, region.end], matches: 'x', showticklabels: false, anchor: 'y2'},
        yaxis2: {range: [0, 1], showticklabels: false, showgrid: false, zeroline: false, domain: [0.7, 1]},
        legend: {x: 0, y: -0.2, xanchor: 'left', yanchor: 'top', orientation: 'h', traceorder: 'normal',
            entrywidth: 0.45, entrywidthmode: 'fraction', bgcolor: cssVar('--input-bg'), bordercolor: cssVar('--border-color'),
            borderwidth: 0.8},
        shapes: geneLayer.shapes,
        annotations,
        margin: {t: 20, b: bottom, l: 60, r: 20},
        height: 500 + bottom,
        hovermode: 'closest',
        dragmode: 'pan'
    }, {
        modeBarButtonsToRemove: ['select2d', 'lasso2d', 'toImage', 'autoScale2d', 'resetScale2d'],
        modeBarButtonsToAdd: [{name: 'Reset view', icon: Plotly.Icons.home, click: resetGeneView}],
        doubleClick: 'reset'
    });
    plot.on('plotly_doubleclick', resetGeneView);
    plot.on('plotly_relayout', event => {
        const [start, end] = eventRange(event);
        if (!Number.isFinite(start) || !Number.isFinite(end)) return;
        const maxSpan = 3 * (originalRegion.end - originalRegion.start);
        if (end - start > maxSpan) {
            const clampedStart = Math.round((start + end - maxSpan) / 2);
            Plotly.relayout(plot, {'xaxis.range': [clampedStart, clampedStart + maxSpan]});
            return;
        }
        const moved = start !== currentData.region.start || end !== currentData.region.end;
        if (moved) scheduleGeneRangeLoad(start, end);
    });
    plot.on('plotly_restyle', () => {
        hiddenTraces.clear();
        plot.data.filter(trace => trace.visible === 'legendonly').forEach(trace => hiddenTraces.add(trace.name));
    });
    plot.on('plotly_clickannotation', event => selectGeneFromRegion(genes[event.index]));
    plot.on('plotly_click', event => {
        const point = event.points[0];
        if (!point?.customdata) return;
        if (point.data.name === 'Genes') return selectGeneFromRegion(point.customdata);
        filterTableFromPlot({
            tableSelector: '#gene-guides-table', columnIndex: 3, value: point.customdata.spacer,
            label: 'guide spacer', messageId: 'gene-table-filter'
        });
    });
}

function buildGeneMedianTraces(genes) {
    const geneById = new Map(genes.map(gene => [gene.PAO1_ID, gene]));
    const style = condition => ({
        mode: 'lines',
        type: 'scatter',
        name: `${condition} median`,
        legendgroup: `median-${condition}`,
        visible: hiddenTraces.has(`${condition} median`) ? 'legendonly' : true,
        line: {color: comparisonColor(condition), width: 2, dash: 'dash'}
    });
    const traces = new Map(currentData.comparisons.map(row =>
        [row.label, [{...style(row.label), x: [null], y: [null], hoverinfo: 'skip'}]]));
    (currentData.gene_median_lfc || []).forEach(entry => {
        const gene = geneById.get(entry.PAO1_ID);
        if (!gene || entry.median_lfc === null || !traces.has(entry.condition)) return;
        traces.get(entry.condition).push({
            ...style(entry.condition),
            x: [gene.start, gene.end],
            y: [entry.median_lfc, entry.median_lfc],
            showlegend: false,
            hovertemplate: `<b>${escapeBrowserText(entry.condition)} median</b><br>` +
                `Gene: ${geneLabelHtml(entry.gene_name, entry.PAO1_ID)}<br>` +
                `Range: ${gene.start.toLocaleString()}–${gene.end.toLocaleString()}<br>` +
                'Median adjusted log₂FC: %{y:.3f}<extra></extra>'
        });
    });
    return traces;
}

function buildGeneContextLayer(genes) {
    const shapes = [];
    const annotations = [];
    // Invisible markers make each gene clickable and hoverable at its start, centre and end.
    const geneTrace = {
        x: [], y: [], customdata: [], text: [],
        mode: 'markers', type: 'scatter', name: 'Genes', showlegend: false, xaxis: 'x2', yaxis: 'y2',
        marker: {size: 26, color: 'rgba(0,0,0,0)'},
        hovertemplate: '%{text}<br>Click to select<extra></extra>'
    };
    const fontFamily = getComputedStyle(document.body).fontFamily;
    genes.forEach(gene => {
        const y = 0.3;
        const half = 0.15;
        const fill = 'rgba(156, 163, 175, 0.35)';
        const line = {color: '#9ca3af', width: 1};
        const arrow = Math.min((gene.end - gene.start) * 0.1, 200);
        const [tip, base] = gene.strand === '+' ? [gene.end, gene.end - arrow] : [gene.start, gene.start + arrow];
        shapes.push({type: 'rect', x0: gene.start, x1: gene.end, y0: y - half, y1: y + half,
            xref: 'x2', yref: 'y2', fillcolor: fill, line, layer: 'below'});
        shapes.push({type: 'path', path: `M ${base} ${y - half} L ${tip} ${y} L ${base} ${y + half}`,
            xref: 'x2', yref: 'y2', fillcolor: fill, line, layer: 'below'});
        const label = geneLabelHtml(gene.gene_name, gene.PAO1_ID);
        annotations.push({
            x: (gene.start + gene.end) / 2, y: y + half, yanchor: 'bottom', yshift: 4, xref: 'x2', yref: 'y2',
            text: gene.is_target ? `<b>${label}</b>` : label,
            captureevents: true, showarrow: false, textangle: 90,
            font: {size: gene.is_target ? 15 : 10, color: cssVar('--text-primary'), family: fontFamily}
        });
        [gene.start, (gene.start + gene.end) / 2, gene.end].forEach(position => {
            geneTrace.x.push(position);
            geneTrace.y.push(y);
            geneTrace.customdata.push(gene);
            geneTrace.text.push(geneLabelWithLocus(gene.gene_name, gene.PAO1_ID));
        });
    });
    return {shapes, annotations, traces: genes.length ? [geneTrace] : []};
}

function selectGeneFromRegion(gene) {
    if (!gene?.PAO1_ID) return;
    document.getElementById('gene-input').value = gene.PAO1_ID;
    loadGeneData();
}

function buildLfcTraces(guides) {
    const groups = new Map(currentData.comparisons.map(row => [row.label, []]));
    guides.forEach(guide => groups.get(guide.condition)?.push(guide));
    return new Map(Array.from(groups, ([condition, rows]) => [condition, {
        x: rows.length ? rows.map(guide => guide.guide_center) : [null],
        y: rows.length ? rows.map(guide => guide['LFC.adj']) : [null],
        mode: 'markers',
        type: 'scatter',
        name: condition,
        visible: hiddenTraces.has(condition) ? 'legendonly' : true,
        marker: {size: 8, color: comparisonColor(condition), opacity: 0.5},
        customdata: rows,
        text: rows.map(guide => `Gene: ${geneLabelHtml(guide.gene_name, guide.PAO1_ID)}<br>` +
            `Guide: ${escapeBrowserText(guide.spacer)}<br>` +
            `Adjusted log₂FC: ${guide['LFC.adj'].toFixed(3)}<br>` +
            `Position: ${Math.round(guide.guide_center)}`),
        hovertemplate: '%{text}<extra></extra>'
    }]));
}

function guideRowHtml(guide) {
    const lfc = guide['LFC.adj'];
    const lfcClass = lfc < -1 ? 'lfc-negative' : lfc > 1 ? 'lfc-positive' : 'lfc-neutral';
    const abundance = Number.isFinite(guide.mean_abund_50M) ? guide.mean_abund_50M.toFixed(0) : 'NA';
    const scores = ['study_score', 'pasteur_score', 'ciao_score']
        .map(key => `<td>${Number.isFinite(guide[key]) ? guide[key].toFixed(3) : 'NA'}</td>`).join('');
    return `<tr>
        <td>${geneLabelHtml(guide.gene_name, guide.PAO1_ID)}</td>
        <td>${escapeBrowserText(guide.PAO1_ID)}</td>
        <td class="text-sm">${escapeBrowserText(guide.condition)}</td>
        <td><code class="code-chip text-sm">${escapeBrowserText(guide.spacer)}</code></td>
        <td class="font-semibold ${lfcClass}">${lfc.toFixed(3)}</td>
        <td>${Math.round(guide.guide_center).toLocaleString()}</td>
        <td>${guide.forward ? '+' : '-'}</td>
        <td>${abundance}</td>
        ${scores}
    </tr>`;
}

function createGuidesTable(guides) {
    const container = document.getElementById('gene-table-container');
    document.getElementById('gene-table-filter').hidden = true;
    destroyDataTable('#gene-guides-table');
    if (!guides.length) {
        container.innerHTML = '<p class="empty-state">No full-match guides measured in this region ' +
            'for these comparisons.</p>';
        return;
    }
    const columns = ['Gene', 'PAO1 ID', 'Comparison', 'Guide spacer', 'Adjusted log₂FC', 'Position', 'Strand',
        'Mean abundance (T0)', 'This study', 'CRISPRi-Pasteur', 'MERF (CIAO)'];
    const search = columns.map((name, index) =>
        `<td><input class="column-search" placeholder="Search..." aria-label="Search ${name}" data-column="${index}"></td>`).join('');
    container.innerHTML = `<table id="gene-guides-table" class="table">
        <thead><tr>${columns.map(name => `<th>${name}</th>`).join('')}</tr></thead>
        <tfoot><tr>${search}</tr></tfoot>
        <tbody>${guides.map(guideRowHtml).join('')}</tbody>
    </table>`;
    browserDataTable('#gene-guides-table', {order: [[4, 'asc']]});
}

function comparisonColor(label) {
    const index = Math.max(0, currentData.comparisons.findIndex(row => row.label === label));
    return COMPARISON_COLORS[index % COMPARISON_COLORS.length];
}
