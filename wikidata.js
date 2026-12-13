// Data provider: the only file that knows about Wikidata. Interface: searchPeople(), filmography(), enrichPosters().
(function(root){
const API='https://www.wikidata.org/w/api.php', UA='StreamPool/5.3 (https://streampool.netlify.app)';
const TTL=7*864e5, mem=new Map(); let queue=Promise.resolve();
const store={get(k){try{const v=mem.get(k)||JSON.parse(root.localStorage.getItem('sdx:'+k));return v&&Date.now()-v.t<TTL?v.d:null}catch{return mem.get(k)?.d||null}},
 set(k,d){const v={t:Date.now(),d};mem.set(k,v);try{root.localStorage.setItem('sdx:'+k,JSON.stringify(v))}catch{}}};

// One request at a time, per Wikimedia etiquette, with a snappy 10s timeout.
function api(params,base=API){const run=async()=>{
  const headers={'Api-User-Agent':UA}; if(typeof window==='undefined')headers['User-Agent']=UA;
  const r=await fetch(base+'?'+new URLSearchParams({format:'json',origin:'*',...params}),{headers,signal:AbortSignal.timeout(10000)});
  if(r.status===429)throw new Error('Wikidata is rate limiting requests. Wait a moment and try again.');
  if(!r.ok)throw new Error('Wikidata returned HTTP '+r.status);
  const j=await r.json(); if(j.error)throw new Error(j.error.info); return j;};
 const p=queue.then(run); queue=p.catch(()=>{}); return p;}

async function entities(ids,props){const out={};ids=[...new Set(ids)];
 for(let i=0;i<ids.length;i+=50)Object.assign(out,(await api({action:'wbgetentities',ids:ids.slice(i,i+50).join('|'),props,languages:'en|mul'})).entities);
 return out;}

const text=(e,f='labels')=>e?.[f]?.en?.value||e?.[f]?.mul?.value||'';
const claims=(e,p)=>(e?.claims?.[p]||[]).filter(c=>c.rank!=='deprecated'&&c.mainsnak.datavalue);
const ids=(e,p)=>claims(e,p).map(c=>c.mainsnak.datavalue.value.id);
const qual=(c,p)=>c.qualifiers?.[p]?.[0]?.datavalue?.value;
const yearOf=v=>v&&v.precision>=9?Number(v.time.slice(1,5)):null;
const firstYear=(e,p)=>{const y=claims(e,p).map(c=>yearOf(c.mainsnak.datavalue.value)).filter(Boolean);return y.length?Math.min(...y):null};
const orgOf=n=>/academy award/i.test(n)?'Academy Awards':/bafta|british academy/i.test(n)?'BAFTA':/golden globe/i.test(n)?'Golden Globes':/primetime emmy/i.test(n)?'Primetime Emmy Awards':/emmy/i.test(n)?'Other Emmy Awards':'Other awards';
const typeOf=names=>{const s=names.join(' | ').toLowerCase();return /episode|season|festival|award/.test(s)?null:/television film|\bfilm\b(?! series)/.test(s)?'film':/television|miniseries|(web|animated|anime|drama) series/.test(s)?'tv':null};

async function searchPeople(q){const key='actor:'+q.toLowerCase(),hit=store.get(key);if(hit)return hit;
 const found=(await api({action:'wbsearchentities',search:q,language:'en',uselang:'en',type:'item',limit:10})).search||[];
 const full=found.length?await entities(found.map(x=>x.id),'claims'):{};
 const humans=found.filter(x=>ids(full[x.id],'P31').includes('Q5'));
 const jobs=await entities(humans.flatMap(x=>ids(full[x.id],'P106')),'labels');
 const people=humans.filter(x=>ids(full[x.id],'P106').some(j=>/\b(actor|actress|comedian)\b/i.test(text(jobs[j])))).map(x=>({id:x.id,name:x.label,description:x.description||'No description'}));
 store.set(key,people);return people;}

// Titles featuring ALL the given people (on-screen cast P161 or voice cast P725).
const filmography=(ids,opts={})=>titlesFor(ids.map(id=>`haswbstatement:P161=${id}|P725=${id}`).join(' '),ids,opts.max||50,opts);
const searchTitles=(q,opts={})=>titlesFor(q.replace(/[:"]/g,' '),[],opts.max||50,opts);
const titlesForAward=(id,opts={})=>titlesFor(`haswbstatement:P166=${id}|P1411=${id}`,[],opts.max||50,opts);

async function awardCategories(q){
 const key='acat:'+q.toLowerCase(),hit=store.get(key);if(hit)return hit;
 const j=await api({action:'wbsearchentities',search:q,language:'en',uselang:'en',type:'item',limit:10});
 const res=(j.search||[]).filter(x=>/award|prize|emmy|bafta|golden globe/i.test(x.label)).map(x=>({id:x.id,name:x.label,description:x.description||''}));
 store.set(key,res);return res;}

async function titlesFor(srsearch,personIds,max=50,opts={}){
 const skipPosters=Boolean(opts.skipPosters);
 const key='f4:'+max+':'+(skipPosters?'np:':'p:')+srsearch,hit=store.get(key);if(hit)return hit;
 let found=[],offset=0,total=0;
 do{
  const lim=Math.min(50,max-found.length);
  const j=await api({action:'query',list:'search',srsearch,srnamespace:0,srlimit:lim,sroffset:offset,srinfo:'totalhits',srprop:''});
  found.push(...j.query.search.map(x=>x.title));total=j.query.searchinfo.totalhits;offset=j.continue?.sroffset;
 }while(offset&&found.length<max);

 const works=await entities(found,'labels|descriptions|claims');
 const people=await entities(personIds,'claims');
 // Awards recorded on the work, plus those on a selected person marked "for work" (P1686).
 const raw={}; const add=(wid,c,status,who)=>(raw[wid]||=[]).push({c,status,who});
 for(const [p,status] of [['P166','Won'],['P1411','Nominated']]){
  for(const id of found)claims(works[id],p).forEach(c=>add(id,c,status,null));
  for(const pid of personIds)claims(people[pid],p).forEach(c=>{const w=qual(c,'P1686')?.id;if(works[w])add(w,c,status,pid)});}
 const all=Object.values(raw).flat();
 const ceremonies=await entities(all.map(a=>qual(a.c,'P805')?.id).filter(Boolean),'claims');
 const need=[...found.flatMap(id=>[...ids(works[id],'P31'),...ids(works[id],'P136'),...ids(works[id],'P364'),...ids(works[id],'P161').slice(0,8),...ids(works[id],'P57').slice(0,3)]),...all.map(a=>a.c.mainsnak.datavalue.value.id),...all.map(a=>a.who).filter(Boolean)];
 const names=await entities(need,'labels'), name=id=>text(names[id])||id;
 let excluded=0;
 const titles=found.map(id=>{const w=works[id],type=typeOf(ids(w,'P31').map(name));if(!type){excluded++;return null}
  const instanceNames=ids(w,'P31').map(name);
  const genreNames=ids(w,'P136').map(name);
  const languages=ids(w,'P364').map(name).filter(Boolean);
  const isForeign=languages.length>0 && languages.some(language=>!/^english$/i.test(language));
  const isAnimated=instanceNames.some(n=>/animated/i.test(n)) || genreNames.some(n=>/animation|anime/i.test(n));
  const list=(raw[id]||[]).map(({c,status,who})=>{const category=name(c.mainsnak.datavalue.value.id);
   return {category,org:orgOf(category),status,recipient:who?name(who):'',year:yearOf(qual(c,'P585'))||firstYear(ceremonies[qual(c,'P805')?.id],'P585')}});
  // Merge duplicates; a win supersedes the matching nomination. Undated copies fold into dated ones.
  list.sort((a,b)=>(b.status==='Won')-(a.status==='Won')||!!b.year-!!a.year);
  const awards=[];for(const a of list){const same=awards.find(b=>b.category===a.category&&(!a.year||b.year===a.year)&&(!a.recipient||!b.recipient||a.recipient===b.recipient));
   if(same)same.recipient||=a.recipient;else awards.push(a);}
  const posterFile=claims(w,'P3383')[0]?.mainsnak.datavalue.value||'';
  const cast=ids(w,'P161').slice(0,8).map(name).filter(Boolean);
  const directors=ids(w,'P57').slice(0,3).map(name).filter(Boolean);
  return {id,type,title:text(w)||id,description:text(w,'descriptions'),year:firstYear(w,type==='tv'?'P580':'P577')||firstYear(w,type==='tv'?'P577':'P580'),genres:genreNames,people:cast,cast,directors,awards,languages,isForeign,isAnimated,posterFile};
 }).filter(Boolean);

 if(!skipPosters) await enrichPosters(titles);
 const result={titles,excluded,truncated:total>found.length};store.set(key,result);return result;}

// Fetch Wikimedia Commons posters ONLY for the passed list of titles (e.g., the 3 dealt cards).
async function enrichPosters(titles){
 const need=titles.filter(t=>!t.poster&&t.posterFile);
 const files=[...new Set(need.map(t=>t.posterFile))], found={};
 if(!files.length)return titles;
 try{
  for(let i=0;i<files.length;i+=50){
   const j=await api({action:'query',titles:files.slice(i,i+50).map(f=>'File:'+f).join('|'),prop:'imageinfo',iiprop:'url|extmetadata',iiurlwidth:400},'https://commons.wikimedia.org/w/api.php');
   for(const page of Object.values(j.query.pages||{})){
    const info=page.imageinfo?.[0],m=info?.extmetadata,licence=m?.LicenseShortName?.value||'';
    if(!/^(public domain|pd\b|cc0|cc by(-sa)? )/i.test(licence))continue;
    found[page.title.replace(/^File:/,'')]={src:info.thumburl,page:info.descriptionurl,licence,author:(m.Artist?.value||'').replace(/<[^>]*>/g,'').trim().slice(0,80)};
   }
  }
 }catch{} // Title cards are used if Commons is unavailable.
 need.forEach(t=>{const p=found[t.posterFile];if(p)t.poster=p;});
 return titles;}

const provider={searchPeople,filmography,searchTitles,titlesForAward,awardCategories,enrichPosters};
if(typeof module!=='undefined')module.exports=provider;else root.catalogueProvider=provider;
})(typeof window!=='undefined'?window:globalThis);
