{
const root = document.documentElement, $ = id => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)');

// Hero: private messages set as a speech bubble, blurred except under the lens.
const words = ["Don't tell Mum", 'I got the job', 'Door code 4471', 'He proposed', 'Delete this', 'Is she still there?', "I'm handing in my notice", 'Call me, not here', 'It was me', 'Two pink lines', 'Not at work', 'We need to talk', 'Under the blue pot', 'I miss you', "She doesn't know yet", 'Say nothing', 'Results came back', 'Who else knows?', 'I said yes', 'Bring cash', "It's a surprise", 'Burn the list', 'Still awake?', 'I love you', "Don't look now", 'He is right behind me', 'Ask for a raise', 'Wrong chat, sorry'];
const inks = ['#f4f3ea', '#f4f3ea', '#8fd6a3', '#b9d4ee', '#f4f3ea', '#8fd6a3', '#b9d4ee', '#f3d84b', '#f4f3ea', '#8fd6a3', '#f0a9c4'];
const hero = $('top'), field = $('field'), ctx = field.getContext('2d');
const make = () => document.createElement('canvas');
let W, H, D, dim, sharp, soft, lens, spot, home;

function build() {
  W = hero.clientWidth; H = hero.clientHeight; D = Math.min(devicePixelRatio || 1, 2);
  const phone = W <= 700, size = phone ? 13 : Math.max(14, Math.min(18, W / 92)), line = size * 1.42;
  field.width = W * D; field.height = H * D;
  const layer = () => { const c = make(); c.width = field.width; c.height = field.height; const g = c.getContext('2d'); g.scale(D, D); g.font = `${size}px "DM Mono", Menlo, monospace`; g.textBaseline = 'middle'; return [c, g]; };
  let gd, gs;
  [dim, gd] = layer(); [sharp, gs] = layer(); [lens] = layer();
  const cw = gd.measureText('m').width;
  const b = phone ? { x: W * .66, y: H * .8, a: W * .6, b: H * .125 } : { x: W * .79, y: H * .585, a: W * .36, b: H * .27 };
  // Superellipse body plus a tail that hooks down to the left.
  const inside = (x, y) => {
    const u = (x - b.x) / b.a, v = (y - b.y) / b.b;
    if (Math.abs(u) ** 2.7 + Math.abs(v) ** 2.7 < 1) return true;
    const t = (v - .55) / .8;
    return t > 0 && t < 1 && u > -.72 - t * .24 && u < -.12 - t * .8;
  };
  // Keep the backdrop words clear of anything meant to be read.
  const box = hero.getBoundingClientRect(), keep = [...hero.querySelectorAll('.say > *, figcaption, .note')].map(e => e.getBoundingClientRect()).map(q => [q.left - box.left < W * .12 ? -99 : q.left - box.left - 10, q.top - box.top - line * .6, q.right - box.left > W * .9 || phone ? W + 99 : q.right - box.left + 10, q.bottom - box.top + line * .6]);
  const clear = (x, y) => y > 64 && !keep.some(k => x > k[0] && x < k[2] && y > k[1] && y < k[3]);
  let n = 0, seed = 7, last = [];
  const pick = list => list[(seed = (seed * 48271) % 2147483647) % list.length];
  for (let y = line / 2, r = 0; y < H; y += line, r++) {
    let x = -((r * 7) % 11) * cw;
    while (x < W) {
      let w; do w = pick(words); while (last.includes(w));
      last = [w, ...last].slice(0, 9);
      const ink = pick(inks);
      const wide = w.length * cw, faint = Math.sin(n * 2.4 + r) > -.25 && [0, .25, .5, .75, 1].every(f => clear(x + wide * f, y));
      for (const ch of w) {
        if (ch !== ' ') {
          if (inside(x + cw / 2, y) && clear(x + cw / 2, y)) { gs.fillStyle = ink; gs.fillText(ch, x, y); }
          else if (faint) { gd.fillStyle = 'rgba(143,214,163,.15)'; gd.fillText(ch, x, y); }
        }
        x += cw;
      }
      x += cw * 3; n++;
    }
  }
  // Blur once, by filter where canvas has it and by shrinking where it does not.
  soft = make(); soft.width = field.width; soft.height = field.height;
  const g = soft.getContext('2d');
  if ('filter' in g) { g.filter = `blur(${size * .2 * D}px)`; g.drawImage(sharp, 0, 0); }
  else {
    const s = make(), k = size * .28 * D; s.width = field.width / k; s.height = field.height / k;
    s.getContext('2d').drawImage(sharp, 0, 0, s.width, s.height); g.drawImage(s, 0, 0, soft.width, soft.height);
  }
  home = phone ? { x: W * .6, y: H * .79, r: W * .34 } : { x: W * .73, y: H * .57, r: Math.min(W * .2, 330) };
  spot = { ...home }; paint();
}
function paint() {
  const mask = (c, inner, outer) => { const m = c.createRadialGradient(spot.x * D, spot.y * D, spot.r * D * .7, spot.x * D, spot.y * D, spot.r * D); m.addColorStop(0, inner); m.addColorStop(1, outer); c.fillStyle = m; };
  const l = lens.getContext('2d'); l.setTransform(1, 0, 0, 1, 0, 0);
  const cut = (img, inner, outer) => {
    l.globalCompositeOperation = 'copy'; l.drawImage(img, 0, 0);
    l.globalCompositeOperation = 'destination-in'; mask(l, inner, outer); l.fillRect(0, 0, lens.width, lens.height);
    ctx.drawImage(lens, 0, 0);
  };
  ctx.clearRect(0, 0, field.width, field.height);
  ctx.drawImage(dim, 0, 0);
  cut(soft, 'transparent', '#000'); cut(sharp, '#000', 'transparent');
}

