/* Local illustration-only enhancement. The page loads a complete static SVG without JavaScript. */
(() => {
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  for (const figure of document.querySelectorAll('.pdg-energy-figure')) {
    const img = figure.querySelector('.pdg-energy-image');
    const toggle = figure.querySelector('.pdg-energy-motion');
    if (!img || !toggle || !img.dataset.motionSrc || !img.dataset.stillSrc) continue;
    let paused = preference.matches;
    const update = () => {
      const label = paused ? 'Включи анимацията' : 'Спри анимацията';
      toggle.disabled = preference.matches;
      img.src = paused ? img.dataset.stillSrc : img.dataset.motionSrc;
      toggle.title = preference.matches ? 'Анимацията е изключена в системните настройки' : label;
      toggle.setAttribute('aria-label', 'Пауза на анимацията');
      toggle.setAttribute('aria-pressed', String(paused));
      toggle.firstElementChild.textContent = paused ? '▶' : 'Ⅱ';
    };
    toggle.addEventListener('click', () => { paused = !paused; update(); });
    const onPreference = event => { paused = event.matches; update(); };
    if (preference.addEventListener) preference.addEventListener('change', onPreference);
    else if (preference.addListener) preference.addListener(onPreference);
    update();
    toggle.hidden = false;
  }
})();
