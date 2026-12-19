'use strict';
/* Money Tracker – the piggy's two scenes, played over the screen when you double tap the pig on the Wealth tab.
   Happy (net worth up on the end of last month, so closer to the goal): the pig in a pinstripe suit puts on
   sunglasses, lights a cigar, oinks, jumps into a red convertible where two lady pigs wait in the back, and they drive
   off while dollars rain down. Sad: the pig sits by a brick wall at night in a beanie and a patched coat, crying,
   playing the violin; coins drop into the top hat in front of him, next to a "Will oink for coins" sign.
   Everything is drawn here (SVG + CSS animation in style.css, sounds made on the phone): no picture files.
   Tap anywhere to close. */

const PS_LINE = '#6E3440', PS_SKIN = '#F6B0BC', PS_SKIN2 = '#EE93A6';

// A pig's head around 0,0 (radius 40). kind: 'boss' (sunglasses, cigar), 'lady' (scarf, cat-eye glasses on top),
// 'sad' (big wet eyes, worried brows, tears).
function psHead(kind, scarf = '#F4D35E') {
  const st = `stroke="${PS_LINE}" stroke-width="2.6" stroke-linejoin="round"`;
  const ear = s => `<g transform="scale(${s} 1)"><path d="M-14 -30Q-30 -62 -44 -50Q-46 -30 -32 -16Z" fill="${PS_SKIN2}" ${st}/><path d="M-18 -30Q-30 -50 -38 -46Q-39 -33 -30 -22Z" fill="#F9C9D2"/></g>`;
  const eyes = kind === 'sad'
    ? `<ellipse cx="-15" cy="-6" rx="9" ry="11" fill="#fff" ${st}/><ellipse cx="15" cy="-6" rx="9" ry="11" fill="#fff" ${st}/>
       <circle cx="-14" cy="-9" r="5.5" fill="#2B1418"/><circle cx="16" cy="-9" r="5.5" fill="#2B1418"/>
       <circle cx="-12" cy="-12" r="2" fill="#fff"/><circle cx="18" cy="-12" r="2" fill="#fff"/>
       <path d="M-9 -4Q-15 -1 -21 -4M9 -4Q15 -1 21 -4" fill="none" stroke="#9FD3F2" stroke-width="2.4" stroke-linecap="round"/>
       <path d="M-26 -18L-8 -26M8 -26L26 -18" stroke="${PS_LINE}" stroke-width="3.2" stroke-linecap="round"/>`
    : `<ellipse cx="-15" cy="-6" rx="7" ry="8.5" fill="#fff" ${st}/><ellipse cx="15" cy="-6" rx="7" ry="8.5" fill="#fff" ${st}/>
       <circle cx="-14" cy="-6" r="4.2" fill="#2B1418"/><circle cx="16" cy="-6" r="4.2" fill="#2B1418"/>
       <circle cx="-12.5" cy="-8" r="1.5" fill="#fff"/><circle cx="17.5" cy="-8" r="1.5" fill="#fff"/>
       ${kind === 'lady' ? `<path d="M-22 -11l-4 -4M-20 -14l-2 -5M22 -11l4 -4M20 -14l2 -5" stroke="${PS_LINE}" stroke-width="2" stroke-linecap="round"/>` : ''}`;
  const mouth = kind === 'sad'
    ? `<path d="M-9 33Q0 27 9 33" fill="none" stroke="${PS_LINE}" stroke-width="3" stroke-linecap="round"/>`
    : `<path d="M-14 26Q0 44 14 26Z" fill="#8E2B3C" ${st}/><path d="M-7 33Q0 38 7 33Q0 30 -7 33Z" fill="#FF8FA8"/>`;
  return `${ear(1)}${ear(-1)}
    <ellipse cx="0" cy="0" rx="40" ry="37" fill="${PS_SKIN}" ${st}/>
    ${kind === 'lady' ? `<path d="M-41 2Q-46 -44 0 -45Q46 -44 41 2Q30 -22 0 -24Q-30 -22 -41 2Z" fill="${scarf}" ${st}/>
      <g fill="#fff" opacity=".85"><circle cx="-22" cy="-30" r="3"/><circle cx="-6" cy="-36" r="3"/><circle cx="10" cy="-35" r="3"/><circle cx="25" cy="-28" r="3"/><circle cx="2" cy="-28" r="2.5"/></g>
      <g transform="translate(0 -24)"><path d="M-30 -2Q-26 -12 -6 -8L-4 4Q-18 10 -28 4Z" fill="#2E2A30"/><path d="M30 -2Q26 -12 6 -8L4 4Q18 10 28 4Z" fill="#2E2A30"/><path d="M-6 -5Q0 -8 6 -5" fill="none" stroke="#C99A2E" stroke-width="2.4"/></g>` : ''}
    <ellipse cx="-26" cy="12" rx="8" ry="5.5" fill="#FF7E98" opacity=".45"/><ellipse cx="26" cy="12" rx="8" ry="5.5" fill="#FF7E98" opacity=".45"/>
    ${eyes}
    <ellipse cx="0" cy="12" rx="16" ry="11" fill="${PS_SKIN2}" ${st}/>
    <ellipse cx="-5.5" cy="12" rx="2.8" ry="4.4" fill="${PS_LINE}"/><ellipse cx="5.5" cy="12" rx="2.8" ry="4.4" fill="${PS_LINE}"/>
    ${mouth}
    ${kind === 'sad' ? `<g class="ps-tear"><path d="M-21 4q-5 8 0 12q5 -4 0 -12z" fill="#8FD0F5" stroke="#3F86B8" stroke-width="1.2"/></g>
      <g class="ps-tear ps-tear2"><path d="M21 4q-5 8 0 12q5 -4 0 -12z" fill="#8FD0F5" stroke="#3F86B8" stroke-width="1.2"/></g>
      <path d="M-42 -14Q-44 -50 0 -52Q44 -50 42 -14Q30 -24 0 -25Q-30 -24 -42 -14Z" fill="#6B6B3A" stroke="${PS_LINE}" stroke-width="2.6"/>
      <path d="M-42 -14Q0 -30 42 -14L42 -6Q0 -22 -42 -6Z" fill="#57572E" stroke="${PS_LINE}" stroke-width="2.2"/>
      <path d="M-28 -40l6 6M-8 -46l2 8M14 -44l-2 8M30 -36l-6 6" stroke="#4A4A26" stroke-width="2"/>` : ''}`;
}