// Eyes: a shaded eye printed as rings around the pupil.
const frag = `#version 300 es
precision highp float; uniform vec2 size, look; uniform float open; out vec4 o;
float n(vec2 p){ return sin(p.x*1.7+sin(p.y*2.3))*sin(p.y*1.9+sin(p.x*1.3)); }
void main(){
  vec2 p = (gl_FragCoord.xy*2.-size)/size.x; p.y += .12;
  float x = p.x/1.04, k = max(0., 1.-x*x);
  float low = -.40*pow(k,.72), up = mix(low+.035, .47*pow(k,.62), open);
  vec2 c = vec2(look.x*.2, .02+look.y*.09);
  float lum;
  if (p.y<up && p.y>low && k>0.) {
    float d = length(p-c), a = atan(p.y-c.y, p.x-c.x);
    lum = .97 - .28*smoothstep(.55,1.,abs(x));
    if (d<.38) lum = .5+.16*sin(a*23.+sin(a*7.)*2.) + .22*smoothstep(.3,.18,d);
    lum = mix(lum, .1, smoothstep(.035,.0,abs(d-.375)));
    lum = mix(lum, .0, smoothstep(.18,.16,d));
    lum = mix(lum, 1., smoothstep(.075,.055,length(p-c-vec2(-.12,.14))));
    lum *= mix(.35, 1., smoothstep(0.,.2,up-p.y));
  } else {
    lum = .80 - .2*p.x*p.x + .05*n(p*3.);
    float over = p.y-up, crease = .15+.05*open;
    if (over>0.) {
      lum -= .5*exp(-pow((over-crease)/.035,2.))*smoothstep(1.15,.7,abs(p.x));
      lum -= .22*smoothstep(crease+.32,crease,over)*step(crease,over);
      lum += .12*smoothstep(crease,.04,over)*(1.-open);
    }
    float under = low-p.y;
    if (under>0.) lum -= .26*exp(-pow((under-.17)/.09,2.))*smoothstep(1.1,.2,abs(p.x));
    float brow = p.y-(.86-.17*p.x*p.x+.1*p.x)-.03*(1.-open);
    lum -= .72*smoothstep(.13,.05,abs(brow+.02*sin(p.x*60.+brow*30.)))*smoothstep(1.2,.8,abs(p.x));
  }
  float edge = mix(low, up, open)+.012, lash = p.y-edge;
  lum = mix(lum, .02, smoothstep(.05,.02,abs(lash))*step(abs(x),1.));
  // Lashes fan up when open, down when shut.
  float dir = mix(-1.,1.,open), len = lash*dir;
  float f = abs(fract((p.x*(1.-.35*len))*13.)-.5);
  if (len>0. && abs(x)<.97) lum = mix(lum, .04, smoothstep(.2,.1,f+len*.75)*step(len,.2));
  float r = length(p-c)*size.x/2./max(size.x/92., 3.4) + .16*n(p*9.);
  float duty = clamp(1.-lum, .1, .95), w = fwidth(r);
  float ink = smoothstep(duty*.5+w*.6, duty*.5-w*.6, abs(fract(r)-.5));
  o = vec4(mix(vec3(.945,.945,.92), vec3(.11,.30,.69), ink), 1.);
}`;
const eyes = [...document.querySelectorAll('.eye')].map(el => {
  const gl = el.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true }); if (!gl) return null;
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;gl_Position=vec4(p,0,1);}'], [gl.FRAGMENT_SHADER, frag]]) {
    const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h);
  }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
  gl.useProgram(p);
  const u = k => gl.getUniformLocation(p, k), uSize = u('size'), uLook = u('look'), uOpen = u('open');
  return { el, open: +el.dataset.open, look: [-.15, 0], draw() {
    const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(el.clientWidth * d), h = Math.round(el.clientHeight * d);
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
    gl.viewport(0, 0, w, h); gl.uniform2f(uSize, w, h); gl.uniform2f(uLook, ...this.look); gl.uniform1f(uOpen, this.open); gl.drawArrays(gl.TRIANGLES, 0, 3);
  } };
}).filter(Boolean);
const eye = eyes.find(e => e.open);

