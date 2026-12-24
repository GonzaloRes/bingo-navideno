(function () {
  const $ = (id) => document.getElementById(id);
  const socket = io();
  let state = null;
  let ballTimers = [];
  let bannerTimer = null;
  let unmarkTimer = null;

  const savedId = localStorage.getItem('bingo_playerId');
  const savedName = localStorage.getItem('bingo_playerName');
  if (savedName) $('nameInput').value = savedName;

  function clearBallTimers() {
    ballTimers.forEach((t) => { clearTimeout(t); clearInterval(t); });
    ballTimers = [];
  }
  function hideBallOverlay() {
    clearBallTimers();
    $('ballOverlay').classList.add('hidden');
    $('drumEl').classList.remove('hidden');
    $('bigBallEl').classList.add('hidden');
  }
  $('ballOverlay').addEventListener('click', hideBallOverlay);

  function pendingNumbers() {
    if (!state || !state.card) return new Set();
    if (state.phase !== 'playing') return new Set();
    const cardNums = state.card.flat().filter((n) => n !== null);
    if (state.recountActive) {
      return new Set(cardNums.filter((n) => state.drawn.includes(n) && !state.marked.includes(n)));
    }
    if (state.lastBall && cardNums.includes(state.lastBall) && !state.marked.includes(state.lastBall)) {
      return new Set([state.lastBall]);
    }
    return new Set();
  }

  function completedRows() {
    const done = new Set();
    if (!state || !state.card) return done;
    state.card.forEach((row, r) => {
      const nums = row.filter((n) => n !== null);
      if (nums.length === 5 && nums.every((n) => state.marked.includes(n))) done.add(r);
    });
    return done;
  }

  function render() {
    if (!state) return;
    $('lobbyView').classList.add('hidden');
    $('gameView').classList.remove('hidden');
    $('scoresBtn').classList.remove('hidden');
    $('myPoints').classList.remove('hidden');
    $('myPoints').textContent = `⭐ ${state.points} pts`;

    const status = $('statusLine');
    const rondaTxt = `Ronda ${state.roundNumber || 0}`;
    if (state.phase === 'lobby') status.textContent = `⏳ En espera de que el anfitrión empiece la partida · ${rondaTxt}`;
    else if (state.phase === 'playing' && state.queued && !state.card)
      status.textContent = `🎲 ${rondaTxt} en curso · Estás esperando a que acabe para entrar`;
    else if (state.phase === 'playing') status.textContent = `🎲 ${rondaTxt} · Partida en curso · Han salido ${state.drawn.length} de 90 bolas`;
    else if (state.card) status.textContent = `🏁 ${rondaTxt} terminada · En espera de la siguiente partida`;
    else status.textContent = `🏁 ${rondaTxt} terminada · Ya estás dentro: jugarás la siguiente`;

    // Últimas bolas
    const lb = $('lastBalls');
    lb.innerHTML = '';
    if (state.last5 && state.last5.length) {
      const label = document.createElement('span');
      label.className = 'mini-label';
      label.textContent = 'Últimas:';
      lb.appendChild(label);
      state.last5.forEach((n, i) => {
        const b = document.createElement('span');
        b.className = 'mini-ball' + (i === state.last5.length - 1 ? ' latest' : '');
        b.textContent = n;
        lb.appendChild(b);
      });
    }

    renderScores();
    renderMyStats();

    const area = $('cardArea');
    const hint = $('hint');
    if (!state.card) {
      area.innerHTML = '';
      const box = document.createElement('div');
      box.className = 'card-panel waiting-box';
      box.style.margin = '2vh auto 0';
      const big = document.createElement('div');
      big.className = 'big';
      big.textContent = state.queued ? '⏳' : '🎄';
      const h = document.createElement('h1');
      h.textContent = `¡Hola, ${state.name}!`;
      const p = document.createElement('p');
      if (state.queued) {
        p.textContent = `Hay una partida en curso (ronda ${state.roundNumber}). No se puede entrar hasta que acabe: cuando termine, entrarás automáticamente en la sala y jugarás la siguiente ronda.`;
      } else if (state.phase === 'ended') {
        p.textContent = '¡La ronda ha terminado! Ya estás dentro de la sala: en cuanto el anfitrión empiece la siguiente ronda recibirás tu cartón.';
      } else {
        p.textContent = 'Estás en la sala. En cuanto el anfitrión pulse «Empezar partida» recibirás tu cartón.';
      }
      box.appendChild(big); box.appendChild(h); box.appendChild(p);
      area.appendChild(box);
      hint.textContent = state.queued ? '⏳ Una partida está en curso: espera a que termine para entrar' : '';
      return;
    }

    const pending = pendingNumbers();
    const doneRows = completedRows();
    area.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'bingo-card';
    const head = document.createElement('div');
    head.className = 'card-head';
    head.textContent = `🎅 CARTÓN DE ${state.name.toUpperCase()} 🎄`;
    card.appendChild(head);
    const grid = document.createElement('div');
    grid.className = 'grid9';
    state.card.forEach((row, r) => {
      row.forEach((n) => {
        const cell = document.createElement('div');
        cell.className = 'cell';
        if (n === null) {
          cell.classList.add('empty');
        } else {
          cell.dataset.number = n;
          cell.textContent = n;
          if (state.marked.includes(n)) {
            cell.classList.add('marked');
            if (doneRows.has(r)) cell.classList.add('row-complete');
          } else if (pending.has(n)) {
            cell.classList.add('pending');
            cell.addEventListener('click', () => tapNumber(n));
          }
        }
        grid.appendChild(cell);
      });
    });
    card.appendChild(grid);
    area.appendChild(card);

    if (state.phase === 'playing') {
      if (state.recountActive && pending.size) hint.textContent = `🔔 Recuento: toca los ${pending.size} número(s) dorado(s) para tacharlos`;
      else if (pending.size) hint.textContent = '✨ ¡Esa bola está en tu cartón! Toca el número dorado ✨';
      else hint.textContent = 'Toca los números dorados cuando brillen antes de que salga la siguiente bola';
    } else if (state.phase === 'ended') {
      hint.textContent = '🏁 ¡Bingo cantado! Esperando la siguiente ronda…';
    }
  }

  function renderScores() {
    if (!state) return;
    const tb = $('scoresBody');
    tb.innerHTML = '';
    state.scores.forEach((s, i) => {
      const tr = document.createElement('tr');
      if (s.playerId === state.playerId) tr.className = 'me';
      const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`;
      [medal, s.name, s.points].forEach((v, idx) => {
        const td = document.createElement('td');
        td.textContent = v;
        if (idx === 2) td.style.textAlign = 'right';
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
  }

  function statRow(parent, label, value) {
    const row = document.createElement('div');
    row.className = 'stat-row';
    const l = document.createElement('span');
    l.textContent = label;
    const v = document.createElement('b');
    v.textContent = value;
    row.appendChild(l);
    row.appendChild(v);
    parent.appendChild(row);
  }

  function renderMyStats() {
    if (!state) return;
    const box = $('myStatsBody');
    box.innerHTML = '';
    const s = state.personalStats || {};
    const missed = Array.isArray(s.missedNumbers) ? s.missedNumbers.length : 0;
    const hasCard = !!state.card;
    let estado = 'En la sala, esperando la próxima ronda';
    if (s.status === 'playing' || (state.phase === 'playing' && hasCard)) estado = 'En partida';
    else if (state.queued) estado = 'En espera (hay una ronda en curso)';
    statRow(box, 'Ronda actual', `${s.round ?? state.roundNumber ?? 0}`);
    statRow(box, 'Estado', estado);
    statRow(box, 'Tus puntos', `${state.points}`);
    statRow(box, 'Tu posición', s.position ? `${s.position}.º de ${s.totalPlayers}` : '—');
    statRow(box, 'Bolas que han salido', `${state.drawn.length} de 90`);
    if (hasCard) {
      statRow(box, 'De tu cartón han salido', `${s.drawnInCardCount ?? '—'}`);
      statRow(box, 'Números tachados', `${state.marked.length} de 15`);
      statRow(box, 'Te faltan para la línea', s.missingLine === null || s.missingLine === undefined ? '—' : `${s.missingLine}`);
      statRow(box, 'Te faltan para el bingo', s.missingBingo === null || s.missingBingo === undefined ? '—' : `${s.missingBingo}`);
      statRow(box, state.recountActive ? 'Por tachar en este recuento' : 'Bolas de tu cartón que se te pasaron', `${missed}`);
    } else {
      statRow(box, 'Cartón en esta ronda', state.queued ? 'Sin cartón (esperando)' : 'Sin cartón todavía');
    }
    statRow(box, 'Líneas en esta ronda', `${s.linesThisRound || 0}`);
    statRow(box, 'Líneas en total', `${s.linesTotal || 0}`);
    statRow(box, 'Bingos en total', `${s.bingosTotal || 0}`);
    statRow(box, 'Rondas jugadas', `${s.roundsPlayed || 0}`);
  }

  function tapNumber(n) {
    socket.emit('mark_number', { number: n }, (res) => {
      if (res && res.ok) {
        if (res.state) state = res.state;
        BingoFX.pop();
        render();
      } else if (res && res.error) {
        $('hint').textContent = `⚠️ ${res.error}`;
        if (res.state) { state = res.state; render(); }
      }
    });
  }

  function showBall(payload) {
    if (!state) return;
    hideBallOverlay();
    $('recountOverlay').classList.add('hidden');
    const overlay = $('ballOverlay');
    overlay.classList.remove('hidden');
    const inMyCard = state.card && state.card.flat().includes(payload.number);
    const drumNum = $('drumNum');
    if (payload.mode === 'virtual') {
      $('ballTitle').textContent = '🎄 El bombo está girando…';
      $('drumEl').classList.remove('hidden');
      $('bigBallEl').classList.add('hidden');
      BingoFX.drumRoll(2800);
      const iv = setInterval(() => { drumNum.textContent = 1 + Math.floor(Math.random() * 90); }, 65);
      ballTimers.push(iv);
      const t1 = setTimeout(() => {
        clearInterval(iv);
        revealBall(payload.number, inMyCard);
      }, 3000);
      ballTimers.push(t1);
    } else {
      revealBall(payload.number, inMyCard);
    }
  }

  function revealBall(number, inMyCard) {
    $('drumEl').classList.add('hidden');
    const big = $('bigBallEl');
    $('bigBallNum').textContent = number;
    big.classList.remove('hidden');
    // Reiniciar animación pop
    big.style.animation = 'none';
    void big.offsetWidth;
    big.style.animation = '';
    $('ballTitle').textContent = inMyCard ? '✨ ¡TU BOLA! ¡Tócala en el cartón! ✨' : '🎄 Ha salido el…';
    BingoFX.pop();
    ballTimers.push(setTimeout(hideBallOverlay, inMyCard ? 5000 : 3500));
  }

  function showBanner(text, sub, isBingo) {
    $('bannerText').textContent = text;
    $('bannerSub').textContent = sub || '';
    $('bannerOverlay').classList.remove('hidden');
    BingoFX.confetti();
    if (isBingo) BingoFX.bingoJingle(); else BingoFX.fanfare();
    if (bannerTimer) clearTimeout(bannerTimer);
    // Avisos largos para que dé tiempo a leerlos con calma (antes: 5 s)
    bannerTimer = setTimeout(() => $('bannerOverlay').classList.add('hidden'), isBingo ? 15000 : 12000);
  }
  $('bannerCloseBtn').addEventListener('click', () => $('bannerOverlay').classList.add('hidden'));

  function showRecount(drawn) {
    const grid = $('shelfGrid');
    grid.innerHTML = '';
    [...drawn].sort((a, b) => a - b).forEach((n) => {
      const b = document.createElement('span');
      b.className = 'mini-ball';
      b.textContent = n;
      grid.appendChild(b);
    });
    $('recountOverlay').classList.remove('hidden');
  }
  $('recountCloseBtn').addEventListener('click', () => {
    $('recountOverlay').classList.add('hidden');
    render();
  });

  $('scoresBtn').addEventListener('click', () => { renderScores(); $('scoresOverlay').classList.remove('hidden'); });
  $('scoresCloseBtn').addEventListener('click', () => $('scoresOverlay').classList.add('hidden'));
  $('myStatsBtn').addEventListener('click', () => { renderMyStats(); $('statsOverlay').classList.remove('hidden'); });
  $('statsCloseBtn').addEventListener('click', () => $('statsOverlay').classList.add('hidden'));

  function join(name, playerId) {
    socket.emit('join_room', { name, playerId }, (res) => {
      if (res && res.ok) {
        localStorage.setItem('bingo_playerId', res.playerId);
        localStorage.setItem('bingo_playerName', name || res.state.name);
        state = res.state;
        $('joinError').textContent = '';
        render();
      } else {
        $('joinError').textContent = (res && res.error) || 'No se pudo conectar con el servidor.';
      }
    });
  }

  $('joinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('nameInput').value.trim();
    if (!name) { $('joinError').textContent = 'Escribe tu nombre para jugar.'; return; }
    join(name, null);
  });

  socket.on('connect', () => {
    if (savedId && savedName) join(savedName, savedId);
  });
  socket.on('round_started', (s) => {
    state = s;
    hideBallOverlay();
    $('recountOverlay').classList.add('hidden');
    $('bannerOverlay').classList.add('hidden');
    render();
    $('hint').textContent = '🎉 ¡Nueva partida! ¡Mucha suerte! 🍀';
  });
  socket.on('player_state', (s) => { state = s; render(); });
  socket.on('settings_update', (settings) => { if (state) { state.settings = settings; } });
  socket.on('scores_update', (scores) => {
    if (!state) return;
    state.scores = scores;
    const me = scores.find((s) => s.playerId === state.playerId);
    if (me) state.points = me.points;
    if (state.personalStats) {
      state.personalStats.points = state.points;
      state.personalStats.totalPlayers = scores.length;
      const pos = scores.findIndex((s) => s.playerId === state.playerId);
      state.personalStats.position = pos >= 0 ? pos + 1 : null;
    }
    renderScores();
    renderMyStats();
    $('myPoints').textContent = `⭐ ${state.points} pts`;
  });
  socket.on('ball_drawn', (payload) => {
    if (!state) return;
    state.drawn = payload.drawn;
    state.lastBall = payload.number;
    state.last5 = payload.last5;
    state.recountActive = false;
    showBall(payload);
    render();
  });
  socket.on('recount_started', (payload) => {
    if (!state) return;
    state.recountActive = true;
    state.drawn = payload.drawn || state.drawn;
    render();
    showRecount(state.drawn);
  });
  socket.on('recount_ended', () => {
    if (!state) return;
    state.recountActive = false;
    $('recountOverlay').classList.add('hidden');
    render();
  });
  socket.on('number_removed', (payload) => {
    if (!state || !payload || !payload.state) return;
    const hadMarked = state.marked.includes(payload.number);
    if (payload.wasMarked && hadMarked) {
      hideBallOverlay();
      $('recountOverlay').classList.add('hidden');
      const cell = document.querySelector(`.cell[data-number="${payload.number}"]`);
      if (cell) cell.classList.add('unmark-blink');
      if (unmarkTimer) clearTimeout(unmarkTimer);
      unmarkTimer = setTimeout(() => {
        if (!state || state.roundNumber !== payload.state.roundNumber) {
          if (state) render();
          return;
        }
        const current = state;
        state = {
          ...payload.state,
          drawn: current.drawn.filter((n) => n !== payload.number),
          lastBall: current.lastBall === payload.number ? payload.state.lastBall : current.lastBall,
          last5: (current.last5 || []).filter((n) => n !== payload.number),
          marked: [...new Set([
            ...payload.state.marked,
            ...current.marked.filter((n) => n !== payload.number && current.drawn.includes(n)),
          ])],
          points: current.points,
        };
        render();
        $('hint').textContent = `⚠️ Se ha quitado el ${payload.number} del bombo: esa marca se ha borrado de tu cartón`;
      }, 1150);
    } else {
      state = payload.state;
      render();
    }
  });
  socket.on('line_won', (data) => {
    const mine = state && data.playerId === state.playerId;
    showBanner(`¡${data.playerName} ha hecho LÍNEA!`, `+${data.pointsAwarded} puntos ${mine ? '🎉' : ''}`, false);
  });
  socket.on('bingo_won', (data) => {
    const mine = state && data.playerId === state.playerId;
    showBanner(
      `🎅 ¡${data.playerName} ha cantado BINGO! 🎄`,
      data.pointsAwarded > 0 ? `+${data.pointsAwarded} puntos ${mine ? '— ¡Enhorabuena! 🏆' : ''}` : '¡Vaya final! Otro jugador llegó antes.',
      true
    );
  });
  socket.on('round_ended', () => {
    if (!state) return;
    state.phase = 'ended';
    state.recountActive = false;
    $('recountOverlay').classList.add('hidden');
    render();
  });
  function salirAlLobby(mensaje, limpiarNombre) {
    localStorage.removeItem('bingo_playerId');
    localStorage.removeItem('bingo_playerName');
    state = null;
    hideBallOverlay();
    $('bannerOverlay').classList.add('hidden');
    $('recountOverlay').classList.add('hidden');
    $('scoresOverlay').classList.add('hidden');
    $('statsOverlay').classList.add('hidden');
    $('gameView').classList.add('hidden');
    $('lobbyView').classList.remove('hidden');
    $('myPoints').classList.add('hidden');
    $('scoresBtn').classList.add('hidden');
    if (limpiarNombre) $('nameInput').value = '';
    $('joinError').textContent = mensaje;
  }
  socket.on('kicked', (data) => {
    salirAlLobby(data.reason || 'Has sido expulsado de la sala.', false);
  });
  socket.on('game_ended', (data) => {
    salirAlLobby(
      (data && data.reason) || 'El anfitrión ha terminado el juego. Vuelve a escribir tu nombre para empezar de cero.',
      true
    );
  });
})();
