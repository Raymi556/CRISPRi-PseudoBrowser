/* Range slider paired with a number input; out-of-range input snaps to the limits when committed,
   whole-number inputs refuse decimal and sign keys, and the last value is remembered in localStorage. */
class CustomSlider {
    constructor(sliderElement, inputElement, options = {}) {
        this.slider = sliderElement;
        this.input = inputElement;
        this.options = {
            min: options.min || 0,
            max: options.max || 100,
            step: options.step || 1,
            inputStep: options.inputStep || options.step || 1,
            defaultValue: options.defaultValue || 0,
            useSavedValue: options.useSavedValue !== false,
            storageKey: options.storageKey || 'sliderValue'
        };
        const savedValue = this.options.useSavedValue ? this.loadValue() : null;
        this.setValue(savedValue ?? this.options.defaultValue);
        this.attachEvents();
    }

    attachEvents() {
        this.slider.addEventListener('input', () => {
            const value = parseFloat(this.slider.value);
            this.input.value = value;
            this.saveValue(value);
        });
        this.input.addEventListener('input', () => {
            const value = parseFloat(this.input.value);
            if (isNaN(value)) return;
            const boundedValue = this.bound(value);
            this.slider.value = this.sliderValue(boundedValue);
            this.saveValue(boundedValue);
        });
        if (Number.isInteger(this.options.inputStep)) {
            this.input.addEventListener('keydown', event => {
                if (['.', ',', 'e', 'E', '+', '-'].includes(event.key)) event.preventDefault();
            });
        }
        this.input.addEventListener('change', () => {
            const value = parseFloat(this.input.value);
            if (!isNaN(value)) this.setValue(value);
        });
        this.input.addEventListener('blur', () => {
            const value = parseFloat(this.input.value);
            this.setValue(isNaN(value) ? this.loadValue() ?? this.options.defaultValue : value);
        });
    }

    bound(value) {
        return Math.max(this.options.min, Math.min(this.options.max, value));
    }

    setValue(value) {
        value = Math.round(this.bound(value) / this.options.inputStep) * this.options.inputStep;
        this.slider.value = this.sliderValue(value);
        this.input.value = value;
        this.saveValue(value);
    }

    sliderValue(value) {
        const {min, step} = this.options;
        return this.bound(min + Math.round((value - min) / step) * step);
    }

    saveValue(value) {
        try {
            localStorage.setItem(this.options.storageKey, value.toString());
        } catch (_) { /* Remembering the value is optional. */ }
    }

    loadValue() {
        try {
            const value = parseFloat(localStorage.getItem(this.options.storageKey));
            return Number.isFinite(value) ? value : null;
        } catch (_) {
            return null;
        }
    }
}