// The lens makes one slow pass, then follows the pointer. Nothing runs while idle.
let aim = null, raf = 0;
const begin = performance.now(), PASS = still.matches ? 0 : 4800;
function tick(now) {
  raf = 0;
  const t = (now - begin) / PASS;
  let to = aim;
  if (!to && t < 1) { const s = Math.sin(t * Math.PI * 2) * (1 - t); to = { x: home.x + s * W * .13, y: home.y - s * H * .1 }; }
  if (!to) to = home;
  const e = still.matches ? 1 : .2, dx = to.x - spot.x, dy = to.y - spot.y;
  spot.x += dx * e; spot.y += dy * e; paint();
  if (eye) {
    const a = eye.el.getBoundingClientRect(), b = hero.getBoundingClientRect();
    const lx = (spot.x - (a.left - b.left + a.width / 2)) / W, ly = (a.top - b.top + a.height / 2 - spot.y) / H;
    eye.look = [Math.max(-1, Math.min(1, lx * 1.7)), Math.max(-1, Math.min(1, ly * 1.7))]; eye.draw();
  }
  if ((!aim && t < 1) || Math.abs(dx) + Math.abs(dy) > .5) wake();
}
const wake = () => { raf ||= requestAnimationFrame(tick); };
hero.addEventListener('pointermove', e => { const b = hero.getBoundingClientRect(); aim = { x: e.clientX - b.left, y: e.clientY - b.top }; wake(); });
hero.addEventListener('pointerleave', () => { aim = { x: home.x, y: home.y }; wake(); });


