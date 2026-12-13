// Stream Pool v5.0 — Filter -> Tinder Swipe Deck -> 6-Contender Elimination Roulette
const $ = id => document.getElementById(id);

// ---------- Persistent state ----------
let saved = [];
let watched = [];
const WATCHED_CAP = 250;
const BASELINE_SEC = 18 * 60;
const TIME_KEY = 'sp-time-saved';
const PICKS_KEY = 'sp-picks';
let timeSavedSec = 0;
let pickCount = 0;
let sessionStart = 0;

try {
  saved = JSON.parse(localStorage.getItem('sdx-watchlist')) || [];
  watched = JSON.parse(localStorage.getItem('sdx-watched')) || [];
  if (localStorage.getItem(TIME_KEY) != null) {
    timeSavedSec = Number(localStorage.getItem(TIME_KEY)) || 0;
    pickCount = Number(localStorage.getItem(PICKS_KEY)) || 0;
  } else {
    const streak = Number(localStorage.getItem('sdx-streak')) || 0;
    timeSavedSec = streak * 15 * 60;
    pickCount = streak;
    localStorage.setItem(TIME_KEY, String(timeSavedSec));
    localStorage.setItem(PICKS_KEY, String(pickCount));
  }
} catch {}

const keyOf = t => t.id || `${(t.title || '').toLowerCase()}|${t.year || ''}`;
const isSaved = t => saved.some(s => keyOf(s) === keyOf(t));
const isWatched = t => watched.some(w => keyOf(w) === keyOf(t));

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function persistWatched() {
  try {
    watched = watched.slice(0, WATCHED_CAP);
    localStorage.setItem('sdx-watched', JSON.stringify(watched));
  } catch {}
}

function markWatched(t) {
  if (!t || !t.title) return;
  const k = keyOf(t);
  watched = watched.filter(w => keyOf(w) !== k);
  watched.unshift({
    id: t.id || null,
    title: t.title,
    year: t.year || null,
    type: t.type || null,
    lockedAt: Date.now()
  });
  persistWatched();
}

function unmarkWatched(keyOrIndex) {
  if (typeof keyOrIndex === 'number') {
    watched.splice(keyOrIndex, 1);
  } else {
    watched = watched.filter(w => keyOf(w) !== keyOrIndex);
  }
  persistWatched();
}

function clearWatched() {
  watched = [];
  persistWatched();
}

function formatSaved(sec) {
  const minutes = Math.floor(Math.max(0, sec) / 60);
  if (minutes < 60) return minutes + 'm';
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem ? `${hours}h ${rem}m` : `${hours}h`;
}

function persistTimeSaved() {
  try {
    localStorage.setItem(TIME_KEY, String(timeSavedSec));
    localStorage.setItem(PICKS_KEY, String(pickCount));
  } catch {}
}

function timeSavedCopy() {
  const picks = pickCount === 1 ? '1 pick' : `${pickCount} picks`;
  return `About ${formatSaved(timeSavedSec)} saved across ${picks}. Most people spend around 18 minutes choosing what to watch. Stream Pool counts the difference each time it picks for you.`;
}

function savedLine(sec) {
  const minutes = Math.max(0, Math.round(sec / 60));
  const unit = minutes === 1 ? 'minute' : 'minutes';
  return `⚡ You saved about ${minutes} ${unit}.`;
}

function startPickTimer() {
  if (!sessionStart) sessionStart = Date.now();
}

function finishPickTimer() {
  if (!sessionStart) return 0;
  const elapsed = Math.round((Date.now() - sessionStart) / 1000);
  const saved = Math.max(0, BASELINE_SEC - elapsed);
  sessionStart = 0;
  timeSavedSec += saved;
  pickCount += 1;
  persistTimeSaved();
  updateBadges();
  return saved;
}

function updateBadges() {
  $('savedCount').textContent = saved.length;
  const count = $('streakCount');
  if (count) count.textContent = formatSaved(timeSavedSec);
  const copy = $('timeSavedCopy');
  if (copy) copy.textContent = timeSavedCopy();
}
updateBadges();

function closeTimePop() {
  const pop = $('timeSavedPop');
  const btn = $('streakBadge');
  if (!pop || pop.hidden) return;
  pop.hidden = true;
  btn?.setAttribute('aria-expanded', 'false');
}

// Keep the explainer fully inside the viewport: centred on narrow screens,
// anchored under the badge on wider screens, always clamped with 12px margins.
function placeTimePop() {
  const pop = $('timeSavedPop');
  const btn = $('streakBadge');
  const wrap = pop?.parentElement;
  if (!pop || !btn || !wrap || pop.hidden) return;
  const margin = 12;
  const vw = document.documentElement.clientWidth;
  const width = Math.min(280, vw - margin * 2);
  pop.style.width = `${width}px`;
  pop.style.right = 'auto';
  const wrapRect = wrap.getBoundingClientRect();
  const btnRect = btn.getBoundingClientRect();
  let left = vw <= 720 ? (vw - width) / 2 : btnRect.right - width;
  left = Math.max(margin, Math.min(left, vw - margin - width));
  pop.style.left = `${Math.round(left - wrapRect.left)}px`;
}

$('streakBadge')?.addEventListener('click', () => {
  const pop = $('timeSavedPop');
  const open = pop.hidden;
  pop.hidden = !open;
  $('streakBadge').setAttribute('aria-expanded', String(open));
  if (open) {
    $('timeSavedCopy').textContent = timeSavedCopy();
    placeTimePop();
  }
});
window.addEventListener('resize', placeTimePop);
document.addEventListener('pointerdown', event => {
  if ($('timeSavedPop')?.hidden) return;
  if (event.target.closest('#streakBadge') || event.target.closest('#timeSavedPop')) return;
  closeTimePop();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeTimePop();
});

window.StreamTime = { start: startPickTimer, finish: finishPickTimer, line: savedLine };

// ---------- Filter definitions ----------
const MOVIE_GENRES = [
  { id: 'any', label: 'Any', match: () => true },
  { id: 'action', label: 'Action', match: g => /\baction\b/.test(g) },
  { id: 'adventure', label: 'Adventure', match: g => /\badventure\b/.test(g) },
  { id: 'animation', label: 'Animation', match: g => /animat|anime/.test(g) },
  { id: 'comedy', label: 'Comedy', match: g => /\bcomedy\b|comedic|sitcom/.test(g) },
  { id: 'crime', label: 'Crime', match: g => /\bcrime\b|gangster|heist|noir/.test(g) },
  { id: 'documentary', label: 'Documentary', match: g => /documentary|docudrama/.test(g) },
  { id: 'drama', label: 'Drama', match: g => /\bdrama\b|melodrama/.test(g) },
  { id: 'family', label: 'Family', match: g => /\bfamily\b|children/.test(g) },
  { id: 'fantasy', label: 'Fantasy', match: g => /\bfantasy\b/.test(g) },
  { id: 'history', label: 'History', match: g => /histor/.test(g) },
  { id: 'horror', label: 'Horror', match: g => /\bhorror\b|slasher|zombie/.test(g) },
  { id: 'music', label: 'Music', match: g => /\bmusic\b|\bmusical\b|concert|rock opera/.test(g) },
  { id: 'mystery', label: 'Mystery', match: g => /\bmystery\b|detective|whodunit/.test(g) },
  { id: 'romance', label: 'Romance', match: g => /romanc|romantic/.test(g) },
  { id: 'scifi', label: 'Science fiction', match: g => /science fiction|sci-fi|cyberpunk|space opera/.test(g) },
  { id: 'thriller', label: 'Thriller', match: g => /\bthriller\b|suspense|psychological/.test(g) },
  { id: 'war', label: 'War', match: g => /\bwar\b|anti-war|military/.test(g) },
  { id: 'western', label: 'Western', match: g => /\bwestern\b/.test(g) }
];

