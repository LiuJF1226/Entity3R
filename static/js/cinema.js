(() => {
  const $ = s => document.querySelector(s);
  $('.hero-links').addEventListener('click', event => {
    if (event.target.closest('a[href=""]')) event.preventDefault();
  });
  const film = $('#hero-film');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const scenes = [
    {title:'Living Room', clip:'living-room-nav', version:'10'},
    {title:'Vintage House', clip:'vintage-house-nav', version:'11'},
    {title:'City Street', clip:'waymo-nav', version:'6'}
  ];
  const bar = $('.scene-switcher'), stops = $('.scene-stops');
  let [current, next] = film.querySelectorAll('video');
  let active = 0, wanted = 0, visible = false, fading = false, tick = 0;
  let dissolve = null;
  const fadeMs = 360;
  const tabs = scenes.map(({title}, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'scene-stop';
    button.setAttribute('aria-controls', film.id);
    button.innerHTML = '<span class="scene-track" aria-hidden="true"><i></i></span><span class="scene-num"></span><span class="scene-name"></span>';
    button.querySelector('.scene-num').textContent = String(i + 1).padStart(2, '0');
    button.querySelector('.scene-name').textContent = title;
    button.addEventListener('click', () => select(i));
    stops.append(button);
    return button;
  });
  const allowed = () => !reduce.matches && !navigator.connection?.saveData && visible && !document.hidden;
  function loadScene(video, index) {
    if (video.dataset.scene === String(index)) return;
    const {clip, version} = scenes[index];
    video.dataset.scene = index;
    video.preload = navigator.connection?.saveData ? 'metadata' : 'auto';
    video.src = 'static/videos/' + clip + '.mp4' + (version ? '?v=' + encodeURIComponent(version) : '');
    video.load();
  }
  function play(video) {
    if (allowed() && video.paused && !video.ended) video.play().catch(() => {});
  }
  function sync() {
    if (dissolve) {
      if (visible && !document.hidden) dissolve.play();
      else dissolve.pause();
    }
    if (!allowed()) { current.pause(); next.pause(); return; }
    play(current);
    if (wanted !== active || fading) play(next);
  }
  function select(index) {
    wanted = (index + scenes.length) % scenes.length;
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-pressed', String(i === wanted));
      tab.style.setProperty('--progress', i < wanted ? '1' : '0');
    });
    prepare();
  }
  function prepare() {
    if (fading) return;
    if (wanted === active) {
      next.pause();
      if (allowed()) loadScene(next, (active + 1) % scenes.length);
      return;
    }
    loadScene(next, wanted);
    play(next);
    reveal();
  }
  function reveal() {
    if (!visible || document.hidden || fading || wanted === active || Number(next.dataset.scene) !== wanted ||
        next.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || (allowed() && next.paused)) return;
    const showing = wanted;
    fading = true;
    // Keep an opaque, decoded frame underneath for the entire dissolve.
    next.style.zIndex = '1';
    const animation = next.animate([{opacity:0}, {opacity:1}], {
      duration:reduce.matches ? 0 : fadeMs, easing:'ease-in-out', fill:'forwards'
    });
    dissolve = animation;
    animation.finished.then(() => {
      dissolve = null;
      current.pause();
      current.classList.remove('is-current');
      next.classList.add('is-current');
      next.style.zIndex = '';
      animation.cancel();
      [current, next] = [next, current];
      next.currentTime = 0;
      active = showing;
      fading = false;
      prepare();
      sync();
      paint();
    });
  }
  function paint() {
    cancelAnimationFrame(tick);
    if (!fading && wanted === active && Number.isFinite(current.duration) && current.duration > 0) {
      tabs[active].style.setProperty('--progress', String(Math.min(1, current.currentTime / current.duration)));
      if (allowed() && current.duration - current.currentTime <= fadeMs / 1000) select(active + 1);
    }
    if (!current.paused && !current.ended) tick = requestAnimationFrame(paint);
  }
  for (const video of [current, next]) {
    video.addEventListener('loadeddata', () => { if (video === next) reveal(); });
    video.addEventListener('playing', () => { if (video === next) reveal(); else paint(); });
    video.addEventListener('ended', () => {
      if (video === current && wanted === active && !fading) select(active + 1);
    });
  }
  bar.querySelectorAll('[data-step]').forEach(button => {
    button.addEventListener('click', () => select(wanted + Number(button.dataset.step)));
  });
  reduce.addEventListener('change',sync);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    }, {threshold: 0}).observe(film);
  } else {
    const checkFilm = () => {
      const rect = film.getBoundingClientRect();
      visible = rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
      sync();
    };
    window.addEventListener('scroll', checkFilm, {passive:true});
    window.addEventListener('resize', checkFilm);
    checkFilm();
  }
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('pageshow',sync);
  document.addEventListener('click',sync);
  current.classList.add('is-current');
  loadScene(current, 0);
  select(0);
  sync();
  bar.hidden = false;

  const reconFilms = [...document.querySelectorAll('#reconstruction-films .screen')];
  const pager = $('.film-pager');
  const count = pager.querySelector('.film-count');
  const playButton = $('.film-play');
  let showing = 0;
  const activeVideo = () => reconFilms[showing].querySelector('video');
  function playActiveFilm() {
    activeVideo().play().catch(syncPlayButton);
  }
  function syncPlayButton() {
    playButton.hidden = !activeVideo().paused;
    playButton.setAttribute('aria-label', 'Play ' + reconFilms[showing].dataset.room + ' reconstruction');
  }
  reconFilms.forEach(figure => {
    const video = figure.querySelector('video');
    video.controls = false;
    video.addEventListener('click', () => {
      // After playback starts, the browser handles clicks on the video and its controls.
      if (!video.controls && video === activeVideo() && video.paused) playActiveFilm();
    });
    video.addEventListener('play', () => {
      video.controls = true;
      if (video === activeVideo() && document.activeElement === playButton) video.focus({preventScroll:true});
      syncPlayButton();
    });
    video.addEventListener('pause', syncPlayButton);
  });
  playButton.addEventListener('click', playActiveFilm);
  function showFilm(index) {
    showing = index;
    reconFilms.forEach((figure, i) => { figure.hidden = i !== index; });
    pager.querySelector('.film-room').textContent = reconFilms[index].dataset.room;
    count.textContent = (index + 1) + ' / ' + reconFilms.length;
    syncPlayButton();
  }
  let filmsVisible = false;
  function autoPlayFilm() {
    if (filmsVisible && !document.hidden && !reduce.matches && !navigator.connection?.saveData) playActiveFilm();
  }
  showFilm(0);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) {
        filmsVisible = false;
        activeVideo().pause();
      } else if (!filmsVisible && entry.intersectionRatio >= 0.15) {
        filmsVisible = true;
        autoPlayFilm();
      }
    }, {threshold: [0, 0.15]}).observe($('#reconstruction-films'));
  }
  pager.hidden = reconFilms.length < 2;
  pager.addEventListener('click', event => {
    const button = event.target.closest('button[data-film-step]');
    if (!button) return;
    const previous = reconFilms[showing].querySelector('video');
    const wasPlaying = !previous.paused;
    previous.pause();
    showFilm((showing + Number(button.dataset.filmStep) + reconFilms.length) % reconFilms.length);
    const video = reconFilms[showing].querySelector('video');
    video.currentTime = 0;
    if (wasPlaying) playActiveFilm();
    else autoPlayFilm();
  });
})();

(() => {
  function normalizeViewerLink() {
    if (location.hash === '#pc-compare') history.replaceState(history.state, '', '#interactive-viewer');
  }
  normalizeViewerLink();
  window.addEventListener('hashchange', normalizeViewerLink);
  const targets = document.querySelectorAll([
    '.theatre-head', '.film-pager', '.reconstruction-films',
    'main > .section > .container > :not(.mv-block)',
    '#interactive-viewer .mv-panel', '#interactive-viewer .mv-layout', '#interactive-viewer .mv-note',
    '#interactive-viewer .cmp-row'
  ].join(','));
  const native = CSS.supports('animation-timeline: view()') &&
    CSS.supports('animation-range: entry 0px entry 28vh');
  if (native) {
    targets.forEach(el => el.classList.add('scroll-reveal'));
    return;
  }
  if (!('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) entry.target.classList.remove('reveal-wait');
      else if (entry.boundingClientRect.top >= entry.rootBounds.bottom)
        entry.target.classList.add('reveal-wait');
    }
  }, {rootMargin: '0px 0px -72px 0px'});
  targets.forEach(el => {
    el.classList.add('reveal-fallback');
    observer.observe(el);
  });
})();
