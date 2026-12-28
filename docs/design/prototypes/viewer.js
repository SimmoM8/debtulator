// Portable equivalents of the gallery and adjustment controls around the studies.
// The phone UI, animations and sample data all come from the original fragments.
(() => {
  const panels = [];
  window.Tweak = class {
    constructor({ container, onChange }) {
      this.panel = document.createElement('details');
      this.panel.innerHTML = '<summary>Adjust</summary>';
      this.onChange = onChange;
      panels.push({ container, panel: this.panel });
    }
    control(type, state, key, spec) {
      const row = document.createElement('label');
      const input = document.createElement(type === 'select' ? 'select' : 'input');
      const value = document.createElement('output');
      if (type === 'select') {
        for (const option of spec.options) input.add(new Option(option, option));
      } else {
        input.type = type;
      }
      if (type === 'range') {
        Object.assign(input, { min: spec.min, max: spec.max, step: spec.step ?? 1 });
        value.value = state[key] + (spec.unit ?? '');
      }
      if (type === 'checkbox') input.checked = state[key];
      else input.value = state[key];
      input.addEventListener('input', () => {
        if (type === 'checkbox') state[key] = input.checked;
        else if (type === 'range') {
          state[key] = input.valueAsNumber;
          value.value = input.value + (spec.unit ?? '');
        } else state[key] = input.value;
        this.onChange();
      });
      row.append(spec.label, input, value);
      this.panel.append(row);
    }
    addSelect(...args) { this.control('select', ...args); }
    addToggle(...args) { this.control('checkbox', ...args); }
    addSlider(...args) { this.control('range', ...args); }
    addColorPicker(...args) { this.control('color', ...args); }
  };

  document.addEventListener('DOMContentLoaded', () => {
    const tools = document.getElementById('study-tools');
    const variants = [...document.querySelectorAll('.viz-carousel > [data-variant]')];
    if (variants.length) {
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Variation');
      variants.forEach((v, i) => select.add(new Option(v.dataset.variant, i, false, !v.hidden)));
      select.onchange = () => {
        variants.forEach((v, i) => { v.hidden = i !== select.selectedIndex; });
        for (const { container, panel } of panels) panel.hidden = !!container.closest('[hidden]');
        window.dispatchEvent(new Event('resize'));
      };
      tools.append(select);
      select.onchange();
    }
    for (const { panel } of panels) tools.append(panel);
    // Palette swatches update their labels as the study changes.
    document.addEventListener('pointerover', event => {
      const swatch = event.target.closest('[data-tooltip]');
      if (swatch) swatch.title = swatch.dataset.tooltip;
    });
    for (const icon of document.querySelectorAll('[data-lucide="plus"]')) {
      icon.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14M12 5v14"/></svg>';
    }
  });
})();
