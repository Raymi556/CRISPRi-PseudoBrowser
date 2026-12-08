/* Shared Plotly setup and PNG/JPEG/PDF exports. Exports draw temporary plots, so the live view is unchanged.
   PNG and JPEG are drawn on a canvas; PDF is assembled as SVG so it stays vector. */
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const PLOT_THEME = {
    paper_bgcolor: cssVar('--bg-secondary'), plot_bgcolor: cssVar('--bg-secondary'),
    font: {color: cssVar('--text-primary')}
};
const PLOT_CONFIG = {responsive: true, displaylogo: false, modeBarButtonsToRemove: ['toImage']};
const PAPER_WIDTH_MM = 180;
const EXPORT_FORMATS = {png: 'PNG', jpeg: 'JPEG', pdf: 'PDF'};
const EXPORT_QUALITIES = [[150, 'Standard (150 dpi)'], [300, 'High (300 dpi)'], [600, 'Very high (600 dpi)']];
let pdfLibraries = null;
let pdfFonts = null;

function watchPlotSize(plot) {
    plot._sizeObserver?.disconnect();
    let previousWidth = 0;
    const resize = () => {
        const width = plot.parentElement?.clientWidth || 0;
        if (plot.data && width > 0 && Math.abs(width - previousWidth) > 1) {
            previousWidth = width;
            Plotly.Plots.resize(plot);
        }
    };
    plot._sizeObserver = new ResizeObserver(() => requestAnimationFrame(resize));
    plot._sizeObserver.observe(plot.parentElement);
    requestAnimationFrame(resize);
}

async function newBrowserPlot(plot, traces, layout, config = {}) {
    if (plot.data) Plotly.purge(plot);
    await Plotly.newPlot(plot, traces, {...PLOT_THEME, ...layout}, {...PLOT_CONFIG, ...config});
    watchPlotSize(plot);
    return plot;
}

function showPlotExportMenu(plots, filename, options = {}) {
    plots = (Array.isArray(plots) ? plots : [plots]).filter(plot => plot?.data);
    if (!plots.length) throw new Error('Generate a plot first.');
    let dialog = document.getElementById('plot-export-dialog');
    if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.id = 'plot-export-dialog';
        dialog.className = 'card plot-export-dialog';
        dialog.setAttribute('aria-labelledby', 'plot-export-title');
        const formats = Object.entries(EXPORT_FORMATS).map(([value, label], index) => `
            <label class="export-choice">
                <input type="radio" name="plot-export-format" value="${value}"${index ? '' : ' checked'}>
                <span>${label}</span>
            </label>`).join('');
        const qualities = EXPORT_QUALITIES.map(([dpi, label]) =>
            `<option value="${dpi}"${dpi === 300 ? ' selected' : ''}>${label}</option>`).join('');
        dialog.innerHTML = `<h3 id="plot-export-title" class="card-header">Download plot</h3>
            <fieldset class="form-group export-field">
                <legend class="form-label">Format</legend>
                <div class="export-choices">${formats}</div>
            </fieldset>
            <div class="form-group">
                <label class="form-label" for="plot-export-quality">Quality</label>
                <select id="plot-export-quality" class="form-control">${qualities}</select>
                <small id="plot-export-quality-hint" class="form-hint">Exported 180 mm wide.</small>
            </div>
            <label class="checkbox-label">
                <input id="plot-export-white" type="checkbox" checked> White background and dark text
            </label>
            <p id="plot-export-error" class="message message-error" role="alert" hidden></p>
            <div class="btn-group plot-export-actions">
                <button type="button" class="btn btn-secondary" id="plot-export-cancel">Cancel</button>
                <button type="button" class="btn btn-primary" id="plot-export-save">Download</button>
            </div>`;
        document.body.appendChild(dialog);
        dialog.querySelector('.export-choices').addEventListener('change', event => {
            const vector = event.target.value === 'pdf';
            dialog.querySelector('#plot-export-quality').disabled = vector;
            dialog.querySelector('#plot-export-quality-hint').textContent = vector
                ? 'PDF is vector and stays sharp at any size. Exported 180 mm wide.' : 'Exported 180 mm wide.';
        });
        dialog.querySelector('#plot-export-cancel').addEventListener('click', () => dialog.close());
        dialog.querySelector('#plot-export-save').addEventListener('click', async event => {
            const button = event.currentTarget;
            const error = dialog.querySelector('#plot-export-error');
            button.disabled = true;
            error.hidden = true;
            try {
                const format = dialog.querySelector('input[name="plot-export-format"]:checked').value;
                const dpi = Number(dialog.querySelector('#plot-export-quality').value);
                const white = dialog.querySelector('#plot-export-white').checked;
                await exportPlotImages(dialog._plots, dialog._filename, format, dpi, white, dialog._options);
                dialog.close();
            } catch (exportError) {
                error.textContent = exportError.message || 'Image export failed.';
                error.hidden = false;
            } finally {
                button.disabled = false;
            }
        });
    }
    Object.assign(dialog, {_plots: plots, _filename: filename, _options: options});
    dialog.querySelector('#plot-export-error').hidden = true;
    dialog.showModal();
}

