/* ==========================================================================
   АЯРА — Двухслойная карусель бутылок, пузырьки газации, звук и визитка
   ========================================================================== */
(function () {
  const DRINKS = window.AYARA_DRINKS || [];
  const INGREDIENTS = window.AYARA_INGREDIENTS || [];
  if (!DRINKS.length) return;

  let activeIndex = 0;
  let isTransitioning = false;
  let transitionTimerA = null;
  let transitionTimerB = null;
  let isChilled = false;
  let soundEnabled = false;
  let audioCtx = null;

  // DOM refs
  const root = document.documentElement;
  const topbar = document.getElementById('topbar');
  const heroStage = document.getElementById('heroStage');
  const heroVisualWrap = document.getElementById('heroVisualWrap');
  let scenes = [];
  const dragCursor = document.getElementById('dragCursor');
  const liquidWaveFill = document.getElementById('liquidWaveFill');
  const liquidWavePath = document.getElementById('liquidWavePath');
  const heroWatermark = document.getElementById('heroWatermark');
  const heroInfo = document.getElementById('heroInfo');
  const heroPanel = document.getElementById('heroPanel');

  const elEyebrow = document.getElementById('heroEyebrow');
  const elTitle = document.getElementById('heroTitle');
  const elTagline = document.getElementById('heroTagline');
  const elDesc = document.getElementById('heroDesc');
  const elNotes = document.getElementById('heroNotes');
  const elVol = document.getElementById('heroVol');
  const elVessel = document.getElementById('heroVessel');

  const elPanelFlavor = document.getElementById('panelFlavorName');
  const elProfileRows = document.getElementById('profileRows');
  const elChillBtn = document.getElementById('chillToggle');
  const elChillTitle = document.getElementById('chillBtnTitle');
  const elChillSub = document.getElementById('chillBtnSub');
  const elDockThumbs = document.getElementById('dockThumbs');
  const elDockCounter = document.getElementById('dockCounter');
  const elDockProgress = document.getElementById('dockProgressFill');

  const elCatalogGrid = document.getElementById('catalogGrid');
  const elCatalogCount = document.getElementById('catalogCount');
  const elIngredientsGrid = document.getElementById('ingredientsGrid');
  const elSoundBtn = document.getElementById('soundToggle');
  const elModal = document.getElementById('wholesaleModal');
  const elScopeCurrentBtn = document.getElementById('scopeCurrentBtn');
  const elToast = document.getElementById('toast');

  // ========================================================================
  // 1. SYNTHESIZED TACTILE CAP-POP + CARBONATION FIZZ (WEB AUDIO API)
  // ========================================================================
  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
  }

  function playFizzSound(isCan) {
    if (!soundEnabled) return;
    try {
      ensureAudio();
      if (!audioCtx) return;
      const now = audioCtx.currentTime;

      // Subtle crisp pop / tab click
      const osc = audioCtx.createOscillator();
      const popGain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isCan ? 920 : 540, now);
      osc.frequency.exponentialRampToValueAtTime(isCan ? 210 : 140, now + 0.045);
      popGain.gain.setValueAtTime(0.09, now);
      popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(popGain).connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.06);

      // Airy carbonated fizz burst (filtered white noise)
      const dur = 0.28;
      const len = Math.floor(audioCtx.sampleRate * dur);
      const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.4);
      }
      const noise = audioCtx.createBufferSource();
      noise.buffer = buf;

      const hp = audioCtx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(isCan ? 4800 : 3800, now);
      hp.Q.setValueAtTime(1.1, now);

      const fizzGain = audioCtx.createGain();
      fizzGain.gain.setValueAtTime(0.001, now);
      fizzGain.gain.linearRampToValueAtTime(0.055, now + 0.025);
      fizzGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      noise.connect(hp).connect(fizzGain).connect(audioCtx.destination);
      noise.start(now + 0.015);
      noise.stop(now + dur + 0.02);
    } catch (_) {
      // ignore autoplay blocks cleanly
    }
  }

  function playIceClinkSound() {
    if (!soundEnabled) return;
    try {
      ensureAudio();
      if (!audioCtx) return;
      const now = audioCtx.currentTime;
      // Two bright crystalline ice-clink chimes
      [2150, 2860].forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.055);
        g.gain.setValueAtTime(0.06, now + idx * 0.055);
        g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.055 + 0.19);
        osc.connect(g).connect(audioCtx.destination);
        osc.start(now + idx * 0.055);
        osc.stop(now + idx * 0.055 + 0.2);
      });
    } catch (_) {}
  }

  // ========================================================================
  // 2. LIVE CARBONATION MICRO-BUBBLES CANVAS (WITH FIZZ BURST ON SWITCH)
  // ========================================================================
  const canvas = document.getElementById('bubblesCanvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  let bubbles = [];
  let bubbleColor = DRINKS[0].bubbleColor;
  let burstBoost = 0;

  function initBubbles() {
    if (!canvas || !ctx) return;
    const resize = () => {
      const rect = heroStage.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const makeBubble = (randomY = true) => {
      const rect = heroStage.getBoundingClientRect();
      // Concentrate gently near the center 58% around the bottle
      const spread = (Math.random() - 0.5) * rect.width * 0.68;
      return {
        x: rect.width * 0.5 + spread,
        y: randomY ? Math.random() * rect.height : rect.height + 12 + Math.random() * 40,
        r: 1.2 + Math.random() * 3.4,
        vy: 0.35 + Math.random() * 0.85,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleAmp: 0.25 + Math.random() * 0.55,
        alpha: 0.22 + Math.random() * 0.48
      };
    };

    bubbles = Array.from({ length: 44 }, () => makeBubble(true));
    const flakes = Array.from({ length: 34 }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      r: 1.0 + Math.random() * 2.4,
      vy: 0.45 + Math.random() * 1.15,
      vx: (Math.random() - 0.5) * 0.45,
      alpha: 0.25 + Math.random() * 0.55
    }));
    let frostAlpha = 0;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    function tick() {
      const rect = heroStage.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, rect.height);
      burstBoost *= 0.94;
      frostAlpha += ((isChilled ? 1 : 0) - frostAlpha) * 0.08;

      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        const isStill = DRINKS[activeIndex]?.id === 'wat-still';
        if (isStill && !isChilled) continue;
        b.y -= b.vy * (1 + burstBoost * 3.4);
        b.wobblePhase += 0.024;
        b.x += Math.sin(b.wobblePhase) * b.wobbleAmp;

        if (b.y < -14) {
          bubbles[i] = makeBubble(false);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = b.alpha;
        ctx.strokeStyle = isChilled ? 'rgba(205, 244, 255, 0.72)' : bubbleColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath();
        ctx.arc(b.x - b.r * 0.32, b.y - b.r * 0.32, Math.max(0.5, b.r * 0.28), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Fine sparkling frost crystals when "Пить охлаждённым" is active
      if (frostAlpha > 0.02) {
        for (let i = 0; i < flakes.length; i++) {
          const f = flakes[i];
          f.y += f.vy;
          f.x += f.vx;
          if (f.y > rect.height + 10) {
            f.y = -8;
            f.x = Math.random() * rect.width;
          }
          if (f.x < -10) f.x = rect.width + 6;
          if (f.x > rect.width + 10) f.x = -6;

          ctx.save();
          ctx.globalAlpha = f.alpha * frostAlpha;
          ctx.fillStyle = '#E0F7FF';
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  // ========================================================================
  // 3. SCENE POPULATION & DUAL-LAYER SIMULTANEOUS BOTTLE TRANSITION
  // ========================================================================
  function preloadAssets() {
    const urls = new Set();
    DRINKS.forEach((d) => {
      urls.add(d.bottle);
      urls.add(d.fruit);
      urls.add(d.accent);
      urls.add(d.splash);
      urls.add(d.ice);
    });
    urls.forEach((src) => {
      const im = new Image();
      im.src = src;
    });
  }

  function buildScenes() {
    heroVisualWrap.innerHTML = '';
    scenes = DRINKS.map((drink, idx) => {
      const sc = document.createElement('div');
      const isAct = idx === activeIndex;
      sc.className = `visual-scene ${isAct ? 'is-active' : 'is-hidden'}`;
      sc.dataset.drinkId = drink.id;
      sc.setAttribute('aria-hidden', isAct ? 'false' : 'true');
      sc.innerHTML = `
        <div class="bottle-shadow" aria-hidden="true"></div>
        <img class="layer-splash ${drink.line === 'energy' ? 'is-energy' : ''}" src="${drink.splash}" alt="" aria-hidden="true" loading="eager" decoding="async">
        <img class="layer-accent-top" src="${drink.accent}" alt="" aria-hidden="true" loading="eager" decoding="async">
        <img class="layer-ice" src="${drink.ice}" alt="" aria-hidden="true" loading="eager" decoding="async">
        <img class="layer-bottle ${drink.isCan ? 'is-can' : ''}" src="${drink.bottle}" alt="АЯРА ${drink.title}" loading="eager" decoding="async">
        <img class="layer-fruit-main" src="${drink.fruit}" alt="" aria-hidden="true" loading="eager" decoding="async">
        <img class="layer-accent-bokeh" src="${drink.accent}" alt="" aria-hidden="true" loading="eager" decoding="async">
      `;
      heroVisualWrap.appendChild(sc);
      return sc;
    });
  }

  function applyTheme(drink) {
    const t = drink.theme;
    root.style.setProperty('--stage-bg', t.bg);
    root.style.setProperty('--stage-bg-deep', t.bgDeep);
    root.style.setProperty('--stage-glow', t.glow);
    root.style.setProperty('--stage-ink', t.ink);
    root.style.setProperty('--stage-ink-muted', t.inkMuted);
    root.style.setProperty('--stage-border', t.border);
    root.style.setProperty('--stage-panel', t.panel);
    root.style.setProperty('--stage-panel-strong', t.panelStrong);
    root.style.setProperty('--stage-accent', t.accent);
    root.style.setProperty('--stage-btn-bg', t.btnBg);
    root.style.setProperty('--stage-btn-ink', t.btnInk);
    root.style.setProperty('--stage-wm', t.wm);
    bubbleColor = drink.bubbleColor;
    heroStage.classList.toggle('is-energy-mode', Boolean(drink.isCan));
  }

  function renderPips(label, value) {
    let html = `<div class="profile-row"><span>${label}</span><div class="profile-pips">`;
    for (let i = 1; i <= 5; i++) {
      html += `<span class="pip ${i <= value ? 'is-on' : ''}"></span>`;
    }
    html += '</div></div>';
    return html;
  }

  function populateTextAndPanel(drink, idx) {
    const numStr = String(idx + 1).padStart(2, '0');
    elEyebrow.textContent = `${numStr} — ${drink.lineLabel}`;
    elTitle.textContent = drink.title;
    elTagline.textContent = drink.tagline;
    elDesc.textContent = drink.desc;
    elNotes.innerHTML = drink.notes.map((n) => `<span class="note-pill">${n}</span>`).join('');
    elVol.textContent = drink.volume;
    elVessel.textContent = drink.vessel;
    heroWatermark.textContent = drink.watermark;

    elPanelFlavor.textContent = drink.name;
    elProfileRows.innerHTML =
      renderPips('Кислинка', drink.profile.sour) +
      renderPips('Сладость', drink.profile.sweet) +
      renderPips('Газация', drink.profile.fizz);

    elScopeCurrentBtn.textContent = drink.title;
    elScopeCurrentBtn.dataset.scope = `${drink.title} (${drink.volume})`;

    document.querySelectorAll('.line-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.line === drink.line);
    });

    elDockCounter.textContent = `${numStr} / ${String(DRINKS.length).padStart(2, '0')}`;
    elDockProgress.style.width = `${((idx + 1) / DRINKS.length) * 100}%`;
    elDockThumbs.querySelectorAll('.dock-thumb').forEach((btn, i) => {
      const isAct = i === idx;
      btn.classList.toggle('is-active', isAct);
      if (isAct && elDockThumbs.scrollWidth > elDockThumbs.clientWidth) {
        const targetLeft = btn.offsetLeft - elDockThumbs.clientWidth / 2 + btn.clientWidth / 2;
        elDockThumbs.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
      }
    });
  }

  function switchDrink(newIdx, direction = 1) {
    const target = ((newIdx % DRINKS.length) + DRINKS.length) % DRINKS.length;
    if (target === activeIndex || isTransitioning) return;
    isTransitioning = true;
    clearTimeout(transitionTimerA);
    clearTimeout(transitionTimerB);

    const nextDrink = DRINKS[target];
    const outScene = scenes[activeIndex];
    const inScene = scenes[target];

    // Ensure every non-participating scene is cleanly hidden
    scenes.forEach((sc, i) => {
      if (i !== activeIndex && i !== target) {
        sc.classList.remove('is-active', 'glide-out-left', 'glide-out-right', 'prep-left', 'prep-right');
        sc.classList.add('is-hidden');
        sc.setAttribute('aria-hidden', 'true');
      }
    });

    // Sound + live carbonation fizz burst!
    playFizzSound(Boolean(nextDrink.isCan));
    burstBoost = 1.0;

    // 1. Trigger liquid drip curtain
    liquidWavePath.setAttribute('fill', nextDrink.theme.bg);
    liquidWaveFill.classList.remove('is-pouring');
    void liquidWaveFill.offsetWidth;
    liquidWaveFill.classList.add('is-pouring');

    // 2. Position dedicated incoming scene offscreen (its <img> srcs NEVER mutate!), then glide BOTH!
    inScene.classList.remove('is-hidden', 'is-active', 'glide-out-left', 'glide-out-right', 'prep-left', 'prep-right');
    inScene.classList.add(direction >= 0 ? 'prep-right' : 'prep-left');
    inScene.setAttribute('aria-hidden', 'false');
    void inScene.offsetWidth;

    heroInfo.classList.add('is-switching');
    heroPanel.classList.add('is-switching');
    heroWatermark.classList.add('is-switching');

    requestAnimationFrame(() => {
      outScene.classList.remove('is-active');
      outScene.classList.add(direction >= 0 ? 'glide-out-left' : 'glide-out-right');
      outScene.setAttribute('aria-hidden', 'true');

      inScene.classList.remove('prep-right', 'prep-left');
      inScene.classList.add('is-active');

      transitionTimerA = setTimeout(() => {
        activeIndex = target;
        applyTheme(nextDrink);
        populateTextAndPanel(nextDrink, activeIndex);
        heroInfo.classList.remove('is-switching');
        heroPanel.classList.remove('is-switching');
        heroWatermark.classList.remove('is-switching');
      }, 170);

      transitionTimerB = setTimeout(() => {
        outScene.classList.remove('glide-out-left', 'glide-out-right');
        outScene.classList.add('is-hidden');
        isTransitioning = false;
      }, 680);
    });
  }

  // ========================================================================
  // 4. DOCK, CATALOG GRID & INGREDIENTS RENDERING
  // ========================================================================
  function buildDock() {
    elDockThumbs.innerHTML = '';
    DRINKS.forEach((d, idx) => {
      if (idx === 4 || idx === 6) {
        const div = document.createElement('span');
        div.className = 'dock-divider';
        elDockThumbs.appendChild(div);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dock-thumb';
      btn.style.setProperty('--thumb-bg', d.theme.bg);
      btn.title = `${d.title} (${d.volume})`;
      btn.setAttribute('aria-label', d.title);
      btn.innerHTML = `<img src="${d.bottle}" alt="${d.name}" loading="eager">`;
      btn.addEventListener('click', () => {
        switchDrink(idx, idx >= activeIndex ? 1 : -1);
      });
      elDockThumbs.appendChild(btn);
    });
  }

  function renderCatalog(filter = 'all') {
    const filtered = DRINKS.map((d, index) => ({ ...d, index })).filter((d) => {
      if (filter === 'all') return true;
      return d.line === filter;
    });

    const LINE_BADGE = { lemonade: 'ЛИМОНАД', energy: 'ЭНЕРГЕТИК', water: 'ГОРНАЯ ВОДА' };
    elCatalogCount.textContent = `Показано: ${filtered.length} из ${DRINKS.length}`;

    elCatalogGrid.innerHTML = filtered
      .map(
        (d) => `
      <article class="drink-card" style="
        --c-bg:${d.theme.bg};
        --c-bg-deep:${d.theme.bgDeep};
        --c-ink:${d.theme.ink};
        --c-border:${d.theme.border};
        --c-btn-bg:${d.theme.btnBg};
        --c-btn-ink:${d.theme.btnInk};
        --c-wm:${d.theme.wm};
      ">
        <span class="card-wm" aria-hidden="true">${d.watermark}</span>
        <div class="card-top-badge">
          <span>${String(d.index + 1).padStart(2, '0')} · ${LINE_BADGE[d.line] || 'НАПИТОК'}</span>
          <span>${d.vessel}</span>
        </div>
        <div class="card-visual">
          <img class="card-bottle ${d.isCan ? 'is-can' : ''}" src="${d.bottle}" alt="АЯРА ${d.title}" loading="lazy">
          <img class="card-fruit" src="${d.fruit}" alt="" loading="lazy">
        </div>
        <div class="card-body">
          <div class="card-header-line">
            <h3 class="card-title">${d.title}</h3>
            <span class="card-vol">${d.volume}</span>
          </div>
          <p class="card-desc">${d.desc}</p>
          <div class="card-actions">
            <span class="card-pack-tag">${d.vessel}</span>
            <button type="button" class="card-btn-explore" data-explore="${d.index}">Смотреть вкус ↑</button>
          </div>
        </div>
      </article>`
      )
      .join('');

    elCatalogGrid.querySelectorAll('[data-explore]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.explore);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setTimeout(() => switchDrink(idx, idx >= activeIndex ? 1 : -1), 200);
      });
    });
  }

  function renderIngredients() {
    elIngredientsGrid.innerHTML = INGREDIENTS.map(
      (item) => `
      <article class="ing-card" style="--i-bg:${item.bg}; --i-deep:${item.deep}; --i-ink:${item.ink};">
        <span class="ing-num" aria-hidden="true">${item.num}</span>
        <div class="ing-img-wrap">
          <img src="${item.img}" alt="${item.name}" loading="lazy">
        </div>
        <div>
          <h3 class="ing-name">${item.name}</h3>
          <p class="ing-desc">${item.desc}</p>
        </div>
      </article>`
    ).join('');
  }

  // ========================================================================
  // 5. PARALLAX, CUSTOM "< ТЯНИ >" CURSOR, SWIPE & MODAL
  // ========================================================================
  let toastTimer = null;
  function showToast(msg) {
    elToast.textContent = msg;
    elToast.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elToast.classList.remove('is-show'), 2800);
  }

  // Silky rAF-lerped mouse parallax (zero CSS transform-transition stutter)
  let targetNx = 0;
  let targetNy = 0;
  let curNx = 0;
  let curNy = 0;
  let parallaxRaf = 0;

  function applyParallax(nx, ny) {
    scenes.forEach((sc) => {
      sc.style.setProperty('--px-bottle', `${(nx * -12).toFixed(2)}px`);
      sc.style.setProperty('--py-bottle', `${(ny * -8).toFixed(2)}px`);
      sc.style.setProperty('--px-splash', `${(nx * 22).toFixed(2)}px`);
      sc.style.setProperty('--py-splash', `${(ny * 16).toFixed(2)}px`);
      sc.style.setProperty('--px-fruit', `${(nx * -26).toFixed(2)}px`);
      sc.style.setProperty('--py-fruit', `${(ny * -20).toFixed(2)}px`);
      sc.style.setProperty('--px-ice', `${(nx * 30).toFixed(2)}px`);
      sc.style.setProperty('--py-ice', `${(ny * -22).toFixed(2)}px`);
      sc.style.setProperty('--px-bokeh', `${(nx * -42).toFixed(2)}px`);
      sc.style.setProperty('--py-bokeh', `${(ny * -30).toFixed(2)}px`);
    });
  }

  function stepParallax() {
    curNx += (targetNx - curNx) * 0.085;
    curNy += (targetNy - curNy) * 0.085;
    applyParallax(curNx, curNy);
    if (Math.abs(targetNx - curNx) > 0.0008 || Math.abs(targetNy - curNy) > 0.0008) {
      parallaxRaf = requestAnimationFrame(stepParallax);
    } else {
      curNx = targetNx;
      curNy = targetNy;
      applyParallax(curNx, curNy);
      parallaxRaf = 0;
    }
  }

  function kickParallax() {
    if (!parallaxRaf) parallaxRaf = requestAnimationFrame(stepParallax);
  }

  heroStage.addEventListener('mousemove', (e) => {
    const rect = heroStage.getBoundingClientRect();
    targetNx = (e.clientX - rect.left) / rect.width - 0.5;
    targetNy = (e.clientY - rect.top) / rect.height - 0.5;
    kickParallax();
  });

  heroStage.addEventListener('mouseleave', () => {
    targetNx = 0;
    targetNy = 0;
    kickParallax();
  });

  // Custom circular cursor over center bottle stage
  heroVisualWrap.addEventListener('mouseenter', () => dragCursor.classList.add('is-visible'));
  heroVisualWrap.addEventListener('mouseleave', () => dragCursor.classList.remove('is-visible', 'is-dragging'));
  heroVisualWrap.addEventListener('mousemove', (e) => {
    dragCursor.style.left = `${e.clientX}px`;
    dragCursor.style.top = `${e.clientY}px`;
  });

  // Drag / Touch swipe to switch flavors
  let dragStartX = null;
  heroVisualWrap.addEventListener('pointerdown', (e) => {
    dragStartX = e.clientX;
    dragCursor.classList.add('is-dragging');
  });
  window.addEventListener('pointerup', (e) => {
    dragCursor.classList.remove('is-dragging');
    if (dragStartX === null) return;
    const dx = e.clientX - dragStartX;
    dragStartX = null;
    if (Math.abs(dx) > 42) {
      switchDrink(activeIndex + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
    }
  });

  // Keyboard navigation
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'ArrowRight') switchDrink(activeIndex + 1, 1);
    if (e.key === 'ArrowLeft') switchDrink(activeIndex - 1, -1);
    if (e.key === 'Escape') toggleModal(false);
  });

  window.addEventListener('scroll', () => {
    topbar.classList.toggle('is-scrolled', window.scrollY > 40);
  }, { passive: true });

  // Controls
  document.getElementById('prevFlavor').addEventListener('click', () => switchDrink(activeIndex - 1, -1));
  document.getElementById('nextFlavor').addEventListener('click', () => switchDrink(activeIndex + 1, 1));

  document.querySelectorAll('.line-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetIdx = DRINKS.findIndex((d) => d.line === btn.dataset.line);
      if (targetIdx < 0) return;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      switchDrink(targetIdx, targetIdx >= activeIndex ? 1 : -1);
    });
  });

  elSoundBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    elSoundBtn.classList.toggle('is-on', soundEnabled);
    elSoundBtn.setAttribute('aria-pressed', String(soundEnabled));
    if (soundEnabled) {
      playFizzSound(Boolean(DRINKS[activeIndex].isCan));
      showToast('Звук газации включён');
    } else {
      showToast('Звук выключен');
    }
  });

  function setChilled(next) {
    isChilled = next;
    heroStage.classList.toggle('is-chilled', isChilled);
    elChillBtn.classList.toggle('is-chilled', isChilled);
    elChillBtn.setAttribute('aria-pressed', String(isChilled));
    elChillTitle.textContent = isChilled ? 'Охлаждено · идеально' : 'Пить охлаждённым';
    elChillSub.textContent = isChilled ? 'Нажми ещё раз, чтобы убрать иней' : 'Нажми — охладить до +4 °C';
    if (isChilled) {
      burstBoost = 0.85;
      playIceClinkSound();
    }
  }

  elChillBtn.addEventListener('click', () => setChilled(!isChilled));

  document.querySelectorAll('.filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.filter-pill').forEach((p) => p.classList.toggle('is-active', p === pill));
      renderCatalog(pill.dataset.filter);
    });
  });

  // Wholesale Modal
  function toggleModal(open) {
    elModal.classList.toggle('is-open', open);
    elModal.setAttribute('aria-hidden', String(!open));
  }

  document.getElementById('openWholesaleTop').addEventListener('click', () => toggleModal(true));
  document.getElementById('openWholesalePanel').addEventListener('click', () => toggleModal(true));
  document.getElementById('modalClose').addEventListener('click', () => toggleModal(false));
  elModal.addEventListener('click', (e) => {
    if (e.target === elModal) toggleModal(false);
  });

  document.querySelectorAll('.scope-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.scope-pill').forEach((p) => p.classList.toggle('is-active', p === pill));
    });
  });

  document.getElementById('modalForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const activeScope = document.querySelector('.scope-pill.is-active')?.dataset.scope || 'Вся линейка';
    document.getElementById('modalName').value = '';
    document.getElementById('modalContact').value = '';
    toggleModal(false);
    showToast(`Демо-режим: запрос прайса («${activeScope}») готов к подключению`);
  });

  document.getElementById('footerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = document.getElementById('footerContact');
    if (!inp.value.trim()) {
      showToast('Укажите телефон, Telegram или email');
      return;
    }
    inp.value = '';
    showToast('Демо-режим: контакт принят, отправка подключится после привязки реквизитов');
  });

  // Init
  const params = new URLSearchParams(window.location.search);
  const qFlavor = params.get('flavor');
  if (qFlavor) {
    const byId = DRINKS.findIndex((d) => d.id === qFlavor);
    if (byId >= 0) activeIndex = byId;
    else if (!Number.isNaN(Number(qFlavor))) {
      const idx = Number(qFlavor);
      if (idx >= 0 && idx < DRINKS.length) activeIndex = idx;
    }
  }

  buildScenes();
  buildDock();
  applyTheme(DRINKS[activeIndex]);
  populateTextAndPanel(DRINKS[activeIndex], activeIndex);
  renderCatalog('all');
  renderIngredients();
  preloadAssets();
  initBubbles();
  if (params.get('chill') === '1') setChilled(true);

  if (window.location.hash) {
    const el = document.querySelector(window.location.hash);
    if (el) setTimeout(() => el.scrollIntoView({ behavior: 'instant' }), 60);
  }
})();
