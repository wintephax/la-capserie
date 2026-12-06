/* La capserie — prototype AR navigateur.
 * AR.js (marqueur "Hiro") + three.js pour l'affichage, PeerJS pour relier deux téléphones.
 */
(function () {
  'use strict';
  const Rules = window.CapsRules, Phys = window.CapsPhysics;
  const $ = (id) => document.getElementById(id);
  const qs = new URLSearchParams(location.search);

  // ---------- Réglages ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('capserie.' + k); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('capserie.' + k, v); } catch (e) {} },
  };
  const els = { name: $('name'), name2: $('name2'), markerSize: $('markerSize'), orientation: $('orientation'), difficulty: $('difficulty') };
  els.name.value = store.get('name', '');
  els.name2.value = store.get('name2', '');
  els.markerSize.value = store.get('markerSize', '18');
  els.orientation.value = store.get('orientation', 'floor');
  els.difficulty.value = store.get('difficulty', '2.5');
  // choix d'avant partie (bière et score), gardés d'une partie à l'autre
  const setup = { portions: +store.get('portions', '4') || 4, beers: +store.get('beers', '1') || 1, target: +store.get('target', '10') || 10 };
  Object.keys(els).forEach((k) => els[k].addEventListener('change', () => store.set(k, els[k].value)));
  const noMarker = $('noMarker');
  noMarker.checked = store.get('noMarker', '0') === '1';
  noMarker.addEventListener('change', () => store.set('noMarker', noMarker.checked ? '1' : '0'));
  const cfg = () => ({
    name: (els.name.value || '').trim().slice(0, 16) || 'Joueur 1',
    name2: (els.name2.value || '').trim().slice(0, 16) || 'Joueur 2',
    markerM: Math.max(0.05, parseFloat(els.markerSize.value) / 100 || 0.18),
    orientation: els.orientation.value,
    hitScale: parseFloat(els.difficulty.value) || 2.5,
    // vitesse qu'il faut donner à la capsule posée pour qu'elle quitte le goulot (plus haut = plus dur)
    slide: (parseFloat(els.difficulty.value) || 2.5) >= 4 ? 0.9 : (parseFloat(els.difficulty.value) || 2.5) >= 2 ? 1.4 : 1.0,
    target: Math.max(3, setup.target || 10),
  });

  // ---------- Classement (gardé sur ce téléphone, par pseudo) ----------
  const LV = Rules.LEVELS;
  // préfixe : un pseudo comme « constructor » ou « __proto__ » ne doit pas tomber sur une propriété héritée
  const rkey = (n) => 'p:' + String(n || '').trim().toLowerCase();
  const Ratings = {
    all() { try { const a = JSON.parse(store.get('ratings', '{}')); return a && typeof a === 'object' ? a : {}; } catch (e) { return {}; } },
    rec(name) { const a = this.all(), k = rkey(name); const r = Object.prototype.hasOwnProperty.call(a, k) ? a[k] : null; return r && typeof r === 'object' ? r : { name, elo: Rules.ELO_START, w: 0, l: 0 }; },
    get(name) { return Rules.cleanElo(this.rec(name).elo); },
    save(name, elo, won) {
      const a = this.all(), k = rkey(name);
      const r = Object.prototype.hasOwnProperty.call(a, k) && a[k] && typeof a[k] === 'object' ? a[k] : { name, elo: Rules.ELO_START, w: 0, l: 0 };
      r.name = String(name).slice(0, 16); r.elo = Rules.cleanElo(elo); if (won) r.w++; else r.l++; r.t = Date.now();
      a[k] = r; store.set('ratings', JSON.stringify(a));
    },
  };
  const fmt1 = (x) => String(x).replace('.', ',');
  function nextLevel(L) { return LV[L.n] || null; } // LEVELS[n] = niveau n+1
  function winsToReach(elo, target) { // victoires d'affilée qu'il faut pour atteindre ce classement
    return Math.max(0, Math.ceil((target - elo) / Rules.ELO_WIN));
  }
  function renderRank() {
    const nm = (els.name.value || '').trim().slice(0, 16) || 'Joueur 1';
    const r = Ratings.rec(nm), elo = Rules.cleanElo(r.elo), L = Rules.levelForElo(elo), N = nextLevel(L);
    $('rankElo').textContent = elo;
    $('rankLvl').textContent = 'Niveau ' + L.n;
    $('rankLvlTxt').textContent = L.label;
    const lo = L.elo || Rules.ELO_START - 40, hi = N ? N.elo : L.elo + 40;
    $('rankBarFill').style.width = (N ? clamp((elo - lo) / (hi - lo), 0, 1) * 100 : 100).toFixed(0) + '%';
    const n = N ? winsToReach(elo, N.elo) : 0;
    $('rankNext').textContent = (r.w + r.l ? r.w + ' victoire' + (r.w > 1 ? 's' : '') + ', ' + r.l + ' défaite' + (r.l > 1 ? 's' : '') + '. ' : 'Pas encore de partie classée. ')
      + (N ? 'Niveau ' + N.n + ' à ' + N.elo + ' : encore ' + n + ' victoire' + (n > 1 ? 's' : '') + ' d\'affilée.' : 'Niveau maximum !');
    const board = Object.values(Ratings.all()).filter((x) => x && x.name).sort((a, b) => b.elo - a.elo).slice(0, 8);
    const ol = $('rankBoard'); ol.innerHTML = '';
    if (!board.length) { const li = document.createElement('li'); li.textContent = 'Personne n\'a encore joué de partie classée ici.'; ol.appendChild(li); }
    board.forEach((x) => {
      const li = document.createElement('li'), sp = document.createElement('span');
      li.textContent = x.name + ' · niv. ' + Rules.levelForElo(x.elo).n;
      sp.className = 'r'; sp.textContent = x.elo; li.appendChild(sp);
      if (rkey(x.name) === rkey(nm)) li.className = 'me';
      ol.appendChild(li);
    });
    const ul = $('rankLevels'); ul.innerHTML = '';
    LV.forEach((l) => {
      const li = document.createElement('li');
      li.textContent = 'Niveau ' + l.n + (l.elo ? ' (dès ' + l.elo + ')' : '') + ' : ' + l.label + (l.wind ? ', vent ' + fmt1(l.wind[0]) + ' à ' + fmt1(l.wind[1]) : '') + (l.n === 5 || l.n === 6 ? ', bouteille à 1,20 m' : '');
      if (l.n === L.n) li.className = 'on';
      ul.appendChild(li);
    });
  }
  els.name.addEventListener('input', renderRank);

  // ---------- État ----------
  let mode = null;        // solo | local | host | guest
  let me = 0;             // mon index de joueur (réseau)
  let state = null;       // état partagé (règles)
  let solo = null;        // compteurs entraînement
  let toastSeq = -1;
  let peer = null, conn = null, roomCode = null;
  let throwMode = 'swipe', shot = 'direct';
  let demo = false;
  let muted = store.get('muted', '0') === '1';
  let gyroOn = store.get('gyro', '1') === '1';
  let soloLevel = 0;      // niveau choisi en entraînement (index dans LEVELS)
  let ratedSeq = -1;      // dernière fin de partie déjà comptée au classement
  let ratingNote = null;  // résumé du classement pour l'écran de fin

  // Garde l'écran allumé pendant la partie
  let wakeLock = null;
  function keepAwake() {
    try {
      if (!('wakeLock' in navigator) || wakeLock || document.hidden) return;
      navigator.wakeLock.request('screen').then((w) => { wakeLock = w; w.addEventListener('release', () => { wakeLock = null; }); }).catch(() => {});
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && mode) keepAwake(); });

  function show(id) {
    ['home', 'how', 'lobby', 'over', 'setup'].forEach((s) => $(s).classList.toggle('hidden', s !== id));
  }

  // ---------- Son ----------
  let ac = null;
  function audio() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }
  function tone(freqs, dur, vol, type) {
    if (muted) return;
    const a = audio(); if (!a) return;
    const t = a.currentTime;
    freqs.forEach((f, i) => {
      const o = a.createOscillator(), g = a.createGain();
      o.type = type || 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(vol / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur / (1 + i * 0.4));
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur);
    });
  }
  const noiseBuf = {};
  function noise(dur, vol, freq) {
    if (muted) return;
    const a = audio(); if (!a) return;
    let b = noiseBuf[dur];
    if (!b) {
      const n = Math.floor(a.sampleRate * dur); b = noiseBuf[dur] = a.createBuffer(1, n, a.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    }
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; g.gain.value = vol;
    s.connect(f).connect(g).connect(a.destination); s.start();
  }
  const sfx = {
    // st = force du choc (0 à 1). Hauteur et volume changent un peu à chaque fois, pour ne jamais entendre deux fois le même son.
    clink: (st) => { const k = st === undefined ? 0.7 : st, d = 0.93 + Math.random() * 0.14; tone([2350 * d, 3720 * d, 5600 * d, 7900 * d], 0.3 + k * 0.3, 0.12 + k * 0.2); },
    graze: (st) => { const d = 1 + Math.random() * 0.25; tone([3300 * d, 5100 * d], 0.14, 0.07 + (st || 0) * 0.07); },
    // verre : plus la bouteille est vide, plus le son est clair et résonne longtemps
    glass: (st, hf, fill) => {
      const k = st === undefined ? 0.5 : st, e = 1 - (fill === undefined ? 1 : fill);
      const f = (950 + (hf === undefined ? 0.4 : hf) * 900) * (0.8 + e * 0.75);
      tone([f, f * 2.32, f * 3.9], 0.18 + k * 0.2 + e * 0.5, 0.05 + k * 0.13, e > 0.5 ? 'sine' : 'triangle');
    },
    tick: (v) => { const f = 3800 + Math.random() * 2200; tone([f, f * 1.5], 0.06, 0.03 + (v || 0) * 0.12); },
    floor: (v) => noise(0.06, 0.12 + (v === undefined ? 0.7 : v) * 0.4, 900),
    whoosh: () => noise(0.25, 0.25, 1800),
    fail: () => tone([220, 165], 0.5, 0.2, 'sawtooth'),
    win: () => { tone([523], 0.2, 0.2); setTimeout(() => tone([659], 0.2, 0.2), 150); setTimeout(() => tone([784, 1046], 0.5, 0.2), 300); },
  };
  const buzz = (p) => { try { if (!muted && navigator.vibrate) navigator.vibrate(p); } catch (e) {} };

  // ---------- Toast ----------
  let toastTimer = null;
  function toast(big, small, ms) {
    const t = $('toast');
    t.innerHTML = '';
    t.appendChild(document.createTextNode(big));
    if (small) { const s = document.createElement('small'); s.textContent = small; t.appendChild(s); }
    t.classList.remove('hidden');
    t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), ms || 2600);
  }

  // ---------- Three.js / AR ----------
  let renderer, scene, camera, markerRoot, anchor, units, world;
  let arSource = null, arContext = null;
  let bottleGroup, targetCap, capProto, projectile, trail, trailPts = [];
  let lastSeen = -1e9, tracked = false;
  const tmpP = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3();
  const curP = new THREE.Vector3(), curQ = new THREE.Quaternion(), curS = new THREE.Vector3(1, 1, 1);

  function capTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(128, 110, 10, 128, 128, 128);
    grd.addColorStop(0, '#ffe27a'); grd.addColorStop(0.7, '#f5b700'); grd.addColorStop(1, '#a87400');
    g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#7a1d14'; g.lineWidth = 14; g.beginPath(); g.arc(128, 128, 86, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#7a1d14'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('CAPS', 128, 132);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  function labelTexture() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#f3e6c4'; g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#7a1d14'; g.fillRect(0, 0, 512, 14); g.fillRect(0, 114, 512, 14);
    g.fillStyle = '#2b1a0a'; g.font = 'bold 52px Georgia,serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('LA CAPSERIE', 256, 66);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  let capParts = null; // géométries, matériaux et texture créés une seule fois, partagés par toutes les capsules
  function makeCap(scale) {
    const s = scale || 1, r = Phys.CAP.r, h = Phys.CAP.h;
    if (!capParts) {
      capParts = {
        sideG: new THREE.CylinderGeometry(r, r * 1.08, h, 21, 1, true),
        topG: new THREE.CircleGeometry(r, 32), innerG: new THREE.CircleGeometry(r, 24),
        metal: new THREE.MeshStandardMaterial({ color: 0xd9a400, metalness: 0.7, roughness: 0.3 }),
        topM: new THREE.MeshStandardMaterial({ map: capTexture(), metalness: 0.5, roughness: 0.35 }),
        innerM: new THREE.MeshStandardMaterial({ color: 0x8c8c8c, metalness: 0.8, roughness: 0.4 }),
      };
    }
    const grp = new THREE.Group();
    const side = new THREE.Mesh(capParts.sideG, capParts.metal);
    const top = new THREE.Mesh(capParts.topG, capParts.topM);
    top.rotation.x = -Math.PI / 2; top.position.y = h / 2;
    const inner = new THREE.Mesh(capParts.innerG, capParts.innerM);
    inner.rotation.x = Math.PI / 2; inner.position.y = -h / 2 + 0.0005;
    grp.add(side, top, inner);
    grp.scale.setScalar(s);
    return grp;
  }
  function makeBottle() {
    const g = new THREE.Group();
    const pts = Phys.BOTTLE.profile.map((p) => new THREE.Vector2(p[1], p[0]));
    pts.unshift(new THREE.Vector2(0, 0));
    pts.push(new THREE.Vector2(0.0105, Phys.BOTTLE.height));
    const glass = new THREE.MeshStandardMaterial({ color: 0x5a3208, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.5, depthWrite: false });
    const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), glass);
    body.renderOrder = 2;
    // la bière dedans : son niveau suit ce qu'il reste au joueur
    const beerMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: 0xc77a12, roughness: 0.3, metalness: 0, transparent: true, opacity: 0.92 }));
    const foamMesh = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshStandardMaterial({ color: 0xfff3d6, roughness: 0.9 }));
    foamMesh.rotation.x = -Math.PI / 2;
    beerMesh.renderOrder = 1; foamMesh.renderOrder = 1;
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0313, 0.0313, 0.05, 40, 1, true), new THREE.MeshStandardMaterial({ map: labelTexture(), roughness: 0.8 }));
    label.position.y = 0.07;
    // reflet
    const shine = new THREE.Mesh(new THREE.PlaneGeometry(0.006, 0.12), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25 }));
    shine.position.set(-0.014, 0.08, 0.028); shine.rotation.y = -0.4;
    // ombre
    const sc = document.createElement('canvas'); sc.width = sc.height = 64;
    const sg = sc.getContext('2d'); const rg = sg.createRadialGradient(32, 32, 2, 32, 32, 32);
    rg.addColorStop(0, 'rgba(0,0,0,.55)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); sg.fillStyle = rg; sg.fillRect(0, 0, 64, 64);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.001;
    g.add(shadow, beerMesh, foamMesh, body, label, shine);
    g.userData.beer = { mesh: beerMesh, foam: foamMesh, shown: -1 };
    setBeerLevel(g, 1);
    return g;
  }
  // Bière restante (0 à 1) -> hauteur du liquide : le corps de la bouteille contient presque tout
  let beerFill = 1, beerWant = 1;
  const BEER_TOP = 0.19;
  function beerHeight(f) { return f <= 0 ? 0 : 0.006 + Math.pow(f, 1.1) * (BEER_TOP - 0.006); }
  function setBeerLevel(bottle, f) {
    const B = bottle && bottle.userData.beer;
    if (!B || Math.abs(f - B.shown) < 0.002) return;
    B.shown = f;
    const beerMesh = B.mesh, foamMesh = B.foam;
    const h = beerHeight(f);
    beerMesh.visible = foamMesh.visible = h > 0.003;
    if (!beerMesh.visible) return;
    const prof = Phys.BOTTLE.profile, pts = [new THREE.Vector2(0, 0.004)];
    for (const q of prof) if (q[0] > 0.004 && q[0] < h) pts.push(new THREE.Vector2(q[1] * 0.9, q[0]));
    const rTop = Phys.bottleRadiusAt(h) * 0.9;
    pts.push(new THREE.Vector2(rTop, h), new THREE.Vector2(0, h));
    beerMesh.geometry.dispose(); beerMesh.geometry = new THREE.LatheGeometry(pts, 28);
    foamMesh.position.y = h + 0.0008; foamMesh.scale.setScalar(rTop);
  }
  function wantedFill() { // bière restante dans la bouteille visée
    if (mode === 'solo' || !state) return 1;
    const b = Rules.beerInfo(state, targetIdx());
    return b ? b.fill : 1;
  }

  function initThree() {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!qs.get('shot') });
    renderer.setClearColor(0x000000, 0);
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    const cv = renderer.domElement;
    cv.style.position = 'absolute'; cv.style.top = '0'; cv.style.left = '0'; cv.style.zIndex = '1';
    document.body.appendChild(cv);
    scene = new THREE.Scene();
    hemiLight = new THREE.HemisphereLight(0xfff4e0, 0x403020, 0.75); scene.add(hemiLight);
    const dl = dirLight = new THREE.DirectionalLight(0xffffff, 0.7); dl.position.set(0.5, 2, 1); scene.add(dl);

    markerRoot = new THREE.Group(); markerRoot.visible = false; scene.add(markerRoot); // invisible tant que le marqueur n'est pas vu
    anchor = new THREE.Group(); anchor.matrixAutoUpdate = false; anchor.visible = false; scene.add(anchor);
    units = new THREE.Group(); anchor.add(units);          // mètres -> unités "taille du marqueur"
    world = new THREE.Group(); units.add(world);           // repère du jeu : bouteille à l'origine, y vers le haut

    bottleGroup = makeBottle(); world.add(bottleGroup);
    capProto = makeCap(1);
    targetCap = new THREE.Group(); world.add(targetCap);
    projectile = makeCap(1); projectile.visible = false; world.add(projectile);
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(60 * 3), 3));
    trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ color: 0xf5b700, transparent: true, opacity: 0.7 }));
    trail.frustumCulled = false; world.add(trail);
    const ag = new THREE.BufferGeometry(); ag.setAttribute('position', new THREE.BufferAttribute(new Float32Array(AIM_N * 3), 3));
    aimDots = new THREE.Points(ag, new THREE.PointsMaterial({ color: 0xffffff, size: 4, sizeAttenuation: false, transparent: true, opacity: 0.85, depthTest: false }));
    aimDots.frustumCulled = false; aimDots.visible = false; world.add(aimDots);
    initFx();
    initWindFx();
    applyGeometrySettings();
    if (qs.get('dbg')) { // contour du marqueur, pour vérifier l'alignement
      const m = cfg().markerM, h = m / 2;
      const g = new THREE.BufferGeometry().setFromPoints([[-h, h], [h, h], [h, -h], [-h, -h], [-h, h]].map((q) => new THREE.Vector3(q[0], 0.002, q[1])));
      world.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x00ff66 })));
    }
  }

  const AIM_N = 26;
  let aimDots = null, pixelRatio = 1;
  let hitScaleShown = -1;
  function applyGeometrySettings() {
    const c = cfg();
    units.scale.setScalar(1 / c.markerM);
    if (c.orientation === 'stand' && !demo) {
      // marqueur debout face au joueur : la bouteille est posée devant son bord bas
      world.rotation.set(-Math.PI / 2, 0, 0);
      worldBase.set(0, 0.07, c.markerM / 2);
    } else {
      world.rotation.set(0, 0, 0); worldBase.set(0, 0, 0);
    }
    placeWorld();
    if (hitScaleShown !== c.hitScale) {
      hitScaleShown = c.hitScale;
      targetCap.clear();
      const vis = CAP_VIS; // capsule visible de la largeur du goulot (la zone de contact, elle, dépend de la difficulté)
      const cap = makeCap(vis); cap.rotation.x = Math.PI; // retournée sur le goulot
      targetCap.add(cap);
      targetCap.userData.scale = vis;
    }
    resetTargetCap();
  }

  // ---------- Décors (sans marqueur) ----------
  const Decor = window.CapsDecor;
  let decorId = store.get('decor', 'bar'), decorGroup = null, coasterMesh = null, hemiLight = null, dirLight = null;
  if (!Decor.LIST.some((d) => d.id === decorId)) decorId = 'bar';
  function applyDecor(id) {
    decorId = id; store.set('decor', id);
    if (!demo || !scene) return;
    if (decorGroup) { units.remove(decorGroup); disposeTree(decorGroup); decorGroup = null; }
    if (coasterMesh) { world.remove(coasterMesh); disposeTree(coasterMesh); coasterMesh = null; }
    if (scene.background && scene.background.isTexture) scene.background.dispose();
    const d = Decor.build(id, THREE), m = cfg().markerM;
    decorGroup = d.group; units.add(decorGroup); // fixe dans la pièce : seule la bouteille recule
    // les distances des lampes et du brouillard sont en unités de la scène (taille du marqueur), pas en mètres
    decorGroup.traverse((o) => { if (o.isPointLight) o.distance /= m; });
    scene.background = d.bg || null;
    scene.fog = d.fog ? new THREE.Fog(d.fog[0], d.fog[1] / m, d.fog[2] / m) : null;
    hemiLight.color.set(d.hemi[0]); hemiLight.groundColor.set(d.hemi[1]); hemiLight.intensity = d.hemi[2];
    dirLight.intensity = d.dir;
    if (d.coaster) { coasterMesh = Decor.coaster(THREE); world.add(coasterMesh); }
    document.body.style.background = d.bg ? '#000' : 'radial-gradient(ellipse at 50% 30%,#3a3128,#14110d)';
  }
  // libère la mémoire graphique d'un décor qu'on quitte (géométries, matériaux et textures partagés comptés une fois)
  function disposeTree(root) {
    const geo = new Set(), mat = new Set(), tx = new Set();
    root.traverse((o) => {
      if (o.geometry) geo.add(o.geometry);
      (Array.isArray(o.material) ? o.material : o.material ? [o.material] : []).forEach((m) => { mat.add(m); if (m.map) tx.add(m.map); });
    });
    geo.forEach((g) => g.dispose()); tx.forEach((t) => t.dispose()); mat.forEach((m) => m.dispose());
  }
  function decorName(id) { const d = Decor.LIST.find((x) => x.id === id); return d ? d.name : id; }

  // ---------- Niveaux : recul de la bouteille ----------
  // Le repère du jeu (bouteille à l'origine) est décalé derrière le marqueur, dans l'axe joueur → marqueur.
  // La physique et l'affichage suivent tous les deux ce repère : rien d'autre ne change.
  const worldBase = new THREE.Vector3();
  const lane = { back: 0, dir: new THREE.Vector3(0, 0, -1), haveDir: false, off: new THREE.Vector3() };
  const laneV = new THREE.Vector3(), laneM = new THREE.Matrix4();
  function curLevel() {
    if (mode === 'solo') return LV[soloLevel] || LV[0];
    if (!state) return LV[0];
    return Rules.levelForElo(state.players[mode === 'local' ? state.turn : me].elo);
  }
  function placeWorld() {
    lane.off.copy(lane.dir).multiplyScalar(lane.back);
    world.position.copy(lane.off).applyQuaternion(world.quaternion).add(worldBase);
  }
  const DEMO_PITCH = 0.258, DEMO_D = 1.95, DEMO_EYE = 0.75;
  function demoAnchor() { // sans marqueur : le téléphone se redresse un peu quand la bouteille recule
    const m = cfg().markerM, pitch = DEMO_PITCH * Math.atan(DEMO_EYE / (DEMO_D + lane.back)) / Math.atan(DEMO_EYE / DEMO_D);
    anchor.matrix.makeRotationX(pitch).multiply(laneM.makeTranslation(0, -DEMO_EYE / m, -DEMO_D / m));
  }
  function updateLane(dt) {
    const want = curLevel().back, flying = !!(sim && !sim.done), capBusy = capAnim.active || !!capRest;
    if (!flying && !capBusy && anchor.visible) {
      // direction joueur → marqueur, à plat : elle suit doucement le joueur s'il change de place
      world.updateMatrixWorld(true);
      camera.getWorldPosition(laneV); world.worldToLocal(laneV);
      laneV.add(lane.off); laneV.y = 0; // caméra vue depuis le marqueur
      if (laneV.lengthSq() > 0.04) {
        laneV.normalize().negate();
        if (!lane.haveDir || lane.dir.dot(laneV) < -0.3) { lane.dir.copy(laneV); lane.haveDir = true; }
        else lane.dir.lerp(laneV, 1 - Math.exp(-dt * 1.2)).normalize();
      }
    }
    if (!flying) { // la bouteille glisse vers sa nouvelle place quand le niveau change
      lane.back += (want - lane.back) * (1 - Math.exp(-dt * 2.5));
      if (Math.abs(want - lane.back) < 0.002) lane.back = want;
    }
    placeWorld();
    if (demo) demoAnchor();
  }
  // plus la bouteille est loin, plus on lance haut (sinon même à fond la capsule n'arrive pas)
  const extraElev = () => curLevel().back * 4 * Math.PI / 180;

  // ---------- Ventilateur et vent (façon Paper Toss : direction et force changent à chaque lancer) ----------
  const WIND_K = 0.6; // force affichée (0 à 5) -> poussée en m/s²
  const wind = { w: 0, dir: new THREE.Vector3(1, 0, 0), vec: [0, 0, 0], level: -1, shownAt: 0 };
  let fan = null, fanBlades = null, streaks = null;
  const ST_N = 22, stPos = new Float32Array(ST_N * 3), stLen = 0.12;
  function makeFan() {
    const g = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.4, roughness: 0.5 });
    const light = new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: 0.6, roughness: 0.35 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.025, 28), dark); base.position.y = 0.0125;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.26, 12), light); pole.position.y = 0.15;
    const head = new THREE.Group(); head.position.y = 0.3;
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.07, 18), dark); motor.rotation.x = Math.PI / 2; motor.position.z = -0.04;
    const cage = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.005, 8, 40), light);
    const cage2 = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.003, 6, 28), light);
    const spokes = new THREE.Group();
    for (let i = 0; i < 8; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.26, 0.003), light); sp.rotation.z = i * Math.PI / 8; spokes.add(sp); }
    cage.position.z = cage2.position.z = spokes.position.z = 0.03;
    fanBlades = new THREE.Group();
    const bladeM = new THREE.MeshStandardMaterial({ color: 0x4aa3df, metalness: 0.1, roughness: 0.4, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(new THREE.CircleGeometry(0.055, 16, -0.45, 0.9), bladeM);
      b.position.set(0, 0, 0); b.rotation.z = i * Math.PI * 2 / 3; b.rotation.y = 0.35; fanBlades.add(b);
    }
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 8), dark);
    fanBlades.add(hub); fanBlades.position.z = 0.005;
    head.add(motor, fanBlades, cage, cage2, spokes);
    g.add(base, pole, head);
    g.userData.head = head;
    return g;
  }
  function initWindFx() {
    fan = makeFan(); fan.visible = false; world.add(fan);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ST_N * 6), 3));
    streaks = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xcfefff, transparent: true, opacity: 0.5, depthWrite: false }));
    streaks.frustumCulled = false; streaks.visible = false; world.add(streaks);
    for (let i = 0; i < ST_N; i++) resetStreak(i, true);
  }
  function resetStreak(i, anywhere) { // filets d'air qui traversent l'allée, du ventilateur vers l'autre côté
    const t = anywhere ? Math.random() : 0;
    const along = rnd(-0.25, 1.1); // autour de la bouteille, côté lanceur
    const across = (t - 0.5) * 1.1;
    stPos[i * 3] = -lane.dir.x * along + wind.dir.x * across;
    stPos[i * 3 + 1] = rnd(0.05, 0.45);
    stPos[i * 3 + 2] = -lane.dir.z * along + wind.dir.z * across;
  }
  function rollWind() {
    const L = curLevel();
    wind.level = L.n;
    if (!L.wind) { wind.w = 0; wind.vec = [0, 0, 0]; if (fan) { fan.visible = false; streaks.visible = false; } renderWind(); return; }
    wind.w = Math.round((L.wind[0] + Math.random() * (L.wind[1] - L.wind[0])) * 10) / 10;
    const side = laneV.crossVectors(UP, lane.dir).normalize(); // en travers de l'allée
    wind.dir.copy(side).applyAxisAngle(UP, (Math.random() < 0.5 ? 0 : Math.PI) + rnd(-1, 1) * (L.spread || 0)).normalize();
    const acc = wind.w * WIND_K;
    wind.vec = [wind.dir.x * acc, 0, wind.dir.z * acc];
    if (fan) {
      // le ventilateur est posé du côté d'où vient le vent, à hauteur de la bouteille, et souffle en travers
      const p = laneV.copy(wind.dir).multiplyScalar(-0.55).addScaledVector(lane.dir, -0.12);
      fan.position.set(p.x, 0, p.z);
      fan.rotation.set(0, Math.atan2(wind.dir.x, wind.dir.z), 0);
      fan.visible = true; streaks.visible = true;
      for (let i = 0; i < ST_N; i++) resetStreak(i, true);
    }
    renderWind();
  }
  function stepWind(dt, now) {
    if (wind.level !== curLevel().n && !(sim && !sim.done)) rollWind();
    if (!fan || !fan.visible) return;
    fanBlades.rotation.z -= dt * (8 + wind.w * 9);
    const sp = 0.6 + wind.w * 0.45, arr = streaks.geometry.attributes.position.array;
    streaks.material.opacity = 0.18 + wind.w * 0.07;
    for (let i = 0; i < ST_N; i++) {
      stPos[i * 3] += wind.dir.x * sp * dt; stPos[i * 3 + 2] += wind.dir.z * sp * dt;
      const across = stPos[i * 3] * wind.dir.x + stPos[i * 3 + 2] * wind.dir.z;
      if (across > 0.6) resetStreak(i, false);
      arr[i * 6] = stPos[i * 3]; arr[i * 6 + 1] = stPos[i * 3 + 1]; arr[i * 6 + 2] = stPos[i * 3 + 2];
      arr[i * 6 + 3] = stPos[i * 3] - wind.dir.x * stLen; arr[i * 6 + 4] = stPos[i * 3 + 1]; arr[i * 6 + 5] = stPos[i * 3 + 2] - wind.dir.z * stLen;
    }
    streaks.geometry.attributes.position.needsUpdate = true;
    if (now - wind.shownAt > 200) { wind.shownAt = now; renderWindArrow(); }
  }
  function renderWind() {
    const on = wind.w > 0 || !!curLevel().wind;
    $('windPill').classList.toggle('hidden', !on);
    $('windPill').classList.toggle('strong', wind.w >= 3);
    $('windVal').textContent = wind.w.toFixed(1).replace('.', ',');
    renderWindArrow();
    renderLevelPill();
  }
  function renderWindArrow() { // flèche vue depuis le lanceur : vers le haut = le vent pousse vers la bouteille
    if (!world || !camera || $('windPill').classList.contains('hidden')) return;
    const f = camFrame(), fh = laneV.set(f.fwd.x, 0, f.fwd.z).normalize();
    const lat = wind.dir.dot(f.right), dep = wind.dir.dot(fh);
    $('windArrow').style.transform = 'rotate(' + (Math.atan2(-dep, lat) * 180 / Math.PI).toFixed(0) + 'deg)';
  }
  function renderLevelPill() {
    const L = curLevel(), el = $('levelPill');
    let who = '';
    if (mode === 'local' && state) who = state.players[state.turn].name + ' · ';
    el.textContent = who + 'Niveau ' + L.n + ' · ' + L.label + (mode === 'solo' ? ' ▸' : '');
  }

  // ---------- Capsule posée : vol, rebonds, roulade, vacillement ----------
  const UP = new THREE.Vector3(0, 1, 0), XA = new THREE.Vector3(1, 0, 0), ZA = new THREE.Vector3(0, 0, 1);
  const rotAxis = new THREE.Vector3(), rotQ = new THREE.Quaternion(), qA = new THREE.Quaternion(), qB = new THREE.Quaternion();
  const vA = new THREE.Vector3(), vB = new THREE.Vector3(), eB = new THREE.Euler();
  function rotStep(q, w, dt) { // fait tourner q à la vitesse angulaire w (rad/s, repère du jeu)
    const a = w.length() * dt; if (a < 1e-6) return;
    q.premultiply(rotQ.setFromAxisAngle(rotAxis.copy(w).normalize(), a));
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const LIP = 0.0135; // rayon du goulot
  const capAnim = {
    mode: null, // fly (en l'air) | roll (roule sur la tranche) | settle (tourne en se couchant) | wobble (vacille sur le goulot)
    t: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), w: new THREE.Vector3(), target: new THREE.Vector3(),
    bounces: 0, tilt: 0, tilt0: 0, psi: 0, psiTick: 0, tickAt: -1, dir: 1, face: 0, s: 0, th: 0, turn: 0, roll: 0, amp: 0, yawV: 0,
    get active() { return this.mode !== null; },
  };
  const capOff = new THREE.Vector3(); let capYaw = 0; // décalage et rotation de la capsule sur le goulot (après un effleurement)
  let capRest = null; // position au sol de la capsule tombée
  let holdDown = 0;   // garde la capsule au sol le temps que le score arrive
  const capR = () => Phys.CAP.r * (targetCap.userData.scale || 1), capHH = () => Phys.CAP.h * (targetCap.userData.scale || 1) / 2;

  // La bouteille tremble quand on tape le verre
  const bw = { t: 9, ax: 0, az: 0 };
  function kickBottle(dx, dz, speed, y) {
    const e = 1 - beerFill; // vide, elle est plus légère : elle vacille bien plus
    const l = Math.hypot(dx, dz) || 1, a = Math.min(0.04 + e * 0.07, speed * (0.006 + e * 0.009) * clamp(y / Phys.BOTTLE.height, 0.15, 1));
    bw.ax = a * dz / l; bw.az = -a * dx / l; bw.t = 0;
  }
  function stepBottle(dt) {
    if (bw.t > 2) { if (bottleGroup.rotation.x || bottleGroup.rotation.z) bottleGroup.rotation.set(0, 0, 0); return false; }
    bw.t += dt;
    const f = Math.exp(-(5.5 - 2.5 * (1 - beerFill)) * bw.t) * Math.sin(bw.t * (44 - 14 * (1 - beerFill)));
    bottleGroup.rotation.set(bw.ax * f, 0, bw.az * f);
    return true;
  }
  // Pose la capsule sur le goulot (elle suit la bouteille qui tremble) ; tilt/psi = bascule en cours
  function placeCapOnBottle(tilt, psi) {
    const rx = bottleGroup.rotation.x, rz = bottleGroup.rotation.z, h = Phys.CAP_Y, q = targetCap.quaternion;
    targetCap.position.set(capOff.x - h * rz, h + 0.0005 + LIP * Math.sin(Math.abs(tilt)), capOff.z + h * rx);
    q.setFromEuler(eB.set(rx, 0, rz));
    if (tilt) q.multiply(qA.setFromAxisAngle(UP, psi)).multiply(qB.setFromAxisAngle(XA, tilt)).multiply(qA.setFromAxisAngle(UP, -psi));
    q.multiply(qA.setFromAxisAngle(UP, capYaw));
  }
  function resetTargetCap() {
    capAnim.mode = null; capRest = null; capOff.set(0, 0, 0); capYaw = 0;
    placeCapOnBottle(0, 0);
  }
  // Elle tombe : sa trajectoire vient du choc (direction, force, endroit touché)
  function knockTargetCap(imp) {
    const A = capAnim, u = imp.u, n = imp.n;
    A.mode = 'fly'; A.t = 0; A.bounces = 0; A.tickAt = -1;
    A.p.copy(targetCap.position);
    A.v.set(u[0], u[1], u[2]).multiplyScalar(0.7);
    A.v.applyAxisAngle(UP, rnd(-0.2, 0.2)).multiplyScalar(rnd(0.85, 1.15));
    if (imp.kind === 'hit' && A.v.y < 0.6) A.v.y += rnd(0.1, 0.9);
    const sp = A.v.length(); if (sp > 3.8) A.v.multiplyScalar(3.8 / sp);
    const uh = Math.hypot(A.v.x, A.v.z) || 1e-3, k = Math.min(sp, 3) / capR();
    // culbute si elle est prise par en dessous ou par le dessus, vrille si elle est prise sur le côté
    vA.set(A.v.z / uh, 0, -A.v.x / uh); // axe horizontal, en travers de sa course
    const tumble = clamp(-n[1] * 1.4 + rnd(-0.5, 0.5), -1.6, 1.6) * k * 0.2;
    const yaw = (n[0] * u[2] - n[2] * u[0]) / (Math.hypot(u[0], u[2]) + 0.01) * k * 0.3 + rnd(-5, 5);
    A.w.copy(vA).multiplyScalar(tumble).addScaledVector(UP, yaw);
    if (A.w.length() > 40) A.w.setLength(40);
  }
  // Elle tient bon : elle vacille, tourne un peu et glisse de quelques millimètres sur le goulot
  function wobbleTargetCap(imp) {
    const A = capAnim, u = imp.u, uh = Math.hypot(u[0], u[2]);
    A.mode = 'wobble'; A.t = 0; A.tickAt = -1;
    A.amp = clamp(0.1 + imp.an * 0.04, 0.12, 0.42);
    A.psi = A.psiTick = uh > 0.05 ? Math.atan2(u[0], u[2]) : rnd(0, 6.28);
    A.dir = Math.random() < 0.5 ? -1 : 1;
    A.yawV = rnd(-9, 9);
    const sh = Math.min(0.006, 0.0015 + uh * 0.003);
    A.target.copy(capOff); if (uh > 0.05) { A.target.x += u[0] / uh * sh; A.target.z += u[2] / uh * sh; }
    if (A.target.length() > 0.007) A.target.setLength(0.007);
  }
  function startRoll(hs) { // elle retombe sur la tranche et roule en tournant
    const A = capAnim;
    A.mode = 'roll'; A.t = 0; A.tickAt = -1;
    A.s = Math.min(1.5, hs * 0.85); A.th = Math.atan2(A.v.x, A.v.z);
    A.turn = (Math.random() < 0.5 ? -1 : 1) * rnd(0.5, 2); A.dir = Math.random() < 0.5 ? -1 : 1; A.roll = 0;
  }
  function startSettle(axis) { // elle tourne sur elle-même de plus en plus vite en se couchant, comme une pièce
    const A = capAnim, sg = axis.y >= 0 ? 1 : -1;
    A.mode = 'settle'; A.t = 0; A.tickAt = -1;
    A.face = sg > 0 ? 0 : Math.PI;
    A.psi = A.psiTick = Math.atan2(axis.x * sg, axis.z * sg);
    A.tilt0 = A.tilt = clamp(Math.acos(Math.min(1, Math.abs(axis.y))), 0.15, 1.25);
    A.dir = Math.random() < 0.5 ? -1 : 1;
    A.v.y = 0;
  }
  function capTick(vol) { // cliquetis : un tic à chaque demi-tour
    const A = capAnim;
    if (Math.abs(A.psi - A.psiTick) > Math.PI && A.t - A.tickAt > 0.05) { A.psiTick = A.psi; A.tickAt = A.t; sfx.tick(vol); }
  }
  function layTargetCapDown() {
    if (capAnim.active || capRest) return;
    capRest = [0.09, capHH(), 0.06];
    targetCap.position.set(capRest[0], capRest[1], capRest[2]); targetCap.rotation.set(0, 0.6, 0);
  }
  function stepCapAnim(dt) {
    const A = capAnim; if (!A.mode) return;
    const R = capR(), HH = capHH(), q = targetCap.quaternion;
    A.t += dt;
    if (A.mode === 'wobble') {
      const tilt = A.amp * Math.exp(-3.2 * A.t);
      A.psi += A.dir * 15 * dt;
      capOff.lerp(A.target, 1 - Math.exp(-10 * dt));
      capYaw += A.yawV * dt; A.yawV *= Math.exp(-3 * dt);
      capTick(tilt / A.amp * 0.5);
      if (tilt < 0.012) { A.mode = null; placeCapOnBottle(0, 0); } else placeCapOnBottle(tilt, A.psi);
      return;
    }
    if (A.mode === 'fly') {
      A.v.y -= Phys.G * dt; A.p.addScaledVector(A.v, dt);
      rotStep(q, A.w, dt);
      vA.copy(UP).applyQuaternion(q);
      const sinT = Math.sqrt(Math.max(0, 1 - vA.y * vA.y)), floorY = R * sinT + HH * Math.abs(vA.y);
      if (A.p.y < floorY && A.v.y < 0) {
        A.p.y = floorY;
        const hit = -A.v.y, hs = Math.hypot(A.v.x, A.v.z);
        if (hit > 0.55 && A.bounces < 6) {
          // rebond : hauteur, direction et rotation changent à chaque fois
          A.bounces++;
          A.v.y = hit * rnd(0.28, 0.52);
          const f = rnd(0.5, 0.8); A.v.x *= f; A.v.z *= f;
          A.v.applyAxisAngle(UP, rnd(-0.45, 0.45));
          A.w.multiplyScalar(0.35); A.w.x += rnd(-1, 1) * (5 + hit * 5); A.w.y += rnd(-1, 1) * 8; A.w.z += rnd(-1, 1) * (5 + hit * 5);
          sfx.tick(Math.min(1, hit / 3)); burst(A.p, 4, 0.5, DUST, 0.4);
        } else if (hs > 0.5 && (sinT > 0.9 || Math.random() < 0.15)) startRoll(hs);
        else startSettle(vA);
      } else if (A.t > 6) { A.p.y = HH; startSettle(UP); }
      targetCap.position.copy(A.p);
      return;
    }
    if (A.mode === 'roll') {
      A.s -= dt;
      A.th += A.turn * dt * (1 + 0.5 / (Math.max(0, A.s) + 0.25));
      const lean = Math.min(0.6, 0.12 / (Math.max(0, A.s) + 0.15));
      A.p.x += Math.sin(A.th) * A.s * dt; A.p.z += Math.cos(A.th) * A.s * dt;
      A.p.y = R * Math.cos(lean) + HH * Math.sin(lean);
      A.roll += A.s / R * dt;
      q.setFromAxisAngle(UP, A.th).multiply(qA.setFromAxisAngle(ZA, -(Math.PI / 2 - lean) * A.dir)).multiply(qB.setFromAxisAngle(UP, A.roll * A.dir));
      targetCap.position.copy(A.p);
      if (A.t - A.tickAt > 0.1) { A.tickAt = A.t; sfx.tick(0.04); }
      if (A.s < 0.2 || A.t > 1.3) { A.v.set(Math.sin(A.th) * A.s, 0, Math.cos(A.th) * A.s); startSettle(vA.copy(UP).applyQuaternion(q)); }
      return;
    }
    // settle
    A.tilt = A.tilt0 * Math.exp(-4.5 * A.t);
    A.psi += A.dir * dt * Math.min(50, 6 + 4 * A.tilt0 / (A.tilt + 0.04));
    const d = Math.exp(-5 * dt); A.v.x *= d; A.v.z *= d; A.p.x += A.v.x * dt; A.p.z += A.v.z * dt;
    capTick(A.tilt / A.tilt0 * 0.45);
    if (A.tilt < 0.02) { A.tilt = 0; A.mode = null; }
    A.p.y = R * Math.sin(A.tilt) + HH * Math.cos(A.tilt);
    q.setFromAxisAngle(UP, A.psi).multiply(qA.setFromAxisAngle(XA, A.tilt + A.face));
    targetCap.position.copy(A.p);
    if (!A.mode) capRest = A.p.toArray();
  }

  // ---------- Effets d'impact : étincelles, onde, ralenti ----------
  const SP_N = 64, GOLD = [1, 0.8, 0.3], WHITE = [1, 1, 1], DUST = [0.8, 0.72, 0.58], GLASS = [0.75, 0.95, 1];
  let sparks = null, ring = null, ringT = 9, ringMax = 0.15, spNext = 0, spAny = false, slowUntil = 0;
  const spVel = new Float32Array(SP_N * 3), spLife = new Float32Array(SP_N), spMax = new Float32Array(SP_N);
  function initFx() {
    const dot = document.createElement('canvas'); dot.width = dot.height = 32;
    const dg = dot.getContext('2d'), gr = dg.createRadialGradient(16, 16, 1, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    dg.fillStyle = gr; dg.fillRect(0, 0, 32, 32);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SP_N * 3).fill(-50), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SP_N * 4), 4)); // rouge, vert, bleu, opacité
    sparks = new THREE.Points(g, new THREE.PointsMaterial({ size: 9, sizeAttenuation: false, map: new THREE.CanvasTexture(dot), vertexColors: true, transparent: true, depthTest: false, depthWrite: false }));
    sparks.frustumCulled = false; sparks.visible = false; world.add(sparks);
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'); x.strokeStyle = '#fff'; x.lineWidth = 9; x.beginPath(); x.arc(64, 64, 52, 0, Math.PI * 2); x.stroke();
    ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, depthWrite: false }));
    ring.visible = false; world.add(ring);
  }
  function xyz(at) { return at.isVector3 ? [at.x, at.y, at.z] : at; }
  function burst(at, n, speed, rgb, up) { // gerbe de n étincelles
    if (!sparks) return;
    const a = xyz(at), pos = sparks.geometry.attributes.position.array, col = sparks.geometry.attributes.color.array;
    for (let i = 0; i < n; i++) {
      const k = spNext; spNext = (spNext + 1) % SP_N;
      const th = Math.random() * 6.283, cz = Math.random() * 2 - 1, sr = Math.sqrt(1 - cz * cz), sp = speed * rnd(0.3, 1);
      spVel[k * 3] = Math.cos(th) * sr * sp; spVel[k * 3 + 1] = cz * sp + (up || 0); spVel[k * 3 + 2] = Math.sin(th) * sr * sp;
      pos[k * 3] = a[0]; pos[k * 3 + 1] = a[1]; pos[k * 3 + 2] = a[2];
      col[k * 4] = rgb[0]; col[k * 4 + 1] = rgb[1]; col[k * 4 + 2] = rgb[2]; col[k * 4 + 3] = 1;
      spLife[k] = spMax[k] = rnd(0.22, 0.5);
    }
    spAny = true; sparks.visible = true;
  }
  function flash(at, size, rgb) { // onde de choc
    if (!ring) return;
    const a = xyz(at); ring.position.set(a[0], a[1], a[2]); ring.material.color.setRGB(rgb[0], rgb[1], rgb[2]);
    ringT = 0; ringMax = size; ring.visible = true;
  }
  function stepFx(dt) {
    if (ring && ring.visible) {
      ringT += dt;
      const k = Math.min(1, ringT / 0.3), sc = ringMax * (0.15 + 0.85 * (1 - (1 - k) * (1 - k)));
      ring.scale.set(sc, sc, 1); ring.material.opacity = (1 - k) * 0.9;
      if (k >= 1) ring.visible = false;
    }
    if (!spAny) return;
    const pos = sparks.geometry.attributes.position.array, col = sparks.geometry.attributes.color.array;
    let any = false;
    for (let k = 0; k < SP_N; k++) {
      if (spLife[k] <= 0) continue;
      spLife[k] -= dt;
      const i = k * 3;
      if (spLife[k] <= 0) { pos[i + 1] = -50; col[k * 4 + 3] = 0; continue; }
      any = true;
      spVel[i + 1] -= 5 * dt;
      pos[i] += spVel[i] * dt; pos[i + 1] += spVel[i + 1] * dt; pos[i + 2] += spVel[i + 2] * dt;
      col[k * 4 + 3] = spLife[k] / spMax[k];
    }
    sparks.geometry.attributes.position.needsUpdate = true; sparks.geometry.attributes.color.needsUpdate = true;
    spAny = any; if (!any) sparks.visible = false;
  }
  function pulseCrosshair() { const c = $('crosshair'); c.classList.remove('hit'); void c.offsetWidth; c.classList.add('hit'); }

  function onResize() {
    if (demo) {
      renderer.setSize(window.innerWidth, window.innerHeight);
      camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
      return;
    }
    if (!arSource) return;
    // Vidéo et rendu 3D couvrent l'écran avec exactement le même cadrage (recadrage centré, sans déformation).
    const v = arSource.domElement, vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) return;
    sizedFor = vw + 'x' + vh + '@' + window.innerWidth + 'x' + window.innerHeight;
    const W = window.innerWidth, H = window.innerHeight, k = Math.max(W / vw, H / vh);
    const w = Math.round(vw * k), h = Math.round(vh * k);
    renderer.setSize(w, h, false);
    [v, renderer.domElement].forEach((el) => {
      Object.assign(el.style, { position: 'absolute', width: w + 'px', height: h + 'px', left: Math.round((W - w) / 2) + 'px', top: Math.round((H - h) / 2) + 'px', margin: '0' });
    });
  }

  let started = false, sizedFor = '';
  function startAR() {
    if (started) { applyGeometrySettings(); return; }
    started = true;
    initThree();
    if (demo) {
      camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.01, 200);
      scene.add(camera);
      document.body.classList.add('demo');
      document.body.style.background = 'radial-gradient(ellipse at 50% 30%,#3a3128,#14110d)';
      const m = cfg().markerM;
      // bouteille à 2 m devant, sol 75 cm sous les yeux
      demoAnchor(); // téléphone incliné vers le sol
      anchor.visible = true; tracked = true; lastSeen = 1e12;
      applyDecor(decorId);
      setTrack(true, 'Sans marqueur');
    } else {
      camera = new THREE.Camera(); scene.add(camera);
      const sw = +(qs.get('srcw') || 1280), sh = +(qs.get('srch') || 960); // surchargeable pour les tests
      arSource = new THREEx.ArToolkitSource({ sourceType: 'webcam', sourceWidth: sw, sourceHeight: sh, displayWidth: sw, displayHeight: sh });
      arSource.init(function () {
        arSource.domElement.addEventListener('canplay', () => { initContext(); });
        if (arSource.domElement.readyState >= 3) initContext();
        setTimeout(onResize, 400); setTimeout(onResize, 1500);
      }, function (err) {
        setTrack(false, 'Caméra refusée');
        toast('Caméra indisponible', "Autorise l'accès à la caméra dans le navigateur, puis recharge la page.", 8000);
        console.error(err);
      });
    }
    window.addEventListener('resize', () => setTimeout(onResize, 200));
    window.addEventListener('orientationchange', () => setTimeout(() => {
      onResize();
      const v = arSource && arSource.domElement;
      if (v && ctxInit && ((v.videoHeight > v.videoWidth) !== portraitAR)) toast('Garde le téléphone en portrait', 'Ou recharge la page après avoir tourné le téléphone', 4000);
    }, 800));
    requestAnimationFrame(loop);
  }
  let ctxInit = false, portraitAR = false;
  function initContext() {
    if (ctxInit) return; ctxInit = true;
    // Téléphone en portrait : on analyse l'image en portrait avec des paramètres caméra tournés,
    // sinon AR.js écrase l'image en 4:3 paysage et la bouteille apparaît étirée en hauteur.
    const v = arSource.domElement;
    portraitAR = (v.videoHeight || 0) > (v.videoWidth || 1);
    arContext = new THREEx.ArToolkitContext({
      cameraParametersUrl: portraitAR ? 'data/camera_para_portrait.dat' : 'data/camera_para.dat',
      detectionMode: 'mono',
      canvasWidth: portraitAR ? 600 : 800, canvasHeight: portraitAR ? 800 : 600,
      maxDetectionRate: 30, // 30 analyses/s suffisent : le rendu, lui, reste lissé à 60 images/s
    });
    arContext.init(function () {
      camera.projectionMatrix.copy(arContext.getProjectionMatrix());
      onResize();
    });
    new THREEx.ArMarkerControls(arContext, markerRoot, { type: 'pattern', patternUrl: 'data/patt.hiro', changeMatrixMode: 'modelViewMatrix', minConfidence: 0.5 });
  }

  function setTrack(ok, txt) {
    const p = $('trackPill');
    p.textContent = txt || (ok ? 'Marqueur repéré' : 'Cherche le marqueur…');
    p.classList.toggle('ok', ok); p.classList.toggle('bad', !ok);
  }

  // ---------- Lancer ----------
  let sim = null, simInfo = null, flightEnd = 0;
  const projW = new THREE.Vector3(); // rotation de la capsule lancée
  function tumble(m) { projW.set(rnd(-1, 1), rnd(-0.5, 0.5), rnd(-1, 1)).setLength(m); } // après un choc, elle culbute
  function camFrame() {
    world.updateMatrixWorld(true);
    const inv = world.matrixWorld.clone().invert();
    const pos = new THREE.Vector3(0, 0, 0).applyMatrix4(inv);
    const fwd = new THREE.Vector3(0, 0, -1).applyMatrix4(inv).sub(pos).normalize();
    const up = new THREE.Vector3(0, 1, 0).applyMatrix4(inv).sub(pos).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
    return { pos, fwd, up, right };
  }
  function canThrow() {
    if (sim && !sim.done) return false;
    if (!anchor || !anchor.visible) return false;
    if (mode === 'solo') return !(solo && solo.capDown);
    if (!state || state.phase === 'over') return false;
    if (state.phase !== 'normal' && state.phase !== 'revenge') return false;
    if (mode === 'local') return true;
    return state.turn === me;
  }
  function whyNoThrow() {
    if (!anchor || !anchor.visible) return 'Vise le marqueur pour faire apparaître la bouteille';
    if (mode === 'solo') return 'Attends que la capsule soit remise';
    if (!state) return '';
    if (state.phase === 'replace') return state.turn === me || mode === 'local' ? 'Remets ta capsule d\'abord' : state.players[state.turn].name + ' remet sa capsule…';
    if (state.turn !== me && mode !== 'local') return "C'est au tour de " + state.players[state.turn].name;
    return '';
  }

  function throwParams(power, lateral, elev) {
    const f = camFrame();
    const speed = 2.5 + Math.max(0, Math.min(1, power)) * 7;
    const dir = f.fwd.clone().applyAxisAngle(f.up, -lateral).applyAxisAngle(f.right, elev).normalize();
    const start = f.pos.clone().addScaledVector(f.up, -0.08).addScaledVector(f.fwd, 0.12);
    const side = new THREE.Vector3(f.right.x, 0, f.right.z).normalize();
    return { pos: [start.x, start.y, start.z], vel: [dir.x * speed, dir.y * speed, dir.z * speed], side: [side.x, 0, side.z] };
  }
  function shotParams() {
    return {
      elev: { direct: 12, bounce: -6, curveL: 12, curveR: 12 }[shot] * Math.PI / 180 + extraElev(),
      curve: shot === 'curveL' ? -3.2 : shot === 'curveR' ? 3.2 : 0,
      lateral: shot === 'curveL' ? -0.13 : shot === 'curveR' ? 0.13 : 0,
    };
  }
  // Aperçu de la trajectoire (mode Jauge, en entraînement ou en Facile)
  function updateAim() {
    if (!gauge || !gauge.preview || !anchor.visible) { aimDots.visible = false; return; }
    const sp = shotParams(), tp = throwParams(gaugeValue(), sp.lateral + sway.ax, sp.elev + sway.ay); // même tremblement que le vrai lancer
    const ps = new Phys.Sim(tp.pos, tp.vel, { targetUp: false, curve: sp.curve, side: tp.side, wind: wind.vec });
    const arr = aimDots.geometry.attributes.position.array;
    let n = 0;
    while (n < AIM_N && !ps.done && ps.bounces === 0) {
      ps.step(0.03);
      arr[n * 3] = ps.p[0]; arr[n * 3 + 1] = ps.p[1]; arr[n * 3 + 2] = ps.p[2]; n++;
    }
    aimDots.geometry.setDrawRange(0, n);
    aimDots.geometry.attributes.position.needsUpdate = true;
    aimDots.visible = true;
  }

  // power 0..1, lateral rad, elev rad, curve m/s²
  function launch(power, lateral, elev, curve) {
    if (!canThrow()) { const w = whyNoThrow(); if (w) toast('Pas encore', w, 1600); return; }
    audio();
    const c = cfg();
    lateral += sway.ax; elev += sway.ay; // la main tremble : la capsule part là où le viseur tangue
    const tp = throwParams(power, lateral, elev);
    sim = new Phys.Sim(tp.pos, tp.vel, { hitScale: c.hitScale, slide: c.slide, targetUp: !targetIsDown(), curve: curve || 0, side: tp.side, wind: wind.vec.slice(), fill: beerFill });
    projectile.quaternion.setFromAxisAngle(XA, 0.3);
    projW.set(0, sim.spin, 0).applyQuaternion(projectile.quaternion); // elle part à plat en tournant sur elle-même
    simInfo = { curve: !!curve, bouncesAtHit: 0, bottleAtHit: 0, reported: false, rec: { pts: [[0, tp.pos[0], tp.pos[1], tp.pos[2]]], ev: [], sent: false } };
    trailPts = [];
    projectile.visible = true;
    flightEnd = 0;
    buzz(15); // pas de son au lancer : on n'entend que les chocs
    if (mode === 'host' || mode === 'guest') send({ t: 'fx', kind: 'throw', player: me });
  }

  function sendReplay(rec, s) {
    rec.sent = true;
    if (!(mode === 'host' || mode === 'guest')) return;
    const r3 = (x) => Math.round(x * 1000) / 1000;
    let pts = rec.pts;
    if (pts.length > 110) { const k = Math.ceil(pts.length / 110); pts = pts.filter((_, i) => i % k === 0 || i === pts.length - 1); }
    send({
      t: 'replay', player: me,
      pts: pts.map((q) => q.map(r3)),
      ev: rec.ev.map((e) => ({ t: r3(e.t), type: e.type, kind: e.kind, knock: e.knock, speed: r3(e.speed || 0), at: (e.at || [0, 0, 0]).map(r3), n: e.n ? e.n.map(r3) : null, u: e.u ? e.u.map(r3) : null })),
      vEnd: s.v.map(r3), done: !!s.done,
    });
  }

  function targetIdx() {
    if (mode === 'host') return 1;
    if (mode === 'guest') return 0;
    if (mode === 'local' && state) return state.phase === 'replace' ? state.turn : 1 - state.turn;
    return 1;
  }
  function targetIsDown() {
    if (mode === 'solo') return !!(solo && solo.capDown);
    return !!(state && state.capDown[targetIdx()]);
  }

  function stepSim(dt) {
    if (!sim) return;
    if (!sim.done) {
      const ev = sim.step(dt);
      const rec = simInfo.rec;
      if (rec && !rec.sent) { // on enregistre le vol pour le rejouer chez l'adversaire, devant sa bouteille
        rec.pts.push([sim.t, sim.p[0], sim.p[1], sim.p[2]]);
        for (const e of ev) if (e.type === 'floor' || e.type === 'bottle' || e.type === 'cap') {
          rec.ev.push({ t: sim.t, type: e.type, kind: e.kind, knock: !!e.knock, speed: e.speed, at: e.at, n: e.n || (sim.impact && sim.impact.n), u: e.type === 'cap' && sim.impact ? sim.impact.u : null });
        }
        // envoyé au choc sur la capsule, ou à la fin du vol (un lob ou un rebond peut toucher tard)
        if (ev.some((e) => e.type === 'cap') || sim.done) sendReplay(rec, sim);
      }
      for (const e of ev) {
        if (e.type === 'floor') { const st = Math.min(1, e.speed / 2.5); sfx.floor(st); burst(e.at, 3 + (st * 4 | 0), 0.5, DUST, 0.5); tumble(8 + st * 14); }
        if (e.type === 'bottle') {
          const st = Math.min(1, e.speed / 6);
          sfx.glass(st, e.at[1] / Phys.BOTTLE.height, beerFill); buzz(10 + (st * 20 | 0));
          burst(e.at, 5 + (st * 6 | 0), 0.8 + st, GLASS, 0.2); kickBottle(-e.n[0], -e.n[2], e.speed, e.at[1]); tumble(12 + st * 16);
        }
        if (e.type === 'cap') {
          simInfo.bouncesAtHit = sim.bounces; simInfo.bottleAtHit = e.kind === 'shake' ? 0 : sim.bottleHits; simInfo.kind = e.kind;
          const st = Math.min(1, e.speed / 8);
          if (e.knock) {
            sfx.clink(st); buzz(e.kind === 'pop' ? [20, 20, 20, 20, 70] : [40, 30, 80]);
            burst(e.at, 14 + (st * 14 | 0), 1.2 + st * 1.8, GOLD, 0.5); flash(e.at, 0.2 + st * 0.12, GOLD); pulseCrosshair();
            knockTargetCap(sim.impact); holdDown = performance.now() + 2600;
            slowUntil = performance.now() + 220; // court ralenti pour voir partir la capsule
          } else {
            sfx.graze(st); if (e.kind === 'top') sfx.glass(st * 0.6, 1, beerFill); buzz(25);
            burst(e.at, 6, 0.8, WHITE, 0.3); flash(e.at, 0.1, WHITE);
            wobbleTargetCap(sim.impact);
          }
          tumble(14 + st * 16);
          const res = sim.result, info = simInfo; setTimeout(() => report(res, info), 650);
        }
        if (e.type === 'end' && !simInfo.reported && sim.result === 'miss') { const info = simInfo; setTimeout(() => report('miss', info), 200); }
      }
      projectile.position.set(sim.p[0], sim.p[1], sim.p[2]);
      if (sim.p[1] <= Phys.CAP.r * 0.31 && Math.abs(sim.v[1]) < 0.01) { // elle glisse au sol : elle se couche à plat
        vA.copy(UP).applyQuaternion(projectile.quaternion);
        qA.setFromUnitVectors(vA, vB.set(0, vA.y >= 0 ? 1 : -1, 0));
        projectile.quaternion.premultiply(qB.identity().slerp(qA, 1 - Math.exp(-14 * dt)));
        projW.x = 0; projW.z = 0; projW.y *= Math.exp(-6 * dt);
      }
      rotStep(projectile.quaternion, projW, dt);
      trailPts.push([sim.p[0], sim.p[1], sim.p[2]]); if (trailPts.length > 60) trailPts.shift();
      const arr = trail.geometry.attributes.position.array;
      for (let i = 0; i < 60; i++) { const q = trailPts[Math.min(i, trailPts.length - 1)] || [0, -10, 0]; arr[i * 3] = q[0]; arr[i * 3 + 1] = q[1]; arr[i * 3 + 2] = q[2]; }
      trail.geometry.attributes.position.needsUpdate = true; trail.visible = true;
    } else {
      if (!flightEnd) { flightEnd = performance.now(); rollWind(); } // nouveau vent à chaque lancer
      if (performance.now() - flightEnd > 1200) { projectile.visible = false; trail.visible = false; sim = null; }
    }
  }

  function report(result, info) { // info = le lancer concerné (pas forcément le dernier lancé)
    if (!info || info.reported) return;
    info.reported = true;
    const figure = result === 'knock' && (info.curve || info.bouncesAtHit > 0 || info.bottleAtHit > 0);
    let figName = '';
    if (figure) figName = info.bouncesAtHit > 0 ? 'Rebond' : info.bottleAtHit > 0 ? 'Carambolage' : 'Effet';
    const flavor = result === 'knock' ? ({ pop: 'En l\'air ! ', slide: 'Elle glisse… ', shake: 'La bouteille tremble… ' }[info.kind] || '')
      : result === 'touch' ? (info.kind === 'top' ? 'Sur le dessus… elle tient bon' : 'Effleurée… elle vacille') : '';
    if (mode === 'solo') return soloReport(result, figName, flavor);
    const player = mode === 'local' ? state.turn : me;
    pendingFigure = figName; pendingFlavor = flavor;
    act({ kind: 'throw', player, result, figure: !!figure });
  }
  let pendingFigure = '', pendingFlavor = '';

  // ---------- Entraînement solo ----------
  function soloReport(result, fig, flavor) {
    solo.throws++;
    if (result === 'knock') {
      solo.hits++; solo.streak++; solo.best = Math.max(solo.best, solo.streak);
      solo.capDown = true;
      toast((fig ? fig + ' ! ' : '') + flavor + 'Tombée !', 'Série : ' + solo.streak, 1800);
      setTimeout(() => { solo.capDown = false; resetTargetCap(); renderHud(); }, 2400);
    } else {
      solo.streak = 0;
      toast(result === 'touch' ? flavor : 'Raté', result === 'touch' ? 'Il faut la faire tomber' : '', 1400);
    }
    renderHud();
  }

  // ---------- Gestes ----------
  const touchEl = $('touch');
  let tr = null, gauge = null;
  function pt(e) { const t = e.changedTouches ? e.changedTouches[0] : e; return { x: t.clientX, y: t.clientY, t: performance.now() }; }
  function onDown(e) {
    e.preventDefault(); audio();
    if (!$('menu').classList.contains('hidden')) return;
    const p = pt(e);
    if (throwMode === 'swipe') { tr = { s: p, pts: [p] }; }
    else {
      if (!canThrow()) { const w = whyNoThrow(); if (w) toast('Pas encore', w, 1500); return; }
      gauge = { t0: performance.now(), v: 0, x0: p.x, preview: mode === 'solo' || cfg().hitScale >= 4 };
      $('gaugeWrap').classList.remove('hidden');
    }
  }
  function onMove(e) {
    e.preventDefault();
    if (tr) { tr.pts.push(pt(e)); if (tr.pts.length > 30) tr.pts.shift(); }
  }
  function onUp(e) {
    e.preventDefault();
    const p = pt(e);
    if (tr) {
      tr.pts.push(p);
      const dyTot = tr.s.y - p.y, dxTot = p.x - tr.s.x;
      const recent = tr.pts.filter((q) => p.t - q.t < 90);
      const q0 = recent[0] || tr.s;
      const dt = Math.max(16, p.t - q0.t);
      const vy = (q0.y - p.y) / dt; // px/ms vers le haut
      tr = null;
      if (dyTot < 40) return;
      const scale = 800 / Math.max(window.innerHeight, 400);
      const power = Math.max(0, Math.min(1, (vy * scale - 0.35) / 2.6));
      let ang = Math.atan2(dxTot, dyTot);                     // angle du geste par rapport à la verticale
      ang = Math.abs(ang) < 0.1 ? 0 : ang - Math.sign(ang) * 0.1; // zone morte : un swipe à peu près droit part droit
      const lateral = Math.max(-0.25, Math.min(0.25, ang * 0.2));
      launch(power, lateral, 12 * Math.PI / 180 + extraElev(), 0);
    }
    if (gauge) {
      const pw = gaugeValue();
      gauge = null; $('gaugeWrap').classList.add('hidden');
      const sp = shotParams();
      launch(pw, sp.lateral, sp.elev, sp.curve);
    }
  }
  function gaugeValue() {
    if (!gauge) return 0;
    const t = (performance.now() - gauge.t0) / 1100; // aller-retour en 2,2 s
    const ph = t % 2; return ph < 1 ? ph : 2 - ph;
  }
  touchEl.addEventListener('touchstart', onDown, { passive: false });
  touchEl.addEventListener('touchmove', onMove, { passive: false });
  touchEl.addEventListener('touchend', onUp, { passive: false });
  // geste interrompu (appel, notification, geste système) : on annule sans lancer
  touchEl.addEventListener('touchcancel', () => { tr = null; gauge = null; $('gaugeWrap').classList.add('hidden'); });
  touchEl.addEventListener('mousedown', (e) => { onDown(e); const mv = (ev) => onMove(ev); const up = (ev) => { onUp(ev); window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); }; window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up); });

  $('modeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    throwMode = b.dataset.mode;
    [...$('modeSeg').children].forEach((x) => x.classList.toggle('on', x === b));
    $('shotSeg').classList.toggle('hidden', throwMode !== 'gauge');
    renderHint();
  });
  $('shotSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    shot = b.dataset.shot;
    [...$('shotSeg').children].forEach((x) => x.classList.toggle('on', x === b));
    renderHint();
  });
  function renderHint() {
    const w = canThrow() ? '' : whyNoThrow();
    $('hint').textContent = w || (throwMode === 'swipe' ? (demo ? 'Glisse vers le haut, en biais pour viser à gauche ou à droite' : 'Vise avec le viseur, puis glisse vers le haut') : 'Maintiens appuyé, relâche au bon niveau');
  }

  // ---------- Ta bouteille (parties à deux téléphones) ----------
  // Petite vue en coin : ta bouteille, ta bière, ta capsule. Le lancer de l'adversaire y est rejoué :
  // on voit la capsule arriver, toucher (ou pas), et ta capsule tomber.
  const home = { on: false, r: null, scene: null, cam: null, bottle: null, cap: null, proj: null, trail: null, trailN: 0,
    rep: null, lastRep: -1e9, frame: 0, fill: 1, dir: new THREE.Vector3(0, 0, 1),
    capMode: 'on', capP: new THREE.Vector3(), capV: new THREE.Vector3(), capW: new THREE.Vector3(), capT: 0, wob: 0, wobPsi: 0, shake: { t: 9, ax: 0, az: 0 } };
  const homeRecent = () => performance.now() - home.lastRep < 4000;
  function initHome() {
    if (home.on) return;
    const box = $('homeBox'), cv = $('homeView');
    try { home.r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); } catch (e) { return; }
    home.on = true;
    box.classList.remove('hidden'); document.body.classList.add('vs');
    home.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    home.r.setSize(cv.clientWidth || 128, cv.clientHeight || 170, false);
    home.r.outputEncoding = THREE.sRGBEncoding;
    const sc = home.scene = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xfff4e0, 0x403020, 0.8));
    const dl = new THREE.DirectionalLight(0xffffff, 0.7); dl.position.set(0.5, 2, 1); sc.add(dl);
    const fc = document.createElement('canvas'); fc.width = fc.height = 128;
    const fg = fc.getContext('2d'), gr = fg.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, '#6b5a45'); gr.addColorStop(0.6, '#3a3128'); gr.addColorStop(1, 'rgba(20,17,13,0)');
    fg.fillStyle = gr; fg.fillRect(0, 0, 128, 128);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(fc), transparent: true, depthWrite: false }));
    floor.rotation.x = -Math.PI / 2; sc.add(floor);
    home.bottle = makeBottle(); sc.add(home.bottle);
    home.cap = new THREE.Group();
    const c = makeCap(CAP_VIS); c.rotation.x = Math.PI; home.cap.add(c); home.cap.userData.scale = CAP_VIS;
    sc.add(home.cap);
    home.proj = makeCap(1); home.proj.visible = false; sc.add(home.proj);
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(90 * 3), 3));
    home.trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ color: 0xff6a5a, transparent: true, opacity: 0.85 }));
    home.trail.frustumCulled = false; home.trail.visible = false; sc.add(home.trail);
    home.cam = new THREE.PerspectiveCamera(46, (cv.clientWidth || 128) / (cv.clientHeight || 170), 0.01, 20);
    homeAim(new THREE.Vector3(0, 0, 1));
    homeCapReset();
  }
  // caméra derrière ta bouteille, tournée vers celui qui lance : on voit la capsule arriver
  function homeAim(towardThrower) {
    home.dir.copy(towardThrower).setY(0); if (home.dir.lengthSq() < 1e-4) home.dir.set(0, 0, 1); home.dir.normalize();
    const side = laneV.crossVectors(UP, home.dir).normalize();
    home.cam.position.copy(home.dir).multiplyScalar(-0.42).addScaledVector(side, 0.05).setY(0.3);
    home.cam.lookAt(home.dir.x * 0.4, 0.13, home.dir.z * 0.4);
  }
  const homeCapH = () => Phys.CAP.h * (home.cap.userData.scale || 1) / 2;
  function homeCapReset() {
    home.capMode = 'on'; home.cap.position.set(0, Phys.CAP_Y + 0.0005, 0); home.cap.rotation.set(0, 0, 0); home.cap.quaternion.identity();
  }
  function homeCapDown() {
    home.capMode = 'down';
    const side = laneV.crossVectors(UP, home.dir).normalize();
    home.cap.position.set(-home.dir.x * 0.12 + side.x * 0.06, homeCapH(), -home.dir.z * 0.12 + side.z * 0.06);
    home.cap.rotation.set(0, 0.6, 0);
  }
  function playReplay(m) {
    if (!home.on || !m || !Array.isArray(m.pts) || m.pts.length < 2) return;
    const pts = m.pts.filter((q) => Array.isArray(q) && q.length === 4 && q.every((x) => typeof x === 'number' && isFinite(x))).slice(0, 130);
    if (pts.length < 2) return;
    const ev = (Array.isArray(m.ev) ? m.ev : []).filter((e) => e && typeof e.t === 'number').slice(0, 20);
    home.rep = { pts, ev, i: 0, t: 0, end: pts[pts.length - 1][0], v: Array.isArray(m.vEnd) ? m.vEnd.map(Number) : [0, 0, 0], tail: 0, p: new THREE.Vector3(), spin: rnd(18, 28) };
    home.lastRep = performance.now();
    homeAim(laneV.set(pts[0][1], 0, pts[0][3]));
    if (home.capMode !== 'on' && !(state && state.capDown[me])) homeCapReset();
    home.proj.visible = true; home.trailN = 0; home.trail.visible = true;
    $('homeBox').classList.add('incoming');
  }
  function homeShake(n, speed, y) {
    const e = 1 - home.fill, l = Math.hypot(n[0], n[2]) || 1, a = Math.min(0.04 + e * 0.07, speed * (0.006 + e * 0.009) * clamp(y / Phys.BOTTLE.height, 0.15, 1));
    home.shake.ax = a * -n[2] / l; home.shake.az = a * n[0] / l; home.shake.t = 0;
  }
  function stepHome(dt, now) {
    if (!home.on) return;
    const R = home.rep;
    let busy = !!R || home.capMode === 'fly' || home.capMode === 'wobble' || home.shake.t < 2;
    // bière : ce qu'il te reste
    const bi = state && Rules.beerInfo(state, me), want = bi ? bi.fill : 1;
    if (Math.abs(home.fill - want) > 0.002) { home.fill = want > home.fill + 0.5 ? want : home.fill + (want - home.fill) * (1 - Math.exp(-dt * 2.2)); setBeerLevel(home.bottle, home.fill); busy = true; }
    if (R) {
      R.t += dt * 0.75; // un peu ralenti, pour bien voir
      while (R.ev.length && R.ev[0].t <= R.t) {
        const e = R.ev.shift(), st = clamp((e.speed || 0) / 6, 0, 1);
        if (e.type === 'floor') sfx.floor(st * 0.7);
        else if (e.type === 'bottle') { sfx.glass(st, (e.at ? e.at[1] : 0.1) / Phys.BOTTLE.height, home.fill); if (e.n) homeShake(e.n, e.speed || 2, e.at ? e.at[1] : 0.1); }
        else if (e.type === 'cap') {
          if (e.knock && e.u) {
            sfx.clink(st); buzz([80, 40, 80]);
            home.capMode = 'fly'; home.capT = 0;
            home.capP.copy(home.cap.position); home.capV.set(e.u[0], e.u[1], e.u[2]).multiplyScalar(0.7);
            if (home.capV.length() > 3.5) home.capV.setLength(3.5);
            home.capW.set(rnd(-1, 1), rnd(-0.5, 0.5), rnd(-1, 1)).setLength(rnd(14, 26));
          } else { sfx.graze(st); home.capMode = 'wobble'; home.capT = 0; home.wob = 0.3; home.wobPsi = rnd(0, 6.28); }
        }
      }
      const P = R.pts;
      if (R.t <= R.end) {
        while (R.i < P.length - 2 && P[R.i + 1][0] < R.t) R.i++;
        const a = P[R.i], b = P[R.i + 1], k = clamp((R.t - a[0]) / ((b[0] - a[0]) || 1e-3), 0, 1);
        R.p.set(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k);
      } else { // après l'impact : elle continue sur sa lancée et retombe
        R.tail += dt * 0.75;
        R.v[1] -= Phys.G * dt * 0.75;
        R.p.x += R.v[0] * dt * 0.75; R.p.y += R.v[1] * dt * 0.75; R.p.z += R.v[2] * dt * 0.75;
        if (R.p.y < Phys.CAP.r * 0.3) { R.p.y = Phys.CAP.r * 0.3; R.v[1] = Math.abs(R.v[1]) * 0.4; R.v[0] *= 0.6; R.v[2] *= 0.6; }
      }
      home.proj.position.copy(R.p);
      home.proj.rotation.y += R.spin * dt;
      if (home.trailN < 90) {
        const arr = home.trail.geometry.attributes.position.array;
        arr[home.trailN * 3] = R.p.x; arr[home.trailN * 3 + 1] = R.p.y; arr[home.trailN * 3 + 2] = R.p.z;
        home.trailN++; home.trail.geometry.setDrawRange(0, home.trailN); home.trail.geometry.attributes.position.needsUpdate = true;
      }
      if (R.tail > 1.1 || R.t > 6) { home.rep = null; home.proj.visible = false; home.trail.visible = false; $('homeBox').classList.remove('incoming'); }
    }
    // ta capsule
    const c = home.cap;
    if (home.capMode === 'fly') {
      home.capT += dt; home.capV.y -= Phys.G * dt; home.capP.addScaledVector(home.capV, dt);
      rotStep(c.quaternion, home.capW, dt);
      if (home.capP.y < homeCapH() && home.capV.y < 0) {
        home.capP.y = homeCapH();
        if (-home.capV.y > 0.6) { home.capV.y *= -0.4; home.capV.x *= 0.6; home.capV.z *= 0.6; home.capW.multiplyScalar(0.5); sfx.tick(0.3); }
        else { home.capMode = 'down'; c.quaternion.setFromAxisAngle(UP, rnd(0, 6)); }
      }
      if (home.capT > 3) home.capMode = 'down';
      c.position.copy(home.capP);
    } else if (home.capMode === 'wobble') {
      home.capT += dt; const tl = home.wob * Math.exp(-3.2 * home.capT); home.wobPsi += 15 * dt;
      c.quaternion.setFromAxisAngle(UP, home.wobPsi).multiply(qA.setFromAxisAngle(XA, tl)).multiply(qB.setFromAxisAngle(UP, -home.wobPsi));
      c.position.set(0, Phys.CAP_Y + 0.0005 + LIP * Math.sin(tl), 0);
      if (tl < 0.01) homeCapReset();
    } else if (!R) { // au repos : suit l'état de la partie (capsule tombée ou remise)
      const down = !!(state && state.capDown[me]);
      if (down && home.capMode === 'on') homeCapDown();
      else if (!down && home.capMode === 'down') homeCapReset();
    }
    // la bouteille tremble
    const S = home.shake;
    if (S.t < 2) {
      S.t += dt; const f = Math.exp(-(5.5 - 2.5 * (1 - home.fill)) * S.t) * Math.sin(S.t * (44 - 14 * (1 - home.fill)));
      home.bottle.rotation.set(S.ax * f, 0, S.az * f);
      if (home.capMode === 'on') { c.position.set(-Phys.CAP_Y * home.bottle.rotation.z, Phys.CAP_Y + 0.0005, Phys.CAP_Y * home.bottle.rotation.x); c.rotation.set(home.bottle.rotation.x, 0, home.bottle.rotation.z); }
    }
    // la vue grandit quand une capsule arrive : on suit la taille de la boîte
    const cv = home.r.domElement, w = cv.clientWidth, h = cv.clientHeight;
    if (w && h && (w !== home.w || h !== home.h)) { home.w = w; home.h = h; home.r.setSize(w, h, false); home.cam.aspect = w / h; home.cam.updateProjectionMatrix(); busy = true; }
    // rendu : à chaque image pendant l'action, sinon de temps en temps
    home.frame++;
    if (busy || home.frame % 15 === 0) home.r.render(home.scene, home.cam);
  }

  // ---------- Ivresse : le viseur tangue quand on a bu ----------
  const sway = { ax: 0, ay: 0, k: 0 };
  const CAP_VIS = 0.95; // capsule posée : rayon 13,8 mm, comme le goulot (13,5 mm)
  function drunkLevel() { // 0 à 1 : une bière et demie bue = tangage maximum
    if (mode === 'solo' || !state) return 0;
    const i = mode === 'local' ? state.turn : me, b = Rules.beerInfo(state, i);
    const drunk = b ? b.drunk / b.portions : (state.players[i].drinks || 0) / 4;
    return clamp(drunk / 1.5, 0, 1);
  }
  // Le viseur bouge toujours un tout petit peu : on lance quand il passe sur la capsule.
  // Plus on a bu (donc perdu de revanches), plus il bouge, sans jamais devenir injouable.
  const SWAY_BASE = 0.4, swV = new THREE.Vector3();
  function stepSway(now) {
    const k = SWAY_BASE + (1 - SWAY_BASE) * drunkLevel(); sway.k += (k - sway.k) * 0.05;
    const t = now / 1000, a = sway.k;
    // mouvement lent et irrégulier (somme de sinus), en radians ; il repasse souvent par le centre
    sway.ax = a * 0.05 * (Math.sin(t * 0.9) * 0.6 + Math.sin(t * 2.3 + 1.3) * 0.3 + Math.sin(t * 5.1 + 0.7) * 0.1);
    sway.ay = a * 0.03 * (Math.sin(t * 1.1 + 2.1) * 0.6 + Math.sin(t * 2.9 + 0.4) * 0.3 + Math.sin(t * 4.7) * 0.1);
    const ch = $('crosshair');
    ch.classList.toggle('flying', !!sim); // capsule lancée : on enlève le viseur pour bien la voir
    // place le viseur exactement là où partirait la capsule (projection par la caméra)
    let x = sway.ax * window.innerHeight * 0.9, y = -sway.ay * window.innerHeight * 0.9;
    if (camera && renderer && camera.projectionMatrix) {
      swV.set(Math.tan(sway.ax), Math.tan(sway.ay), -1).applyMatrix4(camera.projectionMatrix);
      const el = renderer.domElement, w = el.clientWidth || window.innerWidth, h = el.clientHeight || window.innerHeight;
      if (isFinite(swV.x) && isFinite(swV.y)) { x = swV.x / 2 * w; y = -swV.y / 2 * h; }
    }
    ch.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
  }

  // ---------- Boucle ----------
  // Gyroscope : quand le marqueur est perdu un instant, on garde la bouteille en place
  // en compensant la rotation du téléphone (au lieu de la laisser collée à l'écran ou de la cacher).
  const gyro = { q: new THREE.Quaternion(), t: -1e9, ref: null, on: false };
  const gZee = new THREE.Vector3(0, 0, 1), gEuler = new THREE.Euler(), gQ0 = new THREE.Quaternion();
  const gQ1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
  const D2R = Math.PI / 180;
  function deviceQuat(alpha, beta, gamma, orient, out) { // angles en degrés -> orientation de la caméra dans le monde
    gEuler.set(beta * D2R, alpha * D2R, -gamma * D2R, 'YXZ');
    out.setFromEuler(gEuler).multiply(gQ1).multiply(gQ0.setFromAxisAngle(gZee, -orient * D2R));
    return out;
  }
  function onOrient(e) {
    if (e.alpha === null || e.alpha === undefined || e.beta === null) return;
    const o = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (+window.orientation || 0);
    deviceQuat(e.alpha, e.beta, e.gamma || 0, o, gyro.q); gyro.t = performance.now();
  }
  function startGyro() { // à appeler depuis un appui (iOS demande la permission)
    if (gyro.on || !gyroOn || demo || typeof DeviceOrientationEvent === 'undefined') return;
    const go = () => { gyro.on = true; window.addEventListener('deviceorientation', onOrient); };
    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') DeviceOrientationEvent.requestPermission().then((r) => { if (r === 'granted') go(); }).catch(() => {});
      else go();
    } catch (e) {}
  }
  function stopGyro() { gyro.on = false; gyro.ref = null; window.removeEventListener('deviceorientation', onOrient); }
  // pose (p, q) vue quand le gyroscope valait ref -> pose attendue maintenant
  const gD = new THREE.Quaternion(), holdP = new THREE.Vector3(), holdQ = new THREE.Quaternion();
  function gyroCarry(p, q, ref, now, outP, outQ) {
    gD.copy(now).invert().multiply(ref);
    outP.copy(p).applyQuaternion(gD); outQ.copy(gD).multiply(q);
  }

  let lastT = performance.now(), frameEma = 16, slowFor = 0, jumpSince = 0, distShown = '', distT = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    const rawDt = now - lastT;
    const dt = Math.min(0.05, rawDt / 1000); lastT = now;
    // Si le téléphone peine (moins de ~38 images/s pendant 2 s), on baisse la définition du rendu 3D
    frameEma += (Math.min(100, rawDt) - frameEma) * 0.05;
    if (frameEma > 26 && pixelRatio > 1) {
      slowFor += dt;
      if (slowFor > 2) { pixelRatio = Math.max(1, pixelRatio - 0.25); renderer.setPixelRatio(pixelRatio); slowFor = 0; frameEma = 16; }
    } else slowFor = 0;
    if (!demo && arSource) { // recadre dès que la vidéo connaît sa taille (ou si elle change)
      const v = arSource.domElement;
      if (v.videoWidth && sizedFor !== v.videoWidth + 'x' + v.videoHeight + '@' + window.innerWidth + 'x' + window.innerHeight) onResize();
    }
    if (!demo && arSource && arSource.ready && arContext && arContext.arController) arContext.update(arSource.domElement);
    if (!demo) {
      const gyroOk = gyro.on && now - gyro.t < 250;
      if (markerRoot.visible) {
        markerRoot.matrix.decompose(tmpP, tmpQ, tmpS);
        const ang = curQ.angleTo(tmpQ), rel = curP.distanceTo(tmpP) / Math.max(1, tmpP.length());
        if (now - lastSeen > 500) { curP.copy(tmpP); curQ.copy(tmpQ); curS.copy(tmpS); jumpSince = 0; }
        else if ((ang > 0.7 || rel > 0.35) && (jumpSince === 0 || now - jumpSince < 160)) {
          // saut brutal isolé (la pose d'un marqueur vu de biais « bascule » parfois) : on l'ignore s'il ne dure pas
          if (!jumpSince) jumpSince = now;
        } else {
          jumpSince = 0;
          // lissage indépendant du nombre d'images/s : ferme quand ça tremble, réactif quand ça bouge vraiment
          const kp = Math.min(40, 8 + rel * 600), kq = Math.min(40, 8 + ang * 60);
          const ap = 1 - Math.exp(-dt * kp), aq = 1 - Math.exp(-dt * kq);
          curP.lerp(tmpP, ap); curQ.slerp(tmpQ, aq); curS.lerp(tmpS, ap);
        }
        anchor.matrix.compose(curP, curQ, curS);
        lastSeen = now;
        if (gyroOk) { if (!gyro.ref) gyro.ref = new THREE.Quaternion(); gyro.ref.copy(gyro.q); } else gyro.ref = null;
        if (now - distT > 400) { // distance du marqueur, pour se placer à 2 m
          distT = now;
          const d = (tmpP.length() * cfg().markerM).toFixed(1).replace('.', ',') + ' m';
          if (tracked && d !== distShown) { distShown = d; setTrack(true, 'Marqueur repéré · ' + d); }
        }
      } else if (gyroOk && gyro.ref && now - lastSeen < 2500) {
        gyroCarry(curP, curQ, gyro.ref, gyro.q, holdP, holdQ);
        anchor.matrix.compose(holdP, holdQ, curS);
      }
      const hold = gyroOk && gyro.ref ? 2500 : 700;
      const vis = now - lastSeen < hold || !!(sim && !sim.done);
      anchor.visible = vis;
      if (vis !== tracked) { tracked = vis; distShown = ''; setTrack(vis); renderHint(); }
    }
    if (gauge) $('gaugeFill').style.height = (gaugeValue() * 100).toFixed(1) + '%';
    updateLane(dt);
    stepWind(dt, now);
    beerWant = wantedFill();
    if (beerFill !== beerWant) { // la bière descend doucement (ou une bouteille neuve arrive)
      beerFill = beerWant > beerFill + 0.5 ? beerWant : beerFill + (beerWant - beerFill) * (1 - Math.exp(-dt * 2.2));
      if (Math.abs(beerFill - beerWant) < 0.003) beerFill = beerWant;
      setBeerLevel(bottleGroup, beerFill);
    }
    stepSway(now);
    const gdt = now < slowUntil ? dt * 0.35 : dt; // court ralenti au moment où la capsule tombe
    stepSim(gdt);
    const shaking = stepBottle(gdt);
    stepCapAnim(gdt);
    if (targetIsDown() || now < holdDown) layTargetCapDown();
    else if (capRest || capAnim.active) { if (!capAnim.active) resetTargetCap(); }
    else if (shaking) placeCapOnBottle(0, 0); // la capsule suit la bouteille qui tremble
    stepFx(gdt);
    updateAim();
    if (overlayOpen()) return; // un écran plein (règles, fin de partie) cache la 3D : inutile de la dessiner
    renderer.render(scene, camera);
    stepHome(gdt, now);
  }
  function overlayOpen() { return !$('how').classList.contains('hidden') || !$('over').classList.contains('hidden'); }

  // ---------- Partie / affichage ----------
  function viewerName(i) { return state.players[i].name; }
  function act(a) {
    if (mode === 'guest') { send({ t: 'act', a }); return; }
    if (mode === 'host' && !(conn && conn.open) && a.kind === 'throw') {
      toast('Entraînement', 'Ça comptera quand ton pote aura rejoint (code ' + roomCode + ')', 2000);
      return;
    }
    const ns = Rules.reduce(state, a);
    if (ns === state) return;
    applyState(ns);
    if (mode === 'host') send({ t: 'state', s: state });
  }
  function applyState(ns) {
    const prev = state; state = ns;
    if (ns.phase === 'over' && ns.rating && ns.seq !== ratedSeq && prev && prev.phase !== 'over') recordRating(ns);
    if (prev && ns.seq !== prev.seq && ns.last && ns.seq !== toastSeq) { toastSeq = ns.seq; announce(ns.last); }
    renderHud();
    if (ns.phase === 'over') setTimeout(showOver, 1800);
    else $('over').classList.add('hidden');
  }
  function isMine(p) { return mode === 'local' ? true : p === me; }
  // Fin de partie : chaque téléphone enregistre le classement de son joueur (les deux sur un téléphone partagé)
  function recordRating(ns) {
    ratedSeq = ns.seq;
    const who = mode === 'local' ? [0, 1] : [me];
    ratingNote = who.map((i) => {
      const b = ns.rating.before[i], a = ns.rating.after[i], won = ns.winner === i, name = ns.players[i].name;
      Ratings.save(name, a, won);
      const Lb = Rules.levelForElo(b), La = Rules.levelForElo(a);
      return { name, b, a, won, Lb, La };
    });
    renderRank();
  }
  function announce(L) {
    const P = state.players;
    if (L.type === 'knock') {
      const fig = (pendingFigure && isMine(L.player) ? pendingFigure + ' ! ' : (L.bonus ? 'Figure ! ' : '')) + (isMine(L.player) ? pendingFlavor : '');
      pendingFigure = ''; pendingFlavor = '';
      const other = 1 - L.player;
      if (L.win) { if (mode === 'local' || isMine(L.player)) sfx.win(); else sfx.fail(); return; }
      if (mode === 'local') toast(fig + P[L.player].name + ' la fait tomber ! +' + L.gain, P[other].name + ' remet sa capsule : revanche x' + state.level, 3200);
      else if (isMine(L.player)) toast(fig + 'Tombée ! +' + L.gain, P[other].name + ' a droit à sa revanche (x' + state.level + ')', 3200);
      else { toast(P[L.player].name + ' a fait tomber ta capsule !', 'Remets-la et prends ta revanche (x' + state.level + ')', 3600); if (!homeRecent()) { sfx.clink(); buzz([80, 40, 80]); } }
    } else if (L.type === 'replaced') {
      toast('Revanche x' + L.level + ' !', mode === 'local' || isMine(L.player) ? 'À toi de jouer, ' + P[L.player].name : P[L.player].name + ' va tenter sa revanche', 2200);
    } else if (L.type === 'revengeFail') {
      sfx.fail(); buzz([200]);
      const g = L.portions ? L.drinks + '/' + L.portions + ' de ' + (isMine(L.player) && mode !== 'local' ? 'ta' : 'sa') + ' bière' : (L.drinks > 1 ? L.drinks + ' gorgées' : '1 gorgée');
      const extra = L.finished ? ' · bière finie, partie perdue !' : L.newBottle ? ' · bière finie, ouvre la ' + (L.newBottle === 2 ? '2e' : L.newBottle + 'e') : '';
      if (mode === 'local') toast(P[L.player].name + ' rate sa revanche ! Il boit ' + g + ' 🍺', '-1 point' + extra, 3600);
      else if (isMine(L.player)) toast('Revanche ratée ! Bois ' + g + ' 🍺', '-1 point' + extra, 3600);
      else toast(P[L.player].name + ' rate sa revanche', 'Il perd 1 point et boit ' + g + ' 🍺' + extra, 3200);
    } else if (L.type === 'touch' || L.type === 'miss') {
      const txt = L.type === 'touch' ? ((isMine(L.player) && pendingFlavor) || 'Effleurée…') + ' Ça compte pas' : 'Raté';
      pendingFlavor = '';
      if (mode === 'local' || isMine(L.player)) toast(txt, 'Au tour de ' + P[1 - L.player].name, 1600);
      else toast(P[L.player].name + ' : ' + (L.type === 'touch' ? 'effleurée' : 'raté'), 'À toi !', 1600);
    }
  }
  function renderHud() {
    if (mode === 'solo') {
      $('pl0').querySelector('.nm').textContent = cfg().name;
      $('pl0').querySelector('.sc').textContent = solo.hits;
      $('pl0').querySelector('.dk').textContent = solo.throws + ' lancers' + (solo.throws ? ' · ' + Math.round(100 * solo.hits / solo.throws) + ' %' : '');
      $('pl1').querySelector('.nm').textContent = 'Meilleure série';
      $('pl1').querySelector('.sc').textContent = solo.best;
      $('pl1').querySelector('.dk').textContent = 'série : ' + solo.streak;
      $('turnLabel').textContent = 'Entraînement';
      $('pl0').querySelector('.el').textContent = Ratings.get(cfg().name) + ' · niv. ' + Rules.levelForElo(Ratings.get(cfg().name)).n;
      $('pl1').querySelector('.el').textContent = '';
      renderLevelPill();
      $('levelBadge').classList.add('hidden');
      $('btnReplace').classList.add('hidden');
      renderHint();
      return;
    }
    if (!state) return;
    [0, 1].forEach((i) => {
      const el = $('pl' + i), P = state.players[i];
      el.querySelector('.nm').textContent = P.name + ((mode === 'host' || mode === 'guest') && i === me ? ' (toi)' : '');
      el.querySelector('.sc').textContent = P.score;
      const bi = Rules.beerInfo(state, i);
      el.querySelector('.dk').textContent = bi ? '🍺 ' + bi.left + '/' + bi.portions + (bi.beers > 1 ? ' · bière ' + bi.bottle + '/' + bi.beers : '') : (P.drinks ? '🍺 ' + P.drinks : '');
      el.querySelector('.el').textContent = (P.elo || Rules.ELO_START) + ' · niv. ' + Rules.levelForElo(P.elo).n;
      el.classList.toggle('active', state.turn === i && state.phase !== 'over');
    });
    let lbl;
    const T = state.players[state.turn].name;
    if (state.phase === 'over') lbl = state.players[state.winner].name + ' gagne';
    else if (state.phase === 'replace') lbl = T + ' remet sa capsule';
    else if (state.phase === 'revenge') lbl = 'Revanche de ' + T;
    else lbl = 'Au tour de ' + T;
    if ((mode === 'host' || mode === 'guest') && state.turn === me && state.phase !== 'over') lbl = state.phase === 'replace' ? 'Remets ta capsule' : state.phase === 'revenge' ? 'Ta revanche !' : 'À toi !';
    $('turnLabel').textContent = lbl;
    const showLvl = state.phase === 'revenge' || state.phase === 'replace';
    $('levelBadge').classList.toggle('hidden', !showLvl);
    $('levelBadge').textContent = 'REVANCHE x' + state.level;
    const canReplace = state.phase === 'replace' && (mode === 'local' || state.turn === me);
    $('btnReplace').classList.toggle('hidden', !canReplace);
    $('btnReplace').textContent = mode === 'local' ? state.players[state.turn].name + ' remet sa capsule' : 'J\'ai remis ma capsule';
    renderLevelPill();
    renderHint();
  }
  function showOver() {
    if (!state || state.phase !== 'over') return;
    const w = state.players[state.winner], l = state.players[1 - state.winner];
    $('overTitle').textContent = (mode === 'host' || mode === 'guest') ? (state.winner === me ? 'Victoire !' : 'Défaite…') : w.name + ' gagne !';
    const drank = (i) => { const b = Rules.beerInfo(state, i); return b ? (b.drunk / b.portions).toFixed(b.drunk % b.portions ? 1 : 0).replace('.', ',') + ' bière' + (b.drunk / b.portions > 1 ? 's' : '') : state.players[i].drinks + ' gorgée' + (state.players[i].drinks > 1 ? 's' : ''); };
    $('overText').textContent = (state.endReason === 'beer' ? l.name + ' a fini ses bières. ' : '') + w.name + ' ' + w.score + ' – ' + l.score + ' ' + l.name + '. Bu : ' + state.players[0].name + ' ' + drank(0) + ', ' + state.players[1].name + ' ' + drank(1) + '.';
    const box = $('overRating'); box.innerHTML = '';
    (ratingNote || []).forEach((r) => {
      const d = document.createElement('div'), d1 = r.a - r.b;
      const head = document.createElement('div');
      head.appendChild(document.createTextNode((mode === 'local' ? r.name + ' : ' : 'Classement : ') + r.b + ' → '));
      const b = document.createElement('b'); b.textContent = r.a; head.appendChild(b);
      const sp = document.createElement('span'); sp.className = d1 >= 0 ? 'up' : 'down'; sp.textContent = ' (' + (d1 >= 0 ? '+' : '') + d1 + ')'; head.appendChild(sp);
      d.appendChild(head);
      if (r.La.n !== r.Lb.n) {
        const lv = document.createElement('div'); lv.className = r.La.n > r.Lb.n ? 'up' : 'down';
        lv.textContent = r.La.n > r.Lb.n ? 'Niveau ' + r.La.n + ' atteint : ' + r.La.label.toLowerCase() + ' !' : 'Retour au niveau ' + r.La.n + ' (' + r.La.label.toLowerCase() + ')';
        d.appendChild(lv);
      } else {
        const N = nextLevel(r.La), lv = document.createElement('div');
        lv.textContent = 'Niveau ' + r.La.n + (N ? ' · niveau ' + N.n + ' à ' + N.elo : ' · niveau maximum');
        d.appendChild(lv);
      }
      box.appendChild(d);
    });
    box.classList.toggle('hidden', !(ratingNote && ratingNote.length));
    $('over').classList.remove('hidden');
  }

  $('btnReplace').addEventListener('click', () => {
    audio();
    const player = mode === 'local' ? state.turn : me;
    act({ kind: 'replace', player });
  });

  // ---------- Caméra de l'adversaire (parties à deux téléphones) ----------
  // Chacun peut montrer sa tête (caméra avant) à l'autre, pour vérifier qu'il boit bien.
  // Seulement sans marqueur : avec le marqueur, la caméra arrière filme déjà le marqueur et la plupart
  // des téléphones ne peuvent pas filmer avec les deux caméras en même temps.
  let camOn = store.get('shareCam', '1') === '1', camStream = null, camCall = null, remoteCall = null, camReq = 0, camPending = false;
  const camCan = () => (mode === 'host' || mode === 'guest') && demo;
  function startCam() {
    if (!camCan() || !camOn || camStream || camPending || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    const req = ++camReq; camPending = true; // une seule demande à la fois ; une demande annulée entre-temps est refermée
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 20 } }, audio: false })
      .then((s) => {
        if (req === camReq) camPending = false;
        if (!camOn || req !== camReq || camStream) { s.getTracks().forEach((t) => t.stop()); return; }
        camStream = s; callPeer(); renderMenu();
      })
      .catch(() => { if (req === camReq) { camPending = false; toast('Caméra indisponible', 'Ton pote ne te verra pas (autorise la caméra pour qu\'il te voie boire)', 3500); } });
  }
  function stopCam() {
    camReq++; camPending = false; // annule une demande de caméra encore en cours
    if (camStream) camStream.getTracks().forEach((t) => t.stop());
    camStream = null;
    try { if (camCall) camCall.close(); } catch (e) {}
    camCall = null;
    send({ t: 'cam', on: false });
  }
  function callPeer() {
    if (!camStream || !peer || peer.destroyed || !conn || !conn.open) return;
    const id = mode === 'host' ? conn.peer : PREFIX + joinedCode;
    try { if (camCall) camCall.close(); } catch (e) {}
    try { camCall = peer.call(id, camStream); } catch (e) { camCall = null; }
  }
  function answerCall(c) {
    try { if (remoteCall && remoteCall !== c) remoteCall.close(); } catch (e) {}
    remoteCall = c;
    c.answer(); // on reçoit seulement : notre caméra part dans notre propre appel
    c.on('stream', (st) => showRemoteCam(st));
    c.on('close', () => { if (remoteCall === c) hideRemoteCam(); });
    c.on('error', () => { if (remoteCall === c) hideRemoteCam(); });
  }
  function showRemoteCam(st) {
    const v = $('camView');
    v.srcObject = st; v.muted = true;
    const p = v.play(); if (p && p.catch) p.catch(() => {});
    $('camName').textContent = state ? state.players[1 - me].name : '';
    $('camBox').classList.remove('hidden');
  }
  function hideRemoteCam() {
    $('camBox').classList.add('hidden');
    try { $('camView').srcObject = null; } catch (e) {}
  }

  // ---------- Réseau (PeerJS) ----------
  const PREFIX = 'lacapserie-v1-';
  // serveur de mise en relation : PeerJS public par défaut, surchargeable pour les tests (?peerhost=…&peerport=…)
  const PEER_OPTS = qs.get('peerhost') ? { host: qs.get('peerhost'), port: +(qs.get('peerport') || 9000), path: '/', secure: false, debug: 1 } : { debug: 1 };
  function code4() { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ'; let s = ''; for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)]; return s; }
  function send(m) { try { if (conn && conn.open) conn.send(m); } catch (e) {} }
  function setNet(txt, ok) {
    const p = $('netPill'); p.classList.remove('hidden'); p.textContent = txt;
    p.classList.toggle('ok', !!ok); p.classList.toggle('bad', !ok);
  }
  // Surveillance de la liaison : un petit signal toutes les 2 s dans chaque sens.
  let lastRx = 0, netTimer = null, lastTry = 0, joinedCode = null;
  function startNetWatch() { if (!netTimer) netTimer = setInterval(netTick, 2000); }
  function netTick() {
    const now = performance.now();
    const alive = conn && conn.open && now - lastRx < 7000;
    if (conn && conn.open) send({ t: 'ping' });
    if (mode === 'host') {
      if (conn && !alive) setNet('Code ' + roomCode + ' · ton pote ne répond plus…', false);
      else if (conn && alive) setNet('Code ' + roomCode + ' · connecté', true);
    } else if (mode === 'guest' && state && !alive && now - lastTry > 4000) {
      // l'invité se reconnecte tout seul (wifi qui saute, téléphone verrouillé…)
      lastTry = now;
      setNet('Partie ' + joinedCode + ' · reconnexion…', false);
      try { if (conn) conn.close(); } catch (e) {}
      try {
        if (!peer || peer.destroyed) { peer = new Peer(PEER_OPTS); wireGuestPeer(); }
        else if (peer.disconnected) peer.reconnect();
        else connectToHost();
      } catch (e) {}
    }
  }
  function shareLink() { return location.origin + location.pathname + '?join=' + roomCode; }
  $('netPill').addEventListener('click', () => {
    if (mode !== 'host' || !roomCode) return;
    const url = shareLink(), txt = 'Rejoins ma partie de Caps (code ' + roomCode + ')';
    if (navigator.share) navigator.share({ title: 'La capserie', text: txt, url }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => toast('Lien copié', 'Envoie-le à ton pote', 1800)).catch(() => {});
  });
  function host() {
    roomCode = code4();
    startNetWatch();
    peer = new Peer(PREFIX + roomCode, PEER_OPTS);
    peer.on('open', () => { if (!(conn && conn.open)) { setNet('Code ' + roomCode + ' · en attente de ton pote', false); toast('Code : ' + roomCode, 'Donne ce code à ton pote (touche le code pour envoyer le lien)', 6000); } });
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') { peer.destroy(); return host(); }
      if (err.type === 'peer-unavailable') return;
      setNet('Réseau : ' + (err.type || 'erreur'), false);
    });
    peer.on('disconnected', () => { setTimeout(() => { try { if (peer && !peer.destroyed && peer.disconnected) peer.reconnect(); } catch (e) {} }, 3000); });
    peer.on('call', answerCall);
    peer.on('connection', (c) => {
      const stale = conn && (!conn.open || performance.now() - lastRx > 5000);
      if (conn && !stale) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 500); }); return; }
      if (conn) { const old = conn; conn = null; try { old.close(); } catch (e) {} } // ancienne liaison morte : le pote revient
      conn = c;
      c.on('open', () => { if (conn !== c) return; lastRx = performance.now(); setNet('Code ' + roomCode + ' · connecté', true); send({ t: 'state', s: state }); callPeer(); });
      c.on('data', (m) => { if (conn !== c) return; lastRx = performance.now(); onHostData(m); });
      c.on('close', () => { if (conn !== c) return; setNet('Code ' + roomCode + ' · ton pote est parti', false); conn = null; });
    });
  }
  function onHostData(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      const back = state.players[1].name !== 'En attente…';
      const ns = Rules.reduce(state, { kind: 'rename', player: 1, name: String(m.name || 'Joueur 2'), elo: m.elo });
      toastSeq = ns.seq; applyState(ns); send({ t: 'state', s: state });
      if (back) toast(state.players[1].name + ' est de retour', 'La partie reprend', 2000);
      else toast(state.players[1].name + ' a rejoint !', 'À ' + state.players[state.turn].name + ' de commencer', 2500);
    } else if (m.t === 'act' && m.a && typeof m.a === 'object') {
      const a = m.a;
      if ((a.kind === 'throw' || a.kind === 'replace') && a.player !== 1) return;
      if (!['throw', 'replace', 'restart'].includes(a.kind)) return;
      if (a.kind === 'throw' && !['knock', 'touch', 'miss'].includes(a.result)) return;
      const before = state;
      act({ kind: a.kind, player: a.player, result: a.result, figure: !!a.figure });
      if (state === before) send({ t: 'state', s: state }); // action refusée : on renvoie l'état pour resynchroniser
    } else if (m.t === 'cam') {
      if (!m.on) hideRemoteCam();
    } else if (m.t === 'replay') {
      playReplay(m);
    } else if (m.t === 'fx' && m.kind === 'throw') {
      toast(state.players[1].name + ' lance…', '', 900);
    }
  }
  function connectToHost() {
    const c = conn = peer.connect(PREFIX + joinedCode, { reliable: true });
    c.on('open', () => { if (conn !== c) return; lastRx = performance.now(); send({ t: 'hello', name: cfg().name, elo: Ratings.get(cfg().name) }); callPeer(); });
    c.on('data', (m) => {
      if (conn !== c || !m || typeof m !== 'object') return;
      lastRx = performance.now();
      if (m.t === 'full') { $('lobbyStatus').textContent = 'La partie est déjà pleine.'; return; }
      if (m.t === 'state' && m.s && m.s.players) {
        if (!state) { state = m.s; toastSeq = m.s.seq; enterGame(); }
        setNet('Partie ' + joinedCode + ' · connecté', true);
        applyState(m.s);
      }
      if (m.t === 'fx' && m.kind === 'throw' && state) toast(state.players[0].name + ' lance…', '', 900);
      if (m.t === 'replay' && state) playReplay(m);
      if (m.t === 'cam' && !m.on) hideRemoteCam();
    });
    c.on('close', () => { if (conn !== c) return; setNet('Partie ' + joinedCode + ' · déconnecté, reconnexion…', false); });
  }
  function wireGuestPeer() {
    peer.on('call', answerCall);
    peer.on('open', connectToHost);
    peer.on('disconnected', () => { setTimeout(() => { try { if (peer && !peer.destroyed && peer.disconnected) peer.reconnect(); } catch (e) {} }, 3000); });
    peer.on('error', (err) => {
      if (state) { setNet('Partie ' + joinedCode + ' · reconnexion…', false); return; } // en cours de partie : on réessaie tout seul
      if (err.type === 'peer-unavailable') $('lobbyStatus').textContent = 'Partie introuvable. Vérifie le code ' + joinedCode + '.';
      else $('lobbyStatus').textContent = 'Erreur réseau : ' + (err.type || err);
    });
  }
  function join(code) {
    show('lobby');
    joinedCode = code;
    $('lobbyCode').textContent = code;
    $('lobbyStatus').textContent = 'Connexion à la partie…';
    startNetWatch();
    setTimeout(() => { if (!state) $('lobbyStatus').textContent = 'Toujours rien… vérifie le code, et que ton pote a bien créé la partie.'; }, 9000);
    peer = new Peer(PEER_OPTS);
    wireGuestPeer();
  }

  // ---------- Navigation ----------
  function enterGame() {
    show(null);
    $('hud').classList.remove('hidden');
    document.body.classList.add('playing');
    keepAwake();
    startAR();
    if (mode === 'host' || mode === 'guest') { initHome(); startCam(); }
    renderHud();
  }
  // Avant une vraie partie (pas l'entraînement) : bière en combien de fois, combien de bières, score
  let pendingMode = null;
  function renderSetup() {
    [['setPortions', setup.portions], ['setBeers', setup.beers], ['setTarget', setup.target]].forEach(([id, v]) => {
      [...$(id).children].forEach((b) => b.classList.toggle('on', +b.dataset.v === v));
    });
    const part = { 3: 'un tiers', 4: 'un quart', 5: 'un cinquième' }[setup.portions];
    $('setupSummary').textContent = 'Revanche ratée : ' + part + ' de bière, ' + (setup.portions === 4 ? 'la moitié' : 'deux ' + { 3: 'tiers', 5: 'cinquièmes' }[setup.portions]) + ' si c\'était une revanche de revanche. '
      + setup.beers + ' bière' + (setup.beers > 1 ? 's' : '') + ' chacun, premier à ' + setup.target + ' points.';
  }
  [['setPortions', 'portions'], ['setBeers', 'beers'], ['setTarget', 'target']].forEach(([id, k]) => {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      setup[k] = +b.dataset.v; store.set(k, String(setup[k])); renderSetup();
    });
  });
  function askSetup(m) { pendingMode = m; $('name2Row').classList.toggle('hidden', m !== 'local'); renderSetup(); show('setup'); }
  $('setupGo').addEventListener('click', () => { const m = pendingMode; pendingMode = null; begin(m, true); });
  $('setupBack').addEventListener('click', () => { pendingMode = null; show('home'); });

  function begin(m, configured) {
    if ((m === 'host' || m === 'local') && !configured) { askSetup(m); return; }
    if (noMarker.checked) demo = true; // décor virtuel, sans caméra ni marqueur
    audio(); startGyro();
    store.set('name', els.name.value);
    store.set('name2', els.name2.value);
    mode = m; me = m === 'guest' ? 1 : 0;
    const c = cfg();
    if (m === 'solo') { solo = { hits: 0, throws: 0, streak: 0, best: 0, capDown: false }; soloLevel = Rules.levelForElo(Ratings.get(c.name)).n - 1; }
    else if (m !== 'guest') {
      let n1 = c.name, n2 = m === 'local' ? c.name2 : 'En attente…';
      if (m === 'local' && rkey(n1) === rkey(n2)) { n1 = 'Joueur 1'; n2 = 'Joueur 2'; }
      state = Rules.newGame([n1, n2], c.target, [Ratings.get(n1), m === 'local' ? Ratings.get(n2) : Rules.ELO_START], { portions: setup.portions, beers: setup.beers });
      toastSeq = state.seq;
    }
    if (m === 'host') host();
    if (m === 'guest') { join(($('joinCode').value || '').trim().toUpperCase()); return; }
    enterGame();
  }
  $('btnHost').addEventListener('click', () => begin('host'));
  $('btnJoin').addEventListener('click', () => {
    const code = ($('joinCode').value || '').trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) { $('joinCode').focus(); return; }
    begin('guest');
  });
  $('btnLocal').addEventListener('click', () => begin('local'));
  $('btnSolo').addEventListener('click', () => begin('solo'));
  $('demoLink').addEventListener('click', (e) => { e.preventDefault(); demo = true; begin('solo'); });
  $('howLink').addEventListener('click', (e) => { e.preventDefault(); show('how'); });
  $('howBack').addEventListener('click', () => { if (mode) { show(null); } else show('home'); });
  $('lobbyCancel').addEventListener('click', () => location.reload());
  $('btnMenu').addEventListener('click', () => $('menu').classList.toggle('hidden'));
  $('mClose').addEventListener('click', () => $('menu').classList.add('hidden'));
  $('mHow').addEventListener('click', () => { $('menu').classList.add('hidden'); show('how'); });
  $('mQuit').addEventListener('click', () => location.reload());
  $('overQuit').addEventListener('click', () => location.reload());
  function restart() {
    $('menu').classList.add('hidden'); $('over').classList.add('hidden');
    if (mode === 'solo') { solo = { hits: 0, throws: 0, streak: 0, best: 0, capDown: false }; renderHud(); return; }
    act({ kind: 'restart' });
  }
  $('mRestart').addEventListener('click', restart);
  $('levelPill').addEventListener('click', () => {
    if (mode !== 'solo') { const L = curLevel(); toast('Niveau ' + L.n, L.label + (L.wind ? ' · le vent change à chaque lancer' : ''), 1800); return; }
    if (sim && !sim.done) return;
    soloLevel = (soloLevel + 1) % LV.length;
    const L = LV[soloLevel];
    toast('Niveau ' + L.n, L.label + (L.wind ? ' · vent ' + fmt1(L.wind[0]) + ' à ' + fmt1(L.wind[1]) : ''), 1600);
    renderHud();
  });
  function renderMenu() {
    $('mSound').textContent = muted ? 'Son et vibrations : coupés' : 'Son et vibrations : activés';
    $('mGyro').textContent = gyroOn ? 'Stabilisation gyroscope : activée' : 'Stabilisation gyroscope : coupée';
    $('mGyro').classList.toggle('hidden', demo);
    $('mCam').classList.toggle('hidden', !(mode === 'host' || mode === 'guest'));
    $('mCam').textContent = !demo ? 'Ta caméra : seulement en jouant sans marqueur' : camOn ? 'Ta caméra : montrée à ton pote' : 'Ta caméra : cachée';
    $('mCam').disabled = !demo;
    $('mDecor').textContent = 'Décor : ' + decorName(decorId);
    $('mDecor').classList.toggle('hidden', !demo);
  }
  $('mSound').addEventListener('click', () => { muted = !muted; store.set('muted', muted ? '1' : '0'); renderMenu(); if (!muted) sfx.clink(); });
  $('mGyro').addEventListener('click', () => { gyroOn = !gyroOn; store.set('gyro', gyroOn ? '1' : '0'); if (gyroOn) startGyro(); else stopGyro(); renderMenu(); });
  $('btnMenu').addEventListener('click', renderMenu);
  $('mCam').addEventListener('click', () => {
    camOn = !camOn; store.set('shareCam', camOn ? '1' : '0');
    if (camOn) startCam(); else stopCam();
    renderMenu();
  });
  $('mDecor').addEventListener('click', () => {
    const L = Decor.LIST, i = L.findIndex((d) => d.id === decorId);
    applyDecor(L[(i + 1) % L.length].id); $('decor').value = decorId; renderMenu();
  });
  // choix du décor sur l'accueil
  Decor.LIST.forEach((d) => { const o = document.createElement('option'); o.value = d.id; o.textContent = d.name; $('decor').appendChild(o); });
  $('decor').value = decorId;
  $('decor').addEventListener('change', () => applyDecor($('decor').value));
  const showDecorRow = () => $('decorRow').classList.toggle('hidden', !noMarker.checked);
  noMarker.addEventListener('change', showDecorRow); showDecorRow();
  $('overRestart').addEventListener('click', restart);

  renderRank();
  const jc = (qs.get('join') || '').toUpperCase();
  if (/^[A-Z]{4}$/.test(jc)) { $('joinCode').value = jc; if (!els.name.value) els.name.focus(); } // lien d'invitation

  if (qs.get('demo')) { demo = true; if (qs.get('demo') !== 'net') setTimeout(() => begin(qs.get('demo') === 'local' ? 'local' : 'solo', true), 50); }

  // Accès de test (console / tests automatisés)
  window.__caps = {
    launch, get state() { return state; }, get solo() { return solo; }, get sim() { return sim; },
    get portraitAR() { return portraitAR; }, get anchorVisible() { return anchor && anchor.visible; }, get markerVisible() { return markerRoot && markerRoot.visible; },
    get pixelRatio() { return pixelRatio; }, get conn() { return conn; }, get aimVisible() { return !!(aimDots && aimDots.visible); },
    gyroCarryTest(a0, b0, a1, b1, p) { // téléphone tourné de (alpha, beta) a0,b0 vers a1,b1 : où va le point p ?
      const r0 = deviceQuat(a0, b0, 0, 0, new THREE.Quaternion()), r1 = deviceQuat(a1, b1, 0, 0, new THREE.Quaternion());
      const oP = new THREE.Vector3(), oQ = new THREE.Quaternion();
      gyroCarry(new THREE.Vector3().fromArray(p), new THREE.Quaternion(), r0, r1, oP, oQ); return oP.toArray();
    },
    get wind() { return { w: wind.w, vec: wind.vec.slice(), dir: wind.dir.toArray() }; }, get lane() { return { back: lane.back, dir: lane.dir.toArray() }; },
    get level() { return curLevel().n; }, showRemoteCam: (s) => showRemoteCam(s), get cam() { return { on: camOn, stream: !!camStream, call: !!camCall, box: !$('camBox').classList.contains('hidden') }; }, applyDecor: (id) => applyDecor(id), get crosshair() { const c = $('crosshair'); return { flying: c.classList.contains('flying'), tf: c.style.transform }; }, get home() { return { on: home.on, rep: !!home.rep, capMode: home.capMode, fill: home.fill }; }, playReplay: (m) => playReplay(m), get beerFill() { return beerFill; }, get sway() { return Object.assign({}, sway); }, act: (a) => act(a), setSoloLevel(n) { soloLevel = n - 1; renderHud(); }, rollWind, Ratings,
    get capMode() { return capAnim.mode; }, get capPos() { return targetCap.position.toArray(); }, get impact() { return sim && sim.impact; },
    camFrame: () => { const f = camFrame(); return { pos: f.pos.toArray(), fwd: f.fwd.toArray(), up: f.up.toArray(), right: f.right.toArray() }; },
  };
})();
