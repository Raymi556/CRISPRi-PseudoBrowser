/* DataTables setup shared by every table, plus plot-to-table filtering. */
function destroyDataTable(selector) {
    if (DataTable.isDataTable(selector)) new DataTable(selector, {retrieve: true}).destroy();
}

function browserDataTable(selector, options = {}) {
    const table = new DataTable(selector, {
        pageLength: 10,
        lengthMenu: [10, 25, 50],
        layout: {topStart: 'buttons', topEnd: 'search', bottomStart: 'pageLength', bottomEnd: ['info', 'paging']},
        buttons: [{extend: 'copyHtml5', text: 'Copy'}, {extend: 'excelHtml5', text: 'Excel'}],
        language: {info: 'Total entries: _TOTAL_', paginate: {previous: '← Previous', next: 'Next →'}},
        columnDefs: [{targets: '_all', className: 'dt-left'}],
        ...options
    });
    table.table().footer()?.querySelectorAll('.column-search').forEach(input => {
        input.addEventListener('input', () => table.column(Number(input.dataset.column)).search(input.value).draw());
    });
    return table;
}

function filterTableFromPlot({tableSelector, columnIndex, value, label, messageId, scroll = true}) {
    if (!DataTable.isDataTable(tableSelector)) return;
    const table = new DataTable(tableSelector, {retrieve: true});
    const filterValue = String(value ?? '');
    table.search('');
    table.columns().search('');
    table.column(columnIndex).search(filterValue, {exact: true}).draw();
    const message = document.getElementById(messageId);
    message.innerHTML = `<span>Table filtered by ${escapeBrowserText(label)}: ` +
        `<strong>${escapeBrowserText(filterValue)}</strong></span>` +
        `<button type="button" class="btn btn-secondary btn--tight">Clear ${escapeBrowserText(label)} filter</button>`;
    message.hidden = false;
    message.querySelector('button').addEventListener('click', () => {
        table.column(columnIndex).search('').draw();
        message.hidden = true;
    });
    if (scroll) message.scrollIntoView({behavior: 'smooth', block: 'start'});
}