const TV_GENRES = [
  { id: 'any', label: 'Any', match: () => true },
  { id: 'drama', label: 'Drama', match: g => /\bdrama\b|soap opera|telenovela|melodrama/.test(g) },
  { id: 'comedy', label: 'Comedy', match: g => /\bcomedy\b|sitcom|sketch/.test(g) },
  { id: 'scifi_fantasy', label: 'Sci-fi & Fantasy', match: g => /science fiction|sci-fi|fantasy|supernatural|tokusatsu/.test(g) },
  { id: 'thriller_mystery_horror', label: 'Thriller, Mystery & Horror', match: g => /thriller|mystery|horror|crime|detective|suspense/.test(g) },
  { id: 'action_adventure', label: 'Action & Adventure', match: g => /action|adventure|martial arts|superhero/.test(g) },
  { id: 'animation_anime', label: 'Animation & Anime', match: g => /animat|anime/.test(g) },
  { id: 'reality', label: 'Reality', match: g => /reality|game show|talent show|talk show/.test(g) },
  { id: 'documentary', label: 'Documentary', match: g => /documentary|docudrama/.test(g) }
];


// Only major services get their own chip. Everything else is grouped under "Other".
const STREAMING_FILTERS = [
  { id: 'any', label: 'Any service' },
  { id: 'netflix', label: 'Netflix', match: /netflix/i },
  { id: 'prime', label: 'Prime Video', match: /amazon prime|prime video/i },
  { id: 'disney', label: 'Disney+', match: /disney\+|disney plus/i },
  { id: 'apple', label: 'Apple TV+', match: /apple tv/i },
  { id: 'max', label: 'Max / HBO', match: /\bmax\b|hbo/i },
  { id: 'now', label: 'Sky / NOW', match: /\bsky\b|now tv|\bnow\b/i },
  { id: 'iplayer', label: 'BBC iPlayer', match: /bbc iplayer|bbc one|bbc two|bbc three|bbc four|\bbbc\b/i },
  { id: 'paramount', label: 'Paramount+', match: /paramount\+|paramount plus/i },
  { id: 'other', label: 'Other', match: null }
];

const MAJOR_STREAMING = STREAMING_FILTERS.filter(sf => sf.match);

function getStreamingList(t) {
  // Only answers from the availability service count; descriptions and broadcasters are not evidence.
  return t.availabilityChecked ? t.streaming : [];
}

function nameMatchesMajor(name) {
  return MAJOR_STREAMING.some(sf => sf.match.test(name));
}

function nameMatchesFilter(name, sf) {
  if (sf.id === 'any') return true;
  if (sf.id === 'other') return !nameMatchesMajor(name);
  return sf.match && sf.match.test(name);
}

// Exact IMDb page via the ID Wikidata records; used by More info. Results stay in memory so a card and the winner share one lookup.
const imdbCache = new Map();
async function findImdbUrl(t) {
  const key = [t.type, t.year, t.title].join('|');
  if (imdbCache.has(key)) return imdbCache.get(key);
  const call = async params => (await fetch('https://www.wikidata.org/w/api.php?' + new URLSearchParams({ format: 'json', origin: '*', ...params }), { signal: AbortSignal.timeout(6000) })).json();
  const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  let url = null;
  try {
    const found = (await call({ action: 'query', list: 'search', srsearch: `${t.title} haswbstatement:P345`, srlimit: 15 })).query.search.map(x => x.title);
    if (found.length && t.year) {
      const entities = (await call({ action: 'wbgetentities', ids: found.join('|'), props: 'labels|claims', languages: 'en|mul' })).entities;
      const hits = found.map(id => entities[id]).filter(e => {
        const name = e.labels?.en?.value || e.labels?.mul?.value;
        const dates = [...(e.claims?.P577 || []), ...(e.claims?.P580 || [])];
        return norm(name) === norm(t.title) && dates.some(c => Math.abs(Number(c.mainsnak.datavalue?.value.time.slice(1, 5)) - t.year) <= 1);
      });
      const id = hits.length === 1 && hits[0].claims.P345?.[0].mainsnak.datavalue?.value;
      if (/^tt\d+$/.test(id)) url = `https://www.imdb.com/title/${id}/`;
    }
  } catch { url = null; }
  imdbCache.set(key, url);
  return url;
}

function imdbSearchUrl(t) {
  return `https://www.imdb.com/find/?s=tt&q=${encodeURIComponent(`${t.title} ${t.year || ''}`.trim())}`;
}

function wireMoreInfo(link, title) {
  if (!link || !title) return;
  findImdbUrl(title).then(url => { if (url && link.isConnected) link.href = url; });
}

async function lookupStreaming(t) {
  if (t.availabilityChecked) return true;
  const key = 'sp-stream:' + [t.type, t.year, t.title].join('|');
  try {
    const hit = JSON.parse(localStorage.getItem(key));
    if (hit && Date.now() - hit.at < 864e5) { t.streaming = hit.services; t.availabilityChecked = true; return true; }
  } catch {}
  if (!t.year) return false;
  try {
    const res = await fetch('/api/streaming?' + new URLSearchParams({ title: t.title, year: t.year, type: t.type }), { signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    if (!res.ok || !data.matched) return false;
    t.streaming = data.services;
    t.availabilityChecked = true;
    try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), services: data.services })); } catch {}
    return true;
  } catch { return false; }
}

const includedNames = t => getStreamingList(t).filter(s => !s.how || s.how === 'subscription' || s.how === 'free').map(s => s.name);

function matchesStreaming(t, f) {
  if (!f.includeForeign && t.isForeign) return false; // unknown language stays in
  const names = includedNames(t);
  if (f.streaming && !f.streaming.has('any')) {
    const hit = STREAMING_FILTERS.some(sf =>
      f.streaming.has(sf.id) && names.some(n => nameMatchesFilter(n, sf))
    );
    if (!hit) return false;
  }
  return !(f.confirmedStreamOnly && !names.length);
}

// Streaming availability comes from TMDB watch providers embedded in the catalogue.
// streaming.json is only used as a fallback for titles that have no providers yet.
async function applyStreamingFile(titles) {
  let saved = {};
  try { const r = await fetch('streaming.json', { cache: 'no-cache' }); if (r.ok) saved = (await r.json()).titles || {}; } catch {}
  for (const t of titles) {
    // Prefer TMDB data already on the title
    if (t.availabilityChecked && Array.isArray(t.streaming)) continue;
    const hit = saved[[t.type, t.year, t.title].join('|')];
    if (hit && hit.services) {
      t.streaming = hit.services;
      t.availabilityChecked = true;
    } else if (!t.availabilityChecked) {
      t.streaming = t.streaming || [];
      t.availabilityChecked = true;
    }
  }
  // Only show major chips + Other (no more one-chip-per-obscure-service)
  const available = STREAMING_FILTERS.filter(sf => {
    if (sf.id === 'any') return true;
    if (sf.id === 'other') {
      return titles.some(t => includedNames(t).some(n => !nameMatchesMajor(n)));
    }
    return titles.some(t => includedNames(t).some(n => sf.match && sf.match.test(n)));
  });
  for (const [kind, grid] of [['movie', 'movieStreamingGrid'], ['tv', 'tvStreamingGrid']]) {
    if (available.length < 2) { state[kind].streaming = new Set(['any']); state[kind].confirmedStreamOnly = false; continue; }
    state[kind].streaming = new Set([...state[kind].streaming].filter(id => available.some(sf => sf.id === id)));
    if (!state[kind].streaming.size) state[kind].streaming.add('any');
    $(grid).closest('.filter-block').hidden = false;
    renderGenreChips(grid, available, state[kind].streaming, updateMatchPreview);
  }
}

