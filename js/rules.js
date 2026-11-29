// La capserie — règles maison (logique pure, sans affichage).
// Joueur i vise la capsule du joueur 1-i.
//
// Tour normal : faire tomber la capsule = +1 pt (+ bonus figure), l'autre remet
//   sa capsule et a droit à une revanche au niveau x2.
// Revanche au niveau L : faire tomber = +L pts (+ bonus), l'autre a sa revanche
//   au niveau L+1. Rater = -1 pt et (L-1) gorgées, puis le jeu reprend normalement.
// Effleurer sans faire tomber ne compte pas.
(function (root) {
  const DEFAULT_TARGET = 10;

  function newGame(names, target) {
    return {
      v: 1,
      players: [
        { name: (names && names[0]) || 'Joueur 1', score: 0, drinks: 0 },
        { name: (names && names[1]) || 'Joueur 2', score: 0, drinks: 0 },
      ],
      turn: 0,            // qui doit lancer (ou qui a la revanche)
      phase: 'normal',    // normal | replace | revenge | over
      level: 1,           // multiplicateur courant (1 = tour normal)
      capDown: [false, false], // capDown[i] : la capsule du joueur i est tombée
      target: target || DEFAULT_TARGET,
      winner: null,
      seq: 0,
      last: null,         // dernier évènement, pour les annonces
    };
  }

  function clone(s) { return JSON.parse(JSON.stringify(s)); }

  // action = {kind:'throw', player, result:'knock'|'touch'|'miss', figure:bool}
  //        | {kind:'replace', player}
  //        | {kind:'rename', player, name}
  //        | {kind:'restart'}
  function reduce(state, action) {
    const s = clone(state);
    s.seq++;
    const P = s.players;

    if (action.kind === 'rename') {
      if (P[action.player]) P[action.player].name = String(action.name || '').slice(0, 16) || P[action.player].name;
      s.last = null; // rien à annoncer (évite de rejouer la dernière annonce quand un joueur se reconnecte)
      return s;
    }
    if (action.kind === 'restart') {
      const n = newGame([P[0].name, P[1].name], s.target);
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
        s.phase = 'over'; s.winner = me; s.last.win = true;
        return s;
      }
      s.level = wasLevel + 1;
      s.phase = 'replace';
      s.turn = other; // l'autre remet sa capsule puis a sa revanche
      return s;
    }

    // touch ou miss
    if (s.phase === 'revenge') {
      const drinks = s.level - 1;
      P[me].score = Math.max(0, P[me].score - 1);
      P[me].drinks += drinks;
      s.last = { type: 'revengeFail', player: me, result: action.result, drinks, level: s.level };
      s.phase = 'normal';
      s.level = 1;
      s.turn = other;
      return s;
    }
    s.last = { type: action.result, player: me };
    s.turn = other;
    return s;
  }

  const api = { newGame, reduce, DEFAULT_TARGET };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CapsRules = api;
})(typeof self !== 'undefined' ? self : this);