// Settings demo: a pretend chat app with the same controls as the extension.
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const chats = [
  { name: 'Odette Marlow', c: '#e8542b', time: '9:41', last: 'I said yes!!', log: ['Are you at your desk? Is anyone behind you?', '>Always. Go on.', 'He proposed. On the ferry.', '#', 'I said yes!!', '>I am crying in an open plan office'] },
  { name: 'Uncle Bram', c: '#1b8f4c', time: '9:12', last: 'Do not tell your mother', log: ['I have bought a boat', '>You get seasick', 'A small boat', '>Does Mum know?', 'Do not tell your mother'] },
  { name: 'Flat 9', c: '#1c4db0', time: '8:55', last: 'Who ate my leftovers?', log: ['Who ate my leftovers?', '>Which ones', 'The ones with my NAME on', '>Then no idea', 'I am checking the bins'] },
  { name: 'Ravi Penhale', c: '#141513', time: 'Mon', last: 'Interview went well', log: ['Interview went well', '>Tell me everything', 'They asked when I can start', '>Does your boss know?', 'He sits right behind me'] },
  { name: 'Dr Solberg', c: '#8a6414', time: 'Sun', last: 'Your results are back', log: ['Your results are back', 'All clear. Nothing to worry about.', '>Thank you. Really.'] },
];
const win = $('win'), list = $('list'), msgs = $('msgs');
const bubble = (t, fresh) => {
  const mine = t[0] === '>', b = el('div', { className: 'bub' + (mine ? ' me' : '') + (fresh ? ' new' : ''), tabIndex: 0 });
  const s = el('span', { textContent: t === '#' ? '' : mine ? t.slice(1) : t });
  s.dataset.r = t === '#' ? 'media' : 'messages'; if (t === '#') s.className = 'pic';
  b.append(s); return b;
};
const show = i => {
  const c = chats[i]; [...list.children].forEach((r, n) => r.setAttribute('aria-current', n === i));
  $('whoName').textContent = c.name; $('whoFace').style.setProperty('--c', c.c);
  msgs.replaceChildren(...c.log.map(t => bubble(t))); msgs.scrollTop = 1e5; msgs.chat = c;
};
chats.forEach((c, i) => {
  const face = el('span', { className: 'face' }); face.dataset.r = 'photos'; face.style.setProperty('--c', c.c);
  const b = el('b', { textContent: c.name }), m = el('small', { textContent: c.last }); b.dataset.r = 'names'; m.dataset.r = 'previews';
  const r = el('button', { type: 'button', className: 'row' }, face, b, el('time', { textContent: c.time }), m);
  r.setAttribute('aria-label', 'Open chat with ' + c.name); r.addEventListener('click', () => show(i)); list.append(r);
});
show(0);
$('compose').addEventListener('submit', e => {
  e.preventDefault(); const t = $('reply').value.trim(); if (!t) return;
  msgs.chat.log.push('>' + t); msgs.append(bubble('>' + t, true)); msgs.scrollTop = 1e5; $('reply').value = '';
});
for (const [id, label] of [['messages', 'Messages'], ['previews', 'Chat previews'], ['names', 'Names'], ['photos', 'Profile photos'], ['media', 'Photos, video and files'], ['composer', 'What you type']]) {
  const box = el('input', { type: 'checkbox', checked: true, id: 'r-' + id });
  box.addEventListener('change', () => win.classList.toggle('no-' + id, !box.checked));
  $('rules').append(el('label', {}, box, el('span', { textContent: label })));
}
$('on').addEventListener('change', e => win.classList.toggle('off', !e.target.checked));
$('peek').addEventListener('change', e => win.classList.toggle('peek', e.target.checked));
const setBlur = () => { win.style.setProperty('--b', $('blur').value + 'px'); $('out').value = $('blur').value + ' px'; };
$('blur').addEventListener('input', setBlur); setBlur();

