/* Custom heatmap: gene list with autocomplete, genes added from annotation terms, and the clustered heatmap. */
let selectedGenes = [];
let compareData = null;
let compareRequest = 0;
let selectedTerm = null;
let termRequest = 0;
let recordsRequest = 0;
let geneAutocomplete = null;

document.addEventListener('DOMContentLoaded', () => {
    geneAutocomplete = new GeneAutocomplete(document.getElementById('compare-gene-input'), {showName: true});
    document.getElementById('compare-gene-form').addEventListener('submit', addGene);
    document.getElementById('compare-gene-list').addEventListener('click', event => {
        const locus = event.target.closest('button')?.dataset.value;
        if (locus) removeGene(locus);
    });
    document.getElementById('compare-generate').addEventListener('click', generateHeatmap);
    document.getElementById('compare-significance').addEventListener('change', () => {
        if (compareData) renderHeatmap(compareData).catch(error => showMessage('compare-error', error));
    });
    document.getElementById('compare-download-plot').addEventListener('click', () => {
        try {
            showPlotExportMenu(document.getElementById('compare-heatmap'), 'custom_heatmap', {
                caption: document.getElementById('compare-coverage').textContent
            });
        } catch (error) {
            showMessage('compare-error', error);
        }
    });
    document.getElementById('compare-term-form').addEventListener('submit', addTermGenes);
    document.getElementById('compare-select-all').addEventListener('change', event => {
        document.querySelectorAll('.compare-term-gene').forEach(input => { input.checked = event.target.checked; });
        updateSelectionCount();
    });
    document.getElementById('compare-dataset').addEventListener('change', () => {
        resetTerm();
        loadDatasetRecords();
    });
    document.getElementById('compare-records-container').addEventListener('click', event => {
        const link = event.target.closest('.compare-record-term');
        if (!link) return;
        event.preventDefault();
        loadTermGenes(link.dataset.accession, link.dataset.name);
    });
    loadDatasetRecords();
    fetchSelectedGenes().catch(error => showMessage('compare-error', error));
});

/* Selected genes */

function renderSelectedGenes() {
    const list = document.getElementById('compare-gene-list');
    list.innerHTML = selectedGenes.length ? selectedGenes.map(gene => `<span class="chip"
            title="${escapeBrowserText(gene.PAO1_ID)}">
        ${geneLabelHtml(gene.gene_name, gene.PAO1_ID)}
        <button type="button" aria-label="Remove ${escapeBrowserText(gene.gene_name || gene.PAO1_ID)}"
                data-value="${escapeBrowserText(gene.PAO1_ID)}">×</button>
    </span>`).join('') : '<span class="form-hint">No genes selected. Add genes above or from an annotation term.</span>';
    document.getElementById('compare-gene-count').textContent = `${selectedGenes.length} selected genes`;
}

async function fetchSelectedGenes() {
    const data = await browserJson(await fetch(window.COMPARE_SELECTED_URL));
    selectedGenes = data.genes;
    renderSelectedGenes();
}

function resetHeatmap() {
    ++compareRequest;
    document.getElementById('compare-heatmap-card').hidden = true;
}

async function addGene(event) {
    event.preventDefault();
    hideMessage('compare-error', 'compare-message');
    const input = document.getElementById('compare-gene-input');
    const gene = geneAutocomplete.resolve(input.value.trim());
    if (!gene) return showMessage('compare-error', 'Enter a gene symbol or PAO1 locus ID.');
    try {
        const data = await postBrowserJson(window.COMPARE_ADD_URL, {genes: [gene]});
        if (data.warnings.length) return showMessage('compare-error', data.warnings.join(' '));
        input.value = '';
        if (!data.added) showMessage('compare-message', 'This gene is already in the list.');
        await fetchSelectedGenes();
        resetHeatmap();
    } catch (error) {
        showMessage('compare-error', error);
    }
}

async function removeGene(locus) {
    hideMessage('compare-error', 'compare-message');
    try {
        const genes = selectedGenes.map(gene => gene.PAO1_ID).filter(id => id !== locus);
        await postBrowserJson(window.COMPARE_UPDATE_URL, {genes});
        await fetchSelectedGenes();
        resetHeatmap();
    } catch (error) {
        showMessage('compare-error', error);
    }
}

/* Annotation terms */

function selectedDataset() {
    return document.getElementById('compare-dataset').value;
}

function updateSelectionCount() {
    const boxes = Array.from(document.querySelectorAll('.compare-term-gene'));
    const checked = boxes.filter(box => box.checked).length;
    const all = document.getElementById('compare-select-all');
    all.checked = boxes.length > 0 && checked === boxes.length;
    all.indeterminate = checked > 0 && checked < boxes.length;
    all.disabled = !boxes.length;
    document.getElementById('compare-selection-count').textContent =
        boxes.length ? `${checked} selected of ${boxes.length} linked genes` : '';
}