function exportLayout(source, white) {
    const layout = JSON.parse(JSON.stringify(source.layout));
    delete layout.width;
    layout.autosize = false;
    if (source._exportTitle) {
        layout.title = {text: source._exportTitle, font: {size: 15}};
        layout.margin = {...layout.margin, t: 65};
    }
    if (!white) return layout;
    layout.paper_bgcolor = '#fff';
    layout.plot_bgcolor = '#fff';
    layout.font = {...layout.font, color: '#111'};
    if (layout.title) layout.title.font = {...layout.title.font, color: '#111'};
    Object.entries(layout).forEach(([name, axis]) => {
        if (!/^[xy]axis\d*$/.test(name)) return;
        Object.assign(axis, {color: '#111', gridcolor: '#ddd', zerolinecolor: '#888'});
        axis.tickfont = {...axis.tickfont, color: '#111'};
        if (typeof axis.title === 'object') axis.title.font = {...axis.title.font, color: '#111'};
    });
    if (layout.legend) {
        layout.legend.font = {...layout.legend.font, color: '#111'};
        layout.legend.bgcolor = '#fff';
    }
    (layout.annotations || []).forEach(annotation => {
        annotation.font = {...annotation.font, color: '#111'};
        if (annotation.bgcolor && annotation.bgcolor !== 'rgba(0,0,0,0)') annotation.bgcolor = '#fff';
    });
    (layout.shapes || []).forEach(shape => {
        if (shape.line && ['#fff', '#ffffff'].includes(shape.line.color)) shape.line.color = '#555';
    });
    return layout;
}

function drawLegendSwatch(context, item, x, y, white) {
    const color = white && item.color === '#eee' ? '#333' : item.color;
    context.save();
    context.strokeStyle = context.fillStyle = color;
    context.lineWidth = 1.5;
    if (item.line) {
        context.setLineDash({dot: [1, 3], dash: [6, 3], dashdot: [7, 3, 1, 3]}[item.dash] || []);
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x + 30, y);
        context.stroke();
    }
    if (item.marker) {
        context.beginPath();
        context.arc(x + 15, y, 3, 0, 2 * Math.PI);
        context.fill();
    }
    context.restore();
}

function wrapExportText(context, text, maxWidth, size) {
    context.font = `${size}px Arial, sans-serif`;
    const lines = [];
    let line = '';
    for (const word of text.split(' ')) {
        if (line && context.measureText(`${line} ${word}`).width > maxWidth) {
            lines.push(line);
            line = word;
        } else {
            line += (line ? ' ' : '') + word;
        }
    }
    if (line) lines.push(line);
    return lines;
}

function drawExportText(context, lines, x, y, size, white) {
    context.font = `${size}px Arial, sans-serif`;
    context.fillStyle = white ? '#111' : PLOT_THEME.font.color;
    lines.forEach((value, row) => context.fillText(value, x, y + row * (size + 4)));
}

