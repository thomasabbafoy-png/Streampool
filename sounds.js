const packs = [
  ['arena', 'Arena', 'Bell, buzzer, and a crowd.'],
  ['cinema', 'Cinema', 'Whoosh, impact, and a swell.'],
  ['arcade', 'Retro arcade', 'Blips and a power-up.'],
  ['gameshow', 'Game show', 'Ding, buzzer, applause.'],
  ['current', 'Current', 'The sounds in Rumble Pool now.']
];
const cues = [
  ['tick', 'Tick'],
  ['final', 'Final tick'],
  ['entrance', 'Entrance'],
  ['surprise', 'Surprise'],
  ['elimination', 'Elimination'],
  ['winner', 'Winner'],
  ['confirm', 'Sound on']
];
const root = document.getElementById('packs');
const silent = new Audio('sounds/silent.ogg');
silent.preload = 'auto';
let toastShown = false;

function toast() {
  if (toastShown) return;
  toastShown = true;
  const node = document.createElement('div');
  node.className = 'sound-toast';
  node.setAttribute('role', 'status');
  node.textContent = 'Tap again to enable sound';
  document.body.appendChild(node);
  setTimeout(() => { if (node.isConnected) node.remove(); }, 3200);
}

function unlock() {
  silent.volume = 0;
  const pending = silent.play();
  const pause = () => { silent.pause(); try { silent.currentTime = 0; } catch {} };
  if (pending && pending.then) pending.then(pause).catch(() => toast());
  else pause();
}

function playFile(src) {
  unlock();
  const el = new Audio(src);
  el.volume = 1;
  const pending = el.play();
  if (pending && pending.catch) pending.catch(() => toast());
}

function sequence(pack) {
  const steps = ['tick', 'tick', 'tick', 'entrance', 'elimination', 'winner'];
  unlock();
  steps.forEach((cue, i) => {
    setTimeout(() => playFile('sounds/' + pack + '/' + cue + '.ogg'), i * 520);
  });
}

packs.forEach(([id, title, blurb]) => {
  const section = document.createElement('section');
  section.className = 'pack';
  const heading = document.createElement('h2');
  heading.textContent = title;
  const note = document.createElement('p');
  note.textContent = blurb;
  const grid = document.createElement('div');
  grid.className = 'cue-grid';
  cues.forEach(([cue, label]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cue';
    btn.textContent = label;
    btn.addEventListener('click', () => playFile('sounds/' + id + '/' + cue + '.ogg'));
    grid.appendChild(btn);
  });
  const seq = document.createElement('button');
  seq.type = 'button';
  seq.className = 'sequence';
  seq.textContent = 'Play sequence';
  seq.addEventListener('click', () => sequence(id));
  section.append(heading, note, grid, seq);
  root.appendChild(section);
});