function renderTermGenes(genes, placeholder = 'Press an accession in the table to list its genes.') {
    const container = document.getElementById('compare-term-genes');
    container.innerHTML = genes.length ? genes.map(gene => `
        <label class="list-box__item">
            <input type="checkbox" class="compare-term-gene" value="${escapeBrowserText(gene.PAO1_ID)}"
                   ${gene.starred ? 'checked' : ''}>
            <span class="list-box__item-text">${geneLabelWithLocus(gene.gene_name, gene.PAO1_ID)}</span>
            <span class="list-box__item-meta">
                ${escapeBrowserText(gene.product_name || 'No product name available')} ·
                ${gene.measured ? 'Screened' : 'No full-match effect data'}
            </span>
        </label>`).join('') : `<div class="list-box__placeholder">${placeholder}</div>`;
    container.querySelectorAll('.compare-term-gene').forEach(box => {
        box.addEventListener('change', updateSelectionCount);
    });
    updateSelectionCount();
}

async function loadTermGenes(accession, name) {
    const requestId = ++termRequest;
    selectedTerm = null;
    renderTermGenes([]);
    hideMessage('compare-term-error', 'compare-term-message');
    document.getElementById('compare-term-selected').textContent = `${accession} - ${name}`;
    try {
        const payload = {dataset: selectedDataset(), accession, name};
        const data = await postBrowserJson(window.COMPARE_TERM_GENES_URL, payload);
        if (requestId !== termRequest) return;
        selectedTerm = data.selected_term;
        renderTermGenes(data.genes, 'No genes found for this term.');
    } catch (error) {
        if (requestId === termRequest) showMessage('compare-term-error', error);
    }
}

function resetTerm() {
    ++termRequest;
    selectedTerm = null;
    document.getElementById('compare-term-selected').textContent = '';
    renderTermGenes([]);
    hideMessage('compare-term-error', 'compare-term-message');
}

async function addTermGenes(event) {
    event.preventDefault();
    hideMessage('compare-term-error', 'compare-term-message');
    if (!selectedTerm) return showMessage('compare-term-error', 'Press an accession in the table first.');
    const genes = Array.from(document.querySelectorAll('.compare-term-gene:checked'), box => box.value);
    if (!genes.length) return showMessage('compare-term-error', 'Select one or more genes to add.');
    const submit = event.submitter;
    submit.disabled = true;
    try {
        const data = await postBrowserJson(window.COMPARE_SYNC_URL, {...selectedTerm, selected_gene_ids: genes});
        showMessage('compare-term-message', `Added ${data.added}; ${data.total_starred} selected genes. ` +
            data.warnings.join(' '));
        await fetchSelectedGenes();
        resetHeatmap();
    } catch (error) {
        showMessage('compare-term-error', error);
    } finally {
        submit.disabled = false;
    }
}

async function loadDatasetRecords() {
    const requestId = ++recordsRequest;
    try {
        const data = await getBrowserJson(window.COMPARE_RECORDS_URL, {dataset: selectedDataset()});
        if (requestId === recordsRequest) renderDatasetTable(data.records);
    } catch (error) {
        if (requestId === recordsRequest) showMessage('compare-term-error', error);
    }
}

