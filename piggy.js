'use strict';
/* Money Tracker – the piggy on the Wealth tab: mounting it and its sounds. It is drawn by pigscene.js (after the
   user's pictures); the older piggy-bank drawing (pigSvg) is kept below but no longer shown.
   It gets fatter as net worth grows toward the goal (state.goal, HUF) and is at its fattest at the goal.
   Happy when net worth is up on the end of last month, sad when it is down. Double tap plays its scene in place. */

const PIG_LINE = '#7A2E4F';

// Body size and where the face, ears, slot, legs and tail sit, for a pig that is f (0–1) of the way to the goal.
function pigShape(f) {
  const r = n => Math.round(n * 10) / 10;
  const rx = 58 + 30 * f, ry = 52 + 22 * f, cy = 202 - ry, fs = 0.74 + 0.26 * f;
  // The coin slot sits fully on the body: its lower end 6 px below the outline at either end.
  const sx = 164 + 0.3 * rx, half = 17 * fs, topAt = x => cy - ry * Math.sqrt(Math.max(0, 1 - ((x - 164) / rx) ** 2));
  const sy = Math.max(topAt(sx - half), topAt(sx + half)) + 6;
  const at = (x, y, ax, ay) => `translate(${r(x)} ${r(y)}) scale(${Math.round(fs * 100) / 100}) translate(${-ax} ${-ay})`;
  return {
    rx: r(rx), ry: r(ry), cy: r(cy), shadowRx: r(rx + 4),
    legF: r(164 - 0.557 * rx - 15), legB: r(164 + 0.466 * rx - 15),
    faceT: at(164 - rx, cy, 76, 128),
    earT: at(164 - 0.386 * rx, cy - 0.922 * ry + 2.3, 130, 62),
    slotT: at(sx, sy, 191, 60),
    tailT: `translate(${r(rx - 88)} ${r(cy - 128)})`,
    shineT: `translate(${r(rx - 88)} ${r(cy - ry - 54)})`,
  };
}