// Measures when draw is false so the canvas can be sized before anything is drawn.
function drawExportLegend(context, items, width, top, white, draw) {
    const columnWidth = (width - 48) / 2;
    let y = top + 22;
    for (let index = 0; index < items.length; index += 2) {
        let rowHeight = 0;
        items.slice(index, index + 2).forEach((item, column) => {
            const x = 24 + column * columnWidth;
            const lines = wrapExportText(context, `${item.name}: ${item.description}.`, columnWidth - 55, 12);
            if (draw) {
                drawLegendSwatch(context, item, x, y - 4, white);
                drawExportText(context, lines, x + 40, y, 12, white);
            }
            rowHeight = Math.max(rowHeight, lines.length * 16 + 12);
        });
        y += rowHeight;
    }
    return y + 6;
}

function drawExportCaption(context, caption, width, top, white, draw) {
    const lines = wrapExportText(context, caption, width - 48, 11);
    if (draw) drawExportText(context, lines, 24, top + 18, 11, white);
    return top + 18 + lines.length * 15 + 8;
}

function svgElement(name, attributes) {
    const element = document.createElementNS(SVG_NAMESPACE, name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
    return element;
}

function appendLegendSwatch(svg, item, x, y, white) {
    const color = white && item.color === '#eee' ? '#333' : item.color;
    if (item.line) {
        const line = svgElement('line', {x1: x, x2: x + 30, y1: y, y2: y, stroke: color, 'stroke-width': 1.5});
        if (item.dash) line.setAttribute('stroke-dasharray', {dot: '1 3', dash: '6 3', dashdot: '7 3 1 3'}[item.dash]);
        svg.appendChild(line);
    }
    if (item.marker) svg.appendChild(svgElement('circle', {cx: x + 15, cy: y, r: 3, fill: color}));
}

function appendExportText(svg, lines, x, y, size, white) {
    lines.forEach((value, row) => {
        const text = svgElement('text', {
            x, y: y + row * (size + 4), 'font-family': 'Arial, sans-serif', 'font-size': size,
            fill: white ? '#111' : PLOT_THEME.font.color
        });
        text.textContent = value;
        svg.appendChild(text);
    });
}

function appendExportLegend(svg, context, items, width, top, white) {
    const columnWidth = (width - 48) / 2;
    let y = top + 22;
    for (let index = 0; index < items.length; index += 2) {
        let rowHeight = 0;
        items.slice(index, index + 2).forEach((item, column) => {
            const x = 24 + column * columnWidth;
            appendLegendSwatch(svg, item, x, y - 4, white);
            const lines = wrapExportText(context, `${item.name}: ${item.description}.`, columnWidth - 55, 12);
            appendExportText(svg, lines, x + 40, y, 12, white);
            rowHeight = Math.max(rowHeight, lines.length * 16 + 12);
        });
        y += rowHeight;
    }
    return y + 6;
}

function appendExportCaption(svg, context, caption, width, top, white) {
    const lines = wrapExportText(context, caption, width - 48, 11);
    appendExportText(svg, lines, 24, top + 18, 11, white);
    return top + 18 + lines.length * 15 + 8;
}

async function pngWithPrintDensity(blob, dpi) {
    // Canvas omits physical print size. Add PNG's standard pHYs chunk at the chosen dpi.
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const chunk = new Uint8Array(21);
    const view = new DataView(chunk.buffer);
    const pixelsPerMetre = Math.round(dpi / 0.0254);
    view.setUint32(0, 9);
    chunk.set([112, 72, 89, 115], 4);
    view.setUint32(8, pixelsPerMetre);
    view.setUint32(12, pixelsPerMetre);
    chunk[16] = 1;
    let crc = 0xffffffff;
    for (const byte of chunk.subarray(4, 17)) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    view.setUint32(17, (crc ^ 0xffffffff) >>> 0);
    return new Blob([bytes.subarray(0, 33), chunk, bytes.subarray(33)], {type: 'image/png'});
}

function loadScript(src) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = resolve;
        script.onerror = () => reject(new Error('The PDF export library could not load.'));
        document.head.appendChild(script);
    });
}

