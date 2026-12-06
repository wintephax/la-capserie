// La capserie — règles maison (logique pure, sans affichage).
// Joueur i vise la capsule du joueur 1-i.
//
// Tour normal : faire tomber la capsule = +1 pt (+ bonus figure), l'autre remet
//   sa capsule et a droit à une revanche au niveau x2.
// Revanche au niveau L : faire tomber = +L pts (+ bonus), l'autre a sa revanche
//   au niveau L+1. Rater = -1 pt et (L-1) gorgées, puis le jeu reprend normalement.
// Effleurer sans faire tomber ne compte pas.
//
// Bière (réglée avant la partie) : on finit sa bière en `portions` fois (3, 4 ou 5) et on a `beers` bières.
// Une gorgée = une portion : revanche ratée au niveau x2 = 1 portion, x3 = 2 portions (le double), etc.
// Celui qui finit toutes ses bières perd la partie (sauf si l'autre a atteint le score avant).
//
// Classement (comme un ELO d'échecs, mais à pas fixe) : partie gagnée +8, partie perdue -9.
// Le niveau du joueur découle de son classement : la bouteille qu'il vise recule par paliers,
// puis un ventilateur souffle sur la capsule. On peut donc monter et redescendre de niveau.
(function (root) {
  const DEFAULT_TARGET = 10;
  const ELO_START = 1000, ELO_WIN = 8, ELO_LOSS = 9, ELO_MIN = 100, ELO_MAX = 4000;
  // back : recul de la bouteille visée (m) · wind : force du vent [min, max] (0 à 5) · spread : écart max du vent
  // par rapport au travers (rad, au-delà il souffle aussi de face ou de dos)
  const LEVELS = [
    { n: 1, elo: 0, back: 0, wind: null, label: 'Distance de base' },
    { n: 2, elo: 1040, back: 0.4, wind: null, label: 'Bouteille reculée de 40 cm' },
    { n: 3, elo: 1080, back: 0.8, wind: null, label: 'Bouteille reculée de 80 cm' },
    { n: 4, elo: 1120, back: 1.2, wind: null, label: 'Bouteille reculée de 1,20 m' },
    { n: 5, elo: 1160, back: 1.2, wind: [0.5, 2.5], spread: 0.17, label: 'Ventilateur' },
    { n: 6, elo: 1200, back: 1.2, wind: [1.5, 5], spread: 0.45, label: 'Ventilateur à fond' },
  ];
  function levelForElo(elo) {
    const e = typeof elo === 'number' && isFinite(elo) ? elo : ELO_START;
    let L = LEVELS[0];
    for (const l of LEVELS) if (e >= l.elo) L = l;
    return L;
  }
  function cleanElo(e) {
    const n = Math.round(Number(e));
    return isFinite(n) && n >= ELO_MIN && n <= ELO_MAX ? n : ELO_START;
  }

  function cleanBeer(b) {
    if (!b || typeof b !== 'object') return null;
    const portions = Math.round(Number(b.portions)), beers = Math.round(Number(b.beers));
    if (!(portions >= 2 && portions <= 8) || !(beers >= 1 && beers <= 12)) return null;
    return { portions, beers };
  }
  // État de la bière d'un joueur : bouteille entamée, ce qu'il en reste (0 à 1), portions bues au total
  function beerInfo(state, i) {
    const b = state && state.beer, P = state && state.players[i];
    if (!b || !P) return null;
    const total = b.portions * b.beers, drunk = Math.min(total, P.drinks || 0), rem = total - drunk;
    const left = rem > 0 ? ((rem - 1) % b.portions) + 1 : 0; // portions restantes dans la bouteille entamée
    const bottle = rem > 0 ? b.beers - Math.ceil(rem / b.portions) + 1 : b.beers;
    return { portions: b.portions, beers: b.beers, total, drunk, rem, left, bottle, fill: left / b.portions, done: rem <= 0 };
  }

  function newGame(names, target, elos, beer) {
    return {
      v: 1,
      players: [
        { name: (names && names[0]) || 'Joueur 1', score: 0, drinks: 0, elo: cleanElo(elos && elos[0]) },
        { name: (names && names[1]) || 'Joueur 2', score: 0, drinks: 0, elo: cleanElo(elos && elos[1]) },
      ],
      turn: 0,            // qui doit lancer (ou qui a la revanche)
      phase: 'normal',    // normal | replace | revenge | over
      level: 1,           // multiplicateur courant (1 = tour normal)
      capDown: [false, false], // capDown[i] : la capsule du joueur i est tombée
      target: target || DEFAULT_TARGET,
      winner: null,
      seq: 0,
      last: null,         // dernier évènement, pour les annonces
      rating: null,       // fin de partie : { before: [elo0, elo1], after: [elo0, elo1] }
      beer: cleanBeer(beer), // { portions, beers } ou null (pas de limite de bières)
      endReason: null,    // 'score' | 'beer'
    };
  }

  function clone(s) { return JSON.parse(JSON.stringify(s)); }

  // Fin de partie : le gagnant prend +8, le perdant -9
  function finish(s, winner, reason) {
    const P = s.players, loser = 1 - winner;
    s.phase = 'over'; s.winner = winner; s.endReason = reason;
    const before = [cleanElo(P[0].elo), cleanElo(P[1].elo)];
    P[winner].elo = Math.min(ELO_MAX, before[winner] + ELO_WIN);
    P[loser].elo = Math.max(ELO_MIN, before[loser] - ELO_LOSS);
    s.rating = { before, after: [P[0].elo, P[1].elo] };
  }

  // action = {kind:'throw', player, result:'knock'|'touch'|'miss', figure:bool}
  //        | {kind:'replace', player}
  //        | {kind:'rename', player, name, elo?}
  //        | {kind:'restart'}
  function reduce(state, action) {
    const s = clone(state);
    s.seq++;
    const P = s.players;

    if (action.kind === 'rename') {
      if (P[action.player]) {
        P[action.player].name = String(action.name || '').slice(0, 16) || P[action.player].name;
        if (action.elo !== undefined && s.phase !== 'over') P[action.player].elo = cleanElo(action.elo);
      }
      s.last = null; // rien à annoncer (évite de rejouer la dernière annonce quand un joueur se reconnecte)
      return s;
    }
    if (action.kind === 'restart') {
      const n = newGame([P[0].name, P[1].name], s.target, [P[0].elo, P[1].elo], s.beer);
      n.seq = s.seq;
      n.turn = s.winner === null ? 0 : 1 - s.winner; // le perdant commence
      return n;
    }
    if (action.kind === 'replace') {
      if (s.phase !== 'replace' || action.player !== s.turn) return state;
      s.capDown[action.player] = false;
      s.phase = 'revenge';
      s.last = { type: 'replaced', player: action.player, level: s.level };
      return s;
    }
    if (action.kind !== 'throw') return state;
    if (action.player !== s.turn || (s.phase !== 'normal' && s.phase !== 'revenge')) return state;

    const me = action.player, other = 1 - me;
    const bonus = action.figure && action.result === 'knock' ? 1 : 0;

    if (action.result === 'knock') {
      const gain = (s.phase === 'revenge' ? s.level : 1) + bonus;
      const wasLevel = s.phase === 'revenge' ? s.level : 1;
      P[me].score += gain;
      s.capDown[other] = true;
      s.last = { type: 'knock', player: me, gain, bonus, level: wasLevel };
      if (P[me].score >= s.target) {
        s.last.win = true;
        finish(s, me, 'score');
        return s;
      }
      s.level = wasLevel + 1;
      s.phase = 'replace';
      s.turn = other; // l'autre remet sa capsule puis a sa revanche
      return s;
    }

    // touch ou miss
    if (s.phase === 'revenge') {
      let drinks = s.level - 1;
      const bi = beerInfo(s, me);
      if (bi) drinks = Math.min(drinks, bi.rem); // on ne boit pas plus que ce qui reste
      const before = bi ? bi.bottle : 0;
      P[me].score = Math.max(0, P[me].score - 1);
      P[me].drinks += drinks;
      s.last = { type: 'revengeFail', player: me, result: action.result, drinks, level: s.level };
      const bo = beerInfo(s, me);
      if (bo) {
        s.last.portions = bo.portions;
        if (bo.done) { s.last.finished = true; finish(s, other, 'beer'); return s; }
        if (bo.bottle > before) s.last.newBottle = bo.bottle; // bouteille finie : on ouvre la suivante
      }
      s.phase = 'normal';
      s.level = 1;
      s.turn = other;
      return s;
    }
    s.last = { type: action.result, player: me };
    s.turn = other;
    return s;
  }

  const api = { newGame, reduce, beerInfo, cleanBeer, DEFAULT_TARGET, LEVELS, levelForElo, cleanElo, ELO_START, ELO_WIN, ELO_LOSS, ELO_MIN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CapsRules = api;
})(typeof self !== 'undefined' ? self : this);