function shortService(name) {
  const rules = [
    [/netflix/i, 'Netflix', 'svc-netflix'],
    [/prime|amazon/i, 'Prime', 'svc-prime'],
    [/disney/i, 'Disney+', 'svc-disney'],
    [/apple/i, 'Apple', 'svc-apple'],
    [/\bmax\b|hbo/i, 'Max', 'svc-max'],
    [/bbc|iplayer/i, 'BBC', 'svc-bbc'],
    [/paramount/i, 'Paramount+', 'svc-paramount'],
    [/sky|now tv|\bnow\b/i, 'Sky', 'svc-sky'],
    [/hulu/i, 'Hulu', 'svc-hulu']
  ];
  for (const [re, label, cls] of rules) if (re.test(name)) return { label, cls };
  const short = String(name || '').replace(/\s+(channel|store|player)$/i, '').trim();
  return { label: short.length > 14 ? short.slice(0, 12) + '…' : (short || 'Other'), cls: 'svc-other' };
}

function streamingChipsHtml(t) {
  const names = includedNames(t);
  const paid = getStreamingList(t).some(s => s.how === 'rent' || s.how === 'buy');
  const seen = new Set();
  const chips = [];
  for (const n of names) {
    const s = shortService(n);
    if (seen.has(s.label)) continue;
    seen.add(s.label);
    chips.push(`<span class="svc-chip ${s.cls}">${escapeHtml(s.label)}</span>`);
    if (chips.length === 2) break;
  }
  if (names.length > 2) chips.push(`<span class="svc-chip svc-more">+${names.length - 2}</span>`);
  if (paid) chips.push('<span class="svc-chip svc-rent">Rent</span>');
  return `<div class="svc-row">${chips.join('')}</div>`;
}

function getStreamingBadgeHtml(t) {
  return streamingChipsHtml(t);
}

function getServiceLaunchUrl(t, serviceName) {
  const platforms = catalogueProvider.STREAMING_PLATFORMS || [];
  const p = platforms.find(x => x.label.toLowerCase() === (serviceName || '').toLowerCase() || x.match.test(serviceName || ''));
  if (p && typeof p.url === 'function') return p.url(t);
  return `https://www.google.com/search?q=${encodeURIComponent(`watch ${t.title} ${t.year || ''} ${serviceName || 'streaming'}`)}`;
}

// ---------- App State ----------
const state = {
  mode: 'film',
  movie: {
    genres: new Set(['any']),
    yearMode: 'any',
    singleYear: '',
    runtime: 'any',
    streaming: new Set(['any']),
    confirmedStreamOnly: false,
    includeForeign: false,
    actor: ''
  },
  tv: {
    genres: new Set(['any']),
    yearMode: 'any',
    singleYear: '',
    status: 'any',
    streaming: new Set(['any']),
    confirmedStreamOnly: false,
    includeForeign: false,
    actor: ''
  },
  catalogue: [],
  deck: [],
  deckIndex: 0,
  skippedHistory: [],
  wheelSlots: [],
  rouletteContestants: [],
  rouletteRunning: false,
  rouletteWinner: null
};

// ---------- Stage switching ----------
const STAGE_ORDER = ['filterStage', 'swipeStage', 'rouletteStage'];
let stageIndex = 0;
let suppressHistory = false;
let rouletteGeneration = 0;

function showStage(stageId) {
  if (stageId !== 'rouletteStage') rouletteGeneration += 1;
  ['filterStage', 'swipeStage', 'rouletteStage', 'rumbleStage'].forEach(id => {
    const el = $(id);
    if (el) el.classList.toggle('hidden', id !== stageId);
  });
  if (stageId === 'rumbleStage' && window.RumblePool) window.RumblePool.resume();
  else if (window.RumblePool) window.RumblePool.stop();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

Object.defineProperty(window, 'StreamPool', {
  value: {
    get saved() { return saved; },
    keyOf,
    state,
    includedNames
  }
});

function switchStage(stageId) {
  const next = STAGE_ORDER.indexOf(stageId);
  if (next < 0) return;
  showStage(stageId);
  if (next === stageIndex) return;
  const diff = next - stageIndex;
  stageIndex = next;
  if (diff < 0) {
    suppressHistory = true;
    history.go(diff);
    return;
  }
  history.pushState({ spStage: stageId }, '');
}

window.addEventListener('popstate', event => {
  if (suppressHistory) {
    suppressHistory = false;
    return;
  }
  const stageId = event.state && event.state.spStage;
  if (stageId === 'rumbleStage') {
    showStage('rumbleStage');
    return;
  }
  const next = STAGE_ORDER.indexOf(stageId);
  if (next < 0) return;
  stageIndex = next;
  showStage(STAGE_ORDER[next]);
});

if (!history.state || !history.state.spStage) {
  history.replaceState({ spStage: 'filterStage' }, '');
}

document.querySelector('.brand')?.addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  $('top')?.scrollIntoView({ behavior: 'smooth' });
});

// ---------- Render Genre Chips ----------
function renderGenreChips(containerId, genreDefs, selectedSet, onChange) {
  const container = $(containerId);
  container.innerHTML = genreDefs.map(g => {
    const active = selectedSet.has(g.id);
    return `<button type="button" class="genre-chip ${active ? 'active' : ''}" data-gid="${g.id}">${escapeHtml(g.label)}</button>`;
  }).join('');

  container.querySelectorAll('.genre-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const gid = btn.dataset.gid;
      if (gid === 'any') {
        selectedSet.clear();
        selectedSet.add('any');
      } else {
        selectedSet.delete('any');
        if (selectedSet.has(gid)) {
          selectedSet.delete(gid);
          if (selectedSet.size === 0) selectedSet.add('any');
        } else {
          selectedSet.add(gid);
        }
      }
      renderGenreChips(containerId, genreDefs, selectedSet, onChange);
      onChange();
    });
  });
}

// ---------- Populate Year Dropdowns ----------
function populateYearSelects() {
  const currentYear = Math.max(2026, new Date().getFullYear());
  const years = [];
  for (let y = currentYear; y >= 1960; y--) {
    years.push(y);
  }
  const optionsHtml = years.map(y => `<option value="${y}">${y}</option>`).join('');

  const mSel = $('movieYearSelect');
  mSel.innerHTML = optionsHtml;
  state.movie.singleYear = String(years[0]);

  const tSel = $('tvYearSelect');
  tSel.innerHTML = optionsHtml;
  state.tv.singleYear = String(years[0]);
}

// ---------- Filtering Logic ----------
function isUnreleased(t) {
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const raw = String(t.release_date || t.releaseDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10) > iso;
  const year = Number(raw.slice(0, 4)) || Number(t.year);
  return Boolean(year) && year > today.getFullYear();
}

