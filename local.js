// Local catalogue provider — reads data.json + enriches metadata (runtime, TV status, posters) via Wikidata/Wikipedia.
(function (root) {
  const wiki = root.catalogueProvider;
  let catalogue = null;
  let peopleIndex = null;

  function inferTvStatus(t) {
    if (t.type !== 'tv') return null;
    if (t.status === 'finished' || t.status === 'ongoing') return t.status;
    const desc = (t.description || '').toLowerCase();
    const genres = (t.genres || []).join(' ').toLowerCase();
    if (
      /aired between \d{4} and \d{4}|ended|cancelled|canceled|miniseries|limited series|television serial/.test(desc) ||
      /miniseries|limited series/.test(genres)
    ) {
      return 'finished';
    }
    return 'unknown';
  }

  async function load() {
    if (catalogue) return catalogue;
    const res = await fetch('data.json');
    if (!res.ok) throw new Error('Could not load data.json');
    catalogue = await res.json();
    for (const t of catalogue) {
      const lang = (t.original_title_language || '').toLowerCase();
      const langs = (t.languages || []).map(l => (l || '').toLowerCase()).filter(Boolean);
      const englishCodes = new Set(['en', 'eng', 'english']);
      const hasEnglish = langs.some(l => l.includes('english') || l === 'en') || englishCodes.has(lang);
      const hasNonEnglish = langs.some(l => !l.includes('english') && l !== 'en') || (lang && !englishCodes.has(lang));
      const nonLatin = /[^\u0000-\u024F]/.test(t.title || '');
      t.isForeign = (hasNonEnglish && !hasEnglish) || (nonLatin && !hasEnglish);
      t.isAnimated = Boolean(t.is_animation) || (t.genres || []).some(g => /animat|anime/i.test(g));
      if (t.type === 'tv') t.tvStatus = inferTvStatus(t);
    }
    const map = new Map();
    for (const t of catalogue) {
      for (const name of [...(t.cast || []), ...(t.directors || [])]) {
        if (!name) continue;
        const key = name.toLowerCase();
        if (!map.has(key)) map.set(key, { id: 'p:' + key, name, description: 'From local catalogue', titles: [] });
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
    const hits = [];
    for (const p of peopleIndex.values()) {
      const name = p.name.toLowerCase();
      if (name.includes(ql) || ql.split(/\s+/).every(part => name.includes(part))) hits.push(p);
      if (hits.length >= 8) break;
    }
    if (hits.length) return hits;
    if (wiki && wiki.searchPeople) {
      const remote = await wiki.searchPeople(q);
      return (remote || []).map(p => ({ ...p, description: (p.description || 'Actor') + ' · not in local sample' }));
    }
    return [];
  }

  async function filmography(ids, opts = {}) {
    await load();
    const max = opts.max || 50;
    const localIds = ids.filter(id => String(id).startsWith('p:'));
    const remoteIds = ids.filter(id => !String(id).startsWith('p:'));
    const titles = [];
    const wanted = new Set(localIds);
    for (const p of peopleIndex.values()) {
      if (wanted.has(p.id)) {
        for (const t of p.titles) {
          if (!titles.includes(t)) titles.push(t);
          if (titles.length >= max) break;
        }
      }
      if (titles.length >= max) break;
    }
    if (remoteIds.length && wiki && wiki.filmography) {
      const remote = await wiki.filmography(remoteIds, { ...opts, max: Math.min(opts.max || 20, 20) });
      for (const t of (remote.titles || [])) {
        if (!titles.includes(t)) titles.push(t);
      }
    }
    return { titles, excluded: [], truncated: false };
  }

  async function awardCategories(q) {
    return [{ id: 'local-award', name: q || 'Awards', description: 'Titles with award records in the local database' }];
  }

  async function titlesForAward(id, opts = {}) {
    await load();
    const max = opts.max || catalogue.length;
    const pool = catalogue.slice().sort(() => Math.random() - 0.5);
    return { titles: pool.slice(0, max), excluded: [], truncated: false };
  }

  async function searchTitles(q, opts = {}) {
    await load();
    const ql = q.toLowerCase();
    const titles = catalogue.filter(t => (t.title || '').toLowerCase().includes(ql)).slice(0, opts.max || 50);
    return { titles, excluded: [], truncated: false };
  }

  async function enrichMetadata(titles) {
    if (!titles || !titles.length) return titles;
    const needMeta = titles.filter(t =>
      (t.type === 'film' && typeof t.runtimeMins !== 'number') ||
      (t.type === 'tv' && (!t.tvStatus || t.tvStatus === 'unknown')) 
    );
    if (!needMeta.length) return titles;

    await Promise.all(needMeta.slice(0, 12).map(async t => {
      try {
        const searchTerm = `${t.title} ${t.year || ''} ${t.type === 'tv' ? 'television series' : 'film'}`.trim();
        const srUrl = 'https://www.wikidata.org/w/api.php?' + new URLSearchParams({
          action: 'wbsearchentities',
          search: searchTerm,
          language: 'en',
          uselang: 'en',
          type: 'item',
          limit: 3,
          format: 'json',
          origin: '*'
        });
        const srRes = await fetch(srUrl, { signal: AbortSignal.timeout(6000) });
        if (!srRes.ok) return;
        const srJson = await srRes.json();
        const candidateIds = (srJson.search || []).map(x => x.id);
        if (!candidateIds.length) return;

        const entUrl = 'https://www.wikidata.org/w/api.php?' + new URLSearchParams({
          action: 'wbgetentities',
          ids: candidateIds.join('|'),
          props: 'claims|labels',
          languages: 'en',
          format: 'json',
          origin: '*'
        });
        const entRes = await fetch(entUrl, { signal: AbortSignal.timeout(6000) });
        if (!entRes.ok) return;
        const entJson = await entRes.json();

        for (const qid of candidateIds) {
          const ent = entJson.entities && entJson.entities[qid];
          if (!ent || !ent.claims) continue;
          if (t.type === 'film' && ent.claims.P2047 && typeof t.runtimeMins !== 'number') {
            const dv = ent.claims.P2047[0]?.mainsnak?.datavalue?.value;
            const amount = dv && Number(String(dv.amount).replace('+', ''));
            if (amount && amount > 20 && amount < 600) {
              t.runtimeMins = Math.round(amount);
            }
          }
          if (t.type === 'tv' && (!t.tvStatus || t.tvStatus === 'unknown')) {
            if (ent.claims.P582 || ent.claims.P2669) {
              t.tvStatus = 'finished';
            } else if (ent.claims.P580) {
              t.tvStatus = 'ongoing';
            }
          }
        }
      } catch {}
    }));

    return titles;
  }

  async function wikiPoster(title, type, year) {
    const kind = type === 'tv' ? 'TV series' : 'film';
    const disambigCandidates = [
      `${title} (${kind})`,
      year ? `${title} (${year} ${kind})` : ''
    ].filter(Boolean);
    const albumRe = /\b(studio album|debut album|soundtrack album|discography|record label|extended play|\bep\b|compilation album)\b/i;

    for (const name of disambigCandidates) {
      try {
        const r = await fetch('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(name.replace(/ /g, '_')), {
          headers: { 'Api-User-Agent': 'Scrollodex/5.0 (thomasabbafoy@gmail.com)' }
        });
        if (!r.ok) continue;
        const j = await r.json();
        const src = j.thumbnail && j.thumbnail.source;
        const plot = j.extract || '';
        if (/may refer to|disambiguation/i.test(plot) || j.type === 'disambiguation') continue;
        if (albumRe.test(plot)) continue;
        if (src || plot) return { src, page: j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page, licence: 'Wikipedia', author: '', plot };
      } catch {}
    }

    try {
      const r = await fetch('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')), {
        headers: { 'Api-User-Agent': 'Scrollodex/5.0 (thomasabbafoy@gmail.com)' }
      });
      if (r.ok) {
        const j = await r.json();
        const src = j.thumbnail && j.thumbnail.source;
        const plot = j.extract || '';
        const isDisambig = /may refer to|disambiguation/i.test(plot) || j.type === 'disambiguation';
        if (!isDisambig && !albumRe.test(plot) && (src || plot)) {
          return { src, page: j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page, licence: 'Wikipedia', author: '', plot };
        }
      }
    } catch {}

    return null;
  }

  async function enrichPosters(titles) {
    if (!titles || !titles.length) return titles;
    const withFile = titles.filter(t => t.posterFile && !t.poster);
    if (withFile.length && wiki && wiki.enrichPosters) {
      await wiki.enrichPosters(withFile).catch(() => {});
    }
    await Promise.all(titles.filter(t => !t.poster).map(async t => {
      const found = await wikiPoster(t.title, t.type, t.year);
      if (found && found.src) t.poster = found;
      if (found && found.plot) { t.plot = found.plot; }
    }));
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
