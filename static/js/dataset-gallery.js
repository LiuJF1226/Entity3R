(() => {
  const film = document.getElementById('ew-cover-film');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let enabled = !motion.matches, visible = false;
  function sync() {
    if (enabled && visible && !document.hidden && document.documentElement.dataset.projectView === 'dataset') {
      if (film.paused) film.play().catch(() => {});
    } else film.pause();
  }
  document.querySelector('.ew-motion-key').addEventListener('click', () => { enabled = film.paused; sync(); });
  motion.addEventListener('change', () => { enabled = !motion.matches; sync(); });
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }).observe(film.closest('.ew-cover'));
  document.addEventListener('project:view', sync);
  document.addEventListener('visibilitychange', sync);
})();

(() => {
  const scenes = [
    ['likeadragon8_001', 'Like a Dragon 8'],
    ['gallery_wukong_03', 'Black Myth: Wukong'],
    ['gallery_scannetpp_01', 'ScanNet++ · Scene 1'],
    ['gallery_gtav_02', 'GTA V · Scene 2'],
    ['dynamic_replica', 'Dynamic Replica'],
    ['gallery_omniworld_03', 'OmniWorld · Scene 3'],
    ['gallery_dl3dv_02', 'DL3DV-10K · Scene 2'],
    ['ff7remake', 'FF7 Remake'],
    ['gallery_hoi4d_01', 'HOI4D'],
    ['gallery_horizon_driving_01', 'Horizon Sim Driving'],
    ['gallery_likeadragon8_01', 'Like a Dragon 8 · Scene 1'],
    ['gallery_dl3dv_05', 'DL3DV-10K · Scene 5'],
    ['gallery_omniworld_02', 'OmniWorld · Scene 2'],
    ['waymo_5346_5366', 'Waymo Open Dataset'],
    ['witcher3', 'The Witcher 3'],
    ['gallery_dl3dv_01', 'DL3DV-10K · Scene 1'],
    ['gallery_cyberpunk2077_01', 'Cyberpunk 2077'],
    ['gallery_ff7rebirth_01', 'FF7 Rebirth · Scene 1'],
    ['gallery_gtav_01', 'GTA V · Scene 1'],
    ['dl3dv', 'DL3DV-10K'],
    ['gallery_omniworld_01', 'OmniWorld · Scene 1'],
  ];
  const strip = document.getElementById('scene-gallery');
  const track = strip.firstElementChild;
  const previous = strip.previousElementSibling;
  const next = strip.nextElementSibling;
  const video = document.getElementById('dataset-sample-video');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const media = 'static/videos/datasample/';
  const buttons = new Map();
  let current, visible = false, resume = !motion.matches;
  let firstVisible = 0, stripWidth = 0;

  function windowSize() {
    return Number(getComputedStyle(strip).getPropertyValue('--scenes-per-view'));
  }

  function showWindow(index, animate = false) {
    const count = windowSize();
    const lastStart = Math.max(0, scenes.length - count);
    firstVisible = Math.max(0, Math.min(index, lastStart));
    track.classList.toggle('is-sliding', animate && !motion.matches);
    track.style.transform = `translateX(-${track.children[firstVisible].offsetLeft}px)`;
    previous.disabled = firstVisible === 0;
    next.disabled = firstVisible === lastStart;
    [...track.children].forEach((button, i) => {
      button.tabIndex = i >= firstVisible && i < firstVisible + count ? 0 : -1;
    });
  }

  for (const arrow of [previous, next])
    arrow.addEventListener('click', () => showWindow(firstVisible + Number(arrow.dataset.sceneStep), true));

  new ResizeObserver(() => {
    if (strip.clientWidth && strip.clientWidth !== stripWidth && buttons.size) {
      stripWidth = strip.clientWidth;
      showWindow(firstVisible);
    }
  }).observe(strip);

  function playback() {
    const onScreen = visible && !document.hidden && document.documentElement.dataset.projectView === 'dataset';
    if (!onScreen && !video.paused) {
      resume = true;
      video.pause();
    } else if (onScreen && current && resume) {
      resume = false;
      video.play().catch(() => {});
    }
  }

  function select(id, fromClick = false) {
    const scene = scenes.find(([key]) => key === id);
    if (!scene || id === current) return;
    buttons.get(current)?.setAttribute('aria-pressed', 'false');
    const button = buttons.get(id);
    button.setAttribute('aria-pressed', 'true');
    if (!fromClick) {
      const index = scenes.indexOf(scene);
      if (index < firstVisible || index >= firstVisible + windowSize())
        showWindow(Math.floor(index / 3) * 3);
    }
    current = id;
    if (fromClick) video.preload = 'auto';
    const restoredPace = id === 'gallery_gtav_02' || id === 'gallery_hoi4d_01';
    const revision = restoredPace ? '?v=4' : (id.startsWith('gallery_') || id === 'waymo_5346_5366' ? '?v=3' : '');
    video.src = media + id + '.mp4' + revision;
    video.setAttribute('aria-label', scene[1]);
    resume = fromClick || !motion.matches;
    playback();
    if (fromClick) history.replaceState(history.state, '', '#dataset/' + encodeURIComponent(id));
  }

  function renderThumbnails() {
    for (const [id, title] of scenes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ew-scene-pick';
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-controls', video.id);
      button.setAttribute('aria-label', title);
      const frame = document.createElement('span');
      frame.className = 'data-sample-frame';
      const image = document.createElement('img');
      image.className = 'data-sample-pick';
      image.alt = '';
      image.src = media + 'thumbs/' + id + '.jpg?v=2';
      image.loading = 'lazy';
      frame.append(image);
      button.append(frame);
      button.addEventListener('click', () => select(id, true));
      buttons.set(id, button);
      track.append(button);
    }
  }

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    playback();
  }).observe(video);
  document.addEventListener('visibilitychange', playback);
  document.addEventListener('project:view', ({detail: {view, scene}}) => {
    if (view === 'dataset') {
      if (!buttons.size) {
        renderThumbnails();
        showWindow(0);
      }
      if (buttons.has(scene)) select(scene);
      else if (!current) select(scenes[0][0]);
    }
    playback();
  });
})();