// Poster art, printed as halftone dots and as ordered dither.
const S = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const fit = id => { const c = $(id), d = Math.min(devicePixelRatio || 1, 2), w = c.clientWidth, h = c.clientHeight; c.width = w * d; c.height = h * d; const g = c.getContext('2d'); g.scale(d, d); return [g, w, h]; };
const face = (x, y) => {
  const e = (cx, cy, rx, ry) => Math.hypot((x - cx) / rx, (y - cy) / ry);
  let v = .1 + .12 * S(-1, 1, y);
  if (y > .5) { const sh = .92 * Math.sqrt(Math.max(0, 1 - ((y - 1.32) / .82) ** 2)); if (Math.abs(x) < sh + .05) v = .82; }
  if (e(0, .5, .2, .36) < 1) v = .5 + .25 * S(-.1, .2, x);
  if (e(.02, -.3, .52, .6) < 1) v = .95;
  const f = e(0, -.1, .39, .54);
  if (f < 1 && y > -.42 + .28 * Math.abs(x + .12)) {
    v = .12 + .5 * S(-.05, .42, x) + .2 * S(.7, 1, f);
    for (const s of [-1, 1]) { v += .75 * S(1, .5, e(s * .16, -.14, .085, .04)); v += .6 * S(1, .4, e(s * .165, -.25, .12, .03)); }
    v += .3 * S(1, .2, e(.05, .02, .05, .16)) + .7 * S(1, .4, e(0, .2, .13, .035)) + .2 * S(1, .2, e(0, .29, .1, .04));
  }
  return Math.min(1, v);
};
const bayer = (x, y) => { let v = 0; for (let i = 0; i < 3; i++) { const a = x >> i & 1, b = y >> i & 1; v = v * 4 + ((a ^ b) * 2 + b); } return (v + .5) / 64; };
function art() {
  let [g, w, h] = fit('portrait'); g.fillStyle = '#141513';
  const st = Math.max(5.5, w / 74), co = Math.cos(.5), si = Math.sin(.5), R = Math.hypot(w, h) / st;
  for (let i = -R; i < R; i++) for (let j = -R; j < R; j++) {
    const x = w / 2 + (i * co - j * si) * st, y = h / 2 + (i * si + j * co) * st;
    if (x < -st || y < -st || x > w + st || y > h + st) continue;
    g.beginPath(); g.arc(x, y, Math.sqrt(face((x - w / 2) / h * 2.05, (y - h * .54) / h * 2.05)) * st * .66, 0, 7); g.fill();
  }
  [g, w, h] = fit('scene'); g.fillStyle = '#1c4db0';
  const q = 5, nx = Math.ceil(w / q), ny = Math.ceil(h / q);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = i / nx, y = j / ny, a = .5 + .13 * Math.sin(x * 5 + .6) + .025 * Math.sin(x * 21), b = .7 + .1 * Math.sin(x * 4 + 3.4), s = Math.hypot((x - .68) * w / h, y - .27);
    let v = .62 - y * .95;
    if (s < .15) v = 0; else if (s < .22) v *= .4;
    if (y > a) v = .5 + (y - a) * .9 - .35 * S(.2, .7, x) + .2 * S(.85, 1, x);
    if (y > b) v = .97 - .4 * S(.0, .25, y - b) * S(.7, .2, x);
    if (v > bayer(i, j)) g.fillRect(i * q, j * q, q - .7, q - .7);
  }
}

// The draft types itself while its poster is on screen.
const lines = ['I think I’m going to quit on Friday', 'Nobody else knows about this yet', 'Actually, can I call you instead?'];
let row = 0, at = lines[0].length, step = 1, timer = 0, seen = false;
const type = () => {
  clearTimeout(timer); if (!seen || still.matches) return;
  at += step; $('typed').textContent = lines[row].slice(0, at);
  let wait = step > 0 ? 62 : 24;
  if (at >= lines[row].length) { step = -1; wait = 2400; } else if (at <= 0) { step = 1; row = (row + 1) % lines.length; wait = 400; }
  timer = setTimeout(type, wait);
};
new IntersectionObserver(([e]) => { seen = e.isIntersecting; type(); }).observe($('typed').parentElement);

// Panic: the real shortcut, on this page.
const caps = [...document.querySelectorAll('.cap')], back = $('back');
const panic = on => { root.classList.toggle('shush', on); back.hidden = !on; $('page').inert = on; if (on) back.focus({ preventScroll: true }); else caps[2].focus({ preventScroll: true }); };
caps.forEach(c => c.addEventListener('click', () => panic(true)));
back.addEventListener('click', () => panic(false));
const press = (e, down) => { const k = { Alt: 0, Shift: 1 }[e.key] ?? (e.code === 'KeyZ' ? 2 : -1); if (k > -1) caps[k].classList.toggle('down', down); };
addEventListener('keydown', e => {
  press(e, true);
  if (e.altKey && e.shiftKey && e.code === 'KeyZ' && !e.repeat) { e.preventDefault(); panic(back.hidden); }
  if (e.key === 'Escape' && !back.hidden) panic(false);
});
addEventListener('keyup', e => press(e, false));
addEventListener('blur', () => caps.forEach(c => c.classList.remove('down')));

