/* Turbo Tiles — arcade rhythm racer */
(function () {
  'use strict';

  // ============================================================
  //  CONSTANTS & HELPERS
  // ============================================================
  const TAU = Math.PI * 2;
  const SPAWN_AHEAD = 2.4;
  const MISS_AFTER = 0.18;
  const HIT_WINDOW = 0.2;
  const PERFECT_W = 0.06;
  const GREAT_W = 0.11;
  const MAX_LIVES = 3;
  const LANE_COLORS = ['#1fdcd6', '#ffc431', '#ff4d5f', '#9a70ff'];
  const LANE_GLYPH = ['#0d1420', '#201407', '#250811', '#170a2d'];
  const LANE_NAMES = ['CYAN', 'AMBER', 'CORAL', 'VIOLET'];
  const KEYS = ['D', 'F', 'J', 'K'];
  const SPAWN_RATE = 1 / SPAWN_AHEAD;
  const RIVAL_DEFS = [
    { id: 'viper', name: 'VIPER', rate: 0.97 },
    { id: 'nyx', name: 'NYX', rate: 0.9 },
    { id: 'bolt', name: 'BOLT', rate: 0.855 }
  ];

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const pad = (n, len) => String(Math.max(0, Math.floor(n))).padStart(len, '0');
  const fmt = (n) => Math.floor(n).toLocaleString('en-US');

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(hex, a) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  }
  function mixHex(a, b, t) {
    const A = hexToRgb(a), B = hexToRgb(b);
    return `rgb(${Math.round(lerp(A[0], B[0], t))},${Math.round(lerp(A[1], B[1], t))},${Math.round(lerp(A[2], B[2], t))})`;
  }
  function roundRectPath(c, x, y, w, h, r) {
    const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.lineTo(x + w - rr, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rr);
    c.lineTo(x + w, y + h - rr);
    c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    c.lineTo(x + rr, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - rr);
    c.lineTo(x, y + rr);
    c.quadraticCurveTo(x, y, x + rr, y);
    c.closePath();
  }
  function rrect(c, x, y, w, h, r) { roundRectPath(c, x, y, w, h, r); }

  // ============================================================
  //  CHART — 9 phrases x 8 beats, 120 → 152 BPM, 72 keys
  // ============================================================
  const PHRASE_BPMS = [120, 120, 128, 128, 136, 136, 144, 144, 152];
  const PATTERNS = [
    [1, 2, 1, 0, 2, 3, 2, 1],
    [0, 1, 2, 3, 2, 1, 2, 3],
    [2, 1, 3, 2, 0, 1, 0, 2],
    [3, 2, 1, 0, 1, 2, 3, 2],
    [1, 0, 2, 1, 3, 2, 1, 0],
    [0, 2, 1, 3, 0, 2, 3, 1],
    [3, 1, 2, 0, 3, 2, 1, 3],
    [2, 0, 1, 3, 2, 1, 0, 2],
    [0, 1, 2, 3, 1, 2, 3, 2]
  ];

  function buildChart() {
    const leadBeats = 4;
    const leadBpm = 120;
    const lead = (60 / leadBpm) * leadBeats; // 2.0s
    const beat0 = 60 / leadBpm;
    const notes = [];
    const music = [];
    const phrases = [];
    for (let b = 0; b < leadBeats; b++) {
      music.push({ t: b * beat0, kind: 'count', beat: b, bpm: leadBpm, phrase: -1 });
    }
    let t = lead;
    PHRASE_BPMS.forEach((bpm, pi) => {
      const beat = 60 / bpm;
      const pat = PATTERNS[pi % PATTERNS.length];
      for (let b = 0; b < 8; b++) {
        music.push({ t: t + b * beat, kind: 'beat', beat: b, bpm, phrase: pi, beatLen: beat });
        notes.push({
          time: t + b * beat, lane: pat[b], phrase: pi, index: notes.length,
          hit: false, missed: false, grade: null, hitTime: null
        });
      }
      phrases.push({ index: pi, bpm, start: t, end: t + 8 * beat, beat });
      t += 8 * beat;
    });
    return { notes, music, phrases, lead, totalTime: t, raceDuration: t - lead, leadBeats };
  }

  const CHART = buildChart();

  // ============================================================
  //  DOM
  // ============================================================
  const $ = (s) => document.querySelector(s);
  const el = {
    body: document.body,
    app: $('#app'),
    brandLink: $('#brand-link'),
    stage: $('#stage'),
    canvas: $('#game'),
    landing: $('#landing'),
    landingBest: $('#landing-best'),
    startBtn: $('#start-btn'),
    heroStart: $('#hero-start'),
    countdown: $('#countdown'),
    hudScore: $('#hud-score'),
    comboPill: $('#combo-pill'),
    comboValue: $('#combo-value'),
    racePct: $('#race-pct'),
    raceFill: $('#race-fill'),
    youMarker: $('#you-marker'),
    rivalMarker: $('#rival-marker'),
    shields: Array.from(document.querySelectorAll('#shields .shield')),
    shieldsWrap: $('#shields'),
    pauseBtn: $('#pause-btn'),
    muteHud: $('#mute-hud-btn'),
    pauseOverlay: $('#pause-overlay'),
    resumeBtn: $('#resume-btn'),
    restartPauseBtn: $('#restart-from-pause'),
    resultOverlay: $('#result-overlay'),
    resultCard: document.querySelector('.result-card'),
    resultKicker: $('#result-kicker'),
    resultTitle: $('#result-title'),
    rankBadge: $('#rank-badge'),
    rankLetter: $('#rank-letter'),
    resultScore: $('#result-score'),
    newBest: $('#new-best'),
    resultCombo: $('#result-combo'),
    resultAcc: $('#result-acc'),
    resultPerfect: $('#result-perfect'),
    resultShields: $('#result-shields'),
    againBtn: $('#again-btn'),
    homeBtn: $('#home-btn'),
    soundBtn: $('#sound-btn'),
    helpBtn: $('#help-btn'),
    fullBtn: $('#full-btn'),
    helpModal: $('#help-modal'),
    bestScore: $('#best-score'),
    bestCombo: $('#best-combo'),
    racesWon: $('#races-won'),
    speedNum: $('#speed-num'),
    gearLabel: $('#gear-label'),
    bpmLabel: $('#bpm-label'),
    nitroLabel: $('#nitro-label'),
    nitroFill: $('#nitro-fill'),
    liveFlag: document.querySelector('.live-flag'),
    rivalList: $('#rival-list'),
    rivalRows: {}
  };
  Array.from(document.querySelectorAll('.rival')).forEach((r) => {
    el.rivalRows[r.dataset.id] = {
      row: r, pos: r.querySelector('.rival-pos'), dist: r.querySelector('.rival-line span'), bar: r.querySelector('.rival-bar i')
    };
  });

  // ============================================================
  //  STORAGE / RECORDS
  // ============================================================
  const STORE_KEY = 'turboTiles.records.v1';
  const records = { bestScore: 0, bestCombo: 0, wins: 0, muted: false };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    if (saved && typeof saved === 'object') {
      records.bestScore = Number(saved.bestScore) || 0;
      records.bestCombo = Number(saved.bestCombo) || 0;
      records.wins = Number(saved.wins) || 0;
      records.muted = Boolean(saved.muted);
    }
  } catch (e) { /* storage unavailable */ }
  function saveRecords() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(records)); } catch (e) { /* ignore */ }
  }
  function paintRecords() {
    el.bestScore.textContent = pad(records.bestScore, 6).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    el.bestCombo.textContent = records.bestCombo;
    el.racesWon.textContent = records.wins;
    el.landingBest.textContent = records.bestScore > 0 ? pad(records.bestScore, 6).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '000,000';
  }

  // ============================================================
  //  GAME STATE
  // ============================================================
  const game = {
    state: 'idle',
    notes: [],
    time: -999,
    score: 0,
    shownScore: 0,
    combo: 0,
    maxCombo: 0,
    shields: MAX_LIVES,
    hits: 0,
    perfect: 0,
    great: 0,
    good: 0,
    missed: 0,
    wrong: 0,
    raceProgress: 0,
    rivalProgress: 0,
    speed: 0,
    shownSpeed: 0,
    lastBpm: 120,
    lastPhrase: 0,
    noteCursor: 0,
    playerLane: 1.5,
    targetLane: 1.5,
    laneVel: 0,
    tilt: 0,
    pulse: 0,
    keyPulse: 0,
    hitLane: -1,
    flash: 0,
    flashColor: '#ffffff',
    shake: 0,
    worldT: 0,
    particles: [],
    rings: [],
    popups: [],
    pressed: [0, 0, 0, 0],
    countText: '',
    finishTimer: 0,
    lastFinishCheck: 0,
    finalPlace: 1,
    rank: 'C',
    clock: { mode: 'perf', startAbs: 0, startPerf: 0, pausedTotal: 0, pausePerf: 0 },
    endedAt: 0
  };

  function resetGameState() {
    game.notes = CHART.notes.map((n) => ({ time: n.time, lane: n.lane, phrase: n.phrase, index: n.index, hit: false, missed: false, grade: null, hitTime: null }));
    game.time = 0;
    game.score = 0; game.shownScore = 0;
    game.combo = 0; game.maxCombo = 0; game.shields = MAX_LIVES;
    game.hits = 0; game.perfect = 0; game.great = 0; game.good = 0; game.missed = 0; game.wrong = 0;
    game.raceProgress = 0; game.rivalProgress = 0;
    game.speed = 0; game.shownSpeed = 0;
    game.lastBpm = 120; game.lastPhrase = 0;
    game.playerLane = 1.5; game.targetLane = CHART.notes[0].lane; game.laneVel = 0; game.tilt = 0;
    game.pulse = 0; game.keyPulse = 0; game.hitLane = -1;
    game.expectedProgress = 0; game.accuracy = 0;
    game.flash = 0; game.flashColor = '#ffffff'; game.shake = 0;
    game.particles.length = 0; game.rings.length = 0; game.popups.length = 0;
    game.pressed = [0, 0, 0, 0];
    game.countText = '';
    game.finishTimer = 0; game.lastFinishCheck = 0;
    game.finalPlace = 1; game.rank = 'C';
  }

  // ============================================================
  //  CANVAS / GEOMETRY
  // ============================================================
  const canvas = el.canvas;
  const ctx = canvas.getContext('2d');
  let W = 520, H = 780, DPR = 1;
  let hy = 200, strikeY = 585, playerY = 670;
  let backdrop = null;
  let stars = [];
  let sunPos = { x: 0, y: 0, r: 0 };
  let laneGlows = [];
  let redGlow = null;

  // Soft glow sprites are pre-rendered once: cheaper than canvas shadowBlur per frame.
  function makeGlowSprite(hex) {
    const size = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const g = cv.getContext('2d');
    const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grd.addColorStop(0, rgba(hex, 0.85));
    grd.addColorStop(0.32, rgba(hex, 0.42));
    grd.addColorStop(0.64, rgba(hex, 0.13));
    grd.addColorStop(1, rgba(hex, 0));
    g.fillStyle = grd;
    g.fillRect(0, 0, size, size);
    return cv;
  }
  function buildGlowSprites() {
    laneGlows = LANE_COLORS.map(makeGlowSprite);
    redGlow = makeGlowSprite('#ff2d55');
  }
  function drawGlowSprite(sprite, x, y, w, h, alpha) {
    if (!sprite || alpha <= 0.004) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(sprite, x - w / 2, y - h / 2, w, h);
    ctx.restore();
  }

  function measureStage() {
    const r = el.stage.getBoundingClientRect();
    return { w: Math.max(200, r.width), h: Math.max(300, r.height) };
  }

  function resizeCanvas() {
    const m = measureStage();
    const nw = Math.round(m.w), nh = Math.round(m.h);
    const nd = Math.min(window.devicePixelRatio || 1, 2);
    if (nw === W && nh === H && nd === DPR && backdrop) return;
    W = nw; H = nh; DPR = nd;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    const compact = W < 430;
    hy = H * (compact ? 0.238 : 0.258);
    strikeY = H * (compact ? 0.732 : 0.748);
    playerY = H * (compact ? 0.85 : 0.862);
    buildBackdrop();
    buildStars();
  }

  // Perspective timeline: p=0 horizon, p=1 strike line, p>1 passes behind the player.
  const PERSP_K = 2.1;
  const PERSP_NORM = 1 - 1 / (1 + PERSP_K);
  function pToY(p) {
    if (p <= 0) return hy;
    if (p <= 1) {
      const q = (1 - 1 / (1 + PERSP_K * p)) / PERSP_NORM;
      return hy + (strikeY - hy) * q;
    }
    const u = Math.min(1, (p - 1) / 0.36);
    return strikeY + (H - strikeY) * Math.pow(u, 1.45);
  }

  function edgesAtY(y) {
    const t = (y - hy) / (H - hy);
    const half = W * (0.026 + 0.464 * t);
    return { l: W / 2 - half, r: W / 2 + half, w: half * 2 };
  }
  function laneCenter(lane, y) {
    const e = edgesAtY(y);
    return e.l + e.w * ((lane + 0.5) / 4);
  }
  function laneWidthAt(y) { return edgesAtY(y).w / 4; }

  // ============================================================
  //  BACKDROP ART — sunset, skyline, mountains, synth grid
  // ============================================================
  function buildStars() {
    const rnd = mulberry32(9031);
    stars = [];
    for (let i = 0; i < 16; i++) {
      stars.push({ x: rnd() * W, y: rnd() * hy * 0.7, r: 0.7 + rnd() * 1.1, p: rnd() * TAU, s: 0.6 + rnd() * 1.8 });
    }
  }

  function ridge(b, pts, top, bottom, rim, rimAlpha) {
    b.save();
    b.beginPath();
    b.moveTo(pts[0][0], hy + 2);
    for (let i = 0; i < pts.length; i++) b.lineTo(pts[i][0], pts[i][1]);
    b.lineTo(pts[pts.length - 1][0], hy + 2);
    b.closePath();
    const g = b.createLinearGradient(0, hy - H * 0.12, 0, hy + 2);
    g.addColorStop(0, top); g.addColorStop(1, bottom);
    b.fillStyle = g;
    b.fill();
    b.beginPath();
    pts.forEach((p, i) => (i ? b.lineTo(p[0], p[1]) : b.moveTo(p[0], p[1])));
    b.strokeStyle = rgba(rim, rimAlpha);
    b.lineWidth = 1.4;
    b.lineJoin = 'round';
    b.stroke();
    b.restore();
  }

  function drawSkylineRow(b, rnd, minH, maxH, color, windowChance, baseAlpha) {
    let x = -10;
    while (x < W + 10) {
      const bw = W * (0.024 + rnd() * 0.042);
      const edgeBoost = Math.abs(x + bw / 2 - W / 2) / (W / 2);
      const bh = H * (minH + rnd() * (maxH - minH)) * (0.72 + edgeBoost * 0.45);
      const top = hy - bh;
      b.fillStyle = color;
      b.fillRect(x, top, bw, bh + 2);
      // rooftop details
      const kind = rnd();
      if (kind < 0.25 && bh > H * 0.04) {
        b.fillRect(x + bw * 0.3, top - bh * 0.16, bw * 0.4, bh * 0.16);
        b.fillRect(x + bw * 0.47, top - bh * 0.36, Math.max(1, W * 0.003), bh * 0.36);
      } else if (kind < 0.45 && bh > H * 0.045) {
        b.fillRect(x + bw * 0.62, top - bh * 0.1, Math.max(1, W * 0.0035), bh * 0.1);
      } else if (kind < 0.62 && bh > H * 0.042) {
        b.beginPath();
        b.moveTo(x + bw * 0.18, top + 1);
        b.lineTo(x + bw * 0.5, top - bh * 0.12);
        b.lineTo(x + bw * 0.82, top + 1);
        b.closePath(); b.fill();
      }
      // lit windows
      const cols = Math.max(2, Math.floor(bw / (W * 0.013)));
      const rows = Math.max(2, Math.floor(bh / (H * 0.012)));
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          if (rnd() < windowChance) {
            const wx = x + (c + 0.35) * (bw / cols);
            const wy = top + (r + 0.4) * (bh / rows);
            const warm = rnd();
            b.fillStyle = warm < 0.55 ? 'rgba(255,206,125,.9)' : warm < 0.82 ? 'rgba(255,133,122,.8)' : 'rgba(110,232,230,.75)';
            b.globalAlpha = baseAlpha * (0.45 + rnd() * 0.55);
            b.fillRect(wx, wy, Math.max(1.2, W * 0.0038), Math.max(1.4, H * 0.0022));
          }
        }
      }
      b.globalAlpha = 1;
      x += bw + W * (0.002 + rnd() * 0.012);
    }
  }

  function buildBackdrop() {
    const bg = document.createElement('canvas');
    bg.width = Math.round(W * DPR);
    bg.height = Math.round(H * DPR);
    const b = bg.getContext('2d');
    b.setTransform(DPR, 0, 0, DPR, 0, 0);
    const rnd = mulberry32(20482);

    // ---- SKY ----
    const sky = b.createLinearGradient(0, 0, 0, hy + H * 0.03);
    sky.addColorStop(0, '#050515');
    sky.addColorStop(0.22, '#0d0b2a');
    sky.addColorStop(0.47, '#251346');
    sky.addColorStop(0.68, '#571b58');
    sky.addColorStop(0.84, '#a82e59');
    sky.addColorStop(0.94, '#e8584a');
    sky.addColorStop(1, '#ff8b47');
    b.fillStyle = sky;
    b.fillRect(0, 0, W, hy + 4);

    // stars
    for (let i = 0; i < 110; i++) {
      const x = rnd() * W, y = Math.pow(rnd(), 1.5) * hy * 0.72;
      const r = rnd() < 0.86 ? 0.5 + rnd() * 0.9 : 1.3 + rnd() * 1.1;
      const a = (0.25 + rnd() * 0.65) * (1 - y / (hy * 0.85));
      b.fillStyle = rnd() < 0.22 ? `rgba(140,225,255,${a})` : `rgba(255,238,222,${a})`;
      b.beginPath(); b.arc(x, y, r, 0, TAU); b.fill();
      if (r > 1.45) {
        b.strokeStyle = `rgba(255,240,222,${a * 0.55})`;
        b.lineWidth = 0.8;
        b.beginPath(); b.moveTo(x - r * 3, y); b.lineTo(x + r * 3, y); b.moveTo(x, y - r * 3); b.lineTo(x, y + r * 3); b.stroke();
      }
    }

    // ---- SUN ----
    const sx = W * 0.5, sy = hy - H * 0.012;
    const sr = W * (W < 430 ? 0.215 : 0.2);
    sunPos = { x: sx, y: sy, r: sr };
    const glow = b.createRadialGradient(sx, sy, sr * 0.2, sx, sy, sr * 3.0);
    glow.addColorStop(0, 'rgba(255,148,84,.55)');
    glow.addColorStop(0.36, 'rgba(255,84,100,.28)');
    glow.addColorStop(0.68, 'rgba(170,48,130,.12)');
    glow.addColorStop(1, 'rgba(60,20,90,0)');
    b.fillStyle = glow;
    b.fillRect(0, 0, W, hy + 2);

    const sunC = document.createElement('canvas');
    const sunR = Math.ceil(sr * 1.12 * DPR);
    sunC.width = sunR * 2; sunC.height = sunR * 2;
    const s = sunC.getContext('2d');
    s.setTransform(DPR, 0, 0, DPR, 0, 0);
    const sg = s.createLinearGradient(0, sunR / DPR - sr, 0, sunR / DPR + sr);
    sg.addColorStop(0, '#fff3b0');
    sg.addColorStop(0.28, '#ffd670');
    sg.addColorStop(0.55, '#ff9a55');
    sg.addColorStop(0.78, '#ff5468');
    sg.addColorStop(1, '#ff2c7a');
    s.fillStyle = sg;
    s.beginPath(); s.arc(sunR / DPR, sunR / DPR, sr, 0, TAU); s.fill();
    // horizontal retro cutouts
    s.globalCompositeOperation = 'destination-out';
    let yy = sunR / DPR - sr * 0.06;
    let gap = sr * 0.022, thick = sr * 0.018;
    while (yy < sunR / DPR + sr) {
      s.fillRect(0, yy, sunR * 2 / DPR, thick);
      yy += thick + gap;
      gap *= 1.22; thick *= 1.16;
    }
    s.globalCompositeOperation = 'source-over';
    b.drawImage(sunC, sx - sunR / DPR, sy - sunR / DPR, (sunR * 2) / DPR, (sunR * 2) / DPR);

    // ---- HORIZON HAZE ----
    const haze = b.createLinearGradient(0, hy - H * 0.16, 0, hy + 2);
    haze.addColorStop(0, 'rgba(255,120,72,0)');
    haze.addColorStop(0.72, 'rgba(255,116,78,.22)');
    haze.addColorStop(1, 'rgba(255,158,100,.48)');
    b.fillStyle = haze;
    b.fillRect(0, hy - H * 0.16, W, H * 0.16 + 2);

    // ---- DISTANT MOUNTAIN RANGE ----
    const mFarL = [
      [0, hy - H * 0.028], [W * 0.035, hy - H * 0.07], [W * 0.072, hy - H * 0.042],
      [W * 0.11, hy - H * 0.105], [W * 0.15, hy - H * 0.062], [W * 0.19, hy - H * 0.088],
      [W * 0.235, hy - H * 0.042], [W * 0.29, hy - H * 0.062], [W * 0.35, hy - H * 0.032],
      [W * 0.42, hy - H * 0.02], [W * 0.5, hy]
    ];
    const mFarR = mFarL.map(([x, y]) => [W - x, y - H * (0.004 + 0.012 * Math.sin(x * 0.021))]);
    ridge(b, mFarL, '#4a235c', '#2b1748', '#ff8b7a', 0.42);
    ridge(b, mFarR, '#3f2158', '#271442', '#ff8b7a', 0.34);

    // ---- NEAR MOUNTAIN RANGE ----
    const mNearL = [
      [0, hy - H * 0.012], [W * 0.04, hy - H * 0.048], [W * 0.085, hy - H * 0.03],
      [W * 0.135, hy - H * 0.075], [W * 0.175, hy - H * 0.05], [W * 0.23, hy - H * 0.06],
      [W * 0.285, hy - H * 0.035], [W * 0.335, hy - H * 0.042], [W * 0.39, hy - H * 0.02],
      [W * 0.455, hy - H * 0.008], [W * 0.5, hy]
    ];
    const mNearR = [
      [W * 0.5, hy], [W * 0.545, hy - H * 0.01], [W * 0.61, hy - H * 0.03],
      [W * 0.665, hy - H * 0.05], [W * 0.72, hy - H * 0.038], [W * 0.775, hy - H * 0.068],
      [W * 0.83, hy - H * 0.044], [W * 0.88, hy - H * 0.072], [W * 0.93, hy - H * 0.04],
      [W * 0.975, hy - H * 0.05], [W, hy - H * 0.026]
    ];
    ridge(b, mNearL, '#351b51', '#160f31', '#ff6d86', 0.5);
    ridge(b, mNearR, '#30194b', '#140e2c', '#ff6d86', 0.44);

    // ---- CITY SKYLINE (two passes) ----
    drawSkylineRow(b, rnd, 0.022, 0.055, '#241539', 0.2, 0.62);
    drawSkylineRow(b, rnd, 0.014, 0.055, '#0c0b22', 0.3, 0.95);

    // a couple of landmark towers flanking the vanishing point
    function tower(cx, w, h, color, accent) {
      const top = hy - h;
      b.fillStyle = color;
      b.fillRect(cx - w / 2, top, w, h + 2);
      b.fillRect(cx - w * 0.28, top - h * 0.12, w * 0.56, h * 0.12 + 1);
      b.fillRect(cx - Math.max(1, w * 0.035), top - h * 0.34, Math.max(1.5, w * 0.07), h * 0.34);
      b.fillStyle = accent;
      b.globalAlpha = 0.9;
      b.fillRect(cx - w * 0.26, top + h * 0.16, w * 0.52, Math.max(2, h * 0.035));
      b.fillRect(cx - w * 0.26, top + h * 0.42, w * 0.52, Math.max(1.5, h * 0.022));
      b.globalAlpha = 1;
    }
    tower(W * 0.345, W * 0.047, H * 0.118, '#0d0b23', 'rgba(255,110,105,.85)');
    tower(W * 0.655, W * 0.043, H * 0.136, '#0c0a20', 'rgba(80,225,225,.75)');
    tower(W * 0.155, W * 0.036, H * 0.088, '#100d27', 'rgba(255,190,90,.75)');

    // ---- GROUND ----
    const ground = b.createLinearGradient(0, hy, 0, H);
    ground.addColorStop(0, '#2a123d');
    ground.addColorStop(0.16, '#160e2d');
    ground.addColorStop(0.55, '#0a0918');
    ground.addColorStop(1, '#060610');
    b.fillStyle = ground;
    b.fillRect(0, hy, W, H - hy);
    // horizon line glow
    const hline = b.createLinearGradient(0, 0, W, 0);
    hline.addColorStop(0, 'rgba(255,154,100,0)');
    hline.addColorStop(0.5, 'rgba(255,190,130,.75)');
    hline.addColorStop(1, 'rgba(255,154,100,0)');
    b.fillStyle = hline;
    b.fillRect(0, hy - 1, W, 2);

    // synth grid on the ground
    b.save();
    b.beginPath(); b.rect(0, hy, W, H - hy); b.clip();
    // converging verticals
    const vpx = W / 2, vpy = hy;
    for (let i = -12; i <= 12; i++) {
      const bx = W / 2 + i * W * 0.105;
      const tx = vpx + (bx - vpx) * 0.02;
      const lg = b.createLinearGradient(0, hy, 0, H);
      lg.addColorStop(0, 'rgba(255,100,140,0)');
      lg.addColorStop(0.35, 'rgba(255,100,140,.14)');
      lg.addColorStop(1, 'rgba(255,100,140,.2)');
      b.strokeStyle = lg;
      b.lineWidth = 1;
      b.beginPath(); b.moveTo(tx, vpy); b.lineTo(bx, H); b.stroke();
    }
    // horizontal grid lines (perspective spacing)
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      const y = hy + Math.pow(t, 2.15) * (H - hy);
      const a = 0.05 + t * 0.14;
      b.strokeStyle = `rgba(255,110,150,${a})`;
      b.lineWidth = 1 + t * 0.7;
      b.beginPath(); b.moveTo(0, y); b.lineTo(W, y); b.stroke();
    }
    b.restore();

    // soft sun reflection flare at center horizon
    const flare = b.createRadialGradient(W / 2, hy, 0, W / 2, hy, W * 0.34);
    flare.addColorStop(0, 'rgba(255,188,115,.35)');
    flare.addColorStop(0.5, 'rgba(255,100,100,.1)');
    flare.addColorStop(1, 'rgba(255,100,100,0)');
    b.fillStyle = flare;
    b.fillRect(0, hy - 20, W, 90);

    // vignette baked in
    const vg = b.createLinearGradient(0, 0, W, 0);
    vg.addColorStop(0, 'rgba(4,4,12,.34)');
    vg.addColorStop(0.14, 'rgba(4,4,12,0)');
    vg.addColorStop(0.86, 'rgba(4,4,12,0)');
    vg.addColorStop(1, 'rgba(4,4,12,.34)');
    b.fillStyle = vg;
    b.fillRect(0, 0, W, H);

    // The road never moves, so bake it into the backdrop to avoid re-rasterising
    // gradient fills and clips every frame.
    paintRoad(b);

    backdrop = bg;
  }

  // ============================================================
  //  ROAD, MARKINGS, SCENERY
  // ============================================================
  // Static asphalt layer, painted straight into the cached backdrop (takes a context arg).
  function paintRoad(ctx) {
    const et = edgesAtY(hy), eb = edgesAtY(H);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(et.l, hy);
    ctx.lineTo(et.r, hy);
    ctx.lineTo(eb.r, H + 2);
    ctx.lineTo(eb.l, H + 2);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, hy, 0, H);
    g.addColorStop(0, '#4a2b55');
    g.addColorStop(0.12, '#33213f');
    g.addColorStop(0.36, '#241f36');
    g.addColorStop(0.7, '#1a182a');
    g.addColorStop(1, '#11111f');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.clip();
    // warm horizon sheen on the asphalt
    const sheen = ctx.createLinearGradient(0, hy, 0, hy + H * 0.26);
    sheen.addColorStop(0, 'rgba(255,150,95,.44)');
    sheen.addColorStop(0.35, 'rgba(255,96,100,.14)');
    sheen.addColorStop(1, 'rgba(255,96,100,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, hy, W, H * 0.28);
    const centerFlare = ctx.createRadialGradient(W / 2, hy + 2, 0, W / 2, hy + 2, W * 0.42);
    centerFlare.addColorStop(0, 'rgba(255,206,150,.28)');
    centerFlare.addColorStop(0.5, 'rgba(255,120,110,.08)');
    centerFlare.addColorStop(1, 'rgba(255,120,110,0)');
    ctx.fillStyle = centerFlare;
    ctx.fillRect(0, hy, W, H * 0.5);
    // faint asphalt tonal streaks
    ctx.globalAlpha = 0.06;
    ctx.fillStyle = '#0a0916';
    for (let i = 0; i < 7; i++) {
      const f = 0.1 + i * 0.13;
      ctx.beginPath();
      ctx.moveTo(W * (0.42 + f * 0.1), hy);
      ctx.lineTo(W * (0.44 + f * 0.1), hy);
      ctx.lineTo(W * (f + 0.07), H);
      ctx.lineTo(W * (f), H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // crisp road edges
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(8,7,19,.85)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(et.l, hy); ctx.lineTo(eb.l, H + 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(et.r, hy); ctx.lineTo(eb.r, H + 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,170,130,.22)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(et.l + 2, hy); ctx.lineTo(eb.l + 2, H + 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(et.r - 2, hy); ctx.lineTo(eb.r - 2, H + 2); ctx.stroke();
    ctx.restore();
  }

  // Curbs and lane dashes are batched into a handful of paths (far/near, red/cream)
  // instead of dozens of per-segment fill/stroke calls.
  function drawCurbs(worldT) {
    const delta = 0.086;
    const L = 1.42;
    const N = Math.ceil(L / delta);
    const wt = worldT % L;
    const nearRed = new Path2D(), nearCream = new Path2D();
    const farRed = new Path2D(), farCream = new Path2D();
    const guard = new Path2D();
    for (let k = 0; k < N; k++) {
      let p0 = (k * delta + wt) % L;
      if (p0 >= L - 0.012) continue;
      const p1 = Math.min(L, p0 + delta);
      const y0 = pToY(p0), y1 = pToY(p1);
      if (y1 < hy + 2) continue;
      const e0 = edgesAtY(y0), e1 = edgesAtY(y1);
      const w0 = e0.w * 0.03, w1 = e1.w * 0.03;
      const isRed = k % 2 === 0;
      const path = p0 >= 0.42 ? (isRed ? nearRed : nearCream) : (isRed ? farRed : farCream);
      // left curb
      path.moveTo(e0.l - w0, y0); path.lineTo(e0.l, y0); path.lineTo(e1.l, y1); path.lineTo(e1.l - w1, y1); path.closePath();
      // right curb
      path.moveTo(e0.r + w0, y0); path.lineTo(e0.r, y0); path.lineTo(e1.r, y1); path.lineTo(e1.r + w1, y1); path.closePath();
      // outer guard shadow
      guard.moveTo(e0.l - w0, y0); guard.lineTo(e1.l - w1, y1);
      guard.moveTo(e0.r + w0, y0); guard.lineTo(e1.r + w1, y1);
    }
    ctx.save();
    ctx.fillStyle = 'rgba(255,77,95,.8)';
    ctx.fill(farRed);
    ctx.fillStyle = 'rgba(246,239,227,.8)';
    ctx.fill(farCream);
    ctx.fillStyle = '#ff4d5f';
    ctx.fill(nearRed);
    ctx.fillStyle = '#f6efe3';
    ctx.fill(nearCream);
    ctx.strokeStyle = 'rgba(8,7,19,.8)';
    ctx.lineWidth = 1.4;
    ctx.stroke(guard);
    ctx.restore();
  }

  function drawLaneDashes(worldT) {
    const L = 1.42;
    const spacing = 0.18, dashLen = 0.082;
    const wt = worldT % L;
    const near = new Path2D(), far = new Path2D();
    for (let d = 1; d <= 3; d++) {
      const frac = d / 4;
      const phase = d * 0.047;
      for (let k = 0; k < 8; k++) {
        let p0 = (k * spacing + phase + wt) % L;
        if (p0 >= L - 0.015) continue;
        const p1 = Math.min(L, p0 + dashLen);
        const y0 = pToY(p0), y1 = pToY(p1);
        const e0 = edgesAtY(y0), e1 = edgesAtY(y1);
        const x0 = e0.l + e0.w * frac, x1 = e1.l + e1.w * frac;
        const w0 = Math.max(0.7, e0.w * 0.008), w1 = Math.max(0.9, e1.w * 0.008);
        const path = p0 >= 0.42 ? near : far;
        path.moveTo(x0 - w0, y0); path.lineTo(x0 + w0, y0); path.lineTo(x1 + w1, y1); path.lineTo(x1 - w1, y1); path.closePath();
      }
    }
    ctx.save();
    ctx.fillStyle = 'rgba(246,239,227,.38)';
    ctx.fill(far);
    ctx.fillStyle = 'rgba(246,239,227,.68)';
    ctx.fill(near);
    ctx.restore();
  }

  // ---- palms & light poles (moving scenery, baked to sprites once per boot) ----
  const SCENERY_REF = 100; // reference lane width the sprites are painted at
  const PALM_BOX = { x: -174, y: -386, w: 304, h: 396 };
  const POLE_BOX = { x: -114, y: -272, w: 126, h: 278 };
  let palmSprites = [];
  let poleSprite = null;

  function paintPalm(c, x, y, l, side, variant) {
    const height = l * (2.3 + (variant % 3) * 0.18);
    const tx = x + side * l * 0.22;
    const ty = y - height;
    c.save();
    // trunk
    const trunkW = Math.max(1.4, l * 0.07);
    const grad = c.createLinearGradient(x - trunkW, 0, x + trunkW, 0);
    grad.addColorStop(0, '#070612'); grad.addColorStop(0.6, '#0f0d22'); grad.addColorStop(1, '#1b152f');
    c.strokeStyle = grad;
    c.lineCap = 'round';
    c.lineWidth = trunkW;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + side * l * 0.02, y - height * 0.5, tx, ty);
    c.stroke();
    // trunk highlight
    c.strokeStyle = 'rgba(255,120,130,.2)';
    c.lineWidth = Math.max(0.8, trunkW * 0.22);
    c.beginPath();
    c.moveTo(x + trunkW * 0.28, y);
    c.quadraticCurveTo(x + side * l * 0.02 + trunkW * 0.28, y - height * 0.5, tx + trunkW * 0.2, ty);
    c.stroke();
    // fronds (dark silhouette pass, then a thin lit pass)
    const count = 7;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < count; i++) {
        const a = -Math.PI * 0.97 + (i / (count - 1)) * Math.PI * 0.94;
        const len = l * (1.0 + ((i * 37 + variant * 13) % 10) * 0.028);
        const dx = Math.cos(a), dy = Math.sin(a);
        const ex = tx + dx * len * 1.12;
        const ey = ty + dy * len * 0.72 + len * (0.26 + Math.abs(dx) * 0.2);
        const cx = tx + dx * len * 0.55;
        const cy = ty + dy * len * 0.72 - len * 0.18;
        c.beginPath();
        c.moveTo(tx, ty);
        c.quadraticCurveTo(cx, cy, ex, ey);
        if (pass === 0) {
          c.strokeStyle = '#0a091a';
          c.lineWidth = Math.max(2, l * 0.085);
          c.lineCap = 'round';
          c.stroke();
        } else {
          c.strokeStyle = 'rgba(255,120,140,.2)';
          c.lineWidth = Math.max(0.8, l * 0.018);
          c.stroke();
        }
      }
    }
    // crown
    c.fillStyle = '#0b0a1b';
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.arc(tx + (i - 1) * l * 0.085, ty + l * 0.05 + (i % 2) * l * 0.045, l * 0.075, 0, TAU);
      c.fill();
    }
    c.restore();
  }

  function paintPole(c, x, y, l, side) {
    const height = l * 2.28;
    const topX = x, topY = y - height;
    const armLen = l * 0.72;
    const tipX = topX - side * armLen;
    const tipY = topY - l * 0.06;
    c.save();
    c.lineCap = 'round';
    // pole shaft
    c.strokeStyle = '#0c0b20';
    c.lineWidth = Math.max(1.6, l * 0.052);
    c.beginPath(); c.moveTo(x, y); c.lineTo(topX, topY); c.stroke();
    c.strokeStyle = 'rgba(255,150,140,.26)';
    c.lineWidth = Math.max(0.7, l * 0.014);
    c.beginPath(); c.moveTo(x - side * l * 0.018, y); c.lineTo(topX - side * l * 0.018, topY); c.stroke();
    // arm
    c.strokeStyle = '#0c0b20';
    c.lineWidth = Math.max(1.4, l * 0.038);
    c.beginPath();
    c.moveTo(topX, topY + l * 0.02);
    c.quadraticCurveTo(topX - side * armLen * 0.45, topY - l * 0.2, tipX, tipY);
    c.stroke();
    // lamp glow
    const lampR = l * 0.34;
    const gl = c.createRadialGradient(tipX, tipY + l * 0.05, 0, tipX, tipY + l * 0.05, lampR);
    gl.addColorStop(0, 'rgba(255,214,140,.62)');
    gl.addColorStop(0.4, 'rgba(255,160,100,.22)');
    gl.addColorStop(1, 'rgba(255,120,100,0)');
    c.fillStyle = gl;
    c.beginPath(); c.arc(tipX, tipY + l * 0.05, lampR, 0, TAU); c.fill();
    // lamp fixture
    c.fillStyle = '#121027';
    rrect(c, tipX - l * 0.14, tipY - l * 0.04, l * 0.28, l * 0.12, l * 0.05);
    c.fill();
    c.fillStyle = '#ffe3a4';
    c.beginPath(); c.ellipse(tipX, tipY + l * 0.075, l * 0.095, l * 0.045, 0, 0, TAU); c.fill();
    c.restore();
  }

  function buildScenerySprites() {
    const res = Math.min(2, Math.max(1, DPR));
    const bake = (box, paint) => {
      const cv = document.createElement('canvas');
      cv.width = Math.ceil(box.w * res);
      cv.height = Math.ceil(box.h * res);
      const c = cv.getContext('2d');
      c.setTransform(res, 0, 0, res, -box.x * res, -box.y * res);
      paint(c);
      return cv;
    };
    palmSprites = [];
    for (let v = 0; v < 4; v++) {
      palmSprites.push(bake(PALM_BOX, (c) => paintPalm(c, 0, 0, SCENERY_REF, -1, v)));
    }
    // rendered leaning left (side = +1); the right side is mirrored at draw time
    poleSprite = bake(POLE_BOX, (c) => paintPole(c, 0, 0, SCENERY_REF, 1));
  }

  function drawScenery(worldT) {
    const L = 1.42;
    const items = [];
    for (let k = 0; k < 4; k++) {
      items.push({ type: 'pole', side: -1, phase: (k * 0.36 + 0.075) % L, variant: k });
      items.push({ type: 'pole', side: 1, phase: (k * 0.36 + 0.255) % L, variant: k });
    }
    for (let k = 0; k < 5; k++) {
      items.push({ type: 'palm', side: -1, phase: (k * 0.29 + 0.015) % L, variant: k });
      items.push({ type: 'palm', side: 1, phase: (k * 0.29 + 0.155) % L, variant: k + 2 });
    }
    const visible = [];
    for (const it of items) {
      const p = (it.phase + worldT) % L;
      if (p > 1.36 || p < 0.012) continue;
      visible.push({ it, p });
    }
    visible.sort((a, b) => a.p - b.p);
    for (const { it, p } of visible) {
      const y = pToY(p);
      if (y > H + 30) continue;
      const e = edgesAtY(Math.min(y, H + 20));
      const l = laneWidthAt(Math.min(y, H + 20));
      const fade = clamp((p - 0.012) / 0.12, 0, 1) * clamp((1.36 - p) / 0.08, 0, 1);
      ctx.save();
      ctx.globalAlpha = fade;
      const k = l / SCENERY_REF;
      if (it.type === 'pole') {
        const x = it.side < 0 ? e.l - e.w * 0.045 : e.r + e.w * 0.045;
        if (poleSprite) {
          ctx.translate(x, y);
          ctx.scale(it.side < 0 ? -k : k, k);
          ctx.drawImage(poleSprite, POLE_BOX.x, POLE_BOX.y, POLE_BOX.w, POLE_BOX.h);
        }
      } else {
        const out = 0.1 + (it.variant % 3) * 0.035;
        const x = it.side < 0 ? e.l - e.w * out : e.r + e.w * out;
        const spr = palmSprites[it.variant % palmSprites.length];
        if (spr) {
          // baked leaning left (side = -1); mirror for the right side
          ctx.translate(x, y);
          ctx.scale(it.side < 0 ? k : -k, k);
          ctx.drawImage(spr, PALM_BOX.x, PALM_BOX.y, PALM_BOX.w, PALM_BOX.h);
        }
      }
      ctx.restore();
    }
  }

  // ---- strike zone ----
  function drawStrike(time, activeLane, hot) {
    const e = edgesAtY(strikeY);
    const lw = laneWidthAt(strikeY);
    const tw = lw * 0.8, th = tw * 1.02;
    ctx.save();
    // glowing line, built from layered translucent strokes instead of shadowBlur
    const x0L = e.l + e.w * 0.008, x1L = e.r - e.w * 0.008;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(255,106,77,${0.1 + hot * 0.08})`;
    ctx.lineWidth = Math.max(12, lw * 0.34);
    ctx.beginPath(); ctx.moveTo(x0L, strikeY); ctx.lineTo(x1L, strikeY); ctx.stroke();
    ctx.strokeStyle = `rgba(255,128,84,${0.22 + hot * 0.14})`;
    ctx.lineWidth = Math.max(5, lw * 0.13);
    ctx.beginPath(); ctx.moveTo(x0L, strikeY); ctx.lineTo(x1L, strikeY); ctx.stroke();
    ctx.strokeStyle = `rgba(255,238,214,${0.88 + hot * 0.12})`;
    ctx.lineWidth = Math.max(1.6, lw * 0.036);
    ctx.beginPath(); ctx.moveTo(x0L, strikeY); ctx.lineTo(x1L, strikeY); ctx.stroke();
    ctx.restore();
    // lane brackets
    for (let lane = 0; lane < 4; lane++) {
      const cx = laneCenter(lane, strikeY);
      const col = LANE_COLORS[lane];
      const isActive = lane === activeLane;
      const a = isActive ? 0.92 : 0.3;
      // soft slot
      ctx.save();
      ctx.globalAlpha = isActive ? 0.2 : 0.07;
      ctx.fillStyle = col;
      rrect(ctx, cx - tw / 2, strikeY - th / 2, tw, th, lw * 0.17);
      ctx.fill();
      ctx.restore();
      // corner brackets
      const x0 = cx - tw / 2, x1 = cx + tw / 2, y0 = strikeY - th / 2, y1 = strikeY + th / 2;
      const len = tw * 0.22;
      ctx.save();
      ctx.lineCap = 'round';
      const bracket = () => {
        ctx.beginPath();
        ctx.moveTo(x0, y0 + len); ctx.lineTo(x0, y0); ctx.lineTo(x0 + len, y0);
        ctx.moveTo(x1 - len, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + len);
        ctx.moveTo(x0, y1 - len); ctx.lineTo(x0, y1); ctx.lineTo(x0 + len, y1);
        ctx.moveTo(x1 - len, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 - len);
      };
      if (isActive) {
        ctx.strokeStyle = rgba(col, 0.22);
        ctx.lineWidth = Math.max(7, lw * 0.12);
        bracket(); ctx.stroke();
      }
      ctx.strokeStyle = rgba(col, a);
      ctx.lineWidth = isActive ? Math.max(2.2, lw * 0.038) : Math.max(1.4, lw * 0.024);
      bracket(); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawKeyRow() {
    const fh = Math.min(86, H * 0.11);
    const g = ctx.createLinearGradient(0, H - fh, 0, H);
    g.addColorStop(0, 'rgba(5,5,13,0)');
    g.addColorStop(0.6, 'rgba(5,5,13,.42)');
    g.addColorStop(1, 'rgba(5,5,13,.82)');
    ctx.fillStyle = g;
    ctx.fillRect(0, H - fh, W, fh);
    const compact = W < 430;
    const bw = compact ? 31 : 35, bh = compact ? 24 : 26;
    const baseY = H - (compact ? 17 : 20);
    for (let lane = 0; lane < 4; lane++) {
      const cx = laneCenter(lane, H - 2);
      const press = clamp(game.pressed[lane], 0, 1);
      const col = LANE_COLORS[lane];
      ctx.save();
      if (press > 0.03) drawGlowSprite(laneGlows[lane], cx, baseY, bw * 2.6, bh * 2.8, press * 0.9);
      rrect(ctx, cx - bw / 2, baseY - bh / 2, bw, bh, 7);
      ctx.fillStyle = press > 0.05 ? mixHex('#121020', col, press) : 'rgba(10,9,22,.8)';
      ctx.fill();
      ctx.strokeStyle = press > 0.05 ? 'rgba(255,255,255,.85)' : 'rgba(246,239,227,.26)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = press > 0.05 ? LANE_GLYPH[lane] : 'rgba(246,239,227,.82)';
      ctx.font = `700 ${compact ? 15 : 16}px "Barlow Condensed", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(KEYS[lane], cx, baseY + 1);
      ctx.restore();
    }
  }

  // ============================================================
  //  KEYCAP TILES
  // ============================================================
  function drawKeyTile(x, y, w, h, lane, alpha, mode) {
    if (alpha <= 0.012) return;
    const col = LANE_COLORS[lane];
    const glyph = LANE_GLYPH[lane];
    const r = w * 0.17;
    const bodyH = h * 0.935;
    const top = y - h / 2;
    const lip = h * 0.065;

    ctx.save();
    ctx.globalAlpha *= alpha;

    // neon bloom (pre-rendered sprite, no per-frame shadow blur)
    drawGlowSprite(laneGlows[lane], x, y + h * 0.02, w * 2.25, h * 2.35, alpha * 0.92);

    // 3D keycap lip
    rrect(ctx, x - w / 2, top + lip, w, bodyH, r);
    ctx.fillStyle = mixHex(col, '#05040d', 0.7);
    ctx.fill();

    // keycap face
    const grad = ctx.createLinearGradient(0, top, 0, top + bodyH);
    grad.addColorStop(0, mixHex(col, '#ffffff', 0.45));
    grad.addColorStop(0.32, col);
    grad.addColorStop(0.78, mixHex(col, '#0a0714', 0.13));
    grad.addColorStop(1, mixHex(col, '#07050f', 0.42));
    roundRectPath(ctx, x - w / 2, top, w, bodyH, r);
    ctx.fillStyle = grad;
    ctx.fill();

    // clipped interior details
    ctx.save();
    roundRectPath(ctx, x - w / 2, top, w, bodyH, r);
    ctx.clip();
    // top gloss
    rrect(ctx, x - w / 2 + w * 0.085, top + h * 0.055, w * 0.83, h * 0.15, h * 0.07);
    ctx.fillStyle = 'rgba(255,255,255,.3)';
    ctx.fill();
    // diagonal sheen
    ctx.fillStyle = 'rgba(255,255,255,.1)';
    ctx.beginPath();
    ctx.moveTo(x - w * 0.7, top + h * 0.28);
    ctx.lineTo(x - w * 0.12, top);
    ctx.lineTo(x + w * 0.18, top);
    ctx.lineTo(x - w * 0.7, top + h * 0.52);
    ctx.closePath();
    ctx.fill();
    // side shading
    const sg = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
    sg.addColorStop(0, 'rgba(255,255,255,.16)');
    sg.addColorStop(0.12, 'rgba(255,255,255,0)');
    sg.addColorStop(0.86, 'rgba(4,3,12,0)');
    sg.addColorStop(1, 'rgba(4,3,12,.28)');
    ctx.fillStyle = sg;
    ctx.fillRect(x - w / 2, top, w, bodyH);
    ctx.restore();

    // outline
    roundRectPath(ctx, x - w / 2, top, w, bodyH, r);
    ctx.strokeStyle = 'rgba(255,255,255,.62)';
    ctx.lineWidth = Math.max(1, w * 0.026);
    ctx.stroke();

    // double chevron glyph
    const gw = w * 0.23, gh = h * 0.21;
    const midY = top + bodyH * 0.53;
    ctx.save();
    ctx.strokeStyle = glyph;
    ctx.lineWidth = Math.max(2, w * 0.088);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = -1; i <= 1; i += 2) {
      const cy = midY + i * gh * 0.42;
      ctx.beginPath();
      ctx.moveTo(x - gw, cy - gh * 0.3);
      ctx.lineTo(x, cy + gh * 0.34);
      ctx.lineTo(x + gw, cy - gh * 0.3);
      ctx.stroke();
    }
    ctx.restore();

    // corner screws / keycap notches
    ctx.fillStyle = 'rgba(10,8,24,.24)';
    ctx.beginPath(); ctx.arc(x - w * 0.3, top + h * 0.135, Math.max(1.2, w * 0.026), 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(x + w * 0.3, top + h * 0.135, Math.max(1.2, w * 0.026), 0, TAU); ctx.fill();

    if (mode === 'missed') {
      ctx.fillStyle = 'rgba(30,8,18,.56)';
      roundRectPath(ctx, x - w / 2, top, w, bodyH, r);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,92,104,.9)';
      ctx.lineWidth = Math.max(2.5, w * 0.085);
      ctx.lineCap = 'round';
      const q = w * 0.17;
      ctx.beginPath();
      ctx.moveTo(x - q, y - q - h * 0.02); ctx.lineTo(x + q, y + q - h * 0.02);
      ctx.moveTo(x + q, y - q - h * 0.02); ctx.lineTo(x - q, y + q - h * 0.02);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ============================================================
  //  PLAYER CAR — pearl-white turbo coupe, rear view
  // ============================================================
  // The static body is baked into a sprite once (and again when webfonts land);
  // underglow, taillight pulse and exhaust flames stay live so the car reacts to every hit.
  const CAR_BOX = { x: -110, y: -80, w: 220, h: 152 };
  let carSprite = null;

  function paintCarBody(c) {
    // ---- tires ----
    c.fillStyle = '#06050f';
    rrect(c, -103, -14, 23, 68, 9); c.fill();
    rrect(c, 80, -14, 23, 68, 9); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.1)';
    c.lineWidth = 1.5;
    rrect(c, -102, -13, 21, 66, 8); c.stroke();
    rrect(c, 81, -13, 21, 66, 8); c.stroke();
    // tire tread hints
    c.strokeStyle = 'rgba(255,255,255,.06)';
    for (let i = 0; i < 4; i++) {
      c.beginPath(); c.moveTo(-99, -4 + i * 13); c.lineTo(-84, -4 + i * 13); c.stroke();
      c.beginPath(); c.moveTo(84, -4 + i * 13); c.lineTo(99, -4 + i * 13); c.stroke();
  }

  // ---- side mirrors ----
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    c.beginPath();
    c.moveTo(84, -30); c.lineTo(100, -34); c.quadraticCurveTo(104, -30, 101, -24); c.lineTo(90, -22); c.closePath();
    c.fillStyle = '#f3eadb'; c.fill();
    c.strokeStyle = '#121026'; c.lineWidth = 2; c.stroke();
    c.restore();
  }

  // ---- main body shell ----
  const body = () => {
    c.beginPath();
    c.moveTo(-90, 48);
    c.bezierCurveTo(-100, 41, -101, 21, -93, 6);
    c.lineTo(-86, -12);
    c.bezierCurveTo(-81, -34, -65, -51, -43, -60);
    c.quadraticCurveTo(0, -69, 43, -60);
    c.bezierCurveTo(65, -51, 81, -34, 86, -12);
    c.lineTo(93, 6);
    c.bezierCurveTo(101, 21, 100, 41, 90, 48);
    c.quadraticCurveTo(83, 60, 68, 62);
    c.lineTo(-68, 62);
    c.quadraticCurveTo(-83, 60, -90, 48);
    c.closePath();
  };
  const bg = c.createLinearGradient(0, -68, 0, 64);
  bg.addColorStop(0, '#fffaf0');
  bg.addColorStop(0.32, '#f4ecdd');
  bg.addColorStop(0.62, '#e0d3c5');
  bg.addColorStop(0.84, '#b9aab0');
  bg.addColorStop(1, '#80748a');
  body();
  c.fillStyle = bg;
  c.fill();
  c.strokeStyle = '#0d0b1f';
  c.lineWidth = 3.2;
  c.lineJoin = 'round';
  c.stroke();

  // clipped body paint details
  c.save();
  body();
  c.clip();
  // shoulder shading
  const shL = c.createLinearGradient(-100, 0, -62, 0);
  shL.addColorStop(0, 'rgba(85,72,105,.42)');
  shL.addColorStop(1, 'rgba(85,72,105,0)');
  c.fillStyle = shL;
  c.fillRect(-102, -20, 40, 86);
  const shR = c.createLinearGradient(100, 0, 62, 0);
  shR.addColorStop(0, 'rgba(85,72,105,.42)');
  shR.addColorStop(1, 'rgba(85,72,105,0)');
  c.fillStyle = shR;
  c.fillRect(62, -20, 40, 86);
  // lower rear bumper shadow
  const low = c.createLinearGradient(0, 46, 0, 64);
  low.addColorStop(0, 'rgba(20,16,40,0)');
  low.addColorStop(1, 'rgba(20,16,40,.45)');
  c.fillStyle = low;
  c.fillRect(-100, 44, 200, 22);
  // pearl highlight sweep
  c.fillStyle = 'rgba(255,255,255,.5)';
  c.beginPath();
  c.moveTo(-77, -20); c.quadraticCurveTo(-60, -46, -30, -56); c.lineTo(-28, -50); c.quadraticCurveTo(-56, -40, -70, -17); c.closePath();
  c.fill();
  c.restore();

  // ---- roof panel ----
  c.beginPath();
  c.moveTo(-34, -65);
  c.quadraticCurveTo(0, -72, 34, -65);
  c.lineTo(47, -47);
  c.quadraticCurveTo(0, -54, -47, -47);
  c.closePath();
  c.fillStyle = '#f8f1e4';
  c.fill();
  c.strokeStyle = '#14112a';
  c.lineWidth = 2.4;
  c.stroke();

  // roof stripes
  c.save();
  c.beginPath();
  c.moveTo(-34, -65); c.quadraticCurveTo(0, -72, 34, -65); c.lineTo(47, -47); c.quadraticCurveTo(0, -54, -47, -47); c.closePath();
  c.clip();
  c.fillStyle = '#ff4d5f';
  c.fillRect(-5.5, -75, 11, 34);
  c.fillStyle = '#15132b';
  c.fillRect(-9.5, -75, 3, 34);
  c.fillRect(6.5, -75, 3, 34);
  c.restore();

  // ---- rear glass ----
  c.beginPath();
  c.moveTo(-42, -43);
  c.quadraticCurveTo(0, -50, 42, -43);
  c.lineTo(36, -19);
  c.quadraticCurveTo(0, -25, -36, -19);
  c.closePath();
  const gg = c.createLinearGradient(0, -47, 0, -19);
  gg.addColorStop(0, '#38507c');
  gg.addColorStop(0.38, '#1e2a52');
  gg.addColorStop(1, '#090c20');
  c.fillStyle = gg;
  c.fill();
  c.save();
  c.clip();
  c.fillStyle = 'rgba(150,225,255,.22)';
  c.beginPath();
  c.moveTo(-36, -46); c.lineTo(-10, -46); c.lineTo(-34, -18); c.lineTo(-46, -18); c.closePath(); c.fill();
  c.fillStyle = 'rgba(255,150,130,.2)';
  c.beginPath();
  c.moveTo(6, -46); c.lineTo(18, -46); c.lineTo(-2, -18); c.lineTo(-12, -18); c.closePath(); c.fill();
  c.restore();
  c.strokeStyle = '#121026';
  c.lineWidth = 2.6;
  c.lineJoin = 'round';
  c.stroke();

  // glass base trim
  c.strokeStyle = 'rgba(12,10,28,.6)';
  c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(-36, -18); c.quadraticCurveTo(0, -24, 36, -18); c.stroke();

  // ---- deck stripes ----
  c.save();
  body();
  c.clip();
  c.fillStyle = '#ff4d5f';
  c.fillRect(-6, -18, 12, 44);
  c.fillStyle = '#15132b';
  c.fillRect(-10, -18, 3.2, 44);
  c.fillRect(6.8, -18, 3.2, 44);
  // side vents
  c.strokeStyle = 'rgba(16,14,34,.66)';
  c.lineWidth = 2.6;
  c.lineCap = 'round';
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.moveTo(side * (74 + i * 5), 2);
      c.lineTo(side * (67 + i * 5), 17);
      c.stroke();
    }
  }
  c.restore();

  // ---- spoiler ----
  c.fillStyle = '#111025';
  rrect(c, -49, 5, 11, 15, 3); c.fill();
  rrect(c, 38, 5, 11, 15, 3); c.fill();
  const wing = c.createLinearGradient(0, 0, 0, 13);
  wing.addColorStop(0, '#282446');
  wing.addColorStop(0.5, '#121126');
  wing.addColorStop(1, '#070611');
  rrect(c, -85, 1, 170, 11, 5);
  c.fillStyle = wing;
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,.16)';
  c.lineWidth = 1.2;
  c.stroke();
  c.strokeStyle = 'rgba(255,255,255,.26)';
  c.lineWidth = 1.3;
  c.beginPath(); c.moveTo(-74, 4); c.lineTo(74, 4); c.stroke();
  // endplates
  rrect(c, -90, -3, 10, 19, 3);
  c.fillStyle = '#ff4d5f'; c.fill();
  c.strokeStyle = '#170b16'; c.lineWidth = 1.6; c.stroke();
  rrect(c, 80, -3, 10, 19, 3);
  c.fillStyle = '#ff4d5f'; c.fill();
  c.strokeStyle = '#170b16'; c.lineWidth = 1.6; c.stroke();

  // ---- full-width taillight ----
  const tl = c.createLinearGradient(-74, 0, 74, 0);
  tl.addColorStop(0, '#ff6d5c');
  tl.addColorStop(0.22, '#ff2c52');
  tl.addColorStop(0.5, '#ff3f5e');
  tl.addColorStop(0.78, '#ff2c52');
  tl.addColorStop(1, '#ff6d5c');
  rrect(c, -72, 24, 144, 9.5, 4.75);
  c.fillStyle = tl;
  c.fill();
  rrect(c, -68, 26.2, 42, 2.6, 1.3);
  c.fillStyle = 'rgba(255,226,188,.9)'; c.fill();
  rrect(c, 26, 26.2, 42, 2.6, 1.3);
  c.fillStyle = 'rgba(255,226,188,.9)'; c.fill();
  // brake light center badge
  c.fillStyle = '#141126';
  rrect(c, -13, 22, 26, 13, 4); c.fill();
  c.strokeStyle = 'rgba(255,255,255,.18)';
  c.lineWidth = 1; c.stroke();
  c.fillStyle = '#f6efe3';
  c.font = 'italic 800 9px "Barlow Condensed", sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('TT', 0, 29);

  // ---- dark rear bumper ----
  const bump = c.createLinearGradient(0, 41, 0, 63);
  bump.addColorStop(0, '#201d3c');
  bump.addColorStop(0.55, '#111024');
  bump.addColorStop(1, '#070611');
  rrect(c, -82, 42, 164, 20, 8);
  c.fillStyle = bump;
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,.13)';
  c.lineWidth = 1.2;
  c.stroke();
  // diffuser fins
  c.fillStyle = '#05050d';
  for (const fx of [-44, -31, -18, 18, 31, 44]) {
    rrect(c, fx - 2, 55, 4, 13, 1.5); c.fill();
  }
  c.fillStyle = '#0b0a18';
  rrect(c, -14, 57, 28, 10, 3); c.fill();
  // plate
  rrect(c, -23, 34, 46, 17.5, 4);
  c.fillStyle = '#0c0b1e'; c.fill();
  c.strokeStyle = 'rgba(246,239,227,.36)'; c.lineWidth = 1.2; c.stroke();
  c.fillStyle = '#f6efe3';
  c.font = 'italic 800 12px "Barlow Condensed", sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('TURBO', 0, 43.3);
  // exhaust tips
  for (const ex of [-27, 27]) {
    c.beginPath(); c.arc(ex, 58, 6.4, 0, TAU);
    c.fillStyle = '#17162d'; c.fill();
    c.strokeStyle = '#b8b1c7'; c.lineWidth = 2.2; c.stroke();
    c.beginPath(); c.arc(ex, 58, 3.4, 0, TAU);
    c.fillStyle = '#04040b'; c.fill();
  }
  }

  function buildCarSprite() {
    const res = 3;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(CAR_BOX.w * res);
    cv.height = Math.ceil(CAR_BOX.h * res);
    const c = cv.getContext('2d');
    c.setTransform(res, 0, 0, res, -CAR_BOX.x * res, -CAR_BOX.y * res);
    paintCarBody(c);
    carSprite = cv;
  }

  function drawPlayerCar(time, ct) {
    const lw = laneWidthAt(playerY);
    const cw = lw * 0.95;
    const lane = clamp(game.playerLane, -0.08, 3.08);
    const cx = laneCenter(lane, playerY);
    const idle = game.state === 'idle' || game.state === 'results' || game.state === 'gameover';
    const bobAmt = idle ? Math.sin(time * 2.1) * 1.1 : Math.sin(time * 36) * lw * 0.016;
    const cy = playerY + bobAmt;
    const targetIdx = clamp(Math.round(game.targetLane), 0, 3);
    const col = LANE_COLORS[targetIdx];
    const boost = clamp((game.speed - 200) / 100, 0, 1) + game.pulse * 0.35;

    // underglow + ground shadow
    ctx.save();
    ctx.translate(cx, cy + cw * 0.34);
    ctx.scale(1, 0.3);
    const ug = ctx.createRadialGradient(0, 0, 0, 0, 0, cw * 0.68);
    ug.addColorStop(0, rgba(col, 0.72 + game.pulse * 0.2));
    ug.addColorStop(0.45, rgba(col, 0.25));
    ug.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = ug;
    ctx.beginPath(); ctx.arc(0, 0, cw * 0.68, 0, TAU); ctx.fill();
    const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, cw * 0.42);
    sg.addColorStop(0, 'rgba(3,3,10,.78)');
    sg.addColorStop(0.7, 'rgba(3,3,10,.35)');
    sg.addColorStop(1, 'rgba(3,3,10,0)');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(0, 0, cw * 0.42, 0, TAU); ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(game.tilt);
    const s = (cw / 200) * (1 + game.pulse * 0.05);
    ctx.scale(s, s);

    if (carSprite) ctx.drawImage(carSprite, CAR_BOX.x, CAR_BOX.y, CAR_BOX.w, CAR_BOX.h);

    // full-width taillight bloom (pulses with the combo/beat)
    if (redGlow) {
      ctx.save();
      ctx.globalAlpha = 0.72 + game.pulse * 0.28;
      ctx.drawImage(redGlow, -125, -14, 250, 86);
      ctx.restore();
    }

    // ---- exhaust flames ----
    const flick = 0.78 + 0.22 * Math.sin(time * 53);
    const flame = (5 + game.pulse * 56 + boost * 9) * flick;
    if (flame > 5) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const ex of [-27, 27]) {
        const len = flame * (0.88 + 0.2 * Math.sin(time * 61 + ex));
        const fg = ctx.createLinearGradient(0, 62, 0, 62 + len);
        fg.addColorStop(0, 'rgba(255,247,222,.95)');
        fg.addColorStop(0.25, rgba(col, 0.9));
        fg.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(ex - 4.4, 64);
        ctx.quadraticCurveTo(ex - 5.2, 64 + len * 0.5, ex + Math.sin(time * 44 + ex) * 1.6, 64 + len);
        ctx.quadraticCurveTo(ex + 5.2, 64 + len * 0.5, ex + 4.4, 64);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  // ============================================================
  //  PARTICLES / POPUPS / EFFECTS
  // ============================================================
  function spawnBurst(x, y, lane, power = 1) {
    const col = LANE_COLORS[lane];
    const palette = [col, col, '#fff3df', '#ffc43d'];
    const count = Math.round(22 * power);
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.7;
      const sp = (90 + Math.random() * 330) * (0.7 + power * 0.3);
      const isSpark = Math.random() < 0.42;
      game.particles.push({
        x: x + (Math.random() - 0.5) * 18, y: y + (Math.random() - 0.5) * 16,
        vx: Math.cos(ang) * sp + (x - laneCenter(lane, strikeY)) * 0.5,
        vy: Math.sin(ang) * sp - 40,
        g: isSpark ? 320 : 880,
        life: isSpark ? 0.34 + Math.random() * 0.3 : 0.55 + Math.random() * 0.45,
        max: 0,
        w: isSpark ? 2 + Math.random() * 2.6 : 4 + Math.random() * 7,
        h: isSpark ? 2 + Math.random() * 2.6 : 3 + Math.random() * 5,
        rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 16,
        color: palette[(Math.random() * palette.length) | 0],
        spark: isSpark
      });
    }
    game.particles.forEach((p) => { if (!p.max) p.max = p.life; });
    game.rings.push({ x, y, r0: 10, r1: 66 + Math.random() * 14, life: 0.36, max: 0.36, color: col, lw: 4 });
    game.rings[game.rings.length - 1].max = 0.36;
  }

  function spawnChip(x, y, color) {
    for (let i = 0; i < 9; i++) {
      const ang = Math.random() * TAU;
      const sp = 60 + Math.random() * 160;
      game.particles.push({
        x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 60, g: 700,
        life: 0.45, max: 0.45, w: 3 + Math.random() * 4, h: 3 + Math.random() * 5,
        rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 14, color, spark: false
      });
    }
  }

  function popText(x, y, text, color, size, life = 0.78) {
    game.popups.push({ x, y, text, color, size, life, max: life, age: 0 });
  }

  function updateEffects(dt) {
    for (let i = game.particles.length - 1; i >= 0; i--) {
      const p = game.particles[i];
      p.life -= dt;
      if (p.life <= 0) { game.particles.splice(i, 1); continue; }
      p.vy += p.g * dt;
      p.vx *= 1 - 1.2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    for (let i = game.rings.length - 1; i >= 0; i--) {
      const r = game.rings[i];
      r.life -= dt;
      if (r.life <= 0) game.rings.splice(i, 1);
    }
    for (let i = game.popups.length - 1; i >= 0; i--) {
      const p = game.popups[i];
      p.life -= dt;
      p.age += dt;
      p.y -= 44 * dt;
      if (p.life <= 0) game.popups.splice(i, 1);
    }
  }

  function drawParticles() {
    ctx.save();
    for (const r of game.rings) {
      const t = 1 - r.life / r.max;
      const rad = lerp(r.r0, r.r1, easeOut(t));
      ctx.globalAlpha = (1 - t) * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lw * (1 - t * 0.65);
      ctx.beginPath(); ctx.arc(r.x, r.y, rad, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const p of game.particles) {
      const t = clamp(p.life / p.max, 0, 1);
      ctx.save();
      ctx.globalAlpha = Math.min(1, t * 2.2);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.spark) {
        ctx.globalAlpha = Math.min(1, t * 2.2) * 0.28;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(0, 0, p.w * 1.9, 0, TAU); ctx.fill();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, t * 2.2);
        rrect(ctx, -p.w / 2, -p.h / 2, p.w, p.h, p.w / 2);
        ctx.fill();
      } else {
        const w = p.w * (0.5 + t * 0.5), h = p.h * (0.5 + t * 0.5);
        rrect(ctx, -w / 2, -h / 2, w, h, 1.5);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.35)';
        ctx.fillRect(-w / 2 + 1, -h / 2 + 1, w * 0.35, Math.max(1, h * 0.2));
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawPopups() {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of game.popups) {
      const t = p.age / p.max;
      const a = t < 0.72 ? 1 : clamp((1 - t) / 0.28, 0, 1);
      const pop = 1 + 0.28 * Math.exp(-p.age * 15);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(p.x, p.y);
      ctx.scale(pop, pop);
      ctx.font = `italic 900 ${p.size}px "Barlow Condensed", sans-serif`;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(8,6,18,.82)';
      ctx.lineWidth = Math.max(3, p.size * 0.18);
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, 0, 0);
      // cheap echo for a neon feel without canvas shadowBlur
      ctx.globalAlpha = a * 0.22;
      ctx.fillText(p.text, 0, 1.5);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawSpeedLines(time, boost) {
    if (boost <= 0.04) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 16; i++) {
      const side = i % 2 === 0 ? 0 : 1;
      const speed = 560 + (i % 5) * 120;
      const y = ((i * 113.7 + time * speed) % (H + 140)) - 70;
      const edgeBias = ((i * 37) % 10) / 10;
      const x = side === 0 ? W * (0.01 + edgeBias * 0.11) : W * (0.88 + edgeBias * 0.11);
      const len = 18 + ((i * 29) % 46);
      const a = (0.07 + 0.18 * edgeBias) * boost * clamp((y + 120) / 240, 0.2, 1);
      const lg = ctx.createLinearGradient(x, 0, x + len, 0);
      lg.addColorStop(0, 'rgba(255,240,220,0)');
      lg.addColorStop(0.5, `rgba(255,240,220,${a})`);
      lg.addColorStop(1, 'rgba(255,240,220,0)');
      ctx.strokeStyle = lg;
      ctx.lineWidth = 1.2 + (i % 3) * 0.6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y + 2); ctx.stroke();
    }
    ctx.restore();
  }

  // ============================================================
  //  RENDER
  // ============================================================
  function drawStars(time) {
    ctx.save();
    for (const s of stars) {
      const a = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(time * s.s + s.p));
      ctx.fillStyle = `rgba(255,244,228,${a})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawNotes(time, ct) {
    const lwS = laneWidthAt(strikeY);
    const visible = [];
    for (const n of game.notes) {
      if (n.hit) continue;
      const p = (ct - n.time + SPAWN_AHEAD) / SPAWN_AHEAD;
      if (p < 0 || p > 1.44) continue;
      visible.push({ n, p });
    }
    visible.sort((a, b) => a.p - b.p);
    for (const { n, p } of visible) {
      const yy = Math.min(H + 24, pToY(p));
      const lw = laneWidthAt(Math.min(H + 20, yy));
      const w = lw * 0.8, h = w * 1.02;
      const x = laneCenter(n.lane, Math.min(H + 20, yy));
      let alpha = clamp(p * 16, 0, 1);
      if (n.missed) alpha *= clamp(1 - (p - 1) / 0.36, 0, 1) * 0.95;
      else if (p > 1) alpha *= clamp(1 - (p - 1.06) / 0.3, 0, 0.95);
      // subtle hover for notes in the hit window
      const dtHit = n.time - ct;
      let yOff = 0;
      if (!n.missed && Math.abs(dtHit) < 0.1) yOff = Math.sin(time * 40) * 1.2 * (1 - Math.abs(dtHit) / 0.1);
      drawKeyTile(x, yy + yOff, w, h, n.lane, alpha, n.missed ? 'missed' : 'normal');
    }
    return lwS;
  }

  function drawIdleDeco(time) {
    const decos = [
      { p: 0.47 + 0.012 * Math.sin(time * 1.3), lane: 0 },
      { p: 0.57 + 0.014 * Math.sin(time * 1.15 + 1.2), lane: 2 },
      { p: 0.69 + 0.012 * Math.sin(time * 1.4 + 2.4), lane: 3 }
    ];
    for (const d of decos) {
      const yy = pToY(d.p);
      const lw = laneWidthAt(yy);
      const x = laneCenter(d.lane, yy);
      const w = lw * 0.8, h = w * 1.02;
      drawKeyTile(x, yy, w, h, d.lane, 0.92, 'normal');
      // cosy halo
      ctx.save();
      ctx.globalAlpha = 0.28 + 0.14 * Math.sin(time * 2 + d.lane);
      ctx.strokeStyle = LANE_COLORS[d.lane];
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.ellipse(x, yy, w * 0.72, h * 0.68, 0, 0, TAU); ctx.stroke();
      ctx.restore();
    }
  }

  function render(nowMs) {
    const time = nowMs / 1000;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const shake = game.shake;
    const shx = (Math.random() - 0.5) * shake * 15;
    const shy = (Math.random() - 0.5) * shake * 10;
    ctx.save();
    ctx.translate(shx, shy);
    if (backdrop) ctx.drawImage(backdrop, 0, 0, W, H);
    drawStars(time);
    drawCurbs(game.worldT);
    drawLaneDashes(game.worldT);
    drawScenery(game.worldT);

    // which lane is "hot" right now
    let hotLane = -1, hot = 0;
    if (game.state === 'playing' || game.state === 'paused') {
      let best = null;
      for (const n of game.notes) {
        if (n.hit || n.missed) continue;
        const d = n.time - game.time;
        if (d >= -MISS_AFTER && d < 0.32) {
          if (!best || Math.abs(d) < Math.abs(best)) { best = d; hotLane = n.lane; }
        }
      }
      if (best != null) hot = clamp(1 - Math.abs(best) / 0.22, 0, 1);
      drawNotes(time, game.time);
    } else if (game.state === 'idle') {
      drawIdleDeco(time);
    }

    drawStrike(time, hotLane, hot);
    drawParticles();
    drawPopups();
    drawPlayerCar(time, game.time);
    const speedBoost = clamp((game.shownSpeed - 190) / 110, 0, 1) * (game.state === 'playing' ? 1 : 0) + game.pulse * 0.25;
    drawSpeedLines(time, speedBoost);
    drawKeyRow();
    ctx.restore();

    if (game.flash > 0.01) {
      ctx.save();
      ctx.fillStyle = rgba(game.flashColor, Math.min(0.32, game.flash * 0.13));
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  // ============================================================
  //  AUDIO TRANSPORT
  // ============================================================
  const sound = new window.SoundEngine();
  let musicIndex = 0;
  let lastEngineAt = 0;

  function currentChartTime() {
    if (game.clock.mode === 'audio' && sound.ctx) return sound.ctx.currentTime - game.clock.startAbs;
    const now = performance.now() / 1000;
    if (game.state === 'paused') return (game.clock.pausePerf - game.clock.startPerf) - game.clock.pausedTotal;
    return (now - game.clock.startPerf) - game.clock.pausedTotal;
  }

  function musicTick() {
    if (game.state !== 'playing' || game.clock.mode !== 'audio' || !sound.ctx) return;
    const nowRel = sound.ctx.currentTime - game.clock.startAbs;
    const horizon = nowRel + 0.14;
    while (musicIndex < CHART.music.length && CHART.music[musicIndex].t <= horizon) {
      const ev = CHART.music[musicIndex++];
      const intensity = ev.kind === 'count' ? 1 : 0.86 + Math.min(8, ev.phrase) * 0.034;
      sound.playBeat(ev, game.clock.startAbs + ev.t, intensity);
    }
  }
  setInterval(musicTick, 40);

  // ============================================================
  //  GAMEPLAY LOGIC
  // ============================================================
  function comboMultiplier() { return 1 + Math.floor(game.combo / 10) * 0.5; }

  function registerHit(note, grade, diff) {
    note.hit = true;
    note.grade = grade;
    note.hitTime = game.time;
    game.hits++;
    game.combo++;
    if (game.combo > game.maxCombo) game.maxCombo = game.combo;
    if (grade === 'perfect') game.perfect++;
    else if (grade === 'great') game.great++;
    else game.good++;
    const base = grade === 'perfect' ? 100 : grade === 'great' ? 70 : 40;
    const mult = comboMultiplier();
    const points = Math.round((base * mult) / 10) * 10;
    game.score += points;
    game.raceProgress = game.hits / CHART.notes.length;
    game.pulse = 1;
    game.hitLane = note.lane;
    game.keyPulse = 1;
    game.flash = 0.5;
    game.flashColor = LANE_COLORS[note.lane];
    game.shake = Math.max(game.shake, grade === 'perfect' ? 0.2 : 0.09);

    const lw = laneWidthAt(strikeY);
    const x = laneCenter(note.lane, strikeY);
    spawnBurst(x, strikeY, note.lane, grade === 'perfect' ? 1.1 : grade === 'great' ? 0.85 : 0.65);
    const label = grade === 'perfect' ? 'PERFECT' : grade === 'great' ? 'GREAT' : 'GOOD';
    const col = grade === 'perfect' ? '#fff1c2' : grade === 'great' ? LANE_COLORS[note.lane] : '#d7cfe8';
    popText(x, strikeY - lw * 0.78, label, col, lw * (grade === 'perfect' ? 0.4 : 0.34), 0.72);
    popText(x, strikeY - lw * 0.36, `+${points}`, '#fff3df', lw * 0.25, 0.62);
    if (mult > 1) popText(x + lw * 0.05, strikeY + lw * 0.58, `x${mult % 1 ? mult.toFixed(1) : mult}`, '#ffc43d', lw * 0.24, 0.55);

    sound.hit(note.lane, game.combo, grade);
    updateComboUI(true);
  }

  function registerMiss(note) {
    note.missed = true;
    game.missed++;
    game.combo = 0;
    game.shields = Math.max(0, game.shields - 1);
    game.shake = Math.max(game.shake, 0.42);
    game.flash = 0.8;
    game.flashColor = '#ff2d55';
    const lw = laneWidthAt(strikeY);
    const x = laneCenter(note.lane, strikeY);
    spawnChip(x, strikeY, '#ff4d5f');
    popText(x, strikeY - lw * 0.5, 'MISS', '#ff6274', lw * 0.34, 0.68);
    sound.error();
    updateComboUI(false);
    updateShieldsUI(game.shields);
    if (game.shields <= 0) endWreck();
  }

  function registerWrong(lane, source) {
    game.wrong++;
    game.combo = 0;
    game.shields = Math.max(0, game.shields - 1);
    game.shake = Math.max(game.shake, 0.48);
    game.flash = 0.85;
    game.flashColor = '#ff2d55';
    const lw = laneWidthAt(strikeY);
    const x = laneCenter(lane, strikeY);
    spawnChip(x, playerY - lw * 0.6, '#ff4d5f');
    popText(x, strikeY - lw * 0.42, source === 'tap' ? 'WRONG LANE' : 'MISS', '#ff6274', lw * 0.28, 0.62);
    sound.error();
    updateComboUI(false);
    updateShieldsUI(game.shields);
    if (game.shields <= 0) endWreck();
  }

  function tapLane(lane, source) {
    if (game.state !== 'playing' || lane < 0 || lane > 3) return;
    game.pressed[lane] = 1;
    game.targetLane = lane;
    const ct = game.time;
    // Countdown taps (and taps after every key is resolved) just rev the engine for fun;
    // only empty taps during an active run cost a shield.
    if (ct < CHART.notes[0].time - HIT_WINDOW) return;
    if (game.hits + game.missed >= CHART.notes.length) return;
    let chosen = null, chosenDiff = 0, ca = 1e9;
    for (const n of game.notes) {
      if (n.hit || n.missed || n.lane !== lane) continue;
      const d = ct - n.time, ad = Math.abs(d);
      if (ad <= HIT_WINDOW && ad < ca) { chosen = n; chosenDiff = d; ca = ad; }
    }
    if (chosen) {
      const grade = ca <= PERFECT_W ? 'perfect' : ca <= GREAT_W ? 'great' : 'good';
      registerHit(chosen, grade, chosenDiff);
    } else {
      registerWrong(lane, source);
    }
  }

  function springCar(dt) {
    const k = 1180, damp = 64;
    game.laneVel += (game.targetLane - game.playerLane) * k * dt;
    game.laneVel *= Math.exp(-damp * dt);
    game.playerLane += game.laneVel * dt;
    if (game.playerLane < -0.06) { game.playerLane = -0.06; game.laneVel *= -0.3; }
    if (game.playerLane > 3.06) { game.playerLane = 3.06; game.laneVel *= -0.3; }
    const targetTilt = clamp(game.laneVel * 0.028, -0.24, 0.24);
    game.tilt += (targetTilt - game.tilt) * Math.min(1, dt * 16);
  }

  function update(dt, now) {
    const state = game.state;

    if (state !== 'paused') {
      game.pulse *= Math.exp(-6.5 * dt);
      if (game.pulse < 0.002) game.pulse = 0;
      for (let i = 0; i < 4; i++) game.pressed[i] = Math.max(0, game.pressed[i] - dt * 6.5);
      game.flash *= Math.exp(-7.2 * dt);
      if (game.flash < 0.004) game.flash = 0;
      game.shake *= Math.exp(-8.5 * dt);
      if (game.shake < 0.002) game.shake = 0;
      updateEffects(dt);
    }

    if (state === 'playing') {
      const ct = currentChartTime();
      game.time = ct;

      // missed notes
      for (const n of game.notes) {
        if (!n.hit && !n.missed && ct > n.time + MISS_AFTER) {
          registerMiss(n);
          if (game.state !== 'playing') break;
        }
      }

      if (game.state === 'playing') {
        let phrase = CHART.phrases[0];
        for (const p of CHART.phrases) if (ct >= p.start - 0.0001) phrase = p;
        if (ct < CHART.lead) { game.lastBpm = 120; game.lastPhrase = 0; }
        else { game.lastBpm = phrase.bpm; game.lastPhrase = phrase.index; }

        game.expectedProgress = clamp((ct - CHART.lead) / CHART.raceDuration, 0, 1);
        game.rivalProgress = game.expectedProgress * RIVAL_DEFS[0].rate;
        game.raceProgress = game.hits / CHART.notes.length;

        const target = 200 + game.lastPhrase * 10 + (game.combo >= 10 ? 14 : 0) + Math.min(24, game.combo * 0.45) + game.pulse * 16;
        game.speed += (target - game.speed) * Math.min(1, dt * 2.6);

        if (ct >= CHART.totalTime + 0.22) {
          finishRace();
        }
      }

      if (game.state === 'playing') {
        springCar(dt);
        const boost = clamp((game.speed - 200) / 100, 0, 1);
        game.worldT += SPAWN_RATE * (0.96 + boost * 0.14 + game.lastPhrase * 0.008) * dt;
        if (now - lastEngineAt > 100) {
          lastEngineAt = now;
          sound.setEngine(true, game.speed, game.lastPhrase, game.combo >= 10);
        }
      }
    } else if (state === 'paused') {
      // frozen — no physics, no particles
    } else if (state === 'idle') {
      game.targetLane = 1.5;
      game.speed += (0 - game.speed) * Math.min(1, dt * 2);
      game.worldT += 0.135 * dt;
      game.rivalProgress = 0; game.raceProgress = 0; game.expectedProgress = 0;
      springCar(dt);
      if (now - lastEngineAt > 160) { lastEngineAt = now; sound.setEngine(false, 0, 0, false); }
    } else {
      // results / gameover
      game.speed += (0 - game.speed) * Math.min(1, dt * 1.8);
      game.worldT += (state === 'results' ? 0.06 : 0.025) * dt;
      springCar(dt);
      if (now - lastEngineAt > 160) { lastEngineAt = now; sound.setEngine(false, 0, 0, false); }
    }

    game.shownSpeed += (game.speed - game.shownSpeed) * Math.min(1, dt * (state === 'playing' ? 5 : 2.2));
    game.shownScore += (game.score - game.shownScore) * Math.min(1, dt * 11);
    if (Math.abs(game.score - game.shownScore) < 0.6) game.shownScore = game.score;
  }

  // ============================================================
  //  STATE TRANSITIONS
  // ============================================================
  let lastCountText = '';
  let lastStandingsOrder = '';

  function setState(state) {
    game.state = state;
    el.stage.dataset.state = state;
    el.app.classList.toggle('is-idle', state === 'idle');
    document.body.classList.toggle('is-racing', state === 'playing');
  }

  async function startGame() {
    if (game.state === 'playing' || game.state === 'starting') return;
    game.state = 'starting';
    el.stage.dataset.state = 'playing';
    el.landing.style.pointerEvents = 'none';
    el.resultOverlay.hidden = true;
    el.pauseOverlay.hidden = true;

    const ok = await sound.unlock();
    if (ok) sound.setMuted(records.muted);

    resetGameState();
    game.expectedProgress = 0;
    musicIndex = 0;
    lastCountText = '';
    lastStandingsOrder = '';
    if (ok && sound.ctx) {
      game.clock.mode = 'audio';
      game.clock.startAbs = sound.ctx.currentTime + 0.12;
    } else {
      game.clock.mode = 'perf';
      game.clock.startPerf = performance.now() / 1000 + 0.12;
      game.clock.pausedTotal = 0;
    }
    game.state = 'playing';
    el.stage.dataset.state = 'playing';
    el.app.classList.remove('is-idle');
    document.body.classList.add('is-racing');
    el.landing.style.pointerEvents = '';
    el.countdown.className = 'countdown';
    el.countdown.textContent = '';
    el.resultOverlay.hidden = true;
    el.pauseOverlay.hidden = true;
    updateShieldsUI();
    updateComboUI(false);
    updateStandingsDOM(true);
    updateTelemetryDOM();
    sound.click('start');
    if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
  }

  function pauseGame() {
    if (game.state !== 'playing') return;
    if (game.clock.mode === 'audio' && sound.ctx) {
      try { sound.ctx.suspend(); } catch (e) { /* ignore */ }
    } else {
      game.clock.pausePerf = performance.now() / 1000;
    }
    setState('paused');
    el.pauseOverlay.hidden = false;
    el.pauseBtn.setAttribute('aria-label', 'Resume game');
    updateTelemetryDOM();
  }

  function resumeGame() {
    if (game.state !== 'paused') return;
    el.pauseOverlay.hidden = true;
    setState('playing');
    if (game.clock.mode === 'audio' && sound.ctx) {
      try { sound.ctx.resume(); } catch (e) { /* ignore */ }
    } else {
      game.clock.pausedTotal += performance.now() / 1000 - game.clock.pausePerf;
    }
    el.pauseBtn.setAttribute('aria-label', 'Pause game');
    sound.click('soft');
    lastFrame = performance.now();
  }

  function finishRace() {
    if (game.state !== 'playing') return;
    const total = CHART.notes.length;
    const weighted = game.perfect + game.great * 0.75 + game.good * 0.5;
    const acc = clamp(weighted / total, 0, 1);
    const viperRate = RIVAL_DEFS[0].rate;
    const first = game.hits / total >= viperRate;
    const bonus = (first ? 1500 : 0) + game.shields * 400 + game.maxCombo * 10;
    game.score += bonus;
    game.finalPlace = first ? 1 : 2;
    game.accuracy = acc;
    game.expectedProgress = 1;
    game.rivalProgress = viperRate;
    game.raceProgress = game.hits / total;
    let rank = 'C';
    if (acc >= 0.9 && game.missed === 0 && game.wrong === 0) rank = 'S';
    else if (acc >= 0.8) rank = 'A';
    else if (acc >= 0.65) rank = 'B';
    game.rank = rank;

    const newBest = game.score > records.bestScore;
    if (newBest) records.bestScore = game.score;
    if (game.maxCombo > records.bestCombo) records.bestCombo = game.maxCombo;
    if (first) records.wins += 1;
    saveRecords();
    paintRecords();

    setState('results');
    sound.finish();
    sound.setEngine(false, 0, 0, false);
    updateComboUI(false);

    el.resultCard.classList.remove('is-loss');
    el.resultKicker.textContent = first ? 'RACE COMPLETE · NIGHT MILE' : 'VIPER TOOK THE WIN · NIGHT MILE';
    el.resultTitle.textContent = first ? '1ST PLACE' : '2ND PLACE';
    el.rankBadge.style.display = '';
    el.rankBadge.className = 'rank-badge rank-' + rank.toLowerCase();
    el.rankLetter.textContent = rank;
    el.resultScore.textContent = fmt(game.score);
    el.newBest.hidden = !newBest;
    el.resultCombo.textContent = 'x' + game.maxCombo;
    el.resultAcc.textContent = Math.round(acc * 100) + '%';
    el.resultPerfect.textContent = game.perfect;
    el.resultShields.textContent = game.shields + '/' + MAX_LIVES;
    el.againBtn.textContent = 'RACE AGAIN';
    el.resultOverlay.hidden = false;
    updateStandingsDOM(true);
    updateTelemetryDOM();
  }

  function endWreck() {
    if (game.state === 'gameover' || game.state === 'results') return;
    const total = CHART.notes.length;
    const weighted = game.perfect + game.great * 0.75 + game.good * 0.5;
    const acc = clamp(weighted / total, 0, 1);
    game.accuracy = acc;
    const newBest = game.score > records.bestScore;
    if (newBest) records.bestScore = game.score;
    if (game.maxCombo > records.bestCombo) records.bestCombo = game.maxCombo;
    saveRecords();
    paintRecords();

    setState('gameover');
    sound.crash();
    sound.setEngine(false, 0, 0, false);
    updateComboUI(false);

    el.resultCard.classList.add('is-loss');
    el.resultKicker.textContent = 'SHIELDS DEPLETED · RUN OVER';
    el.resultTitle.textContent = 'WRECKED';
    el.rankBadge.style.display = 'none';
    el.resultScore.textContent = fmt(game.score);
    el.newBest.hidden = !newBest;
    el.resultCombo.textContent = 'x' + game.maxCombo;
    el.resultAcc.textContent = Math.round(acc * 100) + '%';
    el.resultPerfect.textContent = game.perfect;
    el.resultShields.textContent = '0/' + MAX_LIVES;
    el.againBtn.textContent = 'TRY AGAIN';
    el.resultOverlay.hidden = false;
    updateStandingsDOM(true);
    updateTelemetryDOM();
  }

  function returnToIdle() {
    el.resultOverlay.hidden = true;
    el.pauseOverlay.hidden = true;
    resetGameState();
    game.expectedProgress = 0;
    game.time = -999;
    game.shownScore = 0;
    game.shownSpeed = 0;
    setState('idle');
    sound.setEngine(false, 0, 0, false);
    lastStandingsOrder = '';
    lastCountText = '';
    paintRecords();
    updateComboUI(false);
    updateStandingsDOM(true);
    updateTelemetryDOM();
  }

  // ============================================================
  //  HUD / DOM UPDATES
  // ============================================================
  function updateComboUI(bump) {
    const show = game.combo >= 2;
    el.comboPill.classList.toggle('show', show);
    el.comboValue.textContent = game.combo;
    if (bump && show) {
      el.comboPill.classList.remove('bump');
      void el.comboPill.offsetWidth;
      el.comboPill.classList.add('bump');
    }
  }

  function updateShieldsUI(animatedLost) {
    el.shields.forEach((s, i) => {
      const lost = i >= game.shields;
      s.classList.toggle('lost', lost);
      s.classList.remove('hit');
      if (lost && i === animatedLost) {
        void s.offsetWidth;
        s.classList.add('hit');
      }
    });
    el.shieldsWrap.setAttribute('aria-label', `${game.shields} shield${game.shields === 1 ? '' : 's'} left`);
  }

  function updateHudFrame() {
    const sc = pad(Math.round(game.shownScore), 6);
    if (el.hudScore.textContent !== sc) el.hudScore.textContent = sc;
    const p = clamp(game.raceProgress, 0, 1);
    const pct = Math.round(p * 100) + '%';
    if (el.racePct.textContent !== pct) el.racePct.textContent = pct;
    el.raceFill.style.width = (p * 100).toFixed(1) + '%';
    el.youMarker.style.left = (p * 100).toFixed(1) + '%';
    const rp = clamp((game.expectedProgress || 0) * RIVAL_DEFS[0].rate, 0, 1);
    el.rivalMarker.style.left = (rp * 100).toFixed(1) + '%';
  }

  function gearFor(s) {
    if (s < 15) return 'N';
    if (s < 100) return '1';
    if (s < 160) return '2';
    if (s < 208) return '3';
    if (s < 252) return '4';
    if (s < 292) return '5';
    return '6';
  }

  function updateStandingsDOM(force) {
    const exp = clamp(game.expectedProgress || 0, 0, 1);
    const rows = [
      { id: 'you', progress: clamp(game.raceProgress, 0, 1) },
      ...RIVAL_DEFS.map((r) => ({ id: r.id, progress: exp * r.rate }))
    ];
    const orderKey = rows.map((r) => r.id).join(',');
    rows.sort((a, b) => b.progress - a.progress);
    const sortedKey = rows.map((r) => r.id).join(',');
    if (force || sortedKey !== lastStandingsOrder) {
      lastStandingsOrder = sortedKey;
      rows.forEach((r) => el.rivalList.appendChild(el.rivalRows[r.id].row));
    }
    rows.forEach((r, i) => {
      const rr = el.rivalRows[r.id];
      rr.pos.textContent = String(i + 1);
      rr.bar.style.width = (r.progress * 100).toFixed(1) + '%';
      rr.dist.textContent = r.progress >= 0.999 ? 'FINISH' : (r.progress * 0.5).toFixed(2) + ' KM';
    });
  }

  function updateTelemetryDOM() {
    el.speedNum.textContent = pad(Math.round(game.shownSpeed), 3);
    el.gearLabel.textContent = gearFor(game.shownSpeed);
    el.bpmLabel.textContent = `${game.lastBpm} BPM`;
    const nitro = clamp(game.combo / 20, 0, 1);
    el.nitroLabel.textContent = Math.round(nitro * 100) + '%';
    el.nitroFill.style.width = (nitro * 100).toFixed(0) + '%';
    const live = game.state === 'playing' ? 'LIVE'
      : game.state === 'paused' ? 'PAUSED'
      : game.state === 'results' || game.state === 'gameover' ? 'FINISH' : 'STANDBY';
    if (el.liveFlag.lastChild && el.liveFlag.lastChild.nodeType === 3) el.liveFlag.lastChild.textContent = live;
    updateStandingsDOM(false);
  }

  function updateCountdown() {
    const show = game.state === 'playing' && game.time < CHART.lead - 0.02;
    if (!show) {
      if (lastCountText !== '') {
        lastCountText = '';
        el.countdown.classList.remove('show', 'go');
      }
      return;
    }
    const idx = clamp(Math.floor(Math.max(0, game.time + 0.02) / 0.5), 0, 3);
    const txt = ['3', '2', '1', 'GO!'][idx];
    if (txt !== lastCountText) {
      lastCountText = txt;
      el.countdown.textContent = txt;
      el.countdown.className = 'countdown';
      void el.countdown.offsetWidth;
      if (idx === 3) el.countdown.classList.add('go');
      el.countdown.classList.add('show');
    }
  }

  // ============================================================
  //  INPUT
  // ============================================================
  function laneFromPoint(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    // Pointer coordinates are local to the canvas, so bounds must be checked against its own size.
    const x = clientX - r.left;
    const y = clientY - r.top;
    if (y < hy || x < 0 || x > r.width || y > r.height) return -1;
    const yy = Math.min(H, Math.max(hy + 1, y));
    const e = edgesAtY(yy);
    const frac = (x - e.l) / e.w;
    if (frac < -0.06 || frac > 1.06) return -1;
    return clamp(Math.floor(frac * 4), 0, 3);
  }

  const laneKeyMap = {
    KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3,
    Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3
  };

  function toggleMute() {
    records.muted = !records.muted;
    saveRecords();
    sound.setMuted(records.muted);
    applyMuteUI();
    if (!records.muted) sound.click('soft');
  }
  function applyMuteUI() {
    document.body.classList.toggle('is-muted', records.muted);
    el.soundBtn.setAttribute('aria-pressed', String(records.muted));
    el.soundBtn.setAttribute('aria-label', records.muted ? 'Unmute sound' : 'Mute sound');
    el.muteHud.setAttribute('aria-label', records.muted ? 'Unmute sound' : 'Mute sound');
    const label = el.soundBtn.querySelector('.chip-label');
    if (label) label.textContent = records.muted ? 'SOUND OFF' : 'SOUND ON';
  }

  function openHelp() {
    if (game.state === 'playing') pauseGame();
    el.helpModal.hidden = false;
  }
  function closeHelp() {
    el.helpModal.hidden = true;
  }
  function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        const p = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
        if (p && p.catch) p.catch(() => {});
      } else if (document.exitFullscreen) {
        document.exitFullscreen();
      }
    } catch (e) { /* ignore */ }
  }

  window.addEventListener('keydown', (e) => {
    if (!el.helpModal.hidden) {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); closeHelp(); }
      return;
    }
    const k = e.key.toLowerCase();
    if (k === 'm') { e.preventDefault(); toggleMute(); return; }
    if (k === 'p' || k === 'escape') {
      e.preventDefault();
      if (game.state === 'playing') pauseGame();
      else if (game.state === 'paused') resumeGame();
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter' || k === ' ') {
      if (game.state === 'idle' || game.state === 'results' || game.state === 'gameover' || game.state === 'paused') {
        e.preventDefault();
        if (game.state === 'paused') resumeGame(); else startGame();
      }
      return;
    }
    if (game.state === 'playing' && !e.repeat && e.code in laneKeyMap) {
      e.preventDefault();
      tapLane(laneKeyMap[e.code], 'key');
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (game.state !== 'playing') return;
    const lane = laneFromPoint(e.clientX, e.clientY);
    if (lane < 0) return;
    e.preventDefault();
    tapLane(lane, 'tap');
  }, { passive: false });
  el.stage.addEventListener('contextmenu', (e) => e.preventDefault());

  el.startBtn.addEventListener('click', () => { startGame(); });
  el.heroStart.addEventListener('click', (e) => { e.preventDefault(); startGame(); });
  el.brandLink.addEventListener('click', (e) => {
    e.preventDefault();
    if (game.state === 'playing' || game.state === 'paused' || game.state === 'results' || game.state === 'gameover') returnToIdle();
  });
  el.pauseBtn.addEventListener('click', () => {
    if (game.state === 'playing') pauseGame();
    else if (game.state === 'paused') resumeGame();
  });
  el.resumeBtn.addEventListener('click', resumeGame);
  el.restartPauseBtn.addEventListener('click', () => { startGame(); });
  el.againBtn.addEventListener('click', () => { startGame(); });
  el.homeBtn.addEventListener('click', () => { returnToIdle(); });
  el.soundBtn.addEventListener('click', toggleMute);
  el.muteHud.addEventListener('click', toggleMute);
  el.helpBtn.addEventListener('click', openHelp);
  el.fullBtn.addEventListener('click', toggleFullscreen);
  Array.from(document.querySelectorAll('[data-close-help]')).forEach((n) => n.addEventListener('click', closeHelp));

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.state === 'playing') pauseGame();
  });
  window.addEventListener('resize', () => { resizeCanvas(); });
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => resizeCanvas());
    ro.observe(el.stage);
  }

  // ============================================================
  //  BOOT
  // ============================================================
  let lastFrame = performance.now();
  let telemetryAcc = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    update(dt, now);
    render(now);
    updateHudFrame();
    updateCountdown();
    telemetryAcc += dt;
    if (telemetryAcc >= 0.09) {
      telemetryAcc = 0;
      updateTelemetryDOM();
    }
  }

  function boot() {
    records.muted = Boolean(records.muted);
    buildGlowSprites();
    buildScenerySprites();
    buildCarSprite();
    paintRecords();
    applyMuteUI();
    resetGameState();
    game.expectedProgress = 0;
    game.time = -999;
    setState('idle');
    resizeCanvas();
    updateShieldsUI();
    updateComboUI(false);
    updateStandingsDOM(true);
    updateTelemetryDOM();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { buildCarSprite(); resizeCanvas(); });
    lastFrame = performance.now();
    requestAnimationFrame(frame);
  }

  // expose a tiny debug surface for automated QA
  window.__turboTiles = { game, chart: CHART, startGame, tapLane, pauseGame, resumeGame, returnToIdle };

  boot();
})();