function loadPdfLibraries() {
    // svg2pdf extends jsPDF, so the two files load in order and only when a PDF is requested.
    const version = `?v=${window.BROWSER_REVISION}`;
    pdfLibraries ??= loadScript(`${window.VENDOR_URL}jspdf.umd.min.js${version}`)
        .then(() => loadScript(`${window.VENDOR_URL}svg2pdf.umd.min.js${version}`))
        .catch(error => {
            pdfLibraries = null;
            throw error;
        });
    return pdfLibraries;
}

function loadPdfFonts() {
    // Unicode fonts keep log₂FC, Greek letters and italic gene names in vector PDFs.
    const styles = [['Regular', 'normal'], ['Bold', 'bold'], ['Italic', 'italic'], ['BoldItalic', 'bolditalic']];
    pdfFonts ??= Promise.all(styles.map(async ([name, style]) => {
        const filename = `NotoSans-${name}.ttf`;
        const response = await fetch(`${window.VENDOR_URL}fonts/${filename}`);
        if (!response.ok) throw new Error('The PDF font could not load.');
        const bytes = new Uint8Array(await response.arrayBuffer());
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 32768) {
            binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
        }
        return {filename, style, data: btoa(binary)};
    })).catch(error => {
        pdfFonts = null;
        throw error;
    });
    return pdfFonts;
}

async function svgToPdf(svg, width, height) {
    const [, fonts] = await Promise.all([loadPdfLibraries(), loadPdfFonts()]);
    const orientation = width > height ? 'landscape' : 'portrait';
    const pdf = new window.jspdf.jsPDF({orientation, unit: 'mm', format: [width, height]});
    fonts.forEach(font => {
        pdf.addFileToVFS(font.filename, font.data);
        pdf.addFont(font.filename, 'BrowserSans', font.style);
    });
    svg.querySelectorAll('text, tspan').forEach(node => { node.style.fontFamily = 'BrowserSans'; });
    // The fonts lack minus/inequality glyphs; ASCII keeps signs and threshold directions visible.
    const textNodes = document.createTreeWalker(svg, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = textNodes.nextNode())) {
        node.nodeValue = node.nodeValue.replace(/−/g, '-').replace(/≤/g, '<=').replace(/≥/g, '>=');
    }
    await pdf.svg(svg, {x: 0, y: 0, width, height});
    return pdf.output('blob');
}

function loadImage(url) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Could not draw the plot.'));
        image.src = url;
    });
}

function exportTraces(source, white) {
    const data = JSON.parse(JSON.stringify(source.data));
    if (!white) return data;
    data.forEach(trace => {
        if (trace.textfont?.color) trace.textfont.color = '#111';
        if (trace.colorbar) {
            trace.colorbar.tickfont = {...trace.colorbar.tickfont, color: '#111'};
            if (typeof trace.colorbar.title === 'object') {
                trace.colorbar.title.font = {...trace.colorbar.title.font, color: '#111'};
            }
        }
        if (trace.line && ['#eee', '#e0e0e0', '#fff', '#ffffff', '#a0a0a0'].includes(trace.line.color)) {
            trace.line.color = '#333';
        }
    });
    return data;
}

