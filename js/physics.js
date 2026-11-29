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

  function bottleRadiusAt(y) {
    const p = BOTTLE.profile;
    if (y < 0 || y > BOTTLE.height) return -1;
    for (let i = 1; i < p.length; i++) {
      if (y <= p[i][0]) {
        const t = (y - p[i - 1][0]) / (p[i][0] - p[i - 1][0] || 1);
        return p[i - 1][1] + t * (p[i][1] - p[i - 1][1]);
      }
    }
    return p[p.length - 1][1];
  }

  // opts: { hitScale, targetUp (bool), curve (m/s² latéral, signé), side: [x,y,z] vecteur latéral }
  function Sim(pos, vel, opts) {
    this.p = pos.slice();
    this.v = vel.slice();
    this.o = Object.assign({ hitScale: 2, targetUp: true, curve: 0, side: [1, 0, 0] }, opts || {});
    this.t = 0;
    this.bounces = 0;
    this.bottleHits = 0;
    this.done = false;
    this.result = 'miss';
    this.impact = null;
    this.spin = 20 + Math.random() * 10;
  }

  Sim.prototype.step = function (dt) {
    if (this.done) return [];
    const ev = [];
    const sub = Math.max(1, Math.ceil(dt / 0.002));
    const h = dt / sub;
    const o = this.o;
    const R = CAP.r;
    const hitR = CAP.r * o.hitScale;
    for (let k = 0; k < sub && !this.done; k++) {
      const p = this.p, v = this.v;
      // effet : accélération latérale qui s'atténue
      const c = o.curve * Math.exp(-this.t * 1.5);
      v[0] += o.side[0] * c * h; v[2] += o.side[2] * c * h;
      v[1] -= G * h;
      // léger frein aérodynamique
      const drag = 1 - 0.08 * h;
      v[0] *= drag; v[1] *= drag; v[2] *= drag;
      p[0] += v[0] * h; p[1] += v[1] * h; p[2] += v[2] * h;
      this.t += h;

      // capsule cible
      if (o.targetUp) {
        const dx = p[0], dy = p[1] - CAP_Y, dz = p[2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < hitR + R * 0.6) {
          const horiz = Math.sqrt(dx * dx + dz * dz);
          const speed = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
          const centered = 1 - Math.min(1, horiz / (hitR + R * 0.6));
          const knock = centered > 0.3 || speed > 5;
          this.result = knock ? 'knock' : 'touch';
          this.impact = { speed, centered, dir: [v[0] / (speed || 1), v[1] / (speed || 1), v[2] / (speed || 1)] };
          ev.push({ type: 'cap', knock });
          // rebond de la capsule lancée
          v[0] *= -0.25; v[2] *= -0.25; v[1] = Math.abs(v[1]) * 0.3 + 0.4;
          o.targetUp = false; // le résultat est acquis, on laisse retomber
          continue;
        }
      }

      // bouteille (verre)
      const br = bottleRadiusAt(p[1]);
      if (br > 0) {
        const hr = Math.sqrt(p[0] * p[0] + p[2] * p[2]);
        if (hr < br + R * 0.5) {
          const nx = p[0] / (hr || 1), nz = p[2] / (hr || 1);
          const vn = v[0] * nx + v[2] * nz;
          if (vn < 0) {
            v[0] -= 1.5 * vn * nx; v[2] -= 1.5 * vn * nz;
            v[0] *= 0.7; v[2] *= 0.7;
            this.bottleHits++;
            ev.push({ type: 'bottle', speed: -vn });
          }
          p[0] = nx * (br + R * 0.5); p[2] = nz * (br + R * 0.5);
        }
      }

      // sol
      if (p[1] < R * 0.3) {
        p[1] = R * 0.3;
        if (v[1] < -0.35) {
          v[1] = -v[1] * 0.45;
          v[0] *= 0.75; v[2] *= 0.75;
          this.bounces++;
          ev.push({ type: 'floor', speed: v[1] });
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

  const api = { Sim, BOTTLE, CAP, CAP_Y, G, bottleRadiusAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CapsPhysics = api;
})(typeof self !== 'undefined' ? self : this);