function titleMatchesCurrentFilters(t) {
  if (t.type !== state.mode) return false;
  if (isWatched(t)) return false;
  if (isUnreleased(t)) return false;
  const filters = state.mode === 'film' ? state.movie : state.tv;
  if (!filters.includeForeign && t.isForeign) return false;

  const blurb = `${t.plot || ''} ${t.description || ''}`;
  const genreText = (t.genres || []).join(' ');
  if (/may refer to|disambiguation/i.test(blurb)) return false;
  if (/\b(studio album|debut album|soundtrack album|discography|record label|extended play|\bep\b|compilation album)\b/i.test(`${blurb} ${genreText}`)) return false;

  const gLower = (t.genres || []).map(g => g.toLowerCase());

  if (state.mode === 'film') {
    const f = state.movie;
    if (!f.genres.has('any')) {
      const activeDefs = MOVIE_GENRES.filter(def => f.genres.has(def.id));
      const hitsGenre = activeDefs.some(def => gLower.some(g => def.match(g)));
      if (!hitsGenre) return false;
    }
    if (f.yearMode === 'pre2005' && (!t.year || t.year >= 2005)) return false;
    if (f.yearMode === 'post2005' && (!t.year || t.year < 2005)) return false;
    if (f.yearMode === 'single' && String(t.year || '') !== String(f.singleYear)) return false;
    if (f.runtime !== 'any' && typeof t.runtimeMins === 'number') {
      if (f.runtime === 'short' && t.runtimeMins > 90) return false;
      if (f.runtime === 'medium' && (t.runtimeMins <= 90 || t.runtimeMins > 120)) return false;
      if (f.runtime === 'long' && t.runtimeMins <= 120) return false;
    }
    if (f.actor) {
      const q = f.actor.toLowerCase();
      const cast = (t.cast || []).map(n => String(n).toLowerCase());
      const dirs = (t.directors || []).map(n => String(n).toLowerCase());
      if (!cast.some(n => n.includes(q)) && !dirs.some(n => n.includes(q))) return false;
    }
    if (!matchesStreaming(t, f)) return false;
    return true;
  } else {
    const f = state.tv;
    if (!f.genres.has('any')) {
      const activeDefs = TV_GENRES.filter(def => f.genres.has(def.id));
      const hitsGenre = activeDefs.some(def => gLower.some(g => def.match(g)));
      if (!hitsGenre) return false;
    }
    if (f.yearMode === 'pre2005' && (!t.year || t.year >= 2005)) return false;
    if (f.yearMode === 'post2005' && (!t.year || t.year < 2005)) return false;
    if (f.yearMode === 'single' && String(t.year || '') !== String(f.singleYear)) return false;
    if (f.status !== 'any') {
      const st = t.tvStatus || t.status || 'unknown';
      if (f.status === 'finished' && st === 'ongoing') return false;
      if (f.status === 'ongoing' && st === 'finished') return false;
    }
    if (f.actor) {
      const q = f.actor.toLowerCase();
      const cast = (t.cast || []).map(n => String(n).toLowerCase());
      const dirs = (t.directors || []).map(n => String(n).toLowerCase());
      if (!cast.some(n => n.includes(q)) && !dirs.some(n => n.includes(q))) return false;
    }
    if (!matchesStreaming(t, f)) return false;
    return true;
  }
}

function getFilteredPool() {
  const matches = state.catalogue.filter(titleMatchesCurrentFilters);

  // Weight by personal Letterboxd rating when present.
  // Higher rating → more likely to appear earlier in the deck.
  // Unrated titles get a neutral mid weight so they still appear.
  function weightOf(t) {
    if (t.user_rating != null && t.user_rating > 0) {
      // 1★ → 1, 5★ → 25 (quadratic bias toward favourites)
      return t.user_rating * t.user_rating;
    }
    // Fall back to TMDB vote_average (0–10) scaled down
    if (t.vote_average != null && t.vote_average > 0) {
      return (t.vote_average / 2) * (t.vote_average / 2) * 0.6;
    }
    return 4; // neutral default (~2★ equivalent)
  }

  // Weighted shuffle (Efraimidis-Spirakis style)
  const keyed = matches.map(t => {
    const w = weightOf(t);
    const key = Math.pow(Math.random(), 1 / Math.max(w, 0.01));
    return { t, key };
  });
  keyed.sort((a, b) => b.key - a.key);
  return keyed.map(x => x.t);
}

function updateMatchPreview() {
  const count = state.catalogue.filter(titleMatchesCurrentFilters).length;
  const label = state.mode === 'film' ? (count === 1 ? 'movie' : 'movies') : (count === 1 ? 'TV show' : 'TV shows');
  $('matchPreviewText').innerHTML = count > 0
    ? `<strong>${count.toLocaleString()}</strong> ${label}`
    : `<span class="warn-text">0 ${label}</span>`;
  $('startSwipeBtn').disabled = count === 0;
  for (const kind of ['movie', 'tv']) {
    const f = state[kind];
    const active = (kind === 'movie' ? f.runtime !== 'any' : f.status !== 'any')
      || !!f.actor || f.includeForeign || f.confirmedStreamOnly
      || (f.streaming && !f.streaming.has('any'));
    $(kind + 'MoreBtn')?.classList.toggle('has-active', active);
  }
}

function buildFilterSummaryText() {
  const isFilm = state.mode === 'film';
  const f = isFilm ? state.movie : state.tv;
  const defs = isFilm ? MOVIE_GENRES : TV_GENRES;
  const parts = [isFilm ? 'Movies' : 'TV Shows'];

  if (f.genres.has('any')) {
    parts.push('Any genre');
  } else {
    const names = defs.filter(d => f.genres.has(d.id)).map(d => d.label);
    parts.push(names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : ''));
  }

  if (f.yearMode === 'pre2005') parts.push('Pre-2005');
  else if (f.yearMode === 'post2005') parts.push('Post-2005');
  else if (f.yearMode === 'single' && f.singleYear) parts.push(f.singleYear);

  if (isFilm && f.runtime !== 'any') {
    parts.push(f.runtime === 'short' ? '≤90m' : f.runtime === 'medium' ? '90m–2h' : '2h+');
  }
  if (!isFilm && f.status !== 'any') {
    parts.push(f.status === 'finished' ? 'Finished Run' : 'Still Running');
  }
  if (f.streaming && !f.streaming.has('any')) parts.push(STREAMING_FILTERS.filter(sf => f.streaming.has(sf.id)).map(sf => sf.label).join(', '));
  else if (f.confirmedStreamOnly) parts.push('Confirmed Stream');
  if (f.actor) parts.push(f.actor);
  if (f.includeForeign) parts.push('Incl. non-English');
  return parts.join(' • ');
}

// ---------- Wire Filter Controls ----------
document.querySelectorAll('.mode-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.mode-tab').forEach(t => {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    });
    tab.classList.add('active');
    tab.setAttribute('aria-selected', 'true');
    state.mode = tab.dataset.mode;
    $('movieSection').classList.toggle('hidden', state.mode !== 'film');
    $('tvSection').classList.toggle('hidden', state.mode !== 'tv');
    updateMatchPreview();
  });
});

function bindYearModeGroup(groupId, wrapId, selectId, targetObj) {
  document.querySelectorAll(`#${groupId} .opt-pill`).forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll(`#${groupId} .opt-pill`).forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      targetObj.yearMode = btn.dataset.yearMode;
      $(wrapId).classList.toggle('hidden', targetObj.yearMode !== 'single');
      updateMatchPreview();
    });
  });
  $(selectId).addEventListener('change', e => {
    targetObj.singleYear = e.target.value;
    updateMatchPreview();
  });
}

