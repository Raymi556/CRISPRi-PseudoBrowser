/* Custom heatmap: editable gene list, genes added from annotation terms, and the clustered heatmap. */
let selectedGenes = [];
let compareData = null;
let compareRequest = 0;
let selectedTerm = null;
let termRequest = 0;
let termSearchTimer = null;
let recordsRequest = 0;

document.addEventListener('DOMContentLoaded', () => {
    const records = document.getElementById('compare-records');
    document.getElementById('compare-update-genes').addEventListener('click', applyGeneList);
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
    document.getElementById('compare-download-data').addEventListener('click', downloadCompareView);
    document.getElementById('compare-term-form').addEventListener('submit', addTermGenes);
    document.getElementById('compare-select-all').addEventListener('change', event => {
        document.querySelectorAll('.compare-term-gene').forEach(input => { input.checked = event.target.checked; });
        updateSelectionCount();
    });
    document.getElementById('compare-dataset').addEventListener('change', () => {
        resetTermSearch();
        if (records.open) loadDatasetRecords();
    });
    document.getElementById('compare-term-search').addEventListener('input', searchTerms);
    // The full annotation table is large, so it loads only when its panel is opened.
    records.addEventListener('toggle', () => {
        if (records.open && !records.dataset.loaded) loadDatasetRecords();
    });
    document.addEventListener('click', event => {
        const dropdown = document.getElementById('compare-term-dropdown');
        if (!dropdown.contains(event.target) && event.target.id !== 'compare-term-search') dropdown.hidden = true;
    });
    fetchSelectedGenes().catch(error => showMessage('compare-error', error));
});

/* Selected genes */

function editedGenes() {
    // Rows written as "symbol (PA0001)" are sent by locus so ambiguous symbols are not re-resolved.
    return parseGeneList(document.getElementById('compare-gene-input').value)
        .map(value => value.match(/\((PA[0-9]+(?:\.[0-9]+)?)\)\s*$/i)?.[1] || value);
}

