// Local catalogue provider — loads streampool-catalogue.json (TMDB movies + TV
// with Letterboxd ratings overlaid on matching films).
(function (root) {
  let catalogue = null;
  let peopleIndex = null;

  function normalizeTitle(t) {
    // Runtime field used by the UI
    if (typeof t.runtime === 'number' && typeof t.runtimeMins !== 'number') {
      t.runtimeMins = t.runtime;
    }

    // Poster shape expected by the UI
    if (t.poster_url && !(t.poster && t.poster.src)) {
      t.poster = { src: t.poster_url, licence: 'TMDB', author: '' };
    }

    // Animation flag
    t.isAnimated = Boolean(t.is_animation) || Boolean(t.isAnimated) ||
      (t.genres || []).some(g => /animat|anime/i.test(g));

    // Foreign-language heuristic
    const langs = (t.languages || []).map(l => String(l || '').toLowerCase()).filter(Boolean);
    const orig = String(t.original_title_language || t.original_language || '').toLowerCase();
    const englishCodes = new Set(['en', 'eng', 'english']);
    const hasEnglish = langs.some(l => l.includes('english') || l === 'en') || englishCodes.has(orig);
    const hasNonEnglish = langs.some(l => !l.includes('english') && l !== 'en') ||
      (orig && !englishCodes.has(orig));
    const nonLatin = /[^\u0000-\u024F]/.test(t.title || '');
    t.isForeign = (hasNonEnglish && !hasEnglish) || (nonLatin && !hasEnglish);

    // TV status already set in catalogue for most; keep a fallback
    if (t.type === 'tv' && !t.tvStatus) {
      t.tvStatus = 'unknown';
    }

    // Ensure arrays
    if (!Array.isArray(t.genres)) t.genres = [];
    if (!Array.isArray(t.cast)) t.cast = [];
    if (!Array.isArray(t.directors)) t.directors = [];

    return t;
  }

  async function load() {
    if (catalogue) return catalogue;

    // Prefer the new combined catalogue; fall back to data.json for compatibility
    let res = await fetch('streampool-catalogue.json');
    if (!res.ok) {
      res = await fetch('data.json');
    }
    if (!res.ok) throw new Error('Could not load catalogue (streampool-catalogue.json or data.json)');

    catalogue = await res.json();
    for (const t of catalogue) normalizeTitle(t);

    // People index for search / filmography
    const map = new Map();
    for (const t of catalogue) {
      for (const name of [...(t.cast || []), ...(t.directors || [])]) {
        if (!name) continue;
        const key = name.toLowerCase();
        if (!map.has(key)) {
          map.set(key, { id: 'p:' + key, name, description: 'From catalogue', titles: [] });
        }
        map.get(key).titles.push(t);
      }
    }
    peopleIndex = map;
    return catalogue;
  }

  async function getAllTitles() {
    await load();
    return catalogue.slice();
  }

  async function searchPeople(q) {
    await load();
    const ql = q.toLowerCase().trim();
    if (!ql) return [];
    const hits = [];
    for (const p of peopleIndex.values()) {
      const name = p.name.toLowerCase();
      if (name.includes(ql) || ql.split(/\s+/).every(part => name.includes(part))) {
        hits.push(p);
      }
      if (hits.length >= 8) break;
    }
    return hits;
  }

  async function filmography(ids, opts = {}) {
    await load();
    const max = opts.max || 50;
    const wanted = new Set(ids.filter(id => String(id).startsWith('p:')));
    const titles = [];
    for (const p of peopleIndex.values()) {
      if (!wanted.has(p.id)) continue;
      for (const t of p.titles) {
        if (!titles.includes(t)) titles.push(t);
        if (titles.length >= max) break;
      }
      if (titles.length >= max) break;
    }
    return { titles, excluded: [], truncated: false };
  }

  async function awardCategories(q) {
    return [{ id: 'local-award', name: q || 'Awards', description: 'Titles with award records' }];
  }

  async function titlesForAward(id, opts = {}) {
    await load();
    const max = opts.max || catalogue.length;
    const pool = catalogue.slice().sort((a, b) => {
      const ra = a.user_rating != null ? a.user_rating : (a.vote_average || 0) / 2;
      const rb = b.user_rating != null ? b.user_rating : (b.vote_average || 0) / 2;
      return rb - ra;
    });
    return { titles: pool.slice(0, max), excluded: [], truncated: false };
  }

  async function searchTitles(q, opts = {}) {
    await load();
    const ql = q.toLowerCase();
    const titles = catalogue
      .filter(t => (t.title || '').toLowerCase().includes(ql))
      .slice(0, opts.max || 50);
    return { titles, excluded: [], truncated: false };
  }

  // Catalogue already has runtime / tvStatus / posters from TMDB
  async function enrichMetadata(titles) {
    return titles;
  }

  async function enrichPosters(titles) {
    for (const t of titles || []) {
      if (t.poster_url && !(t.poster && t.poster.src)) {
        t.poster = { src: t.poster_url, licence: 'TMDB', author: '' };
      }
    }
    return titles;
  }

  const STREAMING_PLATFORMS = [
    { id: 'netflix', label: 'Netflix', match: /netflix/i, url: t => `https://www.netflix.com/search?q=${encodeURIComponent(t.title)}` },
    { id: 'prime', label: 'Prime Video', match: /amazon prime|prime video/i, url: t => `https://www.amazon.co.uk/s?k=${encodeURIComponent(t.title + ' prime video')}&i=instant-video` },
    { id: 'disney', label: 'Disney+', match: /disney\+|disney plus/i, url: t => `https://www.disneyplus.com/search` },
    { id: 'apple', label: 'Apple TV+', match: /apple tv\+|apple tv plus/i, url: t => `https://tv.apple.com/search?term=${encodeURIComponent(t.title)}` },
    { id: 'iplayer', label: 'BBC iPlayer', match: /bbc iplayer|bbc one|bbc two|bbc three|bbc four|\bbbc\b/i, url: t => `https://www.bbc.co.uk/iplayer/search?q=${encodeURIComponent(t.title)}` },
    { id: 'itvx', label: 'ITVX', match: /itvx|\bitv\b/i, url: t => `https://www.itv.com/watch?q=${encodeURIComponent(t.title)}` },
    { id: 'c4', label: 'Channel 4', match: /channel 4|all 4/i, url: t => `https://www.channel4.com/search/?q=${encodeURIComponent(t.title)}` },
    { id: 'now', label: 'Sky / NOW', match: /\bsky\b|now tv|\bnow\b/i, url: t => `https://www.nowtv.com/watch/search?q=${encodeURIComponent(t.title)}` },
    { id: 'paramount', label: 'Paramount+', match: /paramount\+|paramount plus/i, url: t => `https://www.paramountplus.com/uk/search/` }
  ];

  const provider = {
    getAllTitles,
    searchPeople,
    filmography,
    searchTitles,
    titlesForAward,
    awardCategories,
    enrichPosters,
    enrichMetadata,
    STREAMING_PLATFORMS
  };
  root.catalogueProvider = provider;
})(typeof window !== 'undefined' ? window : globalThis);
