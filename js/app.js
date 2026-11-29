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
  const els = { name: $('name'), markerSize: $('markerSize'), orientation: $('orientation'), difficulty: $('difficulty'), target: $('target') };
  els.name.value = store.get('name', '');
  els.markerSize.value = store.get('markerSize', '18');
  els.orientation.value = store.get('orientation', 'floor');
  els.difficulty.value = store.get('difficulty', '2.5');
  els.target.value = store.get('target', '10');
  Object.keys(els).forEach((k) => els[k].addEventListener('change', () => store.set(k, els[k].value)));
  const noMarker = $('noMarker');
  noMarker.checked = store.get('noMarker', '0') === '1';
  noMarker.addEventListener('change', () => store.set('noMarker', noMarker.checked ? '1' : '0'));
  const cfg = () => ({
    name: (els.name.value || '').trim().slice(0, 16) || 'Joueur 1',
    markerM: Math.max(0.05, parseFloat(els.markerSize.value) / 100 || 0.18),
    orientation: els.orientation.value,
    hitScale: parseFloat(els.difficulty.value) || 2.5,
    target: Math.max(3, parseInt(els.target.value, 10) || 10),
  });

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
    ['home', 'how', 'lobby', 'over'].forEach((s) => $(s).classList.toggle('hidden', s !== id));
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
    clink: () => tone([2350, 3720, 5600, 7900], 0.45, 0.25),
    glass: () => tone([1250, 2900], 0.3, 0.12, 'triangle'),
    floor: () => noise(0.06, 0.4, 900),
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
    const glass = new THREE.MeshStandardMaterial({ color: 0x3a1c04, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.92 });
    const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), glass);
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0313, 0.0313, 0.07, 40, 1, true), new THREE.MeshStandardMaterial({ map: labelTexture(), roughness: 0.8 }));
    label.position.y = 0.075;
    // reflet
    const shine = new THREE.Mesh(new THREE.PlaneGeometry(0.006, 0.12), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25 }));
    shine.position.set(-0.014, 0.08, 0.028); shine.rotation.y = -0.4;
    // ombre
    const sc = document.createElement('canvas'); sc.width = sc.height = 64;
    const sg = sc.getContext('2d'); const rg = sg.createRadialGradient(32, 32, 2, 32, 32, 32);
    rg.addColorStop(0, 'rgba(0,0,0,.55)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); sg.fillStyle = rg; sg.fillRect(0, 0, 64, 64);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.001;
    g.add(shadow, body, label, shine);
    return g;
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
    scene.add(new THREE.HemisphereLight(0xfff4e0, 0x403020, 0.75));
    const dl = new THREE.DirectionalLight(0xffffff, 0.7); dl.position.set(0.5, 2, 1); scene.add(dl);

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
      world.position.set(0, 0.07, c.markerM / 2);
    } else {
      world.rotation.set(0, 0, 0); world.position.set(0, 0, 0);
    }
    if (hitScaleShown !== c.hitScale) {
      hitScaleShown = c.hitScale;
      targetCap.clear();
      const vis = Math.min(c.hitScale, 1.8); // on grossit un peu la capsule visible en mode facile
      const cap = makeCap(vis); cap.rotation.x = Math.PI; // retournée sur le goulot
      targetCap.add(cap);
      targetCap.userData.scale = vis;
    }
    resetTargetCap();
  }

  const capAnim = { active: false, p: [0, 0, 0], v: [0, 0, 0], spin: [0, 0, 0] };
  let capRest = null; // position au sol de la capsule tombée
  let holdDown = 0;   // garde la capsule au sol le temps que le score arrive
  function resetTargetCap() {
    capAnim.active = false; capRest = null;
    targetCap.position.set(0, Phys.CAP_Y + 0.0005, 0); targetCap.rotation.set(0, 0, 0);
  }
  function knockTargetCap(dir, speed) {
    capAnim.active = true;
    capAnim.p = [0, Phys.CAP_Y, 0];
    const s = Math.min(2.5, 0.7 + speed * 0.35);
    capAnim.v = [dir[0] * s, 1.1 + Math.random() * 0.4, dir[2] * s];
    capAnim.spin = [8 + Math.random() * 8, Math.random() * 4, 6 + Math.random() * 6];
  }
  function layTargetCapDown() {
    if (capAnim.active || capRest) return;
    capRest = [0.09, 0.004, 0.06];
    targetCap.position.set(capRest[0], capRest[1], capRest[2]); targetCap.rotation.set(0.15, 0.6, 0);
  }
  function stepCapAnim(dt) {
    if (!capAnim.active) return;
    const p = capAnim.p, v = capAnim.v;
    v[1] -= Phys.G * dt; p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
    targetCap.rotation.x += capAnim.spin[0] * dt; targetCap.rotation.z += capAnim.spin[2] * dt;
    if (p[1] < 0.004) {
      p[1] = 0.004;
      if (Math.abs(v[1]) > 0.5) { v[1] = -v[1] * 0.35; v[0] *= 0.6; v[2] *= 0.6; sfx.floor(); }
      else { capAnim.active = false; capRest = p.slice(); targetCap.rotation.set(Math.random() < 0.5 ? 0 : Math.PI, Math.random() * 6, 0); }
    }
    targetCap.position.set(p[0], p[1], p[2]);
  }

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
      anchor.matrix.makeRotationX(0.258).multiply(new THREE.Matrix4().makeTranslation(0, -0.75 / m, -1.95 / m)); // téléphone incliné vers le sol
      anchor.visible = true; tracked = true; lastSeen = 1e12;
      const grid = new THREE.GridHelper(4, 20, 0x8a7356, 0x4a3d2d); world.add(grid);
      const mk = new THREE.Mesh(new THREE.PlaneGeometry(m, m), new THREE.MeshBasicMaterial({ color: 0x222222 }));
      mk.rotation.x = -Math.PI / 2; mk.position.y = 0.0005; world.add(mk);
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
      elev: { direct: 12, bounce: -6, curveL: 12, curveR: 12 }[shot] * Math.PI / 180,
      curve: shot === 'curveL' ? -3.2 : shot === 'curveR' ? 3.2 : 0,
      lateral: shot === 'curveL' ? -0.13 : shot === 'curveR' ? 0.13 : 0,
    };
  }
  // Aperçu de la trajectoire (mode Jauge, en entraînement ou en Facile)
  function updateAim() {
    if (!gauge || !gauge.preview || !anchor.visible) { aimDots.visible = false; return; }
    const sp = shotParams(), tp = throwParams(gaugeValue(), sp.lateral, sp.elev);
    const ps = new Phys.Sim(tp.pos, tp.vel, { targetUp: false, curve: sp.curve, side: tp.side });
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
    const tp = throwParams(power, lateral, elev);
    sim = new Phys.Sim(tp.pos, tp.vel, { hitScale: c.hitScale, targetUp: !targetIsDown(), curve: curve || 0, side: tp.side });
    simInfo = { curve: !!curve, bouncesAtHit: 0, bottleAtHit: 0, reported: false };
    trailPts = [];
    projectile.visible = true;
    flightEnd = 0;
    sfx.whoosh(); buzz(15);
    if (mode === 'host' || mode === 'guest') send({ t: 'fx', kind: 'throw', player: me });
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
      for (const e of ev) {
        if (e.type === 'floor') sfx.floor();
        if (e.type === 'bottle') { sfx.glass(); buzz(10); }
        if (e.type === 'cap') {
          simInfo.bouncesAtHit = sim.bounces; simInfo.bottleAtHit = sim.bottleHits;
          sfx.clink(); buzz(e.knock ? [40, 30, 80] : 30);
          if (e.knock) { knockTargetCap(sim.impact.dir, sim.impact.speed); holdDown = performance.now() + 2600; }
          const res = sim.result, info = simInfo; setTimeout(() => report(res, info), 650);
        }
        if (e.type === 'end' && !simInfo.reported && sim.result === 'miss') { const info = simInfo; setTimeout(() => report('miss', info), 200); }
      }
      projectile.position.set(sim.p[0], sim.p[1], sim.p[2]);
      projectile.rotation.y += sim.spin * dt; projectile.rotation.x = 0.3;
      trailPts.push([sim.p[0], sim.p[1], sim.p[2]]); if (trailPts.length > 60) trailPts.shift();
      const arr = trail.geometry.attributes.position.array;
      for (let i = 0; i < 60; i++) { const q = trailPts[Math.min(i, trailPts.length - 1)] || [0, -10, 0]; arr[i * 3] = q[0]; arr[i * 3 + 1] = q[1]; arr[i * 3 + 2] = q[2]; }
      trail.geometry.attributes.position.needsUpdate = true; trail.visible = true;
    } else {
      if (!flightEnd) flightEnd = performance.now();
      if (performance.now() - flightEnd > 1200) { projectile.visible = false; trail.visible = false; sim = null; }
    }
  }

  function report(result, info) { // info = le lancer concerné (pas forcément le dernier lancé)
    if (!info || info.reported) return;
    info.reported = true;
    const figure = result === 'knock' && (info.curve || info.bouncesAtHit > 0 || info.bottleAtHit > 0);
    let figName = '';
    if (figure) figName = info.bouncesAtHit > 0 ? 'Rebond' : info.bottleAtHit > 0 ? 'Carambolage' : 'Effet';
    if (mode === 'solo') return soloReport(result, figName);
    const player = mode === 'local' ? state.turn : me;
    pendingFigure = figName;
    act({ kind: 'throw', player, result, figure: !!figure });
  }
  let pendingFigure = '';

  // ---------- Entraînement solo ----------
  function soloReport(result, fig) {
    solo.throws++;
    if (result === 'knock') {
      solo.hits++; solo.streak++; solo.best = Math.max(solo.best, solo.streak);
      solo.capDown = true;
      toast(fig ? fig + ' ! Tombée !' : 'Tombée !', 'Série : ' + solo.streak, 1800);
      setTimeout(() => { solo.capDown = false; resetTargetCap(); renderHud(); }, 1900);
    } else {
      solo.streak = 0;
      toast(result === 'touch' ? 'Effleurée…' : 'Raté', result === 'touch' ? 'Il faut la faire tomber' : '', 1200);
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
      launch(power, lateral, 12 * Math.PI / 180, 0);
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
    stepSim(dt);
    stepCapAnim(dt);
    if (targetIsDown() || now < holdDown) layTargetCapDown();
    else if (capRest || capAnim.active) { if (!capAnim.active) resetTargetCap(); }
    updateAim();
    if (overlayOpen()) return; // un écran plein (règles, fin de partie) cache la 3D : inutile de la dessiner
    renderer.render(scene, camera);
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
    if (prev && ns.seq !== prev.seq && ns.last && ns.seq !== toastSeq) { toastSeq = ns.seq; announce(ns.last); }
    renderHud();
    if (ns.phase === 'over') setTimeout(showOver, 1800);
    else $('over').classList.add('hidden');
  }
  function isMine(p) { return mode === 'local' ? true : p === me; }
  function announce(L) {
    const P = state.players;
    if (L.type === 'knock') {
      const fig = pendingFigure && isMine(L.player) ? pendingFigure + ' ! ' : (L.bonus ? 'Figure ! ' : '');
      pendingFigure = '';
      const other = 1 - L.player;
      if (L.win) { if (mode === 'local' || isMine(L.player)) sfx.win(); else sfx.fail(); return; }
      if (mode === 'local') toast(fig + P[L.player].name + ' la fait tomber ! +' + L.gain, P[other].name + ' remet sa capsule : revanche x' + state.level, 3200);
      else if (isMine(L.player)) toast(fig + 'Tombée ! +' + L.gain, P[other].name + ' a droit à sa revanche (x' + state.level + ')', 3200);
      else { toast(P[L.player].name + ' a fait tomber ta capsule !', 'Remets-la et prends ta revanche (x' + state.level + ')', 3600); sfx.clink(); buzz([80, 40, 80]); }
    } else if (L.type === 'replaced') {
      toast('Revanche x' + L.level + ' !', mode === 'local' || isMine(L.player) ? 'À toi de jouer, ' + P[L.player].name : P[L.player].name + ' va tenter sa revanche', 2200);
    } else if (L.type === 'revengeFail') {
      sfx.fail(); buzz([200]);
      const g = L.drinks > 1 ? L.drinks + ' gorgées' : '1 gorgée';
      if (mode === 'local' || isMine(L.player)) toast('Revanche ratée ! Bois ' + g + ' 🍺', (mode === 'local' ? P[L.player].name + ' : ' : '') + '-1 point', 3600);
      else toast(P[L.player].name + ' rate sa revanche', 'Il perd 1 point et boit ' + g + ' 🍺', 3200);
    } else if (L.type === 'touch' || L.type === 'miss') {
      const txt = L.type === 'touch' ? 'Effleurée… ça compte pas' : 'Raté';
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
      el.querySelector('.dk').textContent = P.drinks ? '🍺 ' + P.drinks : '';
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
    renderHint();
  }
  function showOver() {
    if (!state || state.phase !== 'over') return;
    const w = state.players[state.winner], l = state.players[1 - state.winner];
    $('overTitle').textContent = (mode === 'host' || mode === 'guest') ? (state.winner === me ? 'Victoire !' : 'Défaite…') : w.name + ' gagne !';
    $('overText').textContent = w.name + ' ' + w.score + ' – ' + l.score + ' ' + l.name + '. Gorgées : ' + state.players[0].name + ' ' + state.players[0].drinks + ', ' + state.players[1].name + ' ' + state.players[1].drinks + '.';
    $('over').classList.remove('hidden');
  }

  $('btnReplace').addEventListener('click', () => {
    audio();
    const player = mode === 'local' ? state.turn : me;
    act({ kind: 'replace', player });
  });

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
    peer.on('connection', (c) => {
      const stale = conn && (!conn.open || performance.now() - lastRx > 5000);
      if (conn && !stale) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 500); }); return; }
      if (conn) { const old = conn; conn = null; try { old.close(); } catch (e) {} } // ancienne liaison morte : le pote revient
      conn = c;
      c.on('open', () => { if (conn !== c) return; lastRx = performance.now(); setNet('Code ' + roomCode + ' · connecté', true); send({ t: 'state', s: state }); });
      c.on('data', (m) => { if (conn !== c) return; lastRx = performance.now(); onHostData(m); });
      c.on('close', () => { if (conn !== c) return; setNet('Code ' + roomCode + ' · ton pote est parti', false); conn = null; });
    });
  }
  function onHostData(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      const back = state.players[1].name !== 'En attente…';
      const ns = Rules.reduce(state, { kind: 'rename', player: 1, name: String(m.name || 'Joueur 2') });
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
    } else if (m.t === 'fx' && m.kind === 'throw') {
      toast(state.players[1].name + ' lance…', '', 900);
    }
  }
  function connectToHost() {
    const c = conn = peer.connect(PREFIX + joinedCode, { reliable: true });
    c.on('open', () => { if (conn !== c) return; lastRx = performance.now(); send({ t: 'hello', name: cfg().name }); });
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
    });
    c.on('close', () => { if (conn !== c) return; setNet('Partie ' + joinedCode + ' · déconnecté, reconnexion…', false); });
  }
  function wireGuestPeer() {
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
    renderHud();
  }
  function begin(m) {
    if (noMarker.checked) demo = true; // décor virtuel, sans caméra ni marqueur
    audio(); startGyro();
    store.set('name', els.name.value);
    mode = m; me = m === 'guest' ? 1 : 0;
    const c = cfg();
    if (m === 'solo') { solo = { hits: 0, throws: 0, streak: 0, best: 0, capDown: false }; }
    else if (m !== 'guest') {
      state = Rules.newGame([c.name, m === 'local' ? 'Joueur 2' : 'En attente…'], c.target);
      if (m === 'local' && c.name === 'Joueur 2') state.players[0].name = 'Joueur 1';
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
  function renderMenu() {
    $('mSound').textContent = muted ? 'Son et vibrations : coupés' : 'Son et vibrations : activés';
    $('mGyro').textContent = gyroOn ? 'Stabilisation gyroscope : activée' : 'Stabilisation gyroscope : coupée';
    $('mGyro').classList.toggle('hidden', demo);
  }
  $('mSound').addEventListener('click', () => { muted = !muted; store.set('muted', muted ? '1' : '0'); renderMenu(); if (!muted) sfx.clink(); });
  $('mGyro').addEventListener('click', () => { gyroOn = !gyroOn; store.set('gyro', gyroOn ? '1' : '0'); if (gyroOn) startGyro(); else stopGyro(); renderMenu(); });
  $('btnMenu').addEventListener('click', renderMenu);
  $('overRestart').addEventListener('click', restart);

  const jc = (qs.get('join') || '').toUpperCase();
  if (/^[A-Z]{4}$/.test(jc)) { $('joinCode').value = jc; if (!els.name.value) els.name.focus(); } // lien d'invitation

  if (qs.get('demo')) { demo = true; if (qs.get('demo') !== 'net') setTimeout(() => begin(qs.get('demo') === 'local' ? 'local' : 'solo'), 50); }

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
    camFrame: () => { const f = camFrame(); return { pos: f.pos.toArray(), fwd: f.fwd.toArray(), up: f.up.toArray(), right: f.right.toArray() }; },
  };
})();