bindYearModeGroup('movieYearMode', 'movieSingleYearWrap', 'movieYearSelect', state.movie);
bindYearModeGroup('tvYearMode', 'tvSingleYearWrap', 'tvYearSelect', state.tv);

function bindMoreFilters(btnId, panelId) {
  const btn = $(btnId);
  const panel = $(panelId);
  if (!btn || !panel) return;
  btn.addEventListener('click', () => {
    const open = panel.hidden;
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    btn.classList.toggle('is-open', open);
  });
}
bindMoreFilters('movieMoreBtn', 'movieMore');
bindMoreFilters('tvMoreBtn', 'tvMore');

document.querySelectorAll('#movieRuntimeGroup .opt-pill').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#movieRuntimeGroup .opt-pill').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.movie.runtime = btn.dataset.runtime;
    updateMatchPreview();
  });
});

document.querySelectorAll('#tvStatusGroup .opt-pill').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#tvStatusGroup .opt-pill').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.tv.status = btn.dataset.status;
    updateMatchPreview();
  });
});


for (const kind of ['movie', 'tv']) {
  $(kind + 'IncludeForeign').addEventListener('change', e => {
    state[kind].includeForeign = e.target.checked;
    updateMatchPreview();
  });
}
$('movieConfirmedStreamOnly').addEventListener('change', e => {
  state.movie.confirmedStreamOnly = e.target.checked;
  updateMatchPreview();
});
$('tvConfirmedStreamOnly').addEventListener('change', e => {
  state.tv.confirmedStreamOnly = e.target.checked;
  updateMatchPreview();
});

// Actor / actress search
function bindActorSearch(kind) {
  const input = $(kind + 'ActorInput');
  const clearBtn = $(kind + 'ActorClear');
  const list = $(kind + 'ActorSuggestions');
  if (!input) return;

  let debounce = null;
  input.addEventListener('input', () => {
    const q = input.value.trim();
    state[kind].actor = q;
    clearBtn.hidden = !q;
    updateMatchPreview();

    clearTimeout(debounce);
    debounce = setTimeout(() => {
      if (!q || q.length < 2 || !state.catalogue.length) {
        list.innerHTML = '';
        return;
      }
      const ql = q.toLowerCase();
      const names = new Map();
      for (const t of state.catalogue) {
        if (t.type !== (kind === 'movie' ? 'film' : 'tv')) continue;
        for (const n of [...(t.cast || []), ...(t.directors || [])]) {
          if (!n) continue;
          const key = n.toLowerCase();
          if (key.includes(ql) && !names.has(key)) names.set(key, n);
          if (names.size >= 12) break;
        }
        if (names.size >= 12) break;
      }
      list.innerHTML = [...names.values()]
        .map(n => `<option value="${escapeHtml(n)}"></option>`)
        .join('');
    }, 120);
  });

  clearBtn.addEventListener('click', () => {
    input.value = '';
    state[kind].actor = '';
    clearBtn.hidden = true;
    list.innerHTML = '';
    updateMatchPreview();
  });
}
bindActorSearch('movie');
bindActorSearch('tv');

// ---------- Stage 2: Tinder-Style Swipe Deck ----------
async function startSwipeSession() {
  state.deck = getFilteredPool();
  state.deckIndex = 0;
  state.skippedHistory = [];
  state.wheelSlots = state.wheelSlots.filter(t => t.type === state.mode);

  $('activeFilterSummary').textContent = buildFilterSummaryText();
  switchStage('swipeStage');
  renderWheelTray();

  $('swipeLoading').classList.remove('hidden');
  $('cardStack').innerHTML = '';

  const previewBatch = state.deck.slice(0, 8);
  await Promise.all([
    catalogueProvider.enrichPosters ? catalogueProvider.enrichPosters(previewBatch).catch(() => {}) : Promise.resolve(),
    catalogueProvider.enrichMetadata ? catalogueProvider.enrichMetadata(previewBatch).catch(() => {}) : Promise.resolve()
  ]);

  if ((state.mode === 'film' && state.movie.runtime !== 'any') || (state.mode === 'tv' && state.tv.status !== 'any')) {
    state.deck = state.deck.filter(titleMatchesCurrentFilters);
  }

  $('swipeLoading').classList.add('hidden');
  renderSwipeCard();
}

function posterFrameHtml(src, alt = '') {
  const safe = escapeHtml(src);
  return `<div class="poster-frame"><img class="poster-blur" src="${safe}" alt="" aria-hidden="true" draggable="false"><img class="poster-fit" src="${safe}" alt="${escapeHtml(alt)}" draggable="false"></div>`;
}

function renderPosterHtml(t) {
  if (t.poster && t.poster.src) {
    return `<div class="swipe-poster">${posterFrameHtml(t.poster.src)}</div>`;
  }
  const hue = [...(t.title || '')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 17);
  return `<div class="swipe-poster"><div class="poster-fallback" style="background:linear-gradient(145deg,hsl(${hue} 52% 30%),hsl(${(hue + 55) % 360} 48% 15%))"><p class="fallback-title">${escapeHtml(t.title)}</p><span>${t.year || ''}</span></div></div>`;
}

function castLineHtml(t) {
  const names = (t.cast || []).map(n => String(n || '').trim()).filter(Boolean).slice(0, 4);
  if (!names.length) return '';
  return `<p class="cast-line">${names.map(n => escapeHtml(n)).join(', ')}</p>`;
}