async function exportPanel(source, white, options, columns, width, height, imageFormat, scale = 1) {
    const layout = exportLayout(source, white);
    if (source._exportTitle && columns > 1) {
        // Narrow grid panels wrap long titles; a page can supply a shorter x-axis title.
        layout.title.text = source._exportTitle.replace(' · ', '<br>');
        layout.title.font.size = 12;
        layout.margin.t = 75;
        if (columns > 2) {
            layout.title.text = layout.title.text.replace(' vs ', ' vs<br>');
            if (options.narrowXAxisTitle) layout.xaxis.title.text = options.narrowXAxisTitle;
            layout.margin.b = 75;
        }
    }
    const target = document.createElement('div');
    target.style.cssText = `position:fixed;left:-10000px;width:${width}px;height:${height}px`;
    document.body.appendChild(target);
    try {
        await Plotly.newPlot(target, exportTraces(source, white), {...layout, width, height},
            {staticPlot: true, displayModeBar: false});
        const url = await Plotly.toImage(target, {format: imageFormat, width, height, scale});
        if (imageFormat === 'png') return await loadImage(url);
        const content = url.includes(';base64,') ? atob(url.split(',')[1])
            : decodeURIComponent(url.slice(url.indexOf(',') + 1));
        return new DOMParser().parseFromString(content, 'image/svg+xml').documentElement;
    } finally {
        Plotly.purge(target);
        target.remove();
    }
}

async function exportPlotImages(plots, filename, format, dpi, white, options = {}) {
    const columns = Math.max(1, Math.min(plots.length, Number(options.columns) || 1));
    // A common drawing width keeps text legible at the printed width;
    // each panel keeps its on-screen aspect ratio and the grid keeps its columns.
    const panelWidth = 900 / columns;
    const titleSpace = plots.some(plot => plot._exportTitle) ? 55 : 0;
    const panelHeight = titleSpace + Math.ceil(Math.max(...plots.map(plot =>
        (plot.layout.height || plot.clientHeight || 620) * panelWidth / (plot.clientWidth || panelWidth))));
    const width = columns * panelWidth;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const gridHeight = Math.ceil(plots.length / columns) * panelHeight;
    let height = gridHeight;
    if (options.legend?.length) height = drawExportLegend(context, options.legend, width, height, white, false);
    if (options.caption) height = drawExportCaption(context, options.caption, width, height, white, false);
    const paperHeight = PAPER_WIDTH_MM * height / width;
    let blob;
    if (format === 'pdf') {
        const svg = svgElement('svg', {xmlns: SVG_NAMESPACE, width: `${PAPER_WIDTH_MM}mm`,
            height: `${paperHeight}mm`, viewBox: `0 0 ${width} ${height}`});
        svg.appendChild(svgElement('rect', {width: '100%', height: '100%',
            fill: white ? '#fff' : PLOT_THEME.paper_bgcolor}));
        for (const [index, source] of plots.entries()) {
            const panel = await exportPanel(source, white, options, columns, panelWidth, panelHeight, 'svg');
            panel.setAttribute('x', (index % columns) * panelWidth);
            panel.setAttribute('y', Math.floor(index / columns) * panelHeight);
            svg.appendChild(document.importNode(panel, true));
        }
        let top = gridHeight;
        if (options.legend?.length) top = appendExportLegend(svg, context, options.legend, width, top, white);
        if (options.caption) appendExportCaption(svg, context, options.caption, width, top, white);
        blob = await svgToPdf(svg, PAPER_WIDTH_MM, paperHeight);
    } else {
        const scale = PAPER_WIDTH_MM / 25.4 * dpi / width;
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        context.scale(scale, scale);
        context.fillStyle = white ? '#fff' : PLOT_THEME.paper_bgcolor;
        context.fillRect(0, 0, width, height);
        for (const [index, source] of plots.entries()) {
            const image = await exportPanel(source, white, options, columns, panelWidth, panelHeight, 'png', scale);
            context.drawImage(image, (index % columns) * panelWidth, Math.floor(index / columns) * panelHeight,
                panelWidth, panelHeight);
        }
        let top = gridHeight;
        if (options.legend?.length) top = drawExportLegend(context, options.legend, width, top, white, true);
        if (options.caption) drawExportCaption(context, options.caption, width, top, white, true);
        blob = await new Promise(resolve => canvas.toBlob(resolve, `image/${format}`, 0.95));
        if (blob && format === 'png') blob = await pngWithPrintDensity(blob, dpi);
    }
    if (!blob) throw new Error('Image export returned no file.');
    downloadBlob(blob, `${filename}.${format === 'jpeg' ? 'jpg' : format}`);
}
