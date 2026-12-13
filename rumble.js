// Rumble Pool — single-device elimination. Nothing here runs until the button is used.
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

  function ensureAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (rumble.audio && rumble.audio.state === 'closed') {
      rumble.audio = null;
      rumble.bus = null;
    }
    if (!rumble.audio) {
      const ctx = new Ctx();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -8;
      comp.knee.value = 6;
      comp.ratio.value = 12;
      comp.attack.value = 0.002;
      comp.release.value = 0.1;
      comp.connect(ctx.destination);
      rumble.audio = ctx;
      rumble.bus = comp;
    }
    return rumble.audio;
  }

  // Must run inside a tap. Mobile browsers ignore resume() from a timer.
  function unlockAudio() {
    const ctx = ensureAudio();
    if (ctx) ctx.resume();
    return ctx;
  }

  function voice(type, freq, peak, attack, hold, when, glide) {
    const ctx = rumble.audio;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(freq, 40), when);
    if (glide) osc.frequency.exponentialRampToValueAtTime(Math.max(glide, 40), when + attack + hold);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + attack + hold);
    osc.connect(gain);
    gain.connect(rumble.bus);
    osc.start(when);
    osc.stop(when + attack + hold + 0.03);
  }

  function noisePop(peak, length, when) {
    const ctx = rumble.audio;
    const samples = Math.max(1, Math.floor(ctx.sampleRate * length));
    const buffer = ctx.createBuffer(1, samples, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < samples; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / samples, 1.6);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    filter.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peak, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + length);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(rumble.bus);
    src.start(when);
    src.stop(when + length + 0.02);
  }

  function playNow(make) {
    if (!rumble.sound || !rumble.audio) return;
    try { make(rumble.audio.currentTime + 0.01); } catch {}
  }

  function playConfirm() {
    playNow(t => {
      voice('sine', 660, 0.3, 0.01, 0.09, t);
      voice('sine', 990, 0.28, 0.01, 0.12, t + 0.1);
    });
  }

  function playTick(finalSecond) {
    playNow(t => {
      if (finalSecond) voice('square', 1310, 0.32, 0.005, 0.09, t);
      else voice('square', 880, 0.26, 0.004, 0.045, t);
    });
  }

  function playEntrance(surprise) {
    playNow(t => {
      if (surprise) {
        [523, 659, 784, 1046].forEach((freq, i) => {
          voice('square', freq, 0.24, 0.01, 0.16, t + i * 0.13);
          voice('sine', freq / 2, 0.18, 0.01, 0.18, t + i * 0.13);
        });
        return;
      }
      voice('sawtooth', 146, 0.3, 0.01, 0.28, t, 98);
      voice('square', 220, 0.22, 0.015, 0.22, t);
    });
  }

  function playElimination() {
    playNow(t => {
      voice('sine', 150, 0.34, 0.005, 0.26, t, 48);
      noisePop(0.28, 0.16, t + 0.02);
    });
  }

  function playWinner() {
    playNow(t => {
      [262, 330, 392, 523].forEach((freq, i) => {
        voice('triangle', freq, 0.28, 0.012, i === 3 ? 0.36 : 0.16, t + i * 0.12);
      });
    });
  }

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
    unlockAudio();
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
    unlockAudio();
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
        unlockAudio();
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
      unlockAudio();
      enterNext();
    });
    root.querySelectorAll('[data-rumble-entry]').forEach(btn => {
      btn.addEventListener('click', () => {
        const entry = Number(btn.dataset.rumbleEntry);
        if (rumble.phase === 'showdown') {
          const chosen = rumble.ring.find(item => item.entry === entry);
          if (chosen) {
            unlockAudio();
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
    if (rumble.audio) {
      rumble.audio.close().catch(() => {});
      rumble.audio = null;
      rumble.bus = null;
    }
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

  byId('rumbleSoundBtn')?.addEventListener('click', () => {
    rumble.sound = !rumble.sound;
    writeSoundPref(rumble.sound);
    applySoundButton();
    if (rumble.sound) {
      unlockAudio();
      playConfirm();
    }
    live(rumble.sound ? 'Rumble Pool sound on.' : 'Rumble Pool sound off.');
  });

  rumble.sound = readSoundPref();
  applySoundButton();

  window.RumblePool = { open, stop, resume };
})();