function renderSelectedGenes() {
    document.getElementById('compare-gene-input').value = selectedGenes.map(gene =>
        gene.gene_name && gene.gene_name !== gene.PAO1_ID ? `${gene.gene_name} (${gene.PAO1_ID})` : gene.PAO1_ID
    ).join('\n');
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

async function applyGeneList() {
    hideMessage('compare-error', 'compare-message');
    try {
        await postBrowserJson(window.COMPARE_UPDATE_URL, {genes: editedGenes()});
        await fetchSelectedGenes();
        resetHeatmap();
        showMessage('compare-message', 'Gene list updated.');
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

function renderTermGenes(genes, placeholder = 'Select a term to list genes.') {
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
    document.getElementById('compare-term-search').value = [accession, name].filter(Boolean).join(' - ');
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

function showTermDropdown(terms) {
    const dropdown = document.getElementById('compare-term-dropdown');
    dropdown.innerHTML = terms.map(term => `
        <div class="autocomplete-item" data-accession="${escapeBrowserText(term.accession)}"
             data-name="${escapeBrowserText(term.name)}">
            <span>${escapeBrowserText(term.accession)}</span>
            <span class="autocomplete-type">${escapeBrowserText(term.name)}</span>
        </div>`).join('');
    dropdown.querySelectorAll('.autocomplete-item').forEach(item => item.addEventListener('click', () => {
        dropdown.hidden = true;
        loadTermGenes(item.dataset.accession, item.dataset.name);
    }));
    dropdown.hidden = !terms.length;
}

function searchTerms() {
    clearTimeout(termSearchTimer);
    const requestId = ++termRequest;
    const query = document.getElementById('compare-term-search').value.trim();
    selectedTerm = null;
    showTermDropdown([]);
    renderTermGenes([]);
    termSearchTimer = setTimeout(async () => {
        try {
            const data = await getBrowserJson(window.COMPARE_TERMS_URL, {dataset: selectedDataset(), q: query});
            if (requestId === termRequest) showTermDropdown(data.terms);
        } catch (error) {
            showMessage('compare-term-error', error);
        }
    }, 220);
}

function resetTermSearch() {
    ++termRequest;
    clearTimeout(termSearchTimer);
    selectedTerm = null;
    document.getElementById('compare-term-search').value = '';
    showTermDropdown([]);
    renderTermGenes([]);
    hideMessage('compare-term-error', 'compare-term-message');
}

async function addTermGenes(event) {
    event.preventDefault();
    hideMessage('compare-term-error', 'compare-term-message');
    if (!selectedTerm) return showMessage('compare-term-error', 'Select a term first.');
    const genes = Array.from(document.querySelectorAll('.compare-term-gene:checked'), box => box.value);
    if (!genes.length) return showMessage('compare-term-error', 'Select one or more genes to add.');
    const submit = event.submitter;
    submit.disabled = true;
    try {
        // Apply pending edits first so the term members are added to the list shown above.
        await postBrowserJson(window.COMPARE_UPDATE_URL, {genes: editedGenes()});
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
    const records = document.getElementById('compare-records');
    const select = document.getElementById('compare-dataset');
    document.getElementById('compare-records-title').textContent = select.selectedOptions[0].text;
    try {
        const data = await getBrowserJson(window.COMPARE_RECORDS_URL, {dataset: selectedDataset()});
        if (requestId !== recordsRequest) return;
        renderDatasetTable(data.records);
        records.dataset.loaded = 'true';
    } catch (error) {
        showMessage('compare-term-error', error);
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
    const termCell = (row, key) => `<td><a href="#" class="compare-record-term"
        data-accession="${escapeBrowserText(row.Accession)}" data-name="${escapeBrowserText(row.Name)}">
        ${escapeBrowserText(row[key])}</a></td>`;
    const body = rows.map(row => `<tr>${headers.map(key => ['Accession', 'Name'].includes(key)
        ? termCell(row, key) : `<td>${escapeBrowserText(row[key])}</td>`).join('')}</tr>`).join('');
    const search = headers.map((key, index) => '<td><input class="column-search" ' +
        `placeholder="Search..." aria-label="Search ${escapeBrowserText(key)}" data-column="${index}"></td>`).join('');
    container.innerHTML = `<table id="compare-records-table" class="table">
        <thead><tr>${headers.map(key => `<th>${escapeBrowserText(key)}</th>`).join('')}</tr></thead>
        <tfoot><tr>${search}</tr></tfoot>
        <tbody>${body}</tbody>
    </table>`;
    container.querySelectorAll('.compare-record-term').forEach(link => link.addEventListener('click', event => {
        event.preventDefault();
        loadTermGenes(link.dataset.accession, link.dataset.name);
    }));
    browserDataTable('#compare-records-table', {order: [[0, 'asc']], language: {
        search: 'Search records:', info: 'Total entries: _TOTAL_', paginate: {previous: '← Previous', next: 'Next →'}
    }});
}

/* Heatmap */

function downloadCompareView() {
    if (!compareData) return;
    const data = compareData;
    downloadViewCsv('compare_view.csv', data.pao1_ids.flatMap((pao1_id, i) =>
        data.comparison_ids.map((comparison_id, j) => ({
            pao1_id,
            gene_name: data.gene_names[i],
            comparison_id,
            comparison: data.conditions[j],
            med_lfc: data.median_lfc[i][j],
            p_stouffer: data.p_stouffer[i][j],
            significant: data.significant[i][j],
            measured: data.median_lfc[i][j] !== null
        }))));
}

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
        text: heatmapHover(data),
        hovertemplate: '%{text}<extra></extra>',
        colorbar: {title: 'Median adjusted log₂FC', orientation: 'h', thickness: 14, len: 0.82,
            x: 0.5, xanchor: 'center', y: -0.22, yanchor: 'top'}
    };
    // Grey marks missing measurements, so they are not confused with a measured zero (white).
    const missing = {
        ...heatmap,
        z: values.map(row => row.map(value => value === null ? 1 : null)),
        zmin: 0, zmax: 1, colorscale: [[0, '#686868'], [1, '#686868']], showscale: false,
        hovertemplate: '%{text}<br>No measurement<extra></extra>'
    };
    // The server sends the dendrogram as one line trace (segments separated by null), already in plot orientation.
    const dendrogram = {
        type: 'scatter', mode: 'lines', x: data.dendrogram.x, y: data.dendrogram.y,
        line: {color: '#a0a0a0', width: 1.2}, hoverinfo: 'skip', showlegend: false, xaxis: 'x2', yaxis: 'y2'
    };
    const marked = {x: [], y: [], type: 'scatter', mode: 'markers', name: 'Significant', hoverinfo: 'skip',
        showlegend: false, marker: {size: 8, color: '#fff', line: {color: '#111', width: 1.3}}};
    if (document.getElementById('compare-significance').checked) {
        data.significant.forEach((row, gene) => row.forEach((significant, condition) => {
            if (!significant) return;
            marked.x.push(gene);
            marked.y.push(condition);
        }));
    }
    document.getElementById('compare-coverage').textContent =
        `Grey: no measurement; white: measured zero. ${data.n_missing} missing cells. ` +
        `${data.n_complete}/${geneCount} genes have data for every selected comparison. ` +
        'Only complete profiles are clustered; incomplete profiles are shown separately.';
    document.getElementById('compare-heatmap-card').hidden = false;
    const geneRange = [-0.5, geneCount - 0.5];
    await newBrowserPlot(document.getElementById('compare-heatmap'), [dendrogram, heatmap, missing, marked], {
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
        await postBrowserJson(window.COMPARE_UPDATE_URL, {genes: editedGenes()});
        await fetchSelectedGenes();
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
