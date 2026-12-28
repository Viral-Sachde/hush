{
const root = document.documentElement, $ = id => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)');

// Demo controls
const sw = $('sw'), blur = $('blur'), out = $('out');
const setBlur = () => { root.style.setProperty('--blur', blur.value + 'px'); out.value = blur.value + ' px'; };
blur.addEventListener('input', setBlur); setBlur();
sw.addEventListener('click', () => {
  const on = sw.getAttribute('aria-checked') !== 'true';
  sw.setAttribute('aria-checked', on); root.classList.toggle('off', !on);
});

// Hero: private messages set as a speech bubble, blurred except under the lens.
const words = ["Don't tell Mum", 'I got the job', 'Door code 4471', 'He proposed', 'Delete this', 'Is she still there?', "I'm handing in my notice", 'Call me, not here', 'It was me', 'Two pink lines', 'Not at work', 'We need to talk', 'Under the blue pot', 'I miss you', "She doesn't know yet", 'Say nothing', 'Results came back', 'Who else knows?', 'I said yes', 'Bring cash', "It's a surprise", 'Burn the list', 'Still awake?', 'I love you', "Don't look now", 'He is right behind me', 'Ask for a raise', 'Wrong chat, sorry'];
const inks = ['#f4f3ea', '#f4f3ea', '#8fd6a3', '#b9d4ee', '#f4f3ea', '#8fd6a3', '#b9d4ee', '#f3d84b', '#f4f3ea', '#8fd6a3', '#f0a9c4'];
const hero = $('hero'), field = $('field'), ctx = field.getContext('2d');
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
  let n = 0, seed = 7, last = [];
  const pick = list => list[(seed = (seed * 48271) % 2147483647) % list.length];
  for (let y = line / 2, r = 0; y < H; y += line, r++) {
    let x = -((r * 7) % 11) * cw;
    while (x < W) {
      let w; do w = pick(words); while (last.includes(w));
      last = [w, ...last].slice(0, 9);
      const ink = pick(inks);
      const faint = Math.sin(n * 2.4 + r) > -.25;
      for (const ch of w) {
        if (ch !== ' ') {
          if (inside(x + cw / 2, y)) { gs.fillStyle = ink; gs.fillText(ch, x, y); }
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

const start = () => { build(); eyes.forEach(e => e.draw()); wake(); };
new ResizeObserver(() => { if (hero.clientWidth !== W || hero.clientHeight !== H) { aim = null; start(); } else eyes.forEach(e => e.draw()); }).observe(hero);
document.fonts.load('16px "DM Mono"').then(start, start);
}