function renderSwipeCard() {
  const stack = $('cardStack');
  const remaining = Math.max(0, state.deck.length - state.deckIndex);
  $('deckCounterBadge').textContent = `${remaining} left`;
  $('btnUndoSwipe').disabled = state.skippedHistory.length === 0;

  const wheelFull = state.wheelSlots.length >= 6;
  $('btnSwipeRight').disabled = wheelFull || remaining === 0;
  $('btnSwipeLeft').disabled = remaining === 0;

  const upcoming = state.deck.slice(state.deckIndex, state.deckIndex + 4);
  if (upcoming.length) {
    catalogueProvider.enrichPosters?.(upcoming).then(() => {
      const activeImg = stack.querySelector('.swipe-card.top-card .swipe-poster');
      const current = state.deck[state.deckIndex];
      if (activeImg && current && current.poster && current.poster.src && !activeImg.querySelector('.poster-fit')) {
        activeImg.innerHTML = posterFrameHtml(current.poster.src);
      }
    }).catch(() => {});
    catalogueProvider.enrichMetadata?.(upcoming).catch(() => {});
  }

  if (wheelFull) {
    stack.innerHTML = `
      <div class="deck-complete-card">
        <div class="complete-icon">🎡</div>
        <h2>Ready</h2>
        <p>6/6 on the wheel.</p>
        <button type="button" class="deal-button" id="stackReadyBtn">
          <span class="deal-text">Spin</span>
          <span class="deal-icon">→</span>
        </button>
      </div>`;
    $('stackReadyBtn')?.addEventListener('click', openRouletteStage);
    return;
  }

  if (state.deckIndex >= state.deck.length) {
    stack.innerHTML = `
      <div class="deck-complete-card">
        <div class="complete-icon">📭</div>
        <h2>End of deck</h2>
        <p>${state.wheelSlots.length}/6 picked.</p>
        <div class="empty-actions">
          <button type="button" class="quiet-button" id="deckBackFilterBtn">← Filters</button>
          ${state.wheelSlots.length >= 2 ? `<button type="button" class="deal-button compact" id="spinPartialBtn">Spin ${state.wheelSlots.length}</button>` : ''}
        </div>
      </div>`;
    $('deckBackFilterBtn')?.addEventListener('click', () => switchStage('filterStage'));
    $('spinPartialBtn')?.addEventListener('click', openRouletteStage);
    return;
  }

  const visibleCards = state.deck.slice(state.deckIndex, state.deckIndex + 2).reverse();
  stack.innerHTML = visibleCards.map((t, revIdx) => {
    const isTop = revIdx === visibleCards.length - 1;
    const metaBadges = [
      t.year || '',
      typeof t.runtimeMins === 'number' && t.runtimeMins > 0 ? `${t.runtimeMins}m` : '',
      t.type === 'tv' && t.tvStatus === 'finished' ? 'Ended' : (t.type === 'tv' && t.tvStatus === 'ongoing' ? 'On air' : '')
    ].filter(Boolean);

    return `
      <article class="swipe-card ${isTop ? 'top-card' : 'back-card'}" data-key="${escapeHtml(keyOf(t))}">
        <div class="swipe-stamp stamp-like">ADD</div>
        <div class="swipe-stamp stamp-nope">SKIP</div>

        <div class="swipe-card-top">
          ${metaBadges.map(b => `<span class="pill">${escapeHtml(String(b))}</span>`).join('')}
          <button type="button" class="save-card-btn ${isSaved(t) ? 'is-saved' : ''}" data-save-key="${escapeHtml(keyOf(t))}" aria-label="${isSaved(t) ? 'Remove from Saved' : 'Save'}"><span aria-hidden="true">${isSaved(t) ? '★' : '☆'}</span></button>
        </div>

        ${renderPosterHtml(t)}

        <div class="swipe-card-body">
          <h2>${escapeHtml(t.title)}</h2>
          ${castLineHtml(t)}
          ${getStreamingBadgeHtml(t)}
          <div class="card-foot">
            <div class="tag-row">
              ${(t.genres || []).slice(0, 2).map(g => `<span class="vibe-tag">${escapeHtml(g)}</span>`).join('')}
            </div>
            <a class="quiet-button card-info" href="${imdbSearchUrl(t)}" target="_blank" rel="noopener">More info</a>
          </div>
        </div>
      </article>
    `;
  }).join('');

  const topCard = stack.querySelector('.swipe-card.top-card');
  if (topCard) {
    attachSwipeGestures(topCard);
    wireMoreInfo(topCard.querySelector('.card-info'), state.deck[state.deckIndex]);
  }

  stack.querySelectorAll('.save-card-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const key = btn.dataset.saveKey;
      const title = state.catalogue.find(x => keyOf(x) === key)
        || state.deck.find(x => keyOf(x) === key);
      if (!title) return;
      toggleSave(title);
      const nowSaved = isSaved(title);
      btn.classList.toggle('is-saved', nowSaved);
      btn.setAttribute('aria-label', nowSaved ? 'Remove from Saved' : 'Save');
      const mark = btn.querySelector('span');
      if (mark) mark.textContent = nowSaved ? '★' : '☆';
    });
  });
}

function attachSwipeGestures(card) {
  let startX = 0;
  let startY = 0;
  let currentX = 0;
  let dragging = false;

  const likeStamp = card.querySelector('.stamp-like');
  const nopeStamp = card.querySelector('.stamp-nope');

  const onDown = e => {
    if (swipeBusy) return;
    if (e.target.closest('a, button')) return;
    if (e.button !== undefined && e.button !== 0) return;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    currentX = 0;
    card.style.transition = 'none';
    card.setPointerCapture?.(e.pointerId);
  };

  const onMove = e => {
    if (!dragging) return;
    currentX = e.clientX - startX;
    const currentY = (e.clientY - startY) * 0.25;
    const rotate = currentX * 0.05;
    card.style.transform = `translate(${currentX}px, ${currentY}px) rotate(${rotate}deg)`;

    const ratio = Math.min(1, Math.abs(currentX) / 110);
    if (currentX > 15) {
      likeStamp.style.opacity = ratio;
      nopeStamp.style.opacity = 0;
    } else if (currentX < -15) {
      nopeStamp.style.opacity = ratio;
      likeStamp.style.opacity = 0;
    } else {
      likeStamp.style.opacity = 0;
      nopeStamp.style.opacity = 0;
    }
  };

  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    if (swipeBusy) return;
    card.style.transition = 'transform 0.28s cubic-bezier(0.2, 0.9, 0.3, 1), opacity 0.25s ease';
    if (currentX > 95) {
      triggerSwipe('right');
    } else if (currentX < -95) {
      triggerSwipe('left');
    } else {
      card.style.transform = '';
      likeStamp.style.opacity = 0;
      nopeStamp.style.opacity = 0;
    }
  };

  card.addEventListener('pointerdown', onDown);
  card.addEventListener('pointermove', onMove);
  card.addEventListener('pointerup', onUp);
  card.addEventListener('pointercancel', onUp);
}

let swipeBusy = false;

function triggerSwipe(direction) {
  if (swipeBusy) return;
  if (state.deckIndex >= state.deck.length) return;
  if (direction === 'right' && state.wheelSlots.length >= 6) return;

  const current = state.deck[state.deckIndex];
  const topCard = $('cardStack').querySelector('.swipe-card.top-card');

  const advance = () => {
    try {
      if (direction === 'right') {
        if (!state.wheelSlots.some(x => keyOf(x) === keyOf(current)) && state.wheelSlots.length < 6) {
          state.wheelSlots.push(current);
          startPickTimer();
          if (window.PoolSound) {
            PoolSound.unlock();
            PoolSound.play(state.wheelSlots.length >= 6 ? 'entrance' : 'tick');
          }
        }
      } else {
        state.skippedHistory.push({ index: state.deckIndex, title: current });
      }
      state.deckIndex += 1;
      renderWheelTray();
      renderSwipeCard();
    } finally {
      swipeBusy = false;
    }
  };

  if (topCard) {
    swipeBusy = true;
    topCard.style.pointerEvents = 'none';
    topCard.style.transition = 'transform 0.26s ease-out, opacity 0.24s ease-out';
    const flyX = direction === 'right' ? 420 : -420;
    const rot = direction === 'right' ? 18 : -18;
    const stamp = topCard.querySelector(direction === 'right' ? '.stamp-like' : '.stamp-nope');
    if (stamp) stamp.style.opacity = 1;
    topCard.style.transform = `translate(${flyX}px, 24px) rotate(${rot}deg)`;
    topCard.style.opacity = '0';
    setTimeout(advance, 220);
  } else {
    advance();
  }
}

$('btnSwipeLeft').addEventListener('click', () => triggerSwipe('left'));
$('btnSwipeRight').addEventListener('click', () => triggerSwipe('right'));
$('btnUndoSwipe').addEventListener('click', () => {
  if (swipeBusy || !state.skippedHistory.length) return;
  const prev = state.skippedHistory.pop();
  state.deckIndex = prev.index;
  renderSwipeCard();
});

document.addEventListener('keydown', e => {
  if ($('swipeStage').classList.contains('hidden')) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); triggerSwipe('left'); }
  if (e.key === 'ArrowRight') { e.preventDefault(); triggerSwipe('right'); }
});