/* ---------- Happy: off in the red convertible ---------- */
function happySceneSvg() {
  const palm = (x, h, s) => `<g transform="translate(${x} ${205 - h}) scale(${s})"><path d="M0 0Q-6 ${h / 2} 2 ${h}" fill="none" stroke="#8B6A44" stroke-width="7" stroke-linecap="round"/>
    <g fill="#3E8E4E">${[-150, -110, -60, -20, 20, 70].map(a => `<path d="M0 0Q${Math.round(Math.cos(a * Math.PI / 180) * 26)} ${Math.round(Math.sin(a * Math.PI / 180) * 26) - 8} ${Math.round(Math.cos(a * Math.PI / 180) * 44)} ${Math.round(Math.sin(a * Math.PI / 180) * 44) + 10}Q${Math.round(Math.cos(a * Math.PI / 180) * 22)} ${Math.round(Math.sin(a * Math.PI / 180) * 22) + 4} 0 0Z"/>`).join('')}</g></g>`;
  const wheel = x => `<g transform="translate(${x} 246)"><circle r="25" fill="#3A1212"/><circle r="21" fill="#2B2B2E"/><circle r="15" fill="#D9DCE0" stroke="#8C9096" stroke-width="2"/>
    <g class="ps-wheel">${[0, 30, 60, 90, 120, 150].map(a => `<path d="M0 0L${Math.round(Math.cos(a * Math.PI / 180) * 14 * 10) / 10} ${Math.round(Math.sin(a * Math.PI / 180) * 14 * 10) / 10}M0 0L${-Math.round(Math.cos(a * Math.PI / 180) * 14 * 10) / 10} ${-Math.round(Math.sin(a * Math.PI / 180) * 14 * 10) / 10}" stroke="#8C9096" stroke-width="1.4"/>`).join('')}<circle r="4.5" fill="#B9BDC3" stroke="#6E7278" stroke-width="1.5"/></g></g>`;
  const lady = (x, y, scarf, delay) => `<g transform="translate(${x} ${y}) scale(.42)">
    <g class="ps-wave" style="animation-delay:${delay}s"><path d="M34 30Q58 4 56 -22" fill="none" stroke="${PS_LINE}" stroke-width="13" stroke-linecap="round"/><path d="M34 30Q58 4 56 -22" fill="none" stroke="${PS_SKIN}" stroke-width="8" stroke-linecap="round"/><ellipse cx="56" cy="-26" rx="7" ry="6" fill="#7A4A3A"/></g>
    ${psHead('lady', scarf)}</g>`;
  // Pinstripe suit, gold tie: the boss, head at 0,0 (radius 24 after scaling)
  const boss = `<g class="ps-boss">
    <g transform="translate(0 0)">
      <path d="M-16 74L-18 94M14 74L16 94" stroke="#2A2A33" stroke-width="13" stroke-linecap="round"/>
      <ellipse cx="-19" cy="96" rx="9" ry="5" fill="#6A3B2E"/><ellipse cx="17" cy="96" rx="9" ry="5" fill="#6A3B2E"/>
      <path d="M-30 30Q-36 58 -26 78Q0 88 26 78Q36 58 30 30Q16 18 0 18Q-16 18 -30 30Z" fill="#2E2E38" stroke="#17171D" stroke-width="2.4"/>
      <path d="M-18 26V80M-8 22V84M2 22V84M12 22V82M22 26V78" stroke="#4C4C5A" stroke-width="1.2"/>
      <path d="M-10 20L0 44L10 20Z" fill="#fff"/><path d="M-3 24L3 24L4 46L0 52L-4 46Z" fill="#E2B53A" stroke="#9A7417" stroke-width="1"/>
      <g class="ps-arm"><path d="M28 32Q44 46 40 62" fill="none" stroke="#2E2E38" stroke-width="11" stroke-linecap="round"/><ellipse cx="40" cy="66" rx="6" ry="5" fill="#7A4A3A"/></g>
      <path d="M-28 32Q-42 48 -36 62" fill="none" stroke="#2E2E38" stroke-width="11" stroke-linecap="round"/><ellipse cx="-36" cy="66" rx="6" ry="5" fill="#7A4A3A"/>
      <g transform="scale(.6)">${psHead('boss')}</g>
      <g class="ps-glasses"><g transform="scale(.6)"><path d="M-29 -14H-3L-5 0Q-8 8 -17 8Q-27 8 -29 -2Z" fill="#2B2320" stroke="#C99A2E" stroke-width="2"/><path d="M29 -14H3L5 0Q8 8 17 8Q27 8 29 -2Z" fill="#2B2320" stroke="#C99A2E" stroke-width="2"/><path d="M-3 -11Q0 -14 3 -11" fill="none" stroke="#C99A2E" stroke-width="2"/><path d="M-24 -10l6 0M8 -10l6 0" stroke="#fff" stroke-width="2" opacity=".5"/></g></g>
      <g class="ps-cigar"><rect x="6" y="15" width="22" height="5.5" rx="2.5" fill="#7B4A26" transform="rotate(-12 6 18)"/><circle cx="28" cy="13" r="2.8" fill="#FF8A2B"/>
        <g fill="#E8E8EC"><circle class="ps-smoke" cx="30" cy="8" r="3.5"/><circle class="ps-smoke" cx="30" cy="8" r="4.5" style="animation-delay:.7s"/><circle class="ps-smoke" cx="30" cy="8" r="3.8" style="animation-delay:1.4s"/></g></g>
    </g></g>`;
  return `<svg class="ps-svg" viewBox="0 0 400 300" role="img" aria-label="${esc(L('The piggy drives off in a red convertible while money rains down'))}">
    <defs><linearGradient id="psSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8FCBEA"/><stop offset="1" stop-color="#E8F5FA"/></linearGradient></defs>
    <rect width="400" height="300" fill="url(#psSky)"/>
    <g fill="#fff" opacity=".9"><ellipse cx="70" cy="46" rx="34" ry="12"/><ellipse cx="92" cy="38" rx="22" ry="12"/><ellipse cx="300" cy="34" rx="40" ry="13"/><ellipse cx="326" cy="26" rx="24" ry="12"/></g>
    <g><rect x="0" y="120" width="70" height="90" fill="#F1C9A5"/><rect x="62" y="140" width="60" height="70" fill="#E6D7B8"/><rect x="250" y="128" width="64" height="82" fill="#CFE3D3"/><rect x="306" y="104" width="94" height="106" fill="#F0D2B0"/>
      <g fill="#8DB3C9" opacity=".8">${[[10, 134], [36, 134], [10, 166], [36, 166], [74, 154], [98, 154], [262, 142], [286, 142], [320, 120], [350, 120], [376, 120], [320, 156], [350, 156], [376, 156]].map(([x, y]) => `<rect x="${x}" y="${y}" width="14" height="18" rx="2"/>`).join('')}</g>
      <path d="M0 186H70M306 188H400" stroke="#D9725A" stroke-width="9"/></g>
    ${palm(150, 96, 1)}${palm(228, 80, .85)}${palm(386, 110, 1.05)}
    <rect y="205" width="400" height="18" fill="#D8CCB6"/><rect y="223" width="400" height="77" fill="#8B8E93"/><path d="M0 262H400" stroke="#F1F1F1" stroke-width="3" stroke-dasharray="22 18"/>
    <g class="ps-scene-car"><g transform="translate(118 10)"><g class="ps-drive"><g class="ps-shake">
      <g class="ps-exhaust" fill="#D7D7DC"><circle cx="2" cy="238" r="6"/><circle cx="-10" cy="232" r="8"/><circle cx="-24" cy="226" r="10"/></g>
      <rect x="48" y="182" width="50" height="26" rx="9" fill="#E8DAB4" stroke="#B9A57A" stroke-width="2"/>
      ${lady(62, 182, '#F4D35E', 0)}${lady(90, 178, '#E8556B', .35)}
      <rect x="120" y="180" width="30" height="28" rx="8" fill="#E8DAB4" stroke="#B9A57A" stroke-width="2"/>
      <g transform="translate(-50 170)"><clipPath id="psSeat"><path d="M-250 -270H450V74H58V230H-250Z"/></clipPath><g clip-path="url(#psSeat)">${boss}</g></g>
      <path d="M8 236Q6 214 32 210L118 206Q150 198 172 204L224 208Q246 210 250 226L250 238Q250 248 240 248L18 248Q8 248 8 236Z" fill="#D7262E" stroke="#7E1015" stroke-width="2.6"/>
      <path d="M14 226H244" stroke="#F04A4F" stroke-width="3" opacity=".7"/><path d="M106 210V246M170 206V246" stroke="#8F151B" stroke-width="2"/>
      <path d="M176 204L188 176L193 178L183 206Z" fill="#BFE6F5" opacity=".75" stroke="#B9BDC3" stroke-width="2"/>
      <ellipse cx="166" cy="196" rx="3" ry="9" fill="#2B2B2E"/>
      <circle cx="244" cy="220" r="6" fill="#FFF3B0" stroke="#B9BDC3" stroke-width="2"/><rect x="8" y="216" width="6" height="8" rx="2" fill="#FF5A5A"/>
      <path d="M4 244H30M230 244H254" stroke="#C9CDD2" stroke-width="5" stroke-linecap="round"/>
      ${wheel(60)}${wheel(204)}
    </g></g></g></g>
    <text class="ps-oink" x="58" y="120" font-size="18" font-weight="900" fill="#fff" stroke="${PS_LINE}" stroke-width="4" paint-order="stroke">${esc(L('Oink oink!'))}</text>
  </svg>`;
}