function renderDatasetTable(rows) {
    const container = document.getElementById('compare-records-container');
    destroyDataTable('#compare-records-table');
    if (!rows.length) {
        container.innerHTML = '<p class="empty-state">No annotation records available.</p>';
        return;
    }
    const headers = Object.keys(rows[0]);
    const cell = (row, key) => key === 'Accession'
        ? `<td><a href="#" class="compare-record-term" data-accession="${escapeBrowserText(row.Accession)}"
               data-name="${escapeBrowserText(row.Name)}">${escapeBrowserText(row.Accession)}</a></td>`
        : `<td>${escapeBrowserText(row[key])}</td>`;
    container.innerHTML = `<table id="compare-records-table" class="table">
        <thead><tr>${headers.map(key => `<th>${escapeBrowserText(key)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(row => `<tr>${headers.map(key => cell(row, key)).join('')}</tr>`).join('')}</tbody>
    </table>`;
    browserDataTable('#compare-records-table', {order: [[0, 'asc']], language: {
        search: 'Search:', info: 'Total entries: _TOTAL_', paginate: {previous: '← Previous', next: 'Next →'}
    }});
}

/* Heatmap */

function heatmapHover(data) {
    const geneLabels = data.pao1_ids.map((locus, index) => geneLabelWithLocus(data.gene_names[index], locus));
    return data.conditions.map((condition, column) => data.pao1_ids.map((_, index) => {
        const lfc = data.median_lfc[index][column];
        const p = data.p_stouffer[index][column];
        return `${geneLabels[index]}<br>${escapeBrowserText(condition)}<br>` +
            `Median adjusted log₂FC: ${lfc?.toFixed(3) ?? 'NA'}<br>` +
            `Stouffer p: ${p === null ? 'NA' : p.toExponential(2)}`;
    }));
}

async function renderHeatmap(data) {
    const showSignificance = document.getElementById('compare-significance').checked;
    const geneCount = data.pao1_ids.length;
    const conditionCount = data.conditions.length;
    const genePositions = data.pao1_ids.map((_, index) => index);
    const conditionPositions = data.conditions.map((_, index) => index);
    const values = data.conditions.map((_, column) => data.median_lfc.map(row => row[column]));
    const geneLabels = data.pao1_ids.map((locus, index) => geneLabelHtml(data.gene_names[index], locus));
    const maxAbsLfc = Math.max(1e-9, Number(data.lfc_color_max || 1));
    const heatmap = {
        type: 'heatmap',
        z: values,
        x: genePositions,
        y: conditionPositions,
        colorscale: [[0, '#143a8b'], [0.25, '#6f8ed7'], [0.5, '#ffffff'], [0.75, '#df7a7a'], [1, '#8f1010']],
        zmin: -maxAbsLfc,
        zmax: maxAbsLfc,
        zmid: 0,
        hoverongaps: false,
        customdata: heatmapHover(data),
        hovertemplate: '%{customdata}<extra></extra>',
        // Measured cells can show their Stouffer p, the value behind the study's significance calls.
        text: data.conditions.map((_, column) => data.pao1_ids.map((_, gene) =>
            showSignificance && data.p_stouffer[gene][column] !== null
                ? data.p_stouffer[gene][column].toExponential(1) : '')),
        texttemplate: '%{text}',
        textfont: {size: 11},
        colorbar: {title: 'Median adjusted log₂FC', orientation: 'h', thickness: 14, len: 0.82,
            x: 0.5, xanchor: 'center', y: -0.22, yanchor: 'top'}
    };
    // Grey marks missing measurements, so they are not confused with a measured zero (white).
    const missing = {
        ...heatmap,
        z: values.map(row => row.map(value => value === null ? 1 : null)),
        zmin: 0, zmax: 1, colorscale: [[0, '#686868'], [1, '#686868']], showscale: false,
        texttemplate: '',
        hovertemplate: '%{customdata}<br>No measurement<extra></extra>'
    };
    // The server sends the dendrogram as one line trace (segments separated by null), already in plot orientation.
    const dendrogram = {
        type: 'scatter', mode: 'lines', x: data.dendrogram.x, y: data.dendrogram.y,
        line: {color: '#a0a0a0', width: 1.2}, hoverinfo: 'skip', showlegend: false, xaxis: 'x2', yaxis: 'y2'
    };
    document.getElementById('compare-coverage').textContent =
        `Grey: no measurement; white: measured zero. ${data.n_missing} missing cells. ` +
        `${data.n_complete}/${geneCount} genes have data for every selected comparison. ` +
        'Only complete profiles are clustered; incomplete profiles are shown separately.';
    document.getElementById('compare-heatmap-card').hidden = false;
    const geneRange = [-0.5, geneCount - 0.5];
    await newBrowserPlot(document.getElementById('compare-heatmap'), [dendrogram, heatmap, missing], {
        margin: {l: 90, r: 10, t: 130, b: 80},
        title: {text: 'Selected genes × selected comparisons'},
        xaxis: {range: geneRange, anchor: 'y', tickmode: 'array', tickvals: genePositions, ticktext: geneLabels,
            // Plotly's overflow check is quadratic in tick count (about 20 s for 750 genes); skip it.
            tickangle: -55, automargin: true, ticklabeloverflow: 'allow', showgrid: false},
        yaxis: {domain: [0, 0.82], automargin: true, ticklabeloverflow: 'allow', tickmode: 'array',
            tickvals: conditionPositions, ticktext: data.conditions.map(escapeBrowserText),
            showgrid: false, zeroline: false,
            autorange: 'reversed'},
        xaxis2: {range: geneRange, matches: 'x', anchor: 'y2', showticklabels: false, showgrid: false,
            zeroline: false},
        yaxis2: {domain: [0.84, 1], range: [0, Math.max(1e-6, data.dendrogram.max_distance)], anchor: 'x2',
            showticklabels: false, showgrid: false, zeroline: false, fixedrange: true},
        height: Math.max(640, 32 * conditionCount + 250)
    });
}

async function generateHeatmap() {
    const requestId = ++compareRequest;
    hideMessage('compare-error', 'compare-message', 'compare-heatmap-card');
    document.getElementById('compare-loading').hidden = false;
    try {
        const data = await postBrowserJson(window.COMPARE_HEATMAP_URL, {
            conditions: selectedComparisons('compare-comparisons')
        });
        if (requestId !== compareRequest) return;
        compareData = data;
        await renderHeatmap(data);
    } catch (error) {
        if (requestId === compareRequest) showMessage('compare-error', error);
    } finally {
        if (requestId === compareRequest) document.getElementById('compare-loading').hidden = true;
    }
}