function pigSvg(f, mood, act) {
  const s = pigShape(Math.max(0, Math.min(1, f))), happy = mood !== 'sad', violin = act === 'violin';
  const st = `stroke="${PIG_LINE}"`;
  const leg = x => `<rect x="${x}" y="178" width="30" height="38" rx="12" fill="#F28DBA" ${st} stroke-width="4"/><rect x="${x}" y="204" width="30" height="12" rx="6" fill="#B23C72" ${st} stroke-width="4"/>`;
  const earCls = happy ? 'ear-wiggle' : 'ear-droop';
  const face = `
    <ellipse cx="146" cy="138" rx="11" ry="7" fill="#FF6F91" opacity=".5"/>
    <g class="blink">
      <ellipse cx="102" cy="108" rx="14" ry="17" fill="#fff" ${st} stroke-width="3.5"/>
      <ellipse cx="136" cy="104" rx="14" ry="17" fill="#fff" ${st} stroke-width="3.5"/>
      <circle cx="98" cy="111" r="8" fill="#2B1020"/><circle cx="132" cy="107" r="8" fill="#2B1020"/>
      <circle cx="95" cy="107" r="3" fill="#fff"/><circle cx="129" cy="103" r="3" fill="#fff"/>
      <circle cx="101" cy="115" r="1.5" fill="#fff"/><circle cx="135" cy="111" r="1.5" fill="#fff"/>
    </g>
    ${happy ? `<path d="M88 84Q100 76 112 82M124 78Q136 70 148 77" fill="none" ${st} stroke-width="4" stroke-linecap="round"/>` : `
      <path d="M87 101C90 90 112 88 117 97L117 92C110 86 92 86 87 94Z" fill="#F28DBA"/>
      <path d="M88 98Q102 91 117 98" fill="none" ${st} stroke-width="3"/>
      <path d="M121 94C124 84 146 84 151 92L151 88C144 80 126 80 121 89Z" fill="#F28DBA"/>
      <path d="M121 94Q136 86 151 92" fill="none" ${st} stroke-width="3"/>
      <path d="M90 82L112 90M148 78L127 86" fill="none" ${st} stroke-width="4" stroke-linecap="round"/>`}
    <ellipse cx="80" cy="140" rx="26" ry="19" fill="#F7A3C7" ${st} stroke-width="4"/>
    <ellipse cx="71" cy="140" rx="4.5" ry="7" fill="${PIG_LINE}"/><ellipse cx="89" cy="140" rx="4.5" ry="7" fill="${PIG_LINE}"/>
    ${happy ? `<path d="M102 160Q120 186 140 158Z" fill="${PIG_LINE}" ${st} stroke-width="3.5" stroke-linejoin="round"/><path d="M112 170Q121 164 131 169Q122 178 112 170Z" fill="#FF7EA6"/>`
      : `<path d="M104 170Q119 158 134 170" fill="none" ${st} stroke-width="4" stroke-linecap="round"/>`}
    ${violin ? `
      <path class="pig-tear" d="M97 124q-7 10 0 15q7 -5 0 -15z" fill="#6FB4E8" stroke="#2F6E9E" stroke-width="1.5"/>
      <g transform="translate(150 182) rotate(-72) scale(1.1)"><g class="pig-appear">
        <rect x="-3" y="-58" width="6" height="34" rx="2" fill="#3B2314"/><circle cx="0" cy="-60" r="5" fill="#5A3520"/>
        <ellipse cx="0" cy="-12" rx="13" ry="13" fill="#A4532A"/><ellipse cx="0" cy="12" rx="16" ry="15" fill="#A4532A"/>
        <path d="M-6 0q-3 6 0 12M6 0q3 6 0 12" fill="none" stroke="#3B2314" stroke-width="1.6"/>
        <path d="M-1.5 -56V20M1.5 -56V20" stroke="#F3E2B0" stroke-width=".8"/>
        <g class="pig-bow"><path d="M-44 4H44" stroke="#5A3520" stroke-width="3" stroke-linecap="round"/><path d="M-42 8H42" stroke="#F3EBD8" stroke-width="1.4"/></g>
      </g></g>
      <text class="pig-note" x="58" y="118" fill="#fff" ${st} stroke-width="1" font-size="20" font-weight="800">♪</text>
      <text class="pig-note" x="40" y="100" fill="#fff" ${st} stroke-width="1" font-size="16" font-weight="800" style="animation-delay:.8s">♫</text>
      <text class="pig-note" x="66" y="92" fill="#fff" ${st} stroke-width="1" font-size="14" font-weight="800" style="animation-delay:1.5s">♪</text>` : ''}`;
  const clip = 'pigclip' + Math.random().toString(36).slice(2, 7);
  return `<svg class="pig-svg" viewBox="0 0 280 230" aria-hidden="true">
    <ellipse cx="164" cy="218" rx="${s.shadowRx}" ry="8" fill="#0B2A20" opacity=".18"/>
    <g class="${act === 'oink' ? 'pig-bounce' : ''}"><g class="pig-idle">
      <g transform="${s.tailT}"><g class="pig-tail">
        <path d="M244 122c16-2 26-16 16-24-9-6-15 8-5 13 9 4 18-1 24-9" fill="none" ${st} stroke-width="9" stroke-linecap="round"/>
        <path d="M244 122c16-2 26-16 16-24-9-6-15 8-5 13 9 4 18-1 24-9" fill="none" stroke="#F28DBA" stroke-width="4" stroke-linecap="round"/>
      </g></g>
      ${leg(s.legF)}${leg(s.legB)}
      <g transform="${s.earT}"><g class="${earCls}" style="transform-origin:70% 100%"><path d="M104 74C96 54 98 36 104 28C118 36 128 52 130 66Z" fill="#E2709F" ${st} stroke-width="4" stroke-linejoin="round"/></g></g>
      <ellipse cx="164" cy="${s.cy}" rx="${s.rx}" ry="${s.ry}" fill="#F28DBA" ${st} stroke-width="4.5"/>
      <g transform="${s.shineT}"><path d="M214 76c12 8 22 20 26 32" fill="none" stroke="#fff" opacity=".55" stroke-width="7" stroke-linecap="round"/></g>
      <g transform="${s.earT}"><g class="${earCls} pig-ear2" style="transform-origin:30% 100%">
        <path d="M128 66C129 44 137 28 147 22C155 36 158 52 156 64Z" fill="#E2709F" ${st} stroke-width="4" stroke-linejoin="round"/>
        <path d="M134 61C135 47 140 37 146 33C150 43 151 53 150 61Z" fill="#F9B6D3"/>
      </g></g>
      <g transform="${s.slotT}">
        <clipPath id="${clip}"><rect x="150" y="-20" width="82" height="84"/></clipPath>
        <rect x="174" y="60" width="34" height="8" rx="4" fill="#3A1426"/>
        ${happy ? `<g clip-path="url(#${clip})"><g class="pig-coin">
          <circle cx="191" cy="42" r="22" fill="#F5B82E" stroke="#7A4A06" stroke-width="4"/><circle cx="191" cy="42" r="14" fill="#E39A17"/>
          <text x="191" y="50" fill="#FFF1C4" text-anchor="middle" font-size="21" font-weight="900">$</text></g></g>` : ''}
      </g>
      <g transform="${s.faceT}">${face}</g>
    </g></g>
    ${violin ? `<g class="pig-penny"><circle cx="36" cy="40" r="9" fill="#C77B3A"/><circle cx="36" cy="40" r="6" fill="none" stroke="#9C5A24" stroke-width="1.5"/></g>
      <g class="pig-appear"><path d="M14 180H58L53 216H19Z" fill="#B8B2A6"/><rect x="12" y="176" width="48" height="7" rx="3.5" fill="#D6D0C3"/><path d="M24 192H48" stroke="#9A9488" stroke-width="2" stroke-linecap="round"/></g>` : ''}
  </svg>`;
}

