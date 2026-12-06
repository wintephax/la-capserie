// La capserie — décors pour jouer sans marqueur (tout est dessiné ici, sans image externe).
// Repère en mètres : la bouteille de base est à l'origine, le joueur à z = +1,95 m, les yeux à 0,75 m.
// La bouteille recule vers -z selon le niveau (jusqu'à -1,2 m).
// Le téléphone est en portrait et regarde vers le bas : on ne voit qu'une allée d'environ ±0,6 m à la bouteille
// et ±1,5 m au fond (z ≈ -3,5), sous ~1,2 m de haut. Les décors sont donc resserrés autour de l'allée.
(function (root) {
  const LIST = [
    { id: 'bar', name: 'Le bar' },
    { id: 'terrasse', name: 'Terrasse, un soir d\'été' },
    { id: 'plage', name: 'Plage au coucher du soleil' },
    { id: 'cave', name: 'La cave' },
    { id: 'grille', name: 'La grille (l\'ancien décor)' },
  ];

  function build(id, THREE) {
    const T = THREE, G = new T.Group();
    // ---------- outils ----------
    function tex(w, h, draw, rx, ry) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      draw(c.getContext('2d'), w, h);
      const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding;
      if (rx || ry) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx || 1, ry || 1); }
      t.anisotropy = 4;
      return t;
    }
    function noise(g, w, h, n, a, light) {
      for (let i = 0; i < n; i++) { g.fillStyle = (light ? 'rgba(255,255,255,' : 'rgba(0,0,0,') + (Math.random() * a).toFixed(3) + ')'; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); }
    }
    const lam = (o) => new T.MeshLambertMaterial(o);
    const basic = (o) => new T.MeshBasicMaterial(o);
    function box(w, h, d, m, x, y, z, ry) { const b = new T.Mesh(new T.BoxGeometry(w, h, d), m); b.position.set(x, y, z); if (ry) b.rotation.y = ry; G.add(b); return b; }
    function cyl(rt, rb, h, m, x, y, z, seg) { const c = new T.Mesh(new T.CylinderGeometry(rt, rb, h, seg || 16), m); c.position.set(x, y, z); G.add(c); return c; }
    function plane(w, h, m, x, y, z, rx, ry) { const p = new T.Mesh(new T.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.rotation.set(rx || 0, ry || 0, 0); G.add(p); return p; }
    function floor(w, d, m, z) { return plane(w, d, m, 0, 0, z || 0, -Math.PI / 2); }
    function sky(stops) { return tex(4, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); stops.forEach((s) => gr.addColorStop(s[0], s[1])); g.fillStyle = gr; g.fillRect(0, 0, w, h); }); }
    function glowText(txt, color, w, h) {
      return tex(w, h, (g) => {
        g.clearRect(0, 0, w, h); g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = 'bold ' + Math.round(h * 0.55) + 'px Georgia, serif';
        g.shadowColor = color; g.shadowBlur = h * 0.25; g.fillStyle = color;
        for (let i = 0; i < 3; i++) g.fillText(txt, w / 2, h / 2);
        g.shadowBlur = 0; g.fillStyle = '#fff'; g.globalAlpha = 0.7; g.fillText(txt, w / 2, h / 2);
      });
    }
    function bulbs(points, color, r) { // petites ampoules qui brillent (sans vraie lumière : léger pour le téléphone)
      const geo = new T.SphereGeometry(r || 0.03, 8, 6), m = basic({ color });
      const halo = tex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,220,150,.9)'); gr.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
      const hm = new T.SpriteMaterial({ map: halo, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
      points.forEach((p) => {
        const b = new T.Mesh(geo, m); b.position.set(p[0], p[1], p[2]); G.add(b);
        const s = new T.Sprite(hm); s.position.copy(b.position); s.scale.setScalar((r || 0.03) * 9); G.add(s);
      });
    }
    function garland(x0, x1, z, y, sag, n, color) { // guirlande entre deux points, qui pend un peu
      const pts = [];
      for (let i = 0; i <= n; i++) { const t = i / n; pts.push([x0 + (x1 - x0) * t, y - sag * 4 * t * (1 - t), z]); }
      const line = new T.Line(new T.BufferGeometry().setFromPoints(pts.map((p) => new T.Vector3(p[0], p[1] + 0.03, p[2]))), new T.LineBasicMaterial({ color: 0x1a1a1a }));
      G.add(line); bulbs(pts.slice(1, -1), color, 0.025);
    }
    function chair(x, z, ry, m) {
      const g = new T.Group(); g.position.set(x, 0, z); g.rotation.y = ry || 0;
      const seat = new T.Mesh(new T.BoxGeometry(0.42, 0.04, 0.42), m); seat.position.y = 0.45; g.add(seat);
      const back = new T.Mesh(new T.BoxGeometry(0.42, 0.45, 0.04), m); back.position.set(0, 0.68, -0.19); g.add(back);
      [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]].forEach((q) => { const l = new T.Mesh(new T.BoxGeometry(0.035, 0.45, 0.035), m); l.position.set(q[0], 0.225, q[1]); g.add(l); });
      G.add(g); return g;
    }
    function roundTable(x, z, top, foot) {
      cyl(0.36, 0.36, 0.03, top, x, 0.74, z, 28); cyl(0.03, 0.03, 0.72, foot, x, 0.37, z, 8); cyl(0.2, 0.22, 0.03, foot, x, 0.015, z, 20);
    }
    function crate(x, y, z, ry, woodTex) {
      const m = lam({ map: woodTex });
      const b = box(0.4, 0.28, 0.3, m, x, y + 0.14, z, ry);
      // goulots qui dépassent
      const gm = lam({ color: 0x2e5a1c });
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const n = new T.Mesh(new T.CylinderGeometry(0.012, 0.016, 0.07, 8), gm);
        n.position.set(-0.12 + i * 0.12, 0.17, -0.07 + j * 0.14); b.add(n);
      }
      return b;
    }
    const wood = (base, line, rx, ry) => tex(256, 256, (g, w, h) => {
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 8; i++) { g.fillStyle = 'rgba(0,0,0,' + (0.05 + Math.random() * 0.12) + ')'; g.fillRect(0, i * 32, w, 32); g.fillStyle = line; g.fillRect(0, i * 32, w, 2); }
      for (let i = 0; i < 40; i++) { g.strokeStyle = 'rgba(0,0,0,.08)'; g.beginPath(); const y = Math.random() * h; g.moveTo(0, y); g.bezierCurveTo(w / 3, y + 6, 2 * w / 3, y - 6, w, y + 2); g.stroke(); }
      noise(g, w, h, 900, 0.12);
    }, rx, ry);

    let cfg = { bg: new T.Color(0x14110d), fog: [0x14110d, 4, 14], hemi: [0xfff4e0, 0x403020, 0.75], dir: 0.7, coaster: true };

    if (id === 'bar') {
      cfg = { bg: new T.Color(0x150d08), fog: [0x150d08, 5, 12], hemi: [0xffe2b8, 0x3a2416, 0.8], dir: 0.55, coaster: true };
      floor(3.6, 8, lam({ map: wood('#6b4426', '#2a170b', 2, 5) }), -0.5);
      const brick = tex(256, 256, (g, w, h) => {
        g.fillStyle = '#3b2018'; g.fillRect(0, 0, w, h);
        for (let r = 0; r < 8; r++) for (let c = -1; c < 5; c++) {
          const x = c * 64 + (r % 2) * 32, y = r * 32;
          g.fillStyle = 'hsl(' + (10 + Math.random() * 8) + ',' + (45 + Math.random() * 15) + '%,' + (26 + Math.random() * 10) + '%)';
          g.fillRect(x + 2, y + 2, 60, 28);
        }
        noise(g, w, h, 1500, 0.2);
      }, 5, 2.5);
      plane(3.6, 2.6, lam({ map: brick }), 0, 1.3, -3.7);
      const panel = lam({ map: wood('#3a2312', '#1c0f06', 4, 1.5) });
      plane(8, 2.6, panel, -1.8, 1.3, -0.5, 0, Math.PI / 2);
      plane(8, 2.6, panel, 1.8, 1.3, -0.5, 0, -Math.PI / 2);
      // enseigne au néon
      plane(1.7, 0.42, basic({ map: glowText('LA CAPSERIE', '#ff4f9a', 1024, 256), transparent: true, depthWrite: false }), 0.15, 1.12, -3.68);
      plane(0.7, 0.24, basic({ map: glowText('OUVERT', '#5fd6ff', 512, 160), transparent: true, depthWrite: false }), 1.2, 0.78, -3.68);
      // comptoir à gauche, avec bouteilles sur l'étagère
      const counter = lam({ map: wood('#5a3018', '#2a1408', 4, 1) }), top = lam({ color: 0x8a5a32 });
      box(0.5, 1.0, 3.2, counter, -1.5, 0.5, -2.05); box(0.62, 0.05, 3.3, top, -1.45, 1.02, -2.05);
      // bouteilles et verres sur le comptoir
      const glassCols = [0x2e5a1c, 0x5a3208, 0x1d3a5a, 0x6a1d1d, 0xb08a20];
      for (let i = 0; i < 9; i++) {
        const z = -3.4 + i * 0.32;
        const c = cyl(0.03, 0.035, 0.24, lam({ color: glassCols[i % 5] }), -1.55 + (i % 2) * 0.12, 1.17, z, 10);
        const n = new T.Mesh(new T.CylinderGeometry(0.012, 0.012, 0.08, 8), c.material); n.position.y = 0.16; c.add(n);
      }
      box(0.2, 0.03, 2.6, top, -1.75, 1.45, -2.3); // étagère au mur
      for (let i = 0; i < 10; i++) { const c = cyl(0.028, 0.032, 0.22, lam({ color: glassCols[(i + 2) % 5] }), -1.75, 1.58, -3.5 + i * 0.26, 10); }
      // tabourets
      const metal = lam({ color: 0x777777 }), seat = lam({ color: 0x8c1d1d });
      [-1.3, -2.2, -3.1].forEach((z) => { cyl(0.16, 0.16, 0.06, seat, -1.05, 0.7, z, 20); cyl(0.025, 0.025, 0.67, metal, -1.05, 0.35, z, 8); cyl(0.15, 0.18, 0.02, metal, -1.05, 0.01, z, 20); });
      // cible de fléchettes et affiches à droite
      const dart = tex(256, 256, (g) => {
        const cx = 128; const rings = [[120, '#111'], [100, '#e8dcc0'], [92, '#b2201c'], [62, '#e8dcc0'], [54, '#1e7a3a'], [14, '#b2201c'], [6, '#1e7a3a']];
        rings.forEach((r) => { g.fillStyle = r[1]; g.beginPath(); g.arc(cx, cx, r[0], 0, 6.283); g.fill(); });
        g.strokeStyle = '#111'; g.lineWidth = 2; for (let a = 0; a < 20; a++) { g.beginPath(); g.moveTo(cx, cx); g.lineTo(cx + Math.cos(a * 0.314) * 100, cx + Math.sin(a * 0.314) * 100); g.stroke(); }
      });
      plane(0.45, 0.45, lam({ map: dart, transparent: true }), 1.78, 1.0, -2.6, 0, -Math.PI / 2);
      const poster = (bg, txt) => tex(256, 360, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = '#f3e6c4'; g.font = 'bold 44px Georgia,serif'; g.textAlign = 'center'; g.fillText(txt[0], w / 2, 120); g.font = '28px Georgia,serif'; g.fillText(txt[1], w / 2, 180); g.strokeStyle = '#f3e6c4'; g.lineWidth = 6; g.strokeRect(12, 12, w - 24, h - 24); });
      plane(0.45, 0.63, lam({ map: poster('#7a1d14', ['CAPS', 'tournoi du jeudi']) }), 1.78, 0.95, -1.5, 0, -Math.PI / 2);
      plane(0.45, 0.63, lam({ map: poster('#1d3a5a', ['BIÈRE', 'pression 3 €']) }), 1.78, 0.95, -3.3, 0, -Math.PI / 2);
      // petite table haute à droite
      const tableTop = lam({ color: 0x6b4426 }), foot0 = lam({ color: 0x222222 });
      cyl(0.3, 0.3, 0.04, tableTop, 1.15, 0.95, -2.9, 24); cyl(0.03, 0.03, 0.93, foot0, 1.15, 0.47, -2.9, 8); cyl(0.2, 0.22, 0.03, foot0, 1.15, 0.015, -2.9, 20);
      [[1.05, -2.85, 0x2e5a1c], [1.25, -2.95, 0x5a3208]].forEach((q) => { cyl(0.03, 0.035, 0.24, lam({ color: q[2] }), q[0], 1.09, q[1], 10); });
      // lampes suspendues
      const shade = lam({ color: 0x1f1f1f, side: T.DoubleSide });
      [[-0.5, -3.2], [0.6, -3.3], [-1.4, -2.6]].forEach((q) => {
        const s = new T.Mesh(new T.ConeGeometry(0.13, 0.12, 20, 1, true), shade); s.position.set(q[0], 1.4, q[1]); G.add(s);
        const wire = new T.Mesh(new T.CylinderGeometry(0.004, 0.004, 1.2, 4), shade); wire.position.set(q[0], 2.06, q[1]); G.add(wire);
      });
      bulbs([[-0.5, 1.34, -3.2], [0.6, 1.34, -3.3], [-1.4, 1.34, -2.6]], 0xffd28a, 0.03);
      const pl = new T.PointLight(0xffc27a, 0.9, 6); pl.position.set(0, 1.6, -1.5); G.add(pl);
    } else if (id === 'terrasse') {
      cfg = { bg: sky([[0, '#0b1230'], [0.45, '#2b2a5a'], [0.7, '#a4507a'], [0.86, '#f08a4b'], [1, '#2a1a12']]), fog: [0x3a2a3a, 8, 30], hemi: [0xffd9b0, 0x2a2440, 0.75], dir: 0.4, coaster: true };
      const tiles = tex(256, 256, (g, w, h) => {
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { g.fillStyle = 'hsl(' + (16 + Math.random() * 6) + ',' + (50 + Math.random() * 10) + '%,' + (40 + Math.random() * 8) + '%)'; g.fillRect(c * 64, r * 64, 64, 64); }
        g.strokeStyle = '#d8c8b0'; g.lineWidth = 3; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke(); }
        noise(g, w, h, 1200, 0.15);
      }, 8, 10);
      floor(5, 9, lam({ map: tiles }), -1.0);
      // muret et plantes au fond, ville au loin
      const stone = lam({ color: 0xcdbb9c });
      box(5, 0.6, 0.25, stone, 0, 0.3, -4.0);
      const leaf = lam({ color: 0x3f6b2a }), leaf2 = lam({ color: 0x2f5a22 }), pot = lam({ color: 0xa4522c });
      for (let i = 0; i < 9; i++) { const x = -2.2 + i * 0.55; const s = new T.Mesh(new T.SphereGeometry(0.2 + Math.random() * 0.08, 10, 8), i % 2 ? leaf : leaf2); s.position.set(x, 0.72, -4.0); s.scale.y = 0.8; G.add(s); }
      [[-1.3, -1.6], [1.4, -3.4], [-1.5, -3.5]].forEach((q) => { cyl(0.18, 0.14, 0.34, pot, q[0], 0.17, q[1], 16); const s = new T.Mesh(new T.SphereGeometry(0.26, 10, 8), leaf); s.position.set(q[0], 0.52, q[1]); G.add(s); });
      const city = tex(1024, 256, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        for (let x = 0; x < w;) { const bw = 30 + Math.random() * 70, bh = 60 + Math.random() * 170; g.fillStyle = '#141228'; g.fillRect(x, h - bh, bw, bh);
          for (let wy = h - bh + 8; wy < h - 6; wy += 12) for (let wx = x + 5; wx < x + bw - 6; wx += 10) if (Math.random() < 0.3) { g.fillStyle = Math.random() < 0.8 ? '#ffd58a' : '#bfe6ff'; g.fillRect(wx, wy, 4, 6); }
          x += bw + 2; }
      });
      plane(60, 9, basic({ map: city, transparent: true, depthWrite: false, fog: false }), 0, 3.2, -30);
      // guirlandes au-dessus de l'allée
      garland(-1.9, 1.9, -2.6, 1.25, 0.18, 12, 0xffe2a0);
      garland(-1.9, 1.9, -3.7, 1.45, 0.2, 12, 0xffe2a0);
      const pole = lam({ color: 0x2a2a2a });
      [-1.9, 1.9].forEach((x) => [-2.6, -3.7].forEach((z) => cyl(0.025, 0.025, 1.5, pole, x, 0.75, z, 6)));
      // tables et chaises
      const top = lam({ color: 0xe8e2d4 }), foot = lam({ color: 0x333333 }), chairM = lam({ color: 0x2a6a8a });
      roundTable(-1.05, -2.9, top, foot); chair(-1.05, -2.35, Math.PI, chairM); chair(-1.6, -2.9, Math.PI / 2, chairM);
      roundTable(1.1, -2.2, top, foot); chair(1.1, -1.65, Math.PI, chairM); chair(1.65, -2.2, -Math.PI / 2, chairM);
      [[-1.0, -2.85, 0x5a3208], [-1.12, -2.95, 0x2e5a1c], [1.15, -2.15, 0x5a3208]].forEach((q) => cyl(0.03, 0.035, 0.24, lam({ color: q[2] }), q[0], 0.88, q[1], 10));
    } else if (id === 'plage') {
      cfg = { bg: sky([[0, '#23375e'], [0.4, '#6a5a8a'], [0.62, '#f2a35e'], [0.72, '#ffcf7a'], [0.75, '#2c5f7a'], [1, '#1d4a62']]), fog: [0xd88a5a, 12, 60], hemi: [0xffd6a8, 0x5a4a3a, 0.85], dir: 0.6, coaster: false };
      const sand = tex(256, 256, (g, w, h) => { g.fillStyle = '#d8b682'; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, 0.18); noise(g, w, h, 2500, 0.25, true); }, 14, 14);
      floor(40, 40, lam({ map: sand }), -8);
      const sea = tex(256, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#2b6a86'); gr.addColorStop(1, '#3f8aa0'); g.fillStyle = gr; g.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(255,220,170,' + (Math.random() * 0.35).toFixed(2) + ')'; g.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 14, 1); } }, 6, 6);
      plane(200, 120, lam({ map: sea }), 0, 0.02, -70, -Math.PI / 2);
      plane(200, 1.2, lam({ color: 0xf2efe6, transparent: true, opacity: 0.6 }), 0, 0.025, -10.2, -Math.PI / 2); // écume
      plane(200, 3, lam({ color: 0xb8956a }), 0, 0.015, -11.4, -Math.PI / 2); // sable mouillé
      const sun = new T.Mesh(new T.CircleGeometry(5, 40), basic({ color: 0xffd58a, fog: false })); sun.position.set(-8, 7, -110); G.add(sun);
      // parasol, serviette, glacière
      const pole = lam({ color: 0xe8e2d4 });
      cyl(0.02, 0.02, 1.6, pole, 1.05, 0.8, -2.8, 6);
      const stripes = tex(256, 32, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f4f0e6' : '#e04a3a'; g.fillRect(i * 32, 0, 32, h); } });
      const umb = new T.Mesh(new T.ConeGeometry(1.1, 0.4, 16, 1, true), lam({ map: stripes, side: T.DoubleSide })); umb.position.set(1.05, 1.62, -2.8); umb.scale.setScalar(0.8); G.add(umb);
      const towel = tex(64, 256, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = ['#2a7ab8', '#f4f0e6', '#f2b632', '#f4f0e6'][i % 4]; g.fillRect(0, i * 32, w, 32); } });
      plane(0.7, 1.5, lam({ map: towel }), -0.95, 0.01, -2.4, -Math.PI / 2, 0).rotation.z = 0.25;
      box(0.4, 0.3, 0.28, lam({ color: 0x2a7ab8 }), 0.75, 0.15, -1.6, 0.3);
      box(0.42, 0.05, 0.3, lam({ color: 0xf4f0e6 }), 0.75, 0.32, -1.6, 0.3);
      // seau et pelle, ballon
      cyl(0.09, 0.07, 0.16, lam({ color: 0xf2b632 }), -0.7, 0.08, -1.3, 14);
      const ball = new T.Mesh(new T.SphereGeometry(0.12, 16, 12), lam({ map: tex(128, 64, (g) => { ['#e04a3a', '#f4f0e6', '#2a7ab8', '#f4f0e6', '#f2b632', '#f4f0e6'].forEach((c, i) => { g.fillStyle = c; g.fillRect(i * 22, 0, 22, 64); }); }) }));
      ball.position.set(-1.15, 0.12, -3.3); G.add(ball);
      // palmiers
      const trunk = lam({ color: 0x7a5a3a }), palm = lam({ color: 0x2f6a2a, side: T.DoubleSide });
      function palmTree(x, z, h, lean) {
        let px = x, py = 0;
        for (let i = 0; i < 8; i++) { const seg = cyl(0.11 - i * 0.008, 0.13 - i * 0.008, h / 8, trunk, px, py + h / 16, z, 8); seg.rotation.z = -lean * (i / 8); px += Math.sin(lean * i / 8) * h / 8; py += Math.cos(lean * i / 8) * h / 8; }
        for (let k = 0; k < 7; k++) { const lf = new T.Mesh(new T.PlaneGeometry(1.6, 0.35), palm); lf.position.set(px, py, z); lf.rotation.set(-0.5, k * 0.9, 0.35); lf.geometry.translate(0.8, 0, 0); G.add(lf); }
      }
      palmTree(-1.9, -4.5, 3.4, 0.35); palmTree(2.2, -6.0, 4.0, -0.3); palmTree(-3.2, -8, 4.2, 0.2);
    } else if (id === 'cave') {
      cfg = { bg: new T.Color(0x0d0b09), fog: [0x0d0b09, 3, 9], hemi: [0xd8c8a8, 0x1a1612, 0.55], dir: 0.35, coaster: true };
      const concrete = tex(256, 256, (g, w, h) => { g.fillStyle = '#6a6660'; g.fillRect(0, 0, w, h); noise(g, w, h, 6000, 0.2); noise(g, w, h, 2000, 0.12, true); g.strokeStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.moveTo(0, 128); g.lineTo(w, 128); g.moveTo(128, 0); g.lineTo(128, h); g.stroke(); }, 4, 5);
      floor(3.4, 8, lam({ map: concrete }), -0.6);
      const block = tex(256, 256, (g, w, h) => { g.fillStyle = '#4c4a46'; g.fillRect(0, 0, w, h); for (let r = 0; r < 4; r++) for (let c = -1; c < 3; c++) { g.fillStyle = 'hsl(30,4%,' + (36 + Math.random() * 8) + '%)'; g.fillRect(c * 128 + (r % 2) * 64 + 3, r * 64 + 3, 122, 58); } noise(g, w, h, 3000, 0.2); }, 4, 2);
      plane(3.4, 2.4, lam({ map: block }), 0, 1.2, -3.6);
      plane(8, 2.4, lam({ map: block }), -1.7, 1.2, -0.6, 0, Math.PI / 2);
      plane(8, 2.4, lam({ map: block }), 1.7, 1.2, -0.6, 0, -Math.PI / 2);
      const crateTex = tex(256, 192, (g, w, h) => { g.fillStyle = '#a0763e'; g.fillRect(0, 0, w, h); for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(0,0,0,.15)'; g.fillRect(0, i * 48 + 44, w, 4); } g.fillStyle = '#5a2a10'; g.font = 'bold 46px sans-serif'; g.textAlign = 'center'; g.fillText('BIÈRE', w / 2, h / 2 + 16); noise(g, w, h, 1500, 0.15); });
      [[-1.35, 0, -3.3, 0.1], [-1.35, 0.28, -3.3, -0.05], [-1.35, 0.56, -3.3, 0.15], [-0.9, 0, -3.35, -0.2], [-1.4, 0, -2.5, 0.4], [-1.4, 0.28, -2.5, 0.3], [1.3, 0, -3.3, -0.3], [1.35, 0, -1.2, 0.2], [1.35, 0.28, -1.2, 0]].forEach((q) => crate(q[0], q[1], q[2], q[3], crateTex));
      const barrel = lam({ color: 0x6a3e1e }), ring = lam({ color: 0x3a3a3a });
      [[1.3, -2.3], [0.85, -3.1]].forEach((q) => { const b = cyl(0.3, 0.3, 0.85, barrel, q[0], 0.425, q[1], 20); [-0.3, 0, 0.3].forEach((y) => { const r = new T.Mesh(new T.TorusGeometry(0.305, 0.015, 6, 24), ring); r.rotation.x = Math.PI / 2; r.position.y = y; b.add(r); }); });
      const pallet = lam({ map: wood('#9a7a4a', '#5a4020') });
      box(1.0, 0.12, 0.7, pallet, -1.15, 0.06, -1.4, 0.2);
      // ampoule nue qui pend
      const wire = new T.Mesh(new T.CylinderGeometry(0.004, 0.004, 1.0, 4), lam({ color: 0x111111 })); wire.position.set(0.3, 1.85, -2.8); G.add(wire);
      bulbs([[0.3, 1.33, -2.8]], 0xffe2a8, 0.04);
      const pl = new T.PointLight(0xffd59a, 1.1, 5); pl.position.set(0.2, 1.4, -2.2); G.add(pl);
    } else { // grille
      cfg = { bg: null, fog: null, hemi: [0xfff4e0, 0x403020, 0.75], dir: 0.7, coaster: false, grid: true };
      G.add(new T.GridHelper(4, 20, 0x8a7356, 0x4a3d2d));
      const mk = new T.Mesh(new T.PlaneGeometry(0.18, 0.18), basic({ color: 0x222222 })); mk.rotation.x = -Math.PI / 2; mk.position.y = 0.0005; G.add(mk);
    }
    return Object.assign({ group: G }, cfg);
  }

  // Sous-bock rond sous la bouteille (il suit la bouteille quand elle recule)
  function coaster(THREE) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#f3e6c4'; g.beginPath(); g.arc(64, 64, 62, 0, 6.283); g.fill();
    g.strokeStyle = '#7a1d14'; g.lineWidth = 6; g.beginPath(); g.arc(64, 64, 52, 0, 6.283); g.stroke();
    g.fillStyle = '#7a1d14'; g.font = 'bold 20px Georgia,serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CAPS', 64, 64);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.05, 32), new THREE.MeshLambertMaterial({ map: t, transparent: true }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.0015;
    return m;
  }

  const api = { LIST, build, coaster };
  root.CapsDecor = api;
})(typeof self !== 'undefined' ? self : this);