// ---------- 6-Slot Wheel Tray ----------
function slotPosterHtml(item) {
  if (item.poster && item.poster.src) return posterFrameHtml(item.poster.src);
  return `<span class="slot-fallback" aria-hidden="true">${escapeHtml((item.title || '?').slice(0, 1))}</span><span class="sr-only">${escapeHtml(item.title)}</span>`;
}

function renderWheelTray() {
  const count = state.wheelSlots.length;
  $('wheelSlotHeading').textContent = `${count}/6`;
  $('clearWheelBtn').classList.toggle('hidden', count === 0);

  const slotsHtml = [];
  for (let i = 0; i < 6; i++) {
    const item = state.wheelSlots[i];
    if (item) {
      slotsHtml.push(`
        <div class="slot-tile filled">
          ${slotPosterHtml(item)}
          <span class="slot-caption">${escapeHtml(item.title)}</span>
          <button type="button" class="slot-remove" data-remove-slot="${i}" aria-label="Remove ${escapeHtml(item.title)}"><span aria-hidden="true">×</span></button>
        </div>
      `);
    } else {
      slotsHtml.push(`
        <div class="slot-tile empty" aria-hidden="true">
          <span class="slot-num">${i + 1}</span>
        </div>
      `);
    }
  }
  $('wheelSlotsList').innerHTML = slotsHtml.join('');

  $('wheelSlotsList').querySelectorAll('[data-remove-slot]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.removeSlot);
      state.wheelSlots.splice(idx, 1);
      renderWheelTray();
      renderSwipeCard();
    });
  });

  const btn = $('goToRouletteBtn');
  if (count === 6) {
    btn.disabled = false;
    $('goToRouletteText').textContent = 'Spin';
  } else {
    btn.disabled = true;
    const need = 6 - count;
    $('goToRouletteText').textContent = `${need} to go`;
  }
}

$('clearWheelBtn').addEventListener('click', () => {
  state.wheelSlots = [];
  renderWheelTray();
  renderSwipeCard();
});

$('startSwipeBtn').addEventListener('click', startSwipeSession);
$('backToFiltersBtn').addEventListener('click', () => switchStage('filterStage'));
$('goToRouletteBtn').addEventListener('click', openRouletteStage);

// ---------- Stage 3: 6-Contender Elimination Roulette ----------
function openRouletteStage() {
  if (state.wheelSlots.length < 2) return;
  // Shuffle so seat numbers (#1–#6) are not tied to swipe order
  const shuffled = state.wheelSlots.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  state.rouletteContestants = shuffled.map(t => ({ title: t, eliminated: false }));
  state.rouletteRunning = false;
  state.rouletteWinner = null;

  const total = state.rouletteContestants.length;
  $('rouletteRemainingBadge').textContent = `${total} in`;
  $('rouletteHeadline').textContent = 'One out.';
  $('rouletteSubline').textContent = '';
  $('eliminationTicker').textContent = 'Tap Begin.';
  $('winnerRevealBox').classList.add('hidden');
  $('winnerRevealBox').innerHTML = '';

  const beginBtn = $('beginRouletteBtn');
  beginBtn.disabled = false;
  beginBtn.classList.remove('hidden');
  beginBtn.innerHTML = `<span>BEGIN</span><small>${total - 1} out</small>`;

  renderRouletteRing(-1);
  switchStage('rouletteStage');
}

