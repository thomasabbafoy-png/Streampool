// Shared Cinema-pack playback for Elimination Pool and Rumble Pool.
(function () {
  const KEY = 'sp-sound';
  const OLD_KEY = 'sp-rumble-sound';
  const CUES = ['tick', 'final', 'entrance', 'surprise', 'elimination', 'winner', 'confirm'];
  let on = false;
  let primed = false;
  let toastShown = false;
  let silent = null;
  const players = {};

  function readOn() {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved === 'on' || saved === 'off') return saved === 'on';
      return localStorage.getItem(OLD_KEY) === 'on';
    } catch { return false; }
  }

  function writeOn(value) {
    try { localStorage.setItem(KEY, value ? 'on' : 'off'); } catch {}
  }

  function prefersMp3() {
    const probe = document.createElement('audio');
    const ogg = probe.canPlayType('audio/ogg; codecs="vorbis"');
    return ogg !== 'probably' && ogg !== 'maybe';
  }

  function makeAudio(base) {
    const el = document.createElement('audio');
    el.preload = 'auto';
    const ogg = document.createElement('source');
    ogg.src = base + '.ogg';
    ogg.type = 'audio/ogg';
    const mp3 = document.createElement('source');
    mp3.src = base + '.mp3';
    mp3.type = 'audio/mpeg';
    if (prefersMp3()) el.append(mp3, ogg);
    else el.append(ogg, mp3);
    return el;
  }

  function toast() {
    if (toastShown) return;
    toastShown = true;
    const node = document.createElement('div');
    node.className = 'rumble-toast';
    node.setAttribute('role', 'status');
    node.textContent = 'Tap again to enable sound';
    document.body.appendChild(node);
    setTimeout(() => { if (node.isConnected) node.remove(); }, 3200);
  }

  function unlock() {
    if (primed || !silent) return;
    silent.volume = 0;
    let pending;
    try { pending = silent.play(); }
    catch { toast(); return; }
    primed = true;
    const pause = () => { silent.pause(); try { silent.currentTime = 0; } catch {} };
    if (pending && pending.then) pending.then(pause).catch(() => { primed = false; toast(); });
    else pause();
  }

  function play(name) {
    if (!on) return;
    const el = players[name];
    if (!el) return;
    try { el.currentTime = 0; } catch {}
    el.volume = 1;
    let pending;
    try { pending = el.play(); }
    catch { toast(); return; }
    if (pending && pending.catch) pending.catch(() => toast());
  }

  function sync() {
    document.querySelectorAll('[data-sound-toggle]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(on));
      btn.textContent = on ? 'Sound on' : 'Sound off';
      btn.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
    });
  }

  function setOn(value, beep) {
    on = !!value;
    writeOn(on);
    sync();
    if (!on || !beep) return;
    unlock();
    play('confirm');
  }

  function init() {
    silent = makeAudio('sounds/silent');
    CUES.forEach(name => { players[name] = makeAudio('sounds/cinema/' + name); });
    on = readOn();
    document.querySelectorAll('[data-sound-toggle]').forEach(btn => {
      btn.addEventListener('click', () => setOn(!on, !on));
    });
    document.querySelectorAll('[data-sound-test]').forEach(btn => {
      btn.addEventListener('click', () => setOn(true, true));
    });
    sync();
  }

  init();
  window.PoolSound = {
    unlock,
    play,
    setOn,
    isOn: () => on
  };
})();
