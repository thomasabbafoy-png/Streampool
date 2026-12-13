// Rumble Pool. The match waits for its button. Sound clips are rendered up front so a tap can play them.
(function () {
  const COUNT_SECONDS = 10;
  const PROTECT_MS = 3000;
  const RING_MAX = 4;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const byId = id => document.getElementById(id);
  const api = () => window.StreamPool;

  const rumble = {
    phase: 'idle',
    size: 10,
    entrants: [],
    cursor: 0,
    ring: [],
    eliminated: [],
    remain: COUNT_SECONDS,
    timer: null,
    ejectTimer: null,
    sound: false,
    audio: null,
    banner: '',
    winner: null,
    finishedAt: 0,
    announcedFull: false
  };

  function live(message) {
    const node = byId('rumbleLive');
    if (!node) return;
    node.textContent = '';
    node.textContent = message;
  }

  function ratingOf(t) {
    if (t.user_rating > 0) return t.user_rating * 2;
    if (t.vote_average > 0) return t.vote_average;
    return 0;
  }

  function secondsOf(entrant, end) {
    if (!entrant.enteredAt) return 0;
    const stop = entrant.eliminatedAt || end || Date.now();
    return Math.max(0, Math.round((stop - entrant.enteredAt) / 1000));
  }

  function poolSize() {
    const { state } = api();
    if (!state.catalogue.length) return 0;
    return state.catalogue.filter(titleMatchesCurrentFilters).length;
  }

  function buildEntrants(n) {
    const { keyOf, state, saved } = api();
    const pool = state.catalogue.filter(titleMatchesCurrentFilters);
    const byKey = new Map(pool.map(t => [keyOf(t), t]));
    const savedKeys = new Set();
    const savedMatches = [];
    for (const item of saved) {
      const full = byKey.get(keyOf(item));
      if (!full || savedKeys.has(keyOf(full))) continue;
      savedKeys.add(keyOf(full));
      savedMatches.push(full);
    }
    const surpriseTitle = pool
      .filter(t => !savedKeys.has(keyOf(t)))
      .sort((a, b) => ratingOf(b) - ratingOf(a))[0] || null;
    const used = new Set();
    const list = [];
    const push = title => {
      if (!title) return;
      const full = byKey.get(keyOf(title));
      if (!full || used.has(keyOf(full))) return;
      used.add(keyOf(full));
      list.push(full);
    };
    const cap = surpriseTitle ? n - 1 : n;
    for (const title of savedMatches) {
      if (list.length >= cap) break;
      push(title);
    }
    for (const title of getFilteredPool()) {
      if (list.length >= cap) break;
      if (surpriseTitle && keyOf(title) === keyOf(surpriseTitle)) continue;
      push(title);
    }
    push(surpriseTitle);
    if (list.length < n) return null;
    const numbers = list.map((_, index) => index + 1);
    for (let i = numbers.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [numbers[i], numbers[j]] = [numbers[j], numbers[i]];
    }
    return list.map((title, index) => ({
      title,
      entry: numbers[index],
      surprise: !!(surpriseTitle && keyOf(title) === keyOf(surpriseTitle)),
      enteredAt: 0,
      eliminatedAt: 0,
      elims: 0,
      ejecting: false
    })).sort((a, b) => a.entry - b.entry);
  }

  function protectedNow(entrant) {
    return !!(entrant.enteredAt && Date.now() - entrant.enteredAt < PROTECT_MS);
  }

  function clearTimers() {
    if (rumble.timer) clearInterval(rumble.timer);
    if (rumble.ejectTimer) clearTimeout(rumble.ejectTimer);
    rumble.timer = null;
    rumble.ejectTimer = null;
  }

  const SOUND_KEY = 'sp-rumble-sound';
  const soundBank = { urls: {}, templates: {}, toastShown: false, ctx: null, bus: null };

  function readSoundPref() {
    try { return localStorage.getItem(SOUND_KEY) === 'on'; } catch { return false; }
  }

  function writeSoundPref(on) {
    try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch {}
  }

  function applySoundButton() {
    const btn = byId('rumbleSoundBtn');
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(rumble.sound));
    btn.textContent = rumble.sound ? 'Sound on' : 'Sound off';
    btn.setAttribute('aria-label', rumble.sound ? 'Rumble Pool sound on' : 'Rumble Pool sound off');
  }

  function showSoundToast() {
    if (soundBank.toastShown) return;
    soundBank.toastShown = true;
    const toast = document.createElement('div');
    toast.className = 'rumble-toast';
    toast.setAttribute('role', 'status');
    toast.textContent = 'Tap again to enable sound';
    document.body.appendChild(toast);
    setTimeout(() => { if (toast.isConnected) toast.remove(); }, 3200);
  }

  function ensureAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (soundBank.ctx && soundBank.ctx.state === 'closed') {
      soundBank.ctx = null;
      soundBank.bus = null;
    }
    if (!soundBank.ctx) {
      const ctx = new Ctx();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -8;
      comp.knee.value = 4;
      comp.ratio.value = 8;
      comp.attack.value = 0.002;
      comp.release.value = 0.08;
      const makeup = ctx.createGain();
      makeup.gain.value = 1.15;
      comp.connect(makeup);
      makeup.connect(ctx.destination);
      soundBank.ctx = ctx;
      soundBank.bus = comp;
    }
    rumble.audio = soundBank.ctx;
    return soundBank.ctx;
  }

  function tone(ctx, dest, type, freq, peak, attack, hold, when, glide) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = Math.max(when, 0);
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(freq, 40), start);
    if (glide) osc.frequency.exponentialRampToValueAtTime(Math.max(glide, 40), start + attack + hold);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.001), start + Math.max(attack, 0.001));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + attack + hold);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(start);
    osc.stop(start + attack + hold + 0.04);
  }

  function noisePop(ctx, dest, peak, length, when) {
    const samples = Math.max(1, Math.floor(ctx.sampleRate * length));
    const buffer = ctx.createBuffer(1, samples, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < samples; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / samples, 1.4);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1600;
    filter.Q.value = 0.55;
    const gain = ctx.createGain();
    const start = Math.max(when, 0);
    gain.gain.setValueAtTime(peak, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(start);
    src.stop(start + length + 0.02);
  }

  function paintEffect(ctx, dest, name, when) {
    const t = when;
    if (name === 'confirm') {
      tone(ctx, dest, 'sine', 660, 0.62, 0.008, 0.11, t);
      tone(ctx, dest, 'sine', 990, 0.58, 0.008, 0.16, t + 0.12);
    } else if (name === 'tick') {
      tone(ctx, dest, 'square', 880, 0.5, 0.003, 0.05, t);
    } else if (name === 'tickFinal') {
      tone(ctx, dest, 'square', 1320, 0.62, 0.003, 0.11, t);
    } else if (name === 'entrance') {
      tone(ctx, dest, 'sawtooth', 146, 0.55, 0.008, 0.3, t, 96);
      tone(ctx, dest, 'square', 220, 0.42, 0.01, 0.24, t);
    } else if (name === 'surprise') {
      [523, 659, 784, 1046].forEach((freq, i) => {
        tone(ctx, dest, 'square', freq, 0.48, 0.008, 0.16, t + i * 0.13);
        tone(ctx, dest, 'sine', freq / 2, 0.36, 0.008, 0.18, t + i * 0.13);
      });
    } else if (name === 'elimination') {
      tone(ctx, dest, 'sine', 150, 0.62, 0.004, 0.28, t, 46);
      noisePop(ctx, dest, 0.5, 0.18, t + 0.02);
    } else if (name === 'winner') {
      [262, 330, 392, 523].forEach((freq, i) => {
        tone(ctx, dest, 'triangle', freq, 0.55, 0.01, i === 3 ? 0.38 : 0.16, t + i * 0.12);
      });
    }
  }

  function encodeWav(audioBuffer) {
    const samples = audioBuffer.getChannelData(0);
    const rate = audioBuffer.sampleRate;
    const dataBytes = samples.length * 2;
    const out = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(out);
    const write = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
    write(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    write(8, 'WAVE');
    write(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, 'data');
    view.setUint32(40, dataBytes, true);
    let offset = 44;
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
    return new Blob([out], { type: 'audio/wav' });
  }

  function silentWavBlob() {
    const rate = 44100;
    const length = 2205;
    const dataBytes = length * 2;
    const out = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(out);
    const write = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
    write(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    write(8, 'WAVE');
    write(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, 'data');
    view.setUint32(40, dataBytes, true);
    return new Blob([out], { type: 'audio/wav' });
  }

  function adoptClip(name, blob) {
    soundBank.blobs = soundBank.blobs || {};
    soundBank.blobs[name] = blob;
    const url = URL.createObjectURL(blob);
    soundBank.urls[name] = url;
    const audio = new Audio();
    audio.preload = 'auto';
    audio.src = url;
    soundBank.templates[name] = audio;
  }

  function renderClip(name, seconds) {
    const rate = 44100;
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!Offline) return Promise.resolve();
    const ctx = new Offline(1, Math.ceil(rate * seconds), rate);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -6;
    comp.knee.value = 3;
    comp.ratio.value = 10;
    comp.attack.value = 0.002;
    comp.release.value = 0.06;
    const makeup = ctx.createGain();
    makeup.gain.value = 1.25;
    comp.connect(makeup);
    makeup.connect(ctx.destination);
    paintEffect(ctx, comp, name, 0.02);
    return ctx.startRendering().then(buffer => adoptClip(name, encodeWav(buffer))).catch(() => {});
  }

  function primeSounds() {
    try { adoptClip('silent', silentWavBlob()); } catch {}
    const jobs = [
      ['confirm', 0.42],
      ['tick', 0.16],
      ['tickFinal', 0.22],
      ['entrance', 0.48],
      ['surprise', 0.78],
      ['elimination', 0.42],
      ['winner', 0.9]
    ];
    soundBank.ready = Promise.all(jobs.map(([name, seconds]) => renderClip(name, seconds))).catch(() => {});
  }

  function playClip(name) {
    const template = soundBank.templates[name];
    if (!template || !template.src) return false;
    try {
      const el = new Audio(template.src);
      el.volume = 1;
      const pending = el.play();
      if (pending && typeof pending.catch === 'function') pending.catch(() => { playWeb(name); });
      return true;
    } catch {
      return false;
    }
  }

  function playWeb(name) {
    const ctx = ensureAudio();
    if (!ctx) { showSoundToast(); return; }
    const go = () => {
      if (ctx.state !== 'running') { showSoundToast(); return; }
      try { paintEffect(ctx, soundBank.bus, name, ctx.currentTime + 0.02); } catch { showSoundToast(); }
    };
    if (ctx.state === 'running') go();
    else ctx.resume().then(go).catch(() => showSoundToast());
  }

  function playEffect(name) {
    if (!rumble.sound) return;
    if (!playClip(name)) playWeb(name);
  }

  // play() is called inside the tap. Notes wait until resume() resolves.
  function unlockInGesture() {
    const ctx = ensureAudio();
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => showSoundToast());
    const silent = soundBank.templates.silent;
    if (!silent) { showSoundToast(); return; }
    try {
      const el = new Audio(silent.src);
      el.volume = 0;
      const pending = el.play();
      const pause = () => { el.pause(); try { el.currentTime = 0; } catch {} };
      if (pending && typeof pending.then === 'function') pending.then(pause).catch(() => showSoundToast());
      else pause();
    } catch {
      showSoundToast();
    }
  }

  function playConfirm() { playEffect('confirm'); }
  function playTick(finalSecond) { playEffect(finalSecond ? 'tickFinal' : 'tick'); }
  function playEntrance(surprise) { playEffect(surprise ? 'surprise' : 'entrance'); }
  function playElimination() { playEffect('elimination'); }
  function playWinner() { playEffect('winner'); }

  function ironMan() {
    const end = rumble.finishedAt || Date.now();
    return [...rumble.entrants].sort((a, b) => secondsOf(b, end) - secondsOf(a, end) || b.elims - a.elims)[0];
  }

  function waiting() {
    return rumble.cursor < rumble.entrants.length;
  }

  function maybeShowdown() {
    if (waiting()) return;
    if (rumble.ring.length === 2) {
      clearTimers();
      rumble.phase = 'showdown';
      rumble.banner = 'Final showdown';
      live('Final showdown. Two films remain. Choose the Rumble Pool winner.');
      render();
      return;
    }
    if (rumble.ring.length === 1) crown(rumble.ring[0]);
  }

  function enterNext() {
    if (rumble.phase !== 'match' || !waiting() || rumble.ring.length >= RING_MAX) return;
    const entrant = rumble.entrants[rumble.cursor++];
    entrant.enteredAt = Date.now();
    rumble.ring.push(entrant);
    rumble.announcedFull = false;
    rumble.banner = entrant.surprise ? 'SURPRISE ENTRANT' : `#${entrant.entry} entering`;
    live(entrant.surprise
      ? `Surprise entrant. Number ${entrant.entry}, ${entrant.title.title}.`
      : `Number ${entrant.entry} entering. ${entrant.title.title}.`);
    playEntrance(entrant.surprise);
    rumble.remain = COUNT_SECONDS;
    render();
    const card = document.querySelector(`[data-rumble-entry="${entrant.entry}"]`);
    if (card && !reduced) card.classList.add('is-entering');
    const stage = byId('rumbleStage');
    if (stage && !reduced) {
      stage.classList.add('is-shaking');
      setTimeout(() => stage.classList.remove('is-shaking'), 480);
    }
    maybeShowdown();
  }

  function syncProtection() {
    document.querySelectorAll('#rumbleRing [data-rumble-entry]').forEach(btn => {
      if (rumble.phase !== 'match') return;
      const entrant = rumble.ring.find(item => item.entry === Number(btn.dataset.rumbleEntry));
      const locked = !!(entrant && protectedNow(entrant));
      btn.classList.toggle('is-protected', locked);
      if (locked) btn.setAttribute('aria-disabled', 'true');
      else btn.removeAttribute('aria-disabled');
    });
  }

  function startClock() {
    if (rumble.timer) clearInterval(rumble.timer);
    rumble.timer = setInterval(() => {
      if (rumble.phase !== 'match') return;
      syncProtection();
      if (rumble.ring.length >= RING_MAX && waiting()) {
        if (!rumble.announcedFull) {
          rumble.announcedFull = true;
          live('Ring is full. Eliminate a film before the next entrant.');
        }
        const label = byId('rumbleCount');
        if (label) label.textContent = 'Full';
        return;
      }
      rumble.announcedFull = false;
      if (!waiting()) {
        maybeShowdown();
        return;
      }
      rumble.remain -= 1;
      const label = byId('rumbleCount');
      if (label) label.textContent = String(Math.max(rumble.remain, 0));
      if (rumble.remain <= 0) enterNext();
      else if (rumble.remain <= 5) playTick(rumble.remain === 1);
    }, 1000);
  }

  function eliminate(entry) {
    const entrant = rumble.ring.find(item => item.entry === entry);
    if (!entrant || rumble.phase !== 'match' || entrant.ejecting) return;
    if (protectedNow(entrant)) {
      live(`${entrant.title.title} just entered and is protected.`);
      return;
    }
    entrant.ejecting = true;
    unlockInGesture();
    playElimination();
    const card = document.querySelector(`[data-rumble-entry="${entry}"]`);
    const finish = () => {
      if (entrant.eliminatedAt) return;
      entrant.eliminatedAt = Date.now();
      rumble.ring.forEach(other => { if (other !== entrant) other.elims += 1; });
      rumble.ring = rumble.ring.filter(item => item !== entrant);
      rumble.eliminated.unshift(entrant);
      rumble.ejectTimer = null;
      live(`${entrant.title.title} is out. Survived ${secondsOf(entrant)} seconds.`);
      rumble.banner = `${entrant.title.title} out`;
      render();
      if (rumble.phase === 'match' && !rumble.timer) startClock();
      maybeShowdown();
    };
    if (reduced || !card) finish();
    else {
      card.classList.add('is-ejecting');
      if (rumble.ejectTimer) clearTimeout(rumble.ejectTimer);
      rumble.ejectTimer = setTimeout(finish, 460);
    }
  }

  function crown(entrant) {
    clearTimers();
    rumble.finishedAt = Date.now();
    rumble.winner = entrant;
    rumble.phase = 'results';
    live(`Rumble Pool winner: ${entrant.title.title}. Entered at number ${entrant.entry}.`);
    unlockInGesture();
    playWinner();
    render();
  }

  function streamText(title) {
    const names = api().includedNames(title).slice(0, 2);
    const paid = (title.streaming || []).some(item => item.how === 'rent' || item.how === 'buy');
    if (names.length) return names.join(' · ') + (paid ? ' · Rent' : '');
    if (paid) return 'Rent';
    return 'No streaming listed';
  }

  function wrapText(ctx, text, x, y, max, line) {
    const words = String(text).split(' ');
    let row = '';
    let yPos = y;
    words.forEach(word => {
      const next = row ? `${row} ${word}` : word;
      if (ctx.measureText(next).width > max) {
        ctx.fillText(row, x, yPos);
        yPos += line;
        row = word;
      } else row = next;
    });
    if (row) ctx.fillText(row, x, yPos);
  }

  function paintCard(ctx, winner, end) {
    ctx.fillStyle = '#08090d';
    ctx.fillRect(0, 0, 720, 1100);
    ctx.strokeStyle = '#c42840';
    ctx.lineWidth = 8;
    ctx.strokeRect(24, 24, 672, 1052);
    ctx.fillStyle = '#ff7a86';
    ctx.font = '700 28px sans-serif';
    ctx.fillText('RUMBLE POOL', 56, 90);
    ctx.fillStyle = '#f5c451';
    ctx.font = '800 42px sans-serif';
    wrapText(ctx, winner.title.title, 56, 180, 600, 50);
    ctx.fillStyle = '#f5f6fa';
    ctx.font = '600 28px sans-serif';
    ctx.fillText(`Entered at #${winner.entry}`, 56, 360);
    ctx.fillText(`Survived ${secondsOf(winner, end)}s · ${winner.elims} eliminations`, 56, 410);
    ctx.fillStyle = '#a89890';
    ctx.font = '500 24px sans-serif';
    wrapText(ctx, streamText(winner.title), 56, 470, 600, 34);
    ctx.strokeStyle = '#f5c451';
    ctx.lineWidth = 6;
    ctx.strokeRect(190, 560, 340, 460);
    ctx.fillStyle = '#f5c451';
    ctx.font = '800 120px sans-serif';
    ctx.fillText((winner.title.title || '?').slice(0, 1), 300, 830);
  }

  async function shareResults() {
    const winner = rumble.winner;
    if (!winner) return;
    const end = rumble.finishedAt;
    const text = `Rumble Pool winner: ${winner.title.title}. Entered at #${winner.entry}. Survived ${secondsOf(winner, end)}s and ${winner.elims} eliminations.`;
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 1100;
    const ctx = canvas.getContext('2d');
    // Remote posters do not send CORS headers, so the file is drawn as text.
    paintCard(ctx, winner, end);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const file = blob && new File([blob], 'rumble-pool.png', { type: 'image/png' });
    try {
      if (navigator.share && file && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Rumble Pool', text });
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: 'Rumble Pool', text });
        return;
      }
    } catch (error) {
      if (error && error.name === 'AbortError') return;
    }
    if (!blob) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'rumble-pool.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
  }

  function cardHtml(entrant, pick) {
    const title = entrant.title;
    const poster = title.poster && title.poster.src
      ? posterFrameHtml(title.poster.src, title.title)
      : `<span class="slot-fallback" aria-hidden="true">${escapeHtml((title.title || '?').slice(0, 1))}</span>`;
    const locked = !pick && protectedNow(entrant);
    const label = pick
      ? `Choose ${title.title} as the Rumble Pool winner`
      : (locked ? `${title.title}, number ${entrant.entry}, protected` : `Throw ${title.title} over the top rope`);
    return `
      <button type="button" class="rumble-card${entrant.surprise ? ' is-surprise' : ''}${locked ? ' is-protected' : ''}" data-rumble-entry="${entrant.entry}" aria-label="${escapeHtml(label)}" ${locked ? 'aria-disabled="true"' : ''}>
        <span class="rumble-num" aria-hidden="true">#${entrant.entry}</span>
        ${entrant.surprise ? '<span class="rumble-flag">Surprise</span>' : ''}
        ${poster}
        <span class="rumble-name">${escapeHtml(title.title)}</span>
      </button>`;
  }

  function render() {
    const root = byId('rumbleRoot');
    if (!root) return;
    if (rumble.phase === 'setup') {
      const available = poolSize();
      root.innerHTML = `
        <div class="rumble-setup">
          <p class="eyebrow">OPTIONAL</p>
          <h1 id="rumbleTitle">Rumble Pool</h1>
          <p class="rumble-lead">10, 20 or 30 films. Four in the ring. Last one wins.</p>
          <div class="rumble-sizes" role="group" aria-label="Number of entrants">
            ${[10, 20, 30].map(n => `<button type="button" class="opt-pill rumble-size ${rumble.size === n ? 'active' : ''}" data-rumble-size="${n}" ${available < n ? 'disabled' : ''}>${n}</button>`).join('')}
          </div>
          <p class="rumble-note">${available < 10 ? `Need at least 10 matches. You have ${available}.` : `${available.toLocaleString()} matches. Saved titles go in first.`}</p>
          <button type="button" class="deal-button" id="rumbleStartBtn" ${available < rumble.size ? 'disabled' : ''}>Start Rumble Pool</button>
        </div>`;
      root.querySelectorAll('[data-rumble-size]').forEach(btn => {
        btn.addEventListener('click', () => {
          rumble.size = Number(btn.dataset.rumbleSize);
          render();
        });
      });
      byId('rumbleStartBtn')?.addEventListener('click', () => {
        unlockInGesture();
        startMatch();
      });
      return;
    }

    if (rumble.phase === 'results' && rumble.winner) {
      const winner = rumble.winner;
      const end = rumble.finishedAt;
      const iron = ironMan();
      const poster = winner.title.poster && winner.title.poster.src
        ? `<div class="winner-poster">${posterFrameHtml(winner.title.poster.src, winner.title.title)}</div>`
        : `<div class="winner-poster winner-poster-fallback"><p>${escapeHtml(winner.title.title)}</p></div>`;
      root.innerHTML = `
        <div class="rumble-results" id="rumbleCard">
          <p class="eyebrow">WINNER</p>
          <h1 id="rumbleTitle">Rumble Pool</h1>
          ${poster}
          <h2>${escapeHtml(winner.title.title)}</h2>
          <p class="rumble-stat">Entered at #${winner.entry}</p>
          <p class="rumble-stat">Survived ${secondsOf(winner, end)}s · ${winner.elims} eliminations</p>
          ${streamingChipsHtml(winner.title)}
          <div class="locked-actions">
            <a class="quiet-button" id="rumbleInfo" href="${imdbSearchUrl(winner.title)}" target="_blank" rel="noopener">More info</a>
            <button type="button" class="quiet-button" id="rumbleShareBtn">Share</button>
          </div>
          <p class="rumble-iron">Iron man: ${escapeHtml(iron.title.title)} · #${iron.entry} · ${secondsOf(iron, end)}s</p>
        </div>`;
      wireMoreInfo(byId('rumbleInfo'), winner.title);
      byId('rumbleShareBtn')?.addEventListener('click', () => { shareResults().catch(() => {}); });
      return;
    }

    const countLabel = rumble.ring.length >= RING_MAX && waiting() ? 'Full' : String(rumble.remain);
    root.innerHTML = `
      <div class="rumble-match ${rumble.phase === 'showdown' ? 'is-showdown' : ''}">
        <div class="rumble-head">
          <h1 id="rumbleTitle">Rumble Pool</h1>
          <p class="rumble-banner ${rumble.banner === 'SURPRISE ENTRANT' ? 'is-surprise' : ''}" id="rumbleBanner">${escapeHtml(rumble.banner || 'Rumble Pool')}</p>
        </div>
        ${rumble.phase === 'match' && waiting() ? `<div class="rumble-count"><span id="rumbleCount">${countLabel}</span><button type="button" class="quiet-button" id="rumbleSkipBtn" aria-label="Next Rumble Pool entrant">Next entrant</button></div>` : rumble.phase === 'match' ? '<p class="rumble-lead">Throw one out.</p>' : '<p class="rumble-lead">Pick the winner.</p>'}
        <div class="rumble-ring" id="rumbleRing">
          ${rumble.ring.map(item => cardHtml(item, rumble.phase === 'showdown')).join('')}
        </div>
        <div class="rumble-log">
          <h2>Out</h2>
          <ol>${rumble.eliminated.map(item => `<li>#${item.entry} ${escapeHtml(item.title.title)}</li>`).join('') || '<li>None yet</li>'}</ol>
        </div>
      </div>`;
    byId('rumbleSkipBtn')?.addEventListener('click', () => {
      if (rumble.ring.length >= RING_MAX) {
        live('Ring is full. Eliminate a film before the next entrant.');
        return;
      }
      unlockInGesture();
      enterNext();
    });
    root.querySelectorAll('[data-rumble-entry]').forEach(btn => {
      btn.addEventListener('click', () => {
        const entry = Number(btn.dataset.rumbleEntry);
        if (rumble.phase === 'showdown') {
          const chosen = rumble.ring.find(item => item.entry === entry);
          if (chosen) {
            unlockInGesture();
            crown(chosen);
          }
          return;
        }
        eliminate(entry);
      });
    });
  }

  function startMatch() {
    const entrants = buildEntrants(rumble.size);
    if (!entrants) {
      live('Not enough films match these filters for Rumble Pool.');
      return;
    }
    clearTimers();
    rumble.entrants = entrants;
    rumble.cursor = 0;
    rumble.ring = [];
    rumble.eliminated = [];
    rumble.winner = null;
    rumble.finishedAt = 0;
    rumble.remain = COUNT_SECONDS;
    rumble.announcedFull = false;
    rumble.phase = 'match';
    rumble.banner = 'Rumble Pool';
    render();
    enterNext();
    startClock();
  }

  function open() {
    clearTimers();
    rumble.phase = 'setup';
    rumble.winner = null;
    const available = poolSize();
    rumble.size = available >= 10 ? 10 : 10;
    render();
  }

  function stop() {
    clearTimers();
  }

  function resume() {
    if (rumble.phase === 'match' && !rumble.timer) startClock();
  }

  byId('rumbleOpenBtn')?.addEventListener('click', () => {
    showStage('rumbleStage');
    if (!history.state || history.state.spStage !== 'rumbleStage') {
      history.pushState({ spStage: 'rumbleStage' }, '');
    }
    open();
  });

  byId('rumbleBackBtn')?.addEventListener('click', () => {
    if (history.state && history.state.spStage === 'rumbleStage') history.back();
    else showStage('filterStage');
  });

  function enableSound() {
    rumble.sound = true;
    writeSoundPref(true);
    applySoundButton();
    unlockInGesture();
    playConfirm();
    live('Rumble Pool sound on.');
  }

  byId('rumbleSoundBtn')?.addEventListener('click', () => {
    if (rumble.sound) {
      rumble.sound = false;
      writeSoundPref(false);
      applySoundButton();
      live('Rumble Pool sound off.');
      return;
    }
    enableSound();
  });

  byId('rumbleSoundTestBtn')?.addEventListener('click', enableSound);

  rumble.sound = readSoundPref();
  applySoundButton();
  primeSounds();

  window.RumblePool = { open, stop, resume };
})();