// Any site: off until the pretend permission is allowed.
const sites = [
  { tab: 'Email', host: 'mail.example', title: 'Inbox', rows: [['Tenancy: notice to leave', '8:20'], ['Your payslip for December', '7:58'], ['Re: that thing we discussed', 'Sun'], ['Booking confirmed, one guest', 'Sat'], ['You have been shortlisted', 'Fri']] },
  { tab: 'Bank', host: 'bank.example', title: '£1,204.17', rows: [['Corner shop', '-£6.40'], ['Rent', '-£890.00'], ['Jeweller, deposit', '-£250.00'], ['Salary', '+£2,310.00'], ['Late night kebab', '-£9.50']] },
  { tab: 'Notes', host: 'notes.example', title: 'Things I will not say', rows: [['The speech is too long', 'Mon'], ['I scratched the car', 'Sun'], ['Ideas for leaving early', 'Sat'], ['Names we both like', 'Thu'], ['Present for Odette', 'Wed']] },
];
const tabs = document.querySelector('.tabs'), siteOn = $('siteOn'), ask = $('ask'), body = $('siteBody');
let open = 0;
const site = i => {
  open = i; const s = sites[i];
  [...tabs.children].forEach((t, n) => { t.setAttribute('aria-selected', n === i); t.tabIndex = n === i ? 0 : -1; });
  $('host').textContent = $('askHost').textContent = s.host; siteOn.checked = !!s.on; ask.hidden = true; body.classList.toggle('ink', !!s.on);
  body.setAttribute('aria-label', s.tab);
  body.replaceChildren(el('h4', { textContent: s.title }), ...s.rows.map(([a, b]) => el('div', {}, el('p', { textContent: a }), el('span', { textContent: b }))));
};
sites.forEach((s, i) => { const t = el('button', { type: 'button', textContent: s.tab }); t.setAttribute('role', 'tab'); t.addEventListener('click', () => site(i)); tabs.append(t); });
tabs.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { site((open + d + sites.length) % sites.length); tabs.children[open].focus(); } });
siteOn.addEventListener('change', () => { if (siteOn.checked) { siteOn.checked = false; ask.hidden = false; $('allow').focus({ preventScroll: true }); } else { sites[open].on = false; site(open); } });
$('allow').addEventListener('click', () => { sites[open].on = true; site(open); siteOn.focus({ preventScroll: true }); });
$('deny').addEventListener('click', () => { ask.hidden = true; siteOn.focus({ preventScroll: true }); });
site(0);

// Install
const picks = [...document.querySelectorAll('.pick button')];
const pickBrowser = b => { picks.forEach(p => p.setAttribute('aria-pressed', p.dataset.b === b)); document.querySelectorAll('[data-for]').forEach(p => { p.hidden = p.dataset.for !== b; }); };
picks.forEach(p => p.addEventListener('click', () => pickBrowser(p.dataset.b)));
if (/Firefox\//.test(navigator.userAgent)) pickBrowser('firefox');
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('cmd').textContent); $('copy').textContent = 'Copied'; }
  catch { getSelection().selectAllChildren($('cmd')); $('copy').textContent = 'Selected'; }
  setTimeout(() => { $('copy').textContent = 'Copy'; }, 1800);
});

// The bar, the mark that watches the pointer, and headings that come into focus.
const bar = $('bar'), iris = document.querySelector('.iris');
const onScroll = () => bar.classList.toggle('solid', scrollY > 24); addEventListener('scroll', onScroll, { passive: true }); onScroll();
addEventListener('pointermove', e => {
  const b = iris.ownerSVGElement.getBoundingClientRect(), x = e.clientX - b.x - b.width / 2, y = e.clientY - b.y - b.height / 2, n = Math.hypot(x, y) || 1, k = Math.min(1, n / 200) * 11;
  iris.setAttribute('cx', 50 + x / n * k); iris.setAttribute('cy', 50 + Math.max(-.2, y / n) * k);
}, { passive: true });
if (!still.matches) {
  setInterval(() => { if (document.hidden) return; bar.classList.add('blink'); setTimeout(() => bar.classList.remove('blink'), 170); }, 5200);
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -12% 0px' });
  document.querySelectorAll('h2').forEach(h => { if (h.getBoundingClientRect().top > innerHeight) { h.classList.add('pull'); io.observe(h); } });
}

const start = () => { build(); art(); eyes.forEach(e => e.draw()); wake(); };
new ResizeObserver(() => { if (hero.clientWidth !== W || hero.clientHeight !== H) { aim = null; start(); } else eyes.forEach(e => e.draw()); }).observe(hero);
document.fonts.load('16px "DM Mono"').then(start, start);
}
