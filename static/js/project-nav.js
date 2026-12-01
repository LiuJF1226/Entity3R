// Choose the view before the first paint, including when a shared URL opens directly.
(() => {
  const root = document.documentElement;
  const viewer = 'interactive-viewer';
  function route({reload = false} = {}) {
    const url = new URL(location.href);
    if (url.hash === '#pc-compare') url.hash = viewer;
    const hash = url.hash.slice(1);
    const sceneLink = hash.startsWith('dataset/');
    const gallery = sceneLink || ['dataset', 'rgb-preview', 'samples', 'overview', 'data-composition', 'dataset-bibtex'].includes(hash);
    // Read older scene links once, then leave only the page or section in the URL.
    const scene = gallery ? (sceneLink ? hash.slice(8) : url.searchParams.get('scene')) : undefined;
    const anchor = gallery && reload ? 'dataset' : sceneLink ? 'samples' : hash;
    if (url.searchParams.has('scene')) url.searchParams.delete('scene');
    if (sceneLink || (gallery && reload)) url.hash = anchor;
    if (url.href !== location.href) history.replaceState(history.state, '', url);
    if (gallery) return {view: 'dataset', scene, anchor};
    return {view: [viewer, 'viewer-controls', 'interactive'].includes(hash) ? viewer : 'home', anchor: hash};
  }
  const navigationType = performance.getEntriesByType('navigation')[0]?.type;
  const entry = route({reload: navigationType === 'reload'});
  const reloadGallery = entry.view === 'dataset' && navigationType === 'reload';
  root.dataset.projectView = entry.view;

  // A reload can restore a saved scroll offset *after* our initial route has run.
  // Start Home and refreshed galleries at the top; keep back/forward restoration native.
  const isHomeEntry = ['', '#home', '#top'].includes(location.hash);
  const historyVisit = navigationType === 'back_forward';
  if (((isHomeEntry && !historyVisit) || reloadGallery) && 'scrollRestoration' in history) {
    const savedMode = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    window.addEventListener('pageshow', () => {
      requestAnimationFrame(() => { history.scrollRestoration = savedMode; });
    }, {once:true});
  }

  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.querySelector('.project-bar');
    const skip = document.querySelector('.skip');
    const links = [...bar.querySelectorAll('.project-sections a')];
    const pages = {
      home: {title:document.title, skip:'#reconstruction-hero', label:'Skip to scenes'},
      dataset: {title:'EntityWorld Dataset — Entity3R', skip:'#samples', label:'Skip to dataset samples'},
      [viewer]: {title:'Interactive Viewer — Entity3R', skip:'#viewer-controls', label:'Skip to viewer controls'}
    };
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let previous, entering;

    function show({clicked = false, initial = false} = {}) {
      const next = initial ? entry : route();
      const pane = document.getElementById(next.view);
      const changed = previous !== next.view;
      const moveFocus = !initial && changed && !bar.contains(document.activeElement);
      root.dataset.projectView = next.view;
      const page = pages[next.view];
      document.title = page.title;
      skip.href = page.skip;
      skip.textContent = page.label;
      document.dispatchEvent(new CustomEvent('project:view', {detail: next}));
      if (moveFocus) pane.focus({preventScroll:true});
      const target = document.getElementById(next.anchor);
      const scroll = {behavior: clicked && !changed && !reduced.matches ? 'smooth' : 'instant'};
      if (!(initial && isHomeEntry && historyVisit)) {
        if (!next.anchor || next.anchor === 'top' || next.anchor === next.view || (changed && !initial && !target)) {
          window.scrollTo({...scroll, top:0});
        } else if (target && pane.contains(target)) {
          target.scrollIntoView({...scroll, block:'start'});
        }
      }
      if (!initial && changed && !reduced.matches) {
        entering?.cancel();
        entering = pane.animate([{opacity:.55}, {opacity:1}], {duration:180, easing:'ease-out'});
      }
      previous = next.view;
      for (const link of links) {
        if (link.hash === '#' + next.view) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    }

    document.addEventListener('click', event => {
      const a = event.target.closest('a[href^="#"]');
      if (!a || a.target || event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      // Let the browser handle ordinary in-page links (including the skip link).
      if (!bar.contains(a) && !Object.hasOwn(pages, a.hash.slice(1))) return;
      event.preventDefault();
      if (location.hash !== a.hash) history.pushState(null, '', a.hash);
      show({clicked:true});
    });
    window.addEventListener('hashchange', () => show());
    show({initial:true});
  });
})();
