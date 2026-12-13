// UK availability lookup. The API key stays on the server (Netlify variable STREAMING_API_KEY).
const norm = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '');
const HOW = { subscription: 'subscription', free: 'free', rent: 'rent', buy: 'buy', addon: 'add-on' };

// Accept a result only if exactly one show has the same title, type and year (one year of leeway). No guessing.
export function match(shows, { title, year, type }) {
  const wanted = type === 'tv' ? 'series' : 'movie';
  const same = shows.filter(s => s.showType === wanted && [s.title, s.originalTitle].some(t => norm(t) === norm(title)));
  const when = s => wanted === 'series' ? s.firstAirYear : s.releaseYear;
  for (const gap of [0, 1]) {
    const hits = same.filter(s => Math.abs(when(s) - year) === gap);
    if (hits.length) return hits.length === 1 ? hits[0] : null;
  }
  return null;
}

export function services(show, country = 'gb') {
  const seen = new Map();
  const order = Object.keys(HOW);
  const options = [...(show.streamingOptions?.[country] || [])].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  for (const o of options) {
    if (o.service?.name && !seen.has(o.service.name)) seen.set(o.service.name, { name: o.service.name, how: HOW[o.type] || o.type, link: o.link });
  }
  return [...seen.values()];
}

const reply = (body, status = 200, cache = false) => new Response(JSON.stringify(body), { status, headers: {
  'content-type': 'application/json',
  ...(cache && { 'netlify-cdn-cache-control': 'public, durable, max-age=86400', 'netlify-vary': 'query=title|year|type' })
} });

export default async req => {
  const q = new URL(req.url).searchParams;
  const title = (q.get('title') || '').trim();
  const year = Number(q.get('year'));
  const type = q.get('type') === 'tv' ? 'tv' : 'film';
  if (!title || title.length > 120 || !(year > 1870 && year < 2100)) return reply({ error: 'bad request' }, 400);
  const key = process.env.STREAMING_API_KEY;
  if (!key) return reply({ error: 'no key configured' }, 503);
  const url = 'https://api.movieofthenight.com/v4/shows/search/title?' + new URLSearchParams({ title, country: 'gb', show_type: type === 'tv' ? 'series' : 'movie' });
  try {
    const res = await fetch(url, { headers: { 'X-API-Key': key }, signal: AbortSignal.timeout(7000) });
    if (!res.ok) return reply({ error: 'availability service returned ' + res.status }, 502);
    const data = await res.json();
    const show = match(Array.isArray(data) ? data : data.shows || [], { title, year, type });
    return reply(show ? { matched: true, services: services(show) } : { matched: false }, 200, true);
  } catch {
    return reply({ error: 'availability service unreachable' }, 502);
  }
};

export const config = { path: '/api/streaming' };
