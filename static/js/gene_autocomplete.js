/* Search symbols and locus tags; selecting a result inserts its unique locus tag,
   or with showName its gene name, which resolve() maps back to the selected locus tag. */
class GeneAutocomplete {
    constructor(inputElement, {multiple = false, showName = false} = {}) {
        this.input = inputElement;
        this.multiple = multiple;
        this.showName = showName;
        this.loci = new Map();
        this.geneList = [];
        this.selectedIndex = -1;
        this.suggestions = [];
        this.dropdown = document.createElement('div');
        this.dropdown.className = 'autocomplete-dropdown';
        this.dropdown.hidden = true;
        inputElement.parentNode.appendChild(this.dropdown);
        inputElement.addEventListener('input', () => this.handleInput());
        inputElement.addEventListener('keydown', event => this.handleKeydown(event));
        document.addEventListener('click', event => {
            if (!this.input.contains(event.target) && !this.dropdown.contains(event.target)) this.hideDropdown();
        });
        this.loadGeneList();
    }

    async loadGeneList() {
        const cacheKey = `pao1GeneList:${window.BROWSER_DATASET_VERSION}`;
        try {
            const cache = JSON.parse(localStorage.getItem(cacheKey) || 'null');
            if (cache && Date.now() - cache.time < 86400000 && Array.isArray(cache.genes)) {
                this.geneList = cache.genes;
                return;
            }
        } catch (_) { /* The search form also works without local storage. */ }
        try {
            const data = await browserJson(await fetch(window.GENE_LIST_URL));
            this.geneList = data.genes;
            try {
                localStorage.setItem(cacheKey, JSON.stringify({genes: data.genes, time: Date.now()}));
            } catch (_) { /* Caching is optional. */ }
        } catch (_) { /* Exact locus/symbol queries still work. */ }
    }

    tokens() {
        return this.input.value.split(/[,;\n]/).map(value => value.trim());
    }

    handleInput() {
        const query = (this.multiple ? this.tokens().pop() : this.input.value).trim().toLowerCase();
        if (query.length < 2) return this.hideDropdown();
        const score = item => {
            const values = [item.value, item.gene_name].map(value => String(value || '').toLowerCase());
            if (values.includes(query)) return 3;
            if (values.some(value => value.startsWith(query))) return 2;
            return values.some(value => value.includes(query)) ? 1 : 0;
        };
        this.suggestions = this.geneList.map(item => ({item, score: score(item)}))
            .filter(result => result.score)
            .sort((a, b) => b.score - a.score)
            .slice(0, 10)
            .map(result => result.item);
        if (!this.suggestions.length) return this.hideDropdown();
        this.selectedIndex = -1;
        this.dropdown.innerHTML = this.suggestions.map(item => `
            <div class="autocomplete-item">
                <span>${geneLabelHtml(item.gene_name, item.value)}</span>
                <span class="autocomplete-type">${escapeBrowserText(item.value)}</span>
                <span class="text-muted text-sm">${escapeBrowserText(item.product_name)}</span>
            </div>`).join('');
        Array.from(this.dropdown.children).forEach((node, index) => {
            node.addEventListener('click', () => this.select(index));
        });
        this.dropdown.hidden = false;
    }

    hideDropdown() {
        this.dropdown.hidden = true;
        this.selectedIndex = -1;
    }

    handleKeydown(event) {
        if (this.dropdown.hidden) return;
        if (event.key === 'Escape' || event.key === 'Tab') return this.hideDropdown();
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            const count = this.suggestions.length;
            this.selectedIndex = this.selectedIndex < 0 ? (step === 1 ? 0 : count - 1)
                : (this.selectedIndex + step + count) % count;
            Array.from(this.dropdown.children).forEach((node, index) => {
                node.classList.toggle('selected', index === this.selectedIndex);
            });
        } else if (event.key === 'Enter' && this.selectedIndex >= 0) {
            event.preventDefault();
            event.stopImmediatePropagation();
            this.select(this.selectedIndex);
        }
    }

    resolve(value) {
        return this.loci.get(value) ?? value;
    }

    select(index) {
        const item = this.suggestions[index];
        const value = this.showName ? item.gene_name || item.value : item.value;
        this.input.value = this.multiple ? this.tokens().slice(0, -1).concat(value, '').join(', ') : value;
        if (this.showName) this.loci.set(value, item.value);
        this.hideDropdown();
        this.input.dispatchEvent(new Event('change', {bubbles: true}));
    }
}