/* ---------- Sounds, made on the phone (no files) ---------- */
let pigAudio = null;
function pigCtx() {
  try {
    pigAudio = pigAudio || new (window.AudioContext || window.webkitAudioContext)();
    if (pigAudio.state === 'suspended') pigAudio.resume();
    return pigAudio;
  } catch (e) { return null; }
}
function oinkSound() {
  const c = pigCtx(); if (!c) return;
  [0, 0.32].forEach(d => {
    const t = c.currentTime + d, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(330, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.22);
    f.type = 'lowpass'; f.frequency.value = 1100; f.Q.value = 7;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    o.connect(f); f.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.3);
  });
}
function violinSound(withClink = true) {
  const c = pigCtx(); if (!c) return;
  const beat = 0.55, song = [[659.3, 1], [587.3, 0.5], [523.3, 0.5], [493.9, 1], [440, 1.5], [523.3, 0.5], [493.9, 0.5], [440, 0.5], [415.3, 1], [440, 2]];
  let t = c.currentTime + 0.3;
  for (const [hz, b] of song) {
    const len = b * beat, o = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.value = hz;
    lfo.frequency.value = 5.5; lg.gain.value = hz * 0.008; lfo.connect(lg); lg.connect(o.frequency);
    f.type = 'lowpass'; f.frequency.value = 1900;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.13, t + 0.12); g.gain.setValueAtTime(0.11, t + len - 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.1);
    o.connect(f); f.connect(g); g.connect(c.destination);
    o.start(t); lfo.start(t); o.stop(t + len + 0.15); lfo.stop(t + len + 0.15);
    t += len;
  }
  if (!withClink) return;
  const k = c.currentTime + 3.2; // the penny lands in the cup
  for (const hz of [2400, 3600]) {
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.value = hz; g.gain.setValueAtTime(0.12, k); g.gain.exponentialRampToValueAtTime(0.0001, k + 0.35);
    o.connect(g); g.connect(c.destination); o.start(k); o.stop(k + 0.4);
  }
}

/* ---------- Dollar rain over the whole screen ---------- */
function dollarRain(ms = 5000) {
  if (document.querySelector('.rain')) return;
  const box = document.createElement('div');
  box.className = 'rain'; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = Array.from({ length: 44 }, (_, i) => {
    const bill = i % 3 !== 0;
    return `<span class="${bill ? 'bill' : 'coin'}" style="left:${i * 23 % 96}%;animation-duration:${2 + (i * 7 % 12) / 10}s;animation-delay:${(i * 13 % 20) / 10}s;--rot:${(i * 47 % 70) - 35}deg">$</span>`;
  }).join('');
  document.body.appendChild(box);
  setTimeout(() => { box.classList.add('done'); setTimeout(() => box.remove(), 600); }, ms);
}

/* ---------- The piggy on the page ---------- */
// el: the box to draw in. f: 0–1 of the goal. mood: 'happy' | 'sad'.
function mountPiggy(el, f, mood) {
  let playing = false, last = 0;
  const happy = mood !== 'sad';
  const draw = () => { el.innerHTML = pigSceneSvg(f, mood); };
  const later = (ms, fn) => setTimeout(() => { if (el.isConnected) fn(); }, ms);
  const perform = () => {
    if (playing) return;
    playing = true; draw();
    el.querySelector('svg').classList.add('ps-play');
    if (happy) { later(1000, oinkSound); engineSound(2.9); later(3300, () => dollarRain(4600)); }
    else { violinSound(false); [1.6, 3.3, 5].forEach(s => clinkSound(s + 0.75)); }
    later(happy ? 7800 : 7000, () => { playing = false; el.classList.add('ps-back'); draw(); later(500, () => el.classList.remove('ps-back')); });
  };
  el.onclick = () => { const now = Date.now(); if (now - last < 400) { last = 0; perform(); } else last = now; };
  el.ondblclick = e => e.preventDefault();
  draw();
}