/* ---------- Sad: busking by the wall ---------- */
function sadSceneSvg() {
  const bricks = [];
  for (let r = 0; r < 12; r++) for (let c = -1; c < 11; c++) bricks.push(`<rect x="${c * 30 + (r % 2) * 15}" y="${r * 18}" width="28" height="16" rx="1.5" fill="${['#9A5138', '#8E4A33', '#A35A3E', '#874431'][(r * 7 + c * 3) % 4]}"/>`);
  const cobbles = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 14; c++) cobbles.push(`<ellipse cx="${c * 30 + (r % 2) * 15 + 6}" cy="${252 + r * 13}" rx="13" ry="5.5" fill="${['#77736D', '#6A665F', '#807B73'][(r + c) % 3]}"/>`);
  const coin = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="7" ry="3.2" fill="#F3C443" stroke="#A97A12" stroke-width="1.2"/>`;
  return `<svg class="ps-svg" viewBox="0 0 400 300" role="img" aria-label="${esc(L('The piggy plays a sad tune on the violin for coins'))}">
    <defs><linearGradient id="psNight" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1E2540"/><stop offset="1" stop-color="#3B4668"/></linearGradient>
      <radialGradient id="psGlow"><stop offset="0" stop-color="#FFE7A3" stop-opacity=".75"/><stop offset="1" stop-color="#FFE7A3" stop-opacity="0"/></radialGradient>
      <clipPath id="psWall"><rect width="300" height="216"/></clipPath></defs>
    <rect width="400" height="300" fill="url(#psNight)"/>
    <g fill="#2A3150"><rect x="306" y="90" width="44" height="126"/><rect x="346" y="60" width="54" height="156"/></g>
    <g fill="#E9C46A" opacity=".7"><rect x="314" y="110" width="9" height="12"/><rect x="358" y="80" width="9" height="12"/><rect x="378" y="120" width="9" height="12"/></g>
    <g clip-path="url(#psWall)"><rect width="300" height="216" fill="#6E3527"/>${bricks.join('')}</g>
    <rect x="296" y="0" width="6" height="216" fill="#5B2C20"/>
    <circle class="ps-flicker" cx="270" cy="70" r="70" fill="url(#psGlow)"/>
    <path d="M300 52H282Q276 52 276 58" fill="none" stroke="#2A2A2A" stroke-width="3"/>
    <path d="M262 58H278L274 84H266Z" fill="#FFE08A" stroke="#2A2A2A" stroke-width="2.4"/><path d="M260 58L270 48L280 58Z" fill="#2A2A2A"/>
    <rect y="214" width="400" height="30" fill="#9B958B"/><path d="M0 214H400" stroke="#B7B1A6" stroke-width="3"/>
    <rect y="244" width="400" height="56" fill="#5E5A55"/>${cobbles.join('')}
    <g transform="translate(118 0)">
      <path d="M-36 230Q-60 222 -54 196Q-50 150 -8 146Q40 146 46 196Q50 226 30 232Z" fill="#7A5733" stroke="${PS_LINE}" stroke-width="2.6"/>
      <path d="M-40 196l14 -3 3 14 -14 3Z" fill="#8F6B3E" stroke="#4E3820" stroke-width="1.4" stroke-dasharray="3 2"/><path d="M20 212l14 -2 2 12 -14 2Z" fill="#65482A" stroke="#4E3820" stroke-width="1.4" stroke-dasharray="3 2"/>
      <ellipse cx="-26" cy="236" rx="18" ry="9" fill="${PS_SKIN}" stroke="${PS_LINE}" stroke-width="2.4"/><ellipse cx="26" cy="236" rx="18" ry="9" fill="${PS_SKIN}" stroke="${PS_LINE}" stroke-width="2.4"/>
      <ellipse cx="-40" cy="236" rx="7" ry="8" fill="#6A3B2E"/><ellipse cx="40" cy="236" rx="7" ry="8" fill="#6A3B2E"/>
      <path d="M-56 226q-14 -2 -10 -10q6 -4 6 4" fill="none" stroke="${PS_SKIN2}" stroke-width="4" stroke-linecap="round"/>
      <g transform="translate(0 112)">${psHead('sad')}</g>
      <g transform="translate(40 168) rotate(-28)">
        <path d="M-26 -14Q-30 -26 -16 -24Q-10 -30 0 -24Q10 -30 16 -24Q30 -26 26 -14Q30 -2 22 4Q30 14 18 20Q10 26 0 20Q-10 26 -18 20Q-30 14 -22 4Q-30 -2 -26 -14Z" fill="#B5612C" stroke="#5A2E12" stroke-width="2" transform="rotate(90)"/>
        <path d="M-4 -6q-3 6 0 12M4 -6q3 6 0 12" fill="none" stroke="#3B2314" stroke-width="1.6" transform="rotate(90)"/>
        <rect x="24" y="-3" width="40" height="6" rx="2" fill="#3B2314"/><path d="M64 -5q10 -4 8 5q-2 6 -8 3" fill="#5A3520" stroke="#3B2314" stroke-width="1.4"/>
        <path d="M-22 -1.5H64M-22 1.5H64" stroke="#F3E2B0" stroke-width=".7"/>
      </g>
      <g transform="translate(44 176) rotate(56)"><g class="ps-bow"><path d="M-30 0H52" stroke="#5A3520" stroke-width="3" stroke-linecap="round"/><path d="M-28 4H50" stroke="#F3EBD8" stroke-width="1.2"/></g></g>
      <path d="M-30 168Q-14 190 18 174" fill="none" stroke="#7A5733" stroke-width="14" stroke-linecap="round"/><ellipse cx="20" cy="172" rx="7" ry="6" fill="#6A3B2E"/>
      <path d="M36 150Q60 156 70 168" fill="none" stroke="#7A5733" stroke-width="14" stroke-linecap="round"/><ellipse cx="72" cy="170" rx="7" ry="6" fill="#6A3B2E"/>
    </g>
    <g fill="#fff" stroke="${PS_LINE}" stroke-width="1" font-weight="800"><text class="ps-note" x="196" y="126" font-size="22">♪</text><text class="ps-note" x="214" y="112" font-size="18" style="animation-delay:.9s">♫</text><text class="ps-note" x="200" y="100" font-size="16" style="animation-delay:1.7s">♪</text></g>
    <g transform="translate(236 0)">
      <ellipse cx="0" cy="262" rx="34" ry="10" fill="#1B1B20" stroke="#000" stroke-width="2"/>
      <path d="M-24 262L-20 290H20L24 262Z" fill="#26262C" stroke="#000" stroke-width="2"/><path d="M-22 276H22" stroke="#6B2030" stroke-width="5"/>
      <ellipse cx="0" cy="262" rx="26" ry="6.5" fill="#0D0D10"/>
      ${coin(-8, 261)}${coin(6, 259)}
      <g class="ps-coin">${coin(0, 260)}</g><g class="ps-coin" style="animation-delay:3.3s">${coin(-5, 262)}</g><g class="ps-coin" style="animation-delay:5s">${coin(9, 262)}</g>
      ${coin(30, 284)}${coin(-38, 290)}
    </g>
    <g transform="translate(330 252) rotate(-6)"><rect x="-44" y="-26" width="88" height="52" rx="3" fill="#C8A26B" stroke="#7E5E33" stroke-width="2"/>
      <text x="0" y="-4" text-anchor="middle" font-size="13" font-weight="800" fill="#3A2A18">${esc(L('WILL OINK'))}</text><text x="0" y="14" text-anchor="middle" font-size="13" font-weight="800" fill="#3A2A18">${esc(L('FOR COINS'))}</text></g>
  </svg>`;
}

/* ---------- Sounds for the scenes ---------- */
function engineSound(at = 0) {
  const c = pigCtx(); if (!c) return;
  const t = c.currentTime + at;
  for (const [type, mul, vol] of [['sawtooth', 1, 0.16], ['square', 2.02, 0.05]]) {
    const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(38 * mul, t); o.frequency.exponentialRampToValueAtTime(95 * mul, t + 0.5); o.frequency.exponentialRampToValueAtTime(55 * mul, t + 0.9);
    o.frequency.exponentialRampToValueAtTime(140 * mul, t + 2.6);
    f.type = 'lowpass'; f.frequency.value = 700;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.15); g.gain.setValueAtTime(vol, t + 2.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    o.connect(f); f.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 3.3);
  }
}
function clinkSound(at) {
  const c = pigCtx(); if (!c) return;
  const k = c.currentTime + at;
  for (const hz of [2400, 3600]) {
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.value = hz; g.gain.setValueAtTime(0.12, k); g.gain.exponentialRampToValueAtTime(0.0001, k + 0.35);
    o.connect(g); g.connect(c.destination); o.start(k); o.stop(k + 0.4);
  }
}

/* ---------- Playing a scene over the screen ---------- */
let pigSceneOpen = null;
function playPigScene(mood, onEnd) {
  if (pigSceneOpen) return;
  const happy = mood !== 'sad', box = document.createElement('div');
  box.className = 'pigstage ' + (happy ? 'ps-happy' : 'ps-sad');
  box.innerHTML = `<div class="pigscene">${happy ? happySceneSvg() : sadSceneSvg()}</div><p class="pigstage-hint">${esc(L('Tap to close'))}</p>`;
  document.body.appendChild(box);
  const timers = [];
  const close = () => {
    if (!pigSceneOpen) return;
    pigSceneOpen = null; timers.forEach(clearTimeout);
    box.classList.add('done'); setTimeout(() => box.remove(), 400);
    const r = document.querySelector('.rain'); if (r) { r.classList.add('done'); setTimeout(() => r.remove(), 600); }
    if (onEnd) onEnd();
  };
  pigSceneOpen = close;
  box.onclick = close;
  if (happy) {
    timers.push(setTimeout(oinkSound, 1000));
    engineSound(2.9);
    timers.push(setTimeout(() => dollarRain(4600), 3300));
    timers.push(setTimeout(close, 8200));
  } else {
    violinSound(false);
    [1.6, 3.3, 5].forEach(s => clinkSound(s + 0.75));
    timers.push(setTimeout(close, 7600));
  }
}
