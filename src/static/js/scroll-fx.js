// Zero-dependency Royal Dark Cultural animation engine:
// - Inertial smooth wheel scrolling + lerp-smoothed bidirectional scroll scrub
// - Staggered hero word-rise entrance
// - Velocity-reactive marquee + variable-font width/weight scrub
// - Pointer-tracked 3D card tilt + specular glare + magnetic CTAs
// - Dynamic section aura + timeline progress + ambient embers + custom cursor
(() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const desktopFine = matchMedia('(min-width: 901px) and (pointer: fine)').matches;
  const desktopWidth = matchMedia('(min-width: 901px)').matches;

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  const progressBar = document.getElementById('cs-scroll-progress');
  const pctLabel = document.getElementById('hud-scroll-pct');
  const aura = document.getElementById('cs-section-aura');

  // ---------- 1. Hero staggered char-rise on load ----------
  const heroTitle = document.getElementById('cs-hero-title');
  const splitHeroChars = () => {
    if (!heroTitle || reduced || heroTitle.querySelector('.cs-word')) return;
    const text = (heroTitle.textContent || '').trim();
    if (!text) return;
    const words = text.split(/\s+/);
    heroTitle.setAttribute('aria-label', text);
    heroTitle.textContent = '';
    let n = 0;
    words.forEach((w, wi) => {
      const word = document.createElement('span');
      word.className = 'cs-word';
      word.setAttribute('aria-hidden', 'true');
      for (const ch of w) {
        const clip = document.createElement('span');
        clip.className = 'cs-char-clip';
        const c = document.createElement('span');
        c.className = 'cs-char';
        c.textContent = ch;
        c.style.setProperty('--d', `${120 + n * 38}ms`);
        clip.append(c);
        word.append(clip);
        n++;
      }
      heroTitle.append(word);
      if (wi < words.length - 1) heroTitle.append(' ');
    });
    heroTitle.classList.add('is-split');
  };
  if (heroTitle && !reduced) {
    splitHeroChars();
    const mo = new MutationObserver(() => {
      if (!heroTitle.querySelector('.cs-word')) splitHeroChars();
    });
    mo.observe(heroTitle, { childList: true, characterData: true, subtree: true });
    setTimeout(() => mo.disconnect(), 4000);
  }

  // ---------- 2. Custom magnetic cursor + spotlight glow (desktop fine pointer) ----------
  if (desktopFine && !reduced) {
    const glow = document.getElementById('cs-cursor-glow');
    const dot = document.getElementById('cs-cursor-dot');
    if (glow && dot) {
      let tx = -200, ty = -200, gx = -200, gy = -200, dx = -200, dy = -200, active = false;
      addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse') return;
        tx = e.clientX; ty = e.clientY;
        if (!active) { active = true; glow.style.opacity = '1'; dot.style.opacity = '1'; gx = dx = tx; gy = dy = ty; }
        const over = e.target.closest('a, button, .ev, .html-card, .stage-card, .gal figure, .si-row');
        dot.classList.toggle('is-hover', Boolean(over));
      }, { passive: true });
      addEventListener('pointerleave', () => { active = false; glow.style.opacity = '0'; dot.style.opacity = '0'; });

      const cursorLoop = () => {
        if (active) {
          gx = lerp(gx, tx, 0.12); gy = lerp(gy, ty, 0.12);
          dx = lerp(dx, tx, 0.35); dy = lerp(dy, ty, 0.35);
          glow.style.transform = `translate3d(${gx}px, ${gy}px, 0)`;
          dot.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        }
        requestAnimationFrame(cursorLoop);
      };
      requestAnimationFrame(cursorLoop);
    }

    // Magnetic pull on .btn and .rail-soc + 3D tilt/glare on cards
    const TILT_SEL = '.ev, .html-card, .major, .minor, .stage-card';
    const MAG_SEL = '.btn, .rail-soc';
    let lastMag = null;
    let lastTilt = null;

    document.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const mag = e.target.closest(MAG_SEL);
      if (lastMag && lastMag !== mag) { lastMag.style.transform = ''; lastMag = null; }
      if (mag) {
        const r = mag.getBoundingClientRect();
        const mx = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2), -1, 1) * 6;
        const my = clamp((e.clientY - (r.top + r.height / 2)) / (r.height / 2), -1, 1) * 5;
        mag.style.transform = `translate3d(${mx.toFixed(1)}px, ${my.toFixed(1)}px, 0)`;
        lastMag = mag;
      }

      const card = e.target.closest(TILT_SEL);
      if (lastTilt && lastTilt !== card) {
        lastTilt.style.setProperty('--rx', '0deg');
        lastTilt.style.setProperty('--ry', '0deg');
        lastTilt.dataset.hoverTilt = '';
        lastTilt = null;
      }
      if (card) {
        const r = card.getBoundingClientRect();
        const px = clamp((e.clientX - r.left) / Math.max(1, r.width));
        const py = clamp((e.clientY - r.top) / Math.max(1, r.height));
        const rx = (0.5 - py) * 7;
        const ry = (px - 0.5) * 9;
        card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
        card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
        card.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
        card.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
        card.dataset.hoverRx = rx.toFixed(2);
        card.dataset.hoverRy = ry.toFixed(2);
        lastTilt = card;
      }
    }, { passive: true });

    document.addEventListener('pointerleave', () => {
      if (lastMag) { lastMag.style.transform = ''; lastMag = null; }
      if (lastTilt) {
        lastTilt.style.setProperty('--rx', '0deg');
        lastTilt.style.setProperty('--ry', '0deg');
        lastTilt.dataset.hoverRx = '';
        lastTilt.dataset.hoverRy = '';
        lastTilt = null;
      }
    });
  }

  // ---------- 3. Ambient HTML5 Canvas stage embers (desktop only) ----------
  const canvas = document.getElementById('cs-ambient-canvas');
  if (canvas && desktopWidth && !reduced) {
    const ctx = canvas.getContext('2d');
    if (ctx) {
      let w = 0, h = 0;
      const resize = () => { w = canvas.width = innerWidth; h = canvas.height = innerHeight; };
      resize();
      addEventListener('resize', resize, { passive: true });

      const palette = ['rgba(244, 163, 59, ', 'rgba(200, 16, 69, ', 'rgba(229, 27, 69, ', 'rgba(255, 214, 153, '];
      const particles = Array.from({ length: 38 }, () => ({
        x: Math.random() * innerWidth,
        y: Math.random() * innerHeight,
        r: 1 + Math.random() * 2.4,
        vx: (Math.random() - 0.5) * 0.35,
        vy: -0.25 - Math.random() * 0.5,
        a: 0.25 + Math.random() * 0.55,
        c: palette[Math.floor(Math.random() * palette.length)],
      }));

      let rafId = 0;
      const draw = () => {
        if (document.hidden) { rafId = requestAnimationFrame(draw); return; }
        ctx.clearRect(0, 0, w, h);
        for (const p of particles) {
          p.x += p.vx; p.y += p.vy;
          if (p.y < -12) { p.y = h + 12; p.x = Math.random() * w; }
          if (p.x < -12) p.x = w + 12;
          if (p.x > w + 12) p.x = -12;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fillStyle = `${p.c}${p.a})`;
          ctx.fill();
        }
        rafId = requestAnimationFrame(draw);
      };
      rafId = requestAnimationFrame(draw);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        else if (!document.hidden && !rafId) { rafId = requestAnimationFrame(draw); }
      });
    }
  }

  // ---------- 4. Native compositor-thread scrolling (no wheel hijack) ----------
  // Removing non-passive wheel interception lets the browser scroll on the compositor
  // thread at full display refresh rate with zero 1-2 frame main-thread locks.

  // ---------- 5. Master Bidirectional Scroll & Scrub Loop ----------
  const kineticEls = [...document.querySelectorAll('[data-kinetic]')];
  const track = document.getElementById('cd-scroll-track');
  const parallaxLayers = track ? [...track.querySelectorAll('[data-parallax]')] : [];
  const fogLayers = track ? [...track.querySelectorAll('[data-fog]')] : [];
  const cards3d = track ? [...track.querySelectorAll('.html-card')] : [];
  const scrollCue = document.getElementById('cd-scroll-cue');
  const stageHead = document.getElementById('stage-head');
  const heroCopy = track ? track.querySelector('.cd-hero-copy') : null;
  const pageGhosts = [...document.querySelectorAll('.page-hero .ghost')];
  const timeline = document.querySelector('.timeline');
  const hudLeftItems = [...document.querySelectorAll('.hud-left .rail-item')];
  const homeSections = document.body.classList.contains('home') ? [
    { id: 'cd-scroll-track', nav: 'home' },
    { id: 'fest-spotlight', nav: 'carpe-diem' },
    { id: 'home-events', nav: 'events' },
    { id: 'about', nav: 'about' },
    { id: 'home-gallery', nav: 'gallery' },
  ].map(s => ({ el: document.getElementById(s.id), nav: s.nav })).filter(s => s.el) : [];

  if (scrollCue) {
    scrollCue.addEventListener('click', () => {
      document.getElementById('fest-spotlight')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
    });
  }

  const AURA_STOPS = [
    ['rgba(200, 16, 69, 0.16)', 'rgba(244, 163, 59, 0.11)'],
    ['rgba(229, 27, 69, 0.18)', 'rgba(244, 163, 59, 0.14)'],
    ['rgba(20, 167, 90, 0.13)', 'rgba(200, 16, 69, 0.14)'],
    ['rgba(184, 124, 216, 0.15)', 'rgba(244, 163, 59, 0.12)'],
  ];

  let lastFrameY = -1;
  let auraBucket = -1;
  let cachedMaxScroll = Math.max(1, document.documentElement.scrollHeight - innerHeight);
  let cachedTrackTotal = track ? Math.max(1, track.offsetHeight - innerHeight) : 1;
  const refreshMetrics = () => {
    cachedMaxScroll = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    if (track) cachedTrackTotal = Math.max(1, track.offsetHeight - innerHeight);
  };
  addEventListener('resize', refreshMetrics, { passive: true });
  addEventListener('load', refreshMetrics, { passive: true });

  let scheduled = false;
  const scheduleUpdate = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(update);
  };

  const update = () => {
    scheduled = false;
    const curY = scrollY;
    if (curY === lastFrameY) return;
    lastFrameY = curY;

    // Batch ALL DOM geometry reads before ANY DOM style writes (zero layout thrash)
    const trackRect = track ? track.getBoundingClientRect() : null;
    const p = trackRect ? clamp(-trackRect.top / cachedTrackTotal) : 0;

    const ratio = clamp(curY / cachedMaxScroll);
    const homeSecRects = (homeSections.length && hudLeftItems.length)
      ? homeSections.map(s => ({ nav: s.nav, rect: s.el.getBoundingClientRect() }))
      : null;

    let kineticRects = null;
    let timelineRect = null;
    if (desktopWidth && !reduced) {
      kineticRects = kineticEls.map(el => el.getBoundingClientRect());
      if (timeline) timelineRect = timeline.getBoundingClientRect();
    }

    // Batch ALL DOM style writes
    if (progressBar) progressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    if (pctLabel) pctLabel.textContent = `${String(Math.round(ratio * 100)).padStart(2, '0')}%`;

    // Section-level scroll-spy on homepage left HUD rail
    if (homeSecRects) {
      let activeNav = 'home';
      const mid = innerHeight * 0.42;
      for (const s of homeSecRects) {
        if (s.rect.top <= mid && s.rect.bottom > 80) activeNav = s.nav;
      }
      for (const item of hudLeftItems) {
        item.classList.toggle('is-sec', item.dataset.nav === activeNav && activeNav !== 'home');
      }
    }

    if (desktopWidth && !reduced) {
      // Dynamic background aura hue shift
      if (aura) {
        const b = Math.min(AURA_STOPS.length - 1, Math.floor(ratio * AURA_STOPS.length));
        if (b !== auraBucket) {
          auraBucket = b;
          aura.style.setProperty('--aura-a', AURA_STOPS[b][0]);
          aura.style.setProperty('--aura-b', AURA_STOPS[b][1]);
        }
      }

      // Kinetic typography (skip off-screen)
      for (let i = 0; i < kineticEls.length; i++) {
        const rect = kineticRects[i];
        if (rect.bottom < -120 || rect.top > innerHeight + 120) continue;
        const el = kineticEls[i];
        const center = rect.top + rect.height * 0.5;
        const norm = clamp((innerHeight - center) / (innerHeight * 0.9), -0.5, 1.2);
        const mode = el.dataset.kinetic;
        if (mode === 'scale') {
          el.style.transform = `scale(${lerp(0.92, 1.04, clamp(norm)).toFixed(3)})`;
        } else if (mode === 'split-left') {
          el.style.transform = `translate3d(${lerp(36, -16, clamp(norm)).toFixed(1)}px, 0, 0)`;
        } else if (mode === 'split-right') {
          el.style.transform = `translate3d(${lerp(-36, 16, clamp(norm)).toFixed(1)}px, 0, 0)`;
        }
      }

      // Inner-page hero watermark parallax
      for (const ghost of pageGhosts) {
        const shift = clamp(curY / 420, 0, 1);
        ghost.style.transform = `translate3d(${(-shift * 48).toFixed(1)}px, ${(shift * 14).toFixed(1)}px, 0)`;
      }

      // Timeline progress line (/about)
      if (timeline && timelineRect) {
        const tp = clamp((innerHeight * 0.65 - timelineRect.top) / Math.max(1, timelineRect.height));
        timeline.style.setProperty('--tl-prog', tp.toFixed(3));
      }

      // Linear, 1:1 scroll-linked homepage 3D stage track (skip when scrolled past)
      if (track && trackRect && trackRect.bottom > 0 && trackRect.top < innerHeight) {
        if (heroCopy) {
          const heroFade = clamp(1 - p / 0.2);
          heroCopy.style.opacity = heroFade.toFixed(3);
          heroCopy.style.transform = `translate3d(0, ${(p * -240).toFixed(1)}px, 0) scale(${lerp(1, 0.9, clamp(p / 0.22)).toFixed(3)})`;
          heroCopy.style.pointerEvents = heroFade > 0.15 ? 'auto' : 'none';
        }

        if (scrollCue) scrollCue.style.opacity = clamp(1 - p / 0.1).toFixed(3);

        for (const layer of parallaxLayers) {
          const speed = Number(layer.dataset.parallax || 0);
          layer.style.transform = `translate3d(0, ${(p * speed * -180).toFixed(1)}px, 0) scale(${(1 + p * Math.abs(speed) * 0.14).toFixed(3)})`;
        }

        for (const fog of fogLayers) {
          const dir = Number(fog.dataset.fog || 1);
          const fogP = clamp(p / 0.42);
          fog.style.transform = `translate3d(${(dir * fogP * 38).toFixed(1)}vw, ${(fogP * -18).toFixed(1)}px, 0) scale(${(1 + fogP * 0.3).toFixed(3)})`;
          fog.style.opacity = lerp(0.55, 0, fogP).toFixed(3);
        }

        if (stageHead) {
          const hp = clamp((p - 0.3) / 0.28);
          const exitP = clamp((p - 0.82) / 0.18);
          stageHead.style.opacity = (hp * (1 - exitP)).toFixed(3);
          stageHead.style.transform = `translate3d(0, ${lerp(40, 0, hp).toFixed(1)}px, 0)`;
          stageHead.style.letterSpacing = `${lerp(0.18, -0.01, hp).toFixed(3)}em`;
        }

        if (cards3d.length) {
          const stageP = clamp((p - 0.26) / 0.44);
          const exitP = clamp((p - 0.82) / 0.18);
          const opacity = stageP * (1 - exitP * 0.65);

          cards3d.forEach((card, idx) => {
            const offset = idx - 1;
            const spreadX = offset * lerp(18, 325, stageP);
            const arcY = Math.abs(offset) * lerp(40, 26, stageP) + lerp(110, 0, stageP);
            const baseRotY = offset * lerp(28, 16, stageP) * -1;
            const hoverRx = Number(card.dataset.hoverRx || 0);
            const hoverRy = Number(card.dataset.hoverRy || 0);
            const sc = (idx === 1 ? 1.05 : 0.96) * lerp(0.84, 1, stageP);
            card.style.opacity = opacity.toFixed(3);
            card.style.transform = `translate3d(calc(-50% + ${spreadX.toFixed(1)}px), calc(-50% + ${arcY.toFixed(1)}px), 0) perspective(1100px) rotateX(${hoverRx.toFixed(2)}deg) rotateY(${(baseRotY + hoverRy).toFixed(2)}deg) scale(${sc.toFixed(3)})`;
            card.style.pointerEvents = opacity > 0.35 ? 'auto' : 'none';
          });
        }
      }
    }
  };

  update();
  addEventListener('scroll', scheduleUpdate, { passive: true });
  addEventListener('resize', () => { refreshMetrics(); lastFrameY = -1; scheduleUpdate(); }, { passive: true });

  // ---------- 6. Stage-index floating cursor/focus preview (desktop fine pointer) ----------
  const stageIndex = document.getElementById('stage-index');
  const siPreview = document.getElementById('si-preview');
  if (stageIndex && siPreview && desktopFine && !reduced) {
    const imgCache = new Map();
    let active = false;
    let rafId = 0;
    let tx = 0, ty = 0, cx = 0, cy = 0, tilt = 0;

    const showSrc = src => {
      if (!src) return;
      let img = imgCache.get(src);
      if (!img) {
        img = document.createElement('img');
        img.src = src;
        img.alt = '';
        img.decoding = 'async';
        siPreview.append(img);
        imgCache.set(src, img);
      }
      for (const el of imgCache.values()) el.classList.toggle('is-cur', el === img);
    };

    const tick = () => {
      if (!active) { rafId = 0; return; }
      const dx = tx - cx;
      cx = lerp(cx, tx, 0.14);
      cy = lerp(cy, ty, 0.14);
      tilt = lerp(tilt, clamp(dx * 0.08, -7, 7), 0.18);
      siPreview.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) rotate(${tilt.toFixed(2)}deg)`;
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = (x, y) => {
      const pw = siPreview.offsetWidth || 240;
      const ph = siPreview.offsetHeight || 300;
      tx = clamp(x + 24, 16, innerWidth - pw - 16);
      ty = clamp(y - ph * 0.5, 16, innerHeight - ph - 16);
      if (!active) {
        cx = tx; cy = ty; tilt = 0;
        active = true;
        siPreview.classList.add('is-vis');
        if (!rafId) rafId = requestAnimationFrame(tick);
      }
    };

    const hidePreview = () => {
      active = false;
      siPreview.classList.remove('is-vis');
    };

    stageIndex.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const row = e.target.closest('.si-row');
      if (!row) { hidePreview(); return; }
      showSrc(row.dataset.img);
      startLoop(e.clientX, e.clientY);
    }, { passive: true });

    stageIndex.addEventListener('pointerleave', hidePreview);
    stageIndex.addEventListener('focusin', e => {
      const row = e.target.closest('.si-row');
      if (!row) return;
      showSrc(row.dataset.img);
      const r = row.getBoundingClientRect();
      startLoop(r.left + r.width * 0.68, r.top + r.height * 0.5);
    });
    stageIndex.addEventListener('focusout', e => {
      if (!stageIndex.contains(e.relatedTarget)) hidePreview();
    });
    addEventListener('scroll', hidePreview, { passive: true });
  }
})();
