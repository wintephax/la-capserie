// La capserie — physique du lancer de capsule (pure, en mètres, y vers le haut).
// La bouteille est à l'origine, posée sur le sol (y = 0).
(function (root) {
  const G = 9.81;
  const BOTTLE = {
    // profil (rayon en fonction de la hauteur) d'une bouteille de bière 33 cl
    profile: [[0, 0.029], [0.004, 0.031], [0.135, 0.031], [0.165, 0.026], [0.19, 0.016], [0.205, 0.0135], [0.225, 0.0135], [0.228, 0.0145], [0.232, 0.0135]],
    height: 0.232,
  };
  const CAP = { r: 0.0145, h: 0.006 };
  const CAP_Y = BOTTLE.height + CAP.h / 2; // centre de la capsule cible
  let KP = 1.15, BMIN = 1.7;
  let VERT = 0.8; // aplatissement de la zone de contact (hauteur / largeur)

  const V_POP = 0.8;
  const SHAKE_Y = 0.1, SHAKE_V = 3.2; // choc dans le verre qui peut faire tomber la capsule : hauteur (m) et vitesse (m/s) minimales // vitesse verticale (m/s) à partir de laquelle la capsule posée saute du goulot

  function segAt(y) {
    const p = BOTTLE.profile;
    for (let i = 1; i < p.length; i++) if (y <= p[i][0]) return i;
    return p.length - 1;
  }
  function bottleRadiusAt(y) {
    if (y < 0 || y > BOTTLE.height) return -1;
    const p = BOTTLE.profile, i = segAt(y);
    const t = (y - p[i - 1][0]) / (p[i][0] - p[i - 1][0] || 1);
    return p[i - 1][1] + t * (p[i][1] - p[i - 1][1]);
  }
  // pente du verre (variation du rayon avec la hauteur) : sert à orienter le rebond sur l'épaule ou le goulot
  function bottleSlopeAt(y) {
    const p = BOTTLE.profile, i = segAt(Math.max(0, Math.min(BOTTLE.height, y)));
    return (p[i][1] - p[i - 1][1]) / (p[i][0] - p[i - 1][0] || 1e-6);
  }

  // Choc entre la capsule lancée (vitesse v) et la capsule posée sur le goulot.
  // n : normale au point de contact, de la capsule posée vers la capsule lancée.
  // slide : vitesse horizontale minimale (m/s) pour que la capsule posée quitte le goulot.
  // Renvoie la vitesse u prise par la capsule posée, la vitesse de la lancée après le choc, et le type de choc.
  function capImpact(v, n, slide) {
    const speed = Math.hypot(v[0], v[1], v[2]);
    const vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
    const an = Math.max(0, -vn);                      // vitesse d'approche le long de la normale
    const vt = [v[0] - vn * n[0], v[1] - vn * n[1], v[2] - vn * n[2]];
    const vtl = Math.hypot(vt[0], vt[1], vt[2]);      // vitesse de glissement
    const top = Math.max(0, n[1]);                    // 1 = choc pile sur le dessus
    const jn = an * 0.75 * (1 + top);                 // appui : plus fort quand la bouteille encaisse le choc
    const jf = Math.min(0.3 * vtl, 0.5 * jn);         // frottement, limité par l'appui
    // la capsule posée part à l'opposé de la normale, entraînée en plus par le frottement
    const u = [-n[0] * an * 0.75, -n[1] * an * 0.75, -n[2] * an * 0.75];
    if (vtl > 1e-6) for (let k = 0; k < 3; k++) u[k] += vt[k] / vtl * jf;
    if (u[1] < 0) u[1] = 0;                           // ce qui pousse vers le bas est encaissé par la bouteille
    const uh = Math.hypot(u[0], u[2]);
    const pop = u[1] > V_POP;
    const knock = pop || uh > slide;
    // hit : choc franc · pop : touchée par en dessous, elle saute · slide : poussée par le dessus, elle glisse
    // top : tapée sur le dessus, elle tient · graze : frôlée, elle vacille
    const kind = knock ? (pop && u[1] > uh * 0.6 ? 'pop' : top > 0.55 ? 'slide' : 'hit') : (top > 0.55 ? 'top' : 'graze');
    // la capsule posée frotte sur le goulot : elle se comporte comme un peu plus lourde, donc la lancée
    // s'arrête presque net sur un choc de face, part sur le côté si elle touche de biais, rebondit si ça tient bon
    const jp = knock ? an * (KP + 0.35 * top) : an * 1.5;
    const out = [0, 0, 0];
    for (let k = 0; k < 3; k++) out[k] = v[k] + n[k] * jp - (vtl > 1e-6 ? vt[k] / vtl * jf : 0);
    return { knock, kind, u, out, speed, an, top };
  }

  // opts: { hitScale, slide, targetUp (bool), curve (m/s² latéral, signé), side: [x,y,z] vecteur latéral,
  //         wind: [x,0,z] poussée du ventilateur (m/s², horizontale, s'applique tant que la capsule vole),
  //         fill: bière restante dans la bouteille visée (0 vide à 1 pleine), rand: () => 0..1 }
  function Sim(pos, vel, opts) {
    this.p = pos.slice();
    this.v = vel.slice();
    this.o = Object.assign({ hitScale: 2, slide: 1.4, targetUp: true, curve: 0, side: [1, 0, 0], wind: null, fill: 1, rand: Math.random }, opts || {});
    if (!this.o.wind) this.o.wind = [0, 0, 0];
    this.t = 0;
    this.bounces = 0;
    this.bottleHits = 0;
    this.done = false;
    this.result = 'miss';
    this.impact = null;
    this.spin = 20 + this.o.rand() * 10;
  }

  Sim.prototype.step = function (dt) {
    if (this.done) return [];
    const ev = [];
    const sub = Math.max(1, Math.ceil(dt / 0.002));
    const h = dt / sub;
    const o = this.o, rnd = o.rand;
    const R = CAP.r;
    // zone de contact autour de la capsule posée : large (selon la difficulté) mais aplatie, comme une capsule
    const ca = R * (o.hitScale + 0.6), cb = Math.max(R * BMIN, ca * VERT);
    for (let k = 0; k < sub && !this.done; k++) {
      const p = this.p, v = this.v;
      // effet : accélération latérale qui s'atténue
      const c = o.curve * Math.exp(-this.t * 1.5);
      v[0] += o.side[0] * c * h; v[2] += o.side[2] * c * h;
      // vent du ventilateur : pousse la capsule tant qu'elle est en l'air (au sol, le frottement l'emporte)
      if (p[1] > R * 0.6) { v[0] += o.wind[0] * h; v[2] += o.wind[2] * h; }
      v[1] -= G * h;
      // léger frein aérodynamique
      const drag = 1 - 0.08 * h;
      v[0] *= drag; v[1] *= drag; v[2] *= drag;
      p[0] += v[0] * h; p[1] += v[1] * h; p[2] += v[2] * h;
      this.t += h;

      // capsule cible
      if (o.targetUp) {
        const dx = p[0], dy = p[1] - CAP_Y, dz = p[2];
        if ((dx * dx + dz * dz) / (ca * ca) + (dy * dy) / (cb * cb) < 1) {
          let n = [dx / (ca * ca), dy / (cb * cb), dz / (ca * ca)];
          let nl = Math.hypot(n[0], n[1], n[2]) || 1;
          n = [n[0] / nl, n[1] / nl, n[2] / nl];
          // une capsule n'est jamais parfaitement ronde ni à plat : un peu d'aléa sur l'angle du choc
          const j = [n[0] + (rnd() - 0.5) * 0.2, n[1] + (rnd() - 0.5) * 0.2, n[2] + (rnd() - 0.5) * 0.2];
          nl = Math.hypot(j[0], j[1], j[2]) || 1;
          if ((v[0] * j[0] + v[1] * j[1] + v[2] * j[2]) < 0) n = [j[0] / nl, j[1] / nl, j[2] / nl];
          if (v[0] * n[0] + v[1] * n[1] + v[2] * n[2] < 0) {
            const imp = capImpact(v, n, o.slide);
            this.result = imp.knock ? 'knock' : 'touch';
            this.impact = { speed: imp.speed, an: imp.an, kind: imp.kind, u: imp.u, n, at: p.slice(), dir: [v[0] / (imp.speed || 1), v[1] / (imp.speed || 1), v[2] / (imp.speed || 1)] };
            ev.push({ type: 'cap', knock: imp.knock, kind: imp.kind, speed: imp.speed, at: p.slice() });
            // la capsule lancée repart selon l'angle du choc (plus toujours vers le lanceur), avec un peu de désordre
            const ol = Math.hypot(imp.out[0], imp.out[1], imp.out[2]);
            for (let q = 0; q < 3; q++) v[q] = (imp.out[q] + (rnd() - 0.5) * 0.3 * ol) * 0.9;
            o.targetUp = false; // le résultat est acquis, on laisse retomber
            continue;
          }
        }
      }

      // bouteille (verre) : rebond selon la forme (corps droit, épaule inclinée, goulot)
      const br = bottleRadiusAt(p[1]);
      if (br > 0) {
        const hr = Math.sqrt(p[0] * p[0] + p[2] * p[2]);
        if (hr < br + R * 0.5) {
          const hx = p[0] / (hr || 1), hz = p[2] / (hr || 1);
          const sl = bottleSlopeAt(p[1]), nl = Math.hypot(1, sl);
          const nx = hx / nl, ny = -sl / nl, nz = hz / nl;
          const vn = v[0] * nx + v[1] * ny + v[2] * nz;
          if (vn < 0) {
            v[0] -= 1.5 * vn * nx; v[1] -= 1.5 * vn * ny; v[2] -= 1.5 * vn * nz;
            const a = (rnd() - 0.5) * 0.3, ca2 = Math.cos(a), sa = Math.sin(a), f = 0.65 + rnd() * 0.15;
            const x = v[0], z = v[2];
            v[0] = (x * ca2 - z * sa) * f; v[2] = (x * sa + z * ca2) * f;
            this.bottleHits++;
            ev.push({ type: 'bottle', speed: -vn, at: p.slice(), n: [nx, ny, nz] });
            // Gros choc dans le haut du verre : la bouteille tremble et la capsule posée peut tomber.
            // Assez aléatoire, et bien plus probable quand la bouteille est vide (plus légère, elle vacille plus).
            if (o.targetUp && this.bottleHits === 1 && p[1] > SHAKE_Y) {
              const f = Math.max(0, Math.min(1, o.fill)), hard = Math.max(0, Math.min(1, (-vn - SHAKE_V) / 4));
              const chance = hard * (0.08 + 0.32 * (1 - f)) * (p[1] > 0.165 ? 1.3 : 1);
              if (hard > 0 && rnd() < chance) {
                const u = [-nx * (0.9 + rnd() * 0.6), 0.6 + rnd() * 0.6, -nz * (0.9 + rnd() * 0.6)];
                this.result = 'knock';
                this.impact = { speed: -vn, an: -vn, kind: 'shake', u, n: [nx, 0.3, nz], at: [0, CAP_Y, 0], dir: [-nx, 0, -nz] };
                ev.push({ type: 'cap', knock: true, kind: 'shake', speed: -vn, at: [0, CAP_Y, 0] });
                o.targetUp = false;
              }
            }
          }
          p[0] = hx * (br + R * 0.5); p[2] = hz * (br + R * 0.5);
        }
      }

      // sol
      if (p[1] < R * 0.3) {
        p[1] = R * 0.3;
        if (v[1] < -0.35) {
          // une capsule ne rebondit jamais deux fois pareil : hauteur, frottement et direction varient un peu
          const e = 0.48 * (0.85 + 0.3 * rnd()), f = 0.75 * (0.9 + 0.2 * rnd());
          const a = (rnd() - 0.5) * 0.16, ca2 = Math.cos(a), sa = Math.sin(a), x = v[0], z = v[2];
          v[1] = -v[1] * e;
          v[0] = (x * ca2 - z * sa) * f; v[2] = (x * sa + z * ca2) * f;
          this.bounces++;
          ev.push({ type: 'floor', speed: v[1], at: p.slice() });
        } else {
          v[1] = 0;
          v[0] *= 1 - 3 * h; v[2] *= 1 - 3 * h; // glisse
        }
      }

      const sp = Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]);
      const far = Math.abs(p[0]) > 5 || Math.abs(p[2]) > 5 || p[1] < -1;
      if ((p[1] <= R * 0.31 && sp < 0.08) || this.t > 4 || far) { this.done = true; break; }
    }
    if (this.done) ev.push({ type: 'end', result: this.result });
    return ev;
  };

  const api = { Sim, BOTTLE, CAP, CAP_Y, G, bottleRadiusAt, bottleSlopeAt, capImpact, _tune: (v, k, b) => { VERT = v; if (k) KP = k; if (b) BMIN = b; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CapsPhysics = api;
})(typeof self !== 'undefined' ? self : this);
