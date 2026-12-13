// Saves UK availability for every title in data.json to streaming.json, within the free quota.
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { match, services } from './netlify/functions/streaming.mjs';

const PER_RUN = 300, PER_MONTH = 600;           // leaves about 400 of 1,000 for winner lookups
const key = process.env.STREAMING_API_KEY;
if (!key) throw new Error('Add the STREAMING_API_KEY secret in GitHub');
const data = JSON.parse(readFileSync('data.json', 'utf8'));
const titles = (Array.isArray(data) ? data : data.titles).filter(t => t.year);
const out = existsSync('streaming.json') ? JSON.parse(readFileSync('streaming.json', 'utf8')) : { titles: {} };
const month = new Date().toISOString().slice(0, 7);
if (out.month !== month) Object.assign(out, { month, calls: 0 });
const id = t => [t.type, t.year, t.title].join('|');
const due = titles.filter(t => !(Date.now() - out.titles[id(t)]?.at < 27 * 864e5));
let done = 0, failures = 0;

for (const t of due) {
  if (done >= PER_RUN || out.calls >= PER_MONTH || failures >= 5) break;
  const url = 'https://api.movieofthenight.com/v4/shows/search/title?' + new URLSearchParams({ title: t.title, country: 'gb', show_type: t.type === 'tv' ? 'series' : 'movie' });
  out.calls++;
  try {
    const res = await fetch(url, { headers: { 'X-API-Key': key }, signal: AbortSignal.timeout(15000) });
    if ([401, 403, 429].includes(res.status)) { console.log('Stopping: the service returned ' + res.status); process.exitCode = 1; break; }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const body = await res.json();
    const show = match(Array.isArray(body) ? body : body.shows || [], t);
    out.titles[id(t)] = { at: Date.now(), services: show ? services(show) : null };
    done++; failures = 0;
  } catch (e) { failures++; console.log(t.title + ': ' + e.message); }
  await new Promise(r => setTimeout(r, 1500));
}
out.updated = new Date().toISOString();
writeFileSync('streaming.json', JSON.stringify(out));
const all = Object.values(out.titles);
console.log(`Checked ${done} now. Saved ${all.length} of ${titles.length}; ${all.filter(x => x.services).length} matched. Calls this month by this job: ${out.calls}.`);