function renderRouletteRing(highlightedIdx = -1) {
  const ring = $('rouletteRing');
  const total = state.rouletteContestants.length;
  ring.innerHTML = state.rouletteContestants.map((c, idx) => {
    const angleDeg = (360 / total) * idx - 90;
    const classes = [
      'roulette-node',
      c.eliminated ? 'eliminated' : 'alive',
      idx === highlightedIdx ? 'spotlight' : '',
      state.rouletteWinner && keyOf(state.rouletteWinner) === keyOf(c.title) ? 'champion' : ''
    ].filter(Boolean).join(' ');

    const poster = c.title.poster && c.title.poster.src
      ? posterFrameHtml(c.title.poster.src, c.title.title)
      : `<span class="node-fallback" aria-hidden="true">${escapeHtml((c.title.title || '?').slice(0, 1))}</span><span class="sr-only">${escapeHtml(c.title.title)}</span>`;
    return `
      <div class="${classes}" style="--angle: ${angleDeg}deg;" data-ridx="${idx}">
        ${poster}
        <span class="node-index" aria-hidden="true">#${idx + 1}</span>
        ${c.eliminated ? '<span class="node-out-tag">OUT</span>' : ''}
      </div>
    `;
  }).join('');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function stopRouletteSpin() {
  state.rouletteRunning = false;
  const beginBtn = $('beginRouletteBtn');
  if (!beginBtn || state.rouletteWinner) return;
  beginBtn.disabled = false;
  beginBtn.classList.remove('hidden');
  const alive = state.rouletteContestants.filter(c => !c.eliminated).length;
  beginBtn.innerHTML = `<span>BEGIN</span><small>${Math.max(alive - 1, 0)} out</small>`;
}

async function runEliminationRoulette() {
  if (state.rouletteRunning) return;
  const generation = rouletteGeneration;
  const stillRunning = () => generation === rouletteGeneration;
  state.rouletteRunning = true;
  startPickTimer();
  if (window.PoolSound) PoolSound.unlock();
  const beginBtn = $('beginRouletteBtn');
  beginBtn.disabled = true;

  while (stillRunning()) {
    const aliveIndices = state.rouletteContestants
      .map((c, idx) => (!c.eliminated ? idx : -1))
      .filter(idx => idx !== -1);

    if (aliveIndices.length <= 1) break;

    $('rouletteRemainingBadge').textContent = `${aliveIndices.length} Remaining`;
    beginBtn.innerHTML = `<span>SPINNING</span><small>${aliveIndices.length} left</small>`;
    $('eliminationTicker').innerHTML = `Spinning among <strong>${aliveIndices.length}</strong> contenders…`;

    // Fully random: every remaining contender has equal chance of elimination.
    const victimIdx = aliveIndices[Math.floor(Math.random() * aliveIndices.length)];

    const hops = 10 + Math.floor(Math.random() * 6);
    let cursor = Math.floor(Math.random() * aliveIndices.length);
    for (let step = 0; step < hops; step++) {
      const idx = aliveIndices[cursor % aliveIndices.length];
      renderRouletteRing(idx);
      if (window.PoolSound) PoolSound.play('tick');
      await sleep(65 + step * 14);
      if (!stillRunning()) { stopRouletteSpin(); return; }
      cursor++;
    }
    if (!stillRunning()) { stopRouletteSpin(); return; }

    renderRouletteRing(victimIdx);
    if (window.PoolSound) PoolSound.play('elimination');
    const victimTitle = state.rouletteContestants[victimIdx].title.title;
    $('eliminationTicker').innerHTML = `❌ Eliminated: <strong>${escapeHtml(victimTitle)}</strong>`;
    await sleep(420);
    if (!stillRunning()) { stopRouletteSpin(); return; }

    state.rouletteContestants[victimIdx].eliminated = true;
    renderRouletteRing(-1);

    const stillAlive = state.rouletteContestants.filter(c => !c.eliminated).length;
    $('rouletteRemainingBadge').textContent = `${stillAlive} Remaining`;
    await sleep(650);
  }

  if (!stillRunning()) { stopRouletteSpin(); return; }
  const survivor = state.rouletteContestants.find(c => !c.eliminated);
  state.rouletteRunning = false;
  if (survivor) {
    state.rouletteWinner = survivor.title;
    renderRouletteRing(-1);
    crownRouletteWinner(survivor.title);
  }
}

function crownRouletteWinner(winner) {
  const savedSec = finishPickTimer();
  markWatched(winner);
  updateBadges();

  if (window.PoolSound) PoolSound.play('winner');
  $('beginRouletteBtn').classList.add('hidden');
  $('rouletteRemainingBadge').textContent = 'Winner';
  $('rouletteHeadline').textContent = 'Winner';
  const eliminated = state.rouletteContestants.filter(c => c.eliminated).length;
  $('rouletteSubline').textContent = `${eliminated} out · 1 left`;
  $('eliminationTicker').innerHTML = `<strong>${escapeHtml(winner.title)}</strong>`;

  const imdbSearch = imdbSearchUrl(winner);

  const posterHtml = winner.poster && winner.poster.src
    ? `<div class="winner-poster">${posterFrameHtml(winner.poster.src)}</div>`
    : `<div class="winner-poster winner-poster-fallback"><p>${escapeHtml(winner.title)}</p></div>`;

  const reveal = $('winnerRevealBox');
  reveal.innerHTML = `
    <div class="winner-glow" aria-hidden="true"></div>
    ${posterHtml}
    <h2>${escapeHtml(winner.title)}</h2>
    <div class="locked-meta">${winner.year || ''}</div>
    ${getStreamingBadgeHtml(winner)}
    <p class="time-saved-line">${escapeHtml(savedLine(savedSec))}</p>
    <div class="locked-actions">
      <a class="quiet-button" href="${imdbSearch}" id="moreInfoLink" target="_blank" rel="noopener">More info</a>
      <button type="button" class="quiet-button" id="saveWinnerBtn">${isSaved(winner) ? 'Saved' : 'Save'}</button>
      <button type="button" class="quiet-button" id="spinAgainSameBtn">Spin again</button>
      <button type="button" class="quiet-button" id="newRoundBtn">Filters</button>
    </div>
  `;
  reveal.classList.remove('hidden');
  reveal.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  wireMoreInfo(reveal.querySelector('#moreInfoLink'), winner);
  const saveWinnerBtn = reveal.querySelector('#saveWinnerBtn');
  if (saveWinnerBtn) {
    saveWinnerBtn.addEventListener('click', () => {
      toggleSave(winner);
      const nowSaved = isSaved(winner);
      saveWinnerBtn.textContent = nowSaved ? 'Saved' : 'Save';
    });
  }

  if (!winner.availabilityChecked) {
    lookupStreaming(winner).then(found => {
      if (!found || !reveal.querySelector('h2') || reveal.querySelector('h2').textContent !== winner.title) return;
      const row = reveal.querySelector('.svc-row');
      if (row) row.outerHTML = getStreamingBadgeHtml(winner);
    });
  }

  $('spinAgainSameBtn')?.addEventListener('click', openRouletteStage);
  $('newRoundBtn')?.addEventListener('click', () => {
    state.wheelSlots = [];
    switchStage('filterStage');
  });
}

$('beginRouletteBtn').addEventListener('click', runEliminationRoulette);
$('backToSwipeBtn').addEventListener('click', () => {
  if (state.rouletteRunning) return;
  switchStage('swipeStage');
});

// ---------- Watchlist + Already Watched Drawer ----------
function toggleSave(t) {
  saved = isSaved(t) ? saved.filter(x => keyOf(x) !== keyOf(t)) : [...saved, t];
  try { localStorage.setItem('sdx-watchlist', JSON.stringify(saved)); } catch {}
  updateBadges();
}

function formatWatchedDate(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

function renderWatchlist() {
  const body = $('watchlistBody');
  const queueHtml = saved.length
    ? saved.map((t, i) => `
        <div class="saved-item">
          <div>
            <strong>${escapeHtml(t.title)}</strong>
            <small>${t.type === 'tv' ? 'Series' : 'Film'} • ${t.year || ''}</small>
          </div>
          <div class="saved-actions">
            <button type="button" class="veto-btn mini" data-del="${i}" title="Remove from Saved">×</button>
          </div>
        </div>
      `).join('')
    : `<p class="empty-queue">Nothing saved yet. Tap ☆ Save on a card or winner.</p>`;

  const watchedHtml = watched.length
    ? watched.map((t, i) => `
        <div class="saved-item watched-item">
          <div>
            <strong>${escapeHtml(t.title)}</strong>
            <small>${t.type === 'tv' ? 'Series' : 'Film'}${t.year ? ` • ${t.year}` : ''}${t.lockedAt ? ` · ${formatWatchedDate(t.lockedAt)}` : ''}</small>
          </div>
          <div class="saved-actions">
            <button type="button" class="quiet-button mini-action" data-unwatch="${i}" title="Allow in future decks">Restore</button>
          </div>
        </div>
      `).join('')
    : `<p class="empty-queue">Nothing marked watched yet. Roulette winners are added here automatically.</p>`;

  body.innerHTML = `
    <div class="drawer-section">
      <div class="drawer-section-label">Saved <span class="count-pill subtle">${saved.length}</span></div>
      ${queueHtml}
    </div>
    <div class="drawer-section">
      <div class="drawer-section-head">
        <div class="drawer-section-label">Already Watched <span class="count-pill subtle">${watched.length}</span></div>
        ${watched.length ? `<button type="button" class="text-btn" id="clearWatchedBtn">Clear all</button>` : ''}
      </div>
      <p class="drawer-hint">Winners stay out of future swipe decks. Restore one to let it appear again.</p>
      ${watchedHtml}
    </div>
  `;

  body.querySelectorAll('[data-del]').forEach(b => {
    b.addEventListener('click', () => {
      saved.splice(Number(b.dataset.del), 1);
      try { localStorage.setItem('sdx-watchlist', JSON.stringify(saved)); } catch {}
      updateBadges();
      renderWatchlist();
    });
  });
  body.querySelectorAll('[data-unwatch]').forEach(b => {
    b.addEventListener('click', () => {
      unmarkWatched(Number(b.dataset.unwatch));
      updateMatchPreview();
      renderWatchlist();
    });
  });
  $('clearWatchedBtn')?.addEventListener('click', () => {
    if (watched.length && confirm(`Clear all ${watched.length} watched titles? They can appear in decks again.`)) {
      clearWatched();
      updateMatchPreview();
      renderWatchlist();
    }
  });
}

$('watchlistOpenBtn').addEventListener('click', () => {
  renderWatchlist();
  $('watchlistDrawer').showModal();
});
$('closeDrawerBtn').addEventListener('click', () => $('watchlistDrawer').close());

// ---------- Init ----------
(async function init() {
  renderGenreChips('movieGenreGrid', MOVIE_GENRES, state.movie.genres, updateMatchPreview);
  renderGenreChips('tvGenreGrid', TV_GENRES, state.tv.genres, updateMatchPreview);
  renderGenreChips('movieStreamingGrid', STREAMING_FILTERS, state.movie.streaming, updateMatchPreview);
  renderGenreChips('tvStreamingGrid', STREAMING_FILTERS, state.tv.streaming, updateMatchPreview);
  try {
    state.catalogue = await catalogueProvider.getAllTitles();
    await applyStreamingFile(state.catalogue);
    populateYearSelects();
    updateMatchPreview();
  } catch (err) {
    $('matchPreviewText').innerHTML = `<span class="warn-text">Could not load catalogue: ${escapeHtml(err.message)}</span>`;
  }
})();
