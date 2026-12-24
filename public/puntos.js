(function () {
  const $ = (id) => document.getElementById(id);
  const socket = io();
  let display = null;
  let animTimers = [];
  let animating = false;
  let bannerTimer = null;

  const phaseText = {
    lobby: '⏳ En espera',
    playing: '🎲 En juego',
    ended: '🏁 Ronda terminada',
  };

  function clearAnimTimers() {
    animTimers.forEach((t) => { clearTimeout(t); clearInterval(t); });
    animTimers = [];
  }
  function showOnly(el) {
    ['placeholderEl', 'drumEl', 'bigBallEl'].forEach((id) => $(id).classList.toggle('hidden', id !== el));
  }

  function renderScores(scores) {
    const wrap = $('scoreList');
    wrap.innerHTML = '';
    if (!scores || !scores.length) {
      const p = document.createElement('p');
      p.className = 'tv-empty';
      p.textContent = 'Todavía no hay jugadores. Que escaneen el QR 👀';
      wrap.appendChild(p);
      return;
    }
    const max = Math.max(1, ...scores.map((s) => s.points));
    scores.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'tv-score-row' + (i === 0 && s.points > 0 ? ' leader' : '');
      const pos = document.createElement('span');
      pos.className = 'tv-pos';
      pos.textContent = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`;
      const mid = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'tv-score-name';
      name.textContent = s.name;
      const barWrap = document.createElement('div');
      barWrap.className = 'progress tv-progress';
      const bar = document.createElement('div');
      bar.style.width = `${(s.points / max) * 100}%`;
      barWrap.appendChild(bar);
      mid.appendChild(name);
      mid.appendChild(barWrap);
      const pts = document.createElement('span');
      pts.className = 'tv-score-pts';
      pts.textContent = s.points;
      row.appendChild(pos);
      row.appendChild(mid);
      row.appendChild(pts);
      wrap.appendChild(row);
    });
  }

  function renderRecent(drawn) {
    const wrap = $('recentBalls');
    wrap.innerHTML = '';
    const recent = (drawn || []).slice(-10);
    if (!recent.length) {
      const dash = document.createElement('span');
      dash.style.cssText = 'color:#bfe3d2;font-weight:700;';
      dash.textContent = '—';
      wrap.appendChild(dash);
      return;
    }
    recent.forEach((n, i) => {
      const b = document.createElement('span');
      b.className = 'mini-ball' + (i === recent.length - 1 ? ' latest' : '');
      b.textContent = n;
      wrap.appendChild(b);
    });
  }

  function stageFromState() {
    if (!display) return;
    $('roundPill').textContent = `Ronda ${display.roundNumber || 0}`;
    $('phasePill').textContent = phaseText[display.phase] || display.phase;
    $('drawnCount').textContent = `${display.drawn.length} de 90 bolas`;
    if (display.qrDataUrl) $('qrImg').src = display.qrDataUrl;
    if (display.wifiQrDataUrl) {
      $('wifiQrWrap').classList.remove('hidden');
      $('tvWifiQrImg').src = display.wifiQrDataUrl;
      $('tvWifiSsid').textContent = display.wifiSsid;
    } else {
      $('wifiQrWrap').classList.add('hidden');
    }
    if (display.lanUrl) $('lanUrlBox').textContent = display.lanUrl;
    if (display.settings) {
      $('pointsLine').textContent = `Línea: ${display.settings.pointsLine} pts · Bingo: ${display.settings.pointsBingo} pts`;
    }
    renderScores(display.scores);
    renderRecent(display.drawn);

    if (!display.drawn.length) {
      showOnly('placeholderEl');
      $('stageTitle').textContent =
        display.phase === 'playing'
          ? '¡Nueva ronda! Esperando la primera bola…'
          : 'Esperando a que el anfitrión empiece la partida…';
      $('stageSub').textContent = 'El bombo está listo 🎄';
      return;
    }
    showOnly('bigBallEl');
    $('bigBallNum').textContent = display.lastBall;
    $('stageTitle').textContent = display.phase === 'ended' ? '🏁 Última bola de la ronda' : '🎄 Ha salido el…';
    $('stageSub').textContent = `Bola ${display.drawn.length} de 90`;
  }

  function revealBall(number) {
    showOnly('bigBallEl');
    const big = $('bigBallEl');
    $('bigBallNum').textContent = number;
    big.style.animation = 'none';
    void big.offsetWidth;
    big.style.animation = '';
    $('stageTitle').textContent = '🎄 Ha salido el…';
    $('stageSub').textContent = display ? `Bola ${display.drawn.length} de 90` : '';
    BingoFX.pop();
    animating = false;
  }

  function playBallAnimation(payload) {
    clearAnimTimers();
    $('recountOverlay').classList.add('hidden');
    animating = true;
    if (payload.mode === 'virtual') {
      showOnly('drumEl');
      $('stageTitle').textContent = '🎄 El bombo está girando…';
      $('stageSub').textContent = 'Atención a la pantalla…';
      BingoFX.drumRoll(2800);
      const iv = setInterval(() => {
        $('drumNum').textContent = 1 + Math.floor(Math.random() * 90);
      }, 65);
      animTimers.push(iv);
      animTimers.push(setTimeout(() => {
        clearInterval(iv);
        revealBall(payload.number);
      }, 3000));
    } else {
      revealBall(payload.number);
    }
  }

  let bannerShown = false;
  function showBanner(text, sub, isBingo) {
    $('bannerText').textContent = text;
    $('bannerSub').textContent = sub || '';
    $('bannerOverlay').classList.remove('hidden');
    bannerShown = true;
    BingoFX.confetti();
    if (isBingo) BingoFX.bingoJingle(); else BingoFX.fanfare();
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      $('bannerOverlay').classList.add('hidden');
      bannerShown = false;
    }, isBingo ? 15000 : 12000);
  }
  $('bannerCloseBtn').addEventListener('click', () => {
    $('bannerOverlay').classList.add('hidden');
    bannerShown = false;
    if (bannerTimer) clearTimeout(bannerTimer);
  });

  function showRecount(drawn) {
    const grid = $('shelfGrid');
    grid.innerHTML = '';
    [...drawn].sort((a, b) => a - b).forEach((n) => {
      const b = document.createElement('span');
      b.className = 'mini-ball';
      b.style.width = '48px'; b.style.height = '48px'; b.style.fontSize = '18px';
      b.textContent = n;
      grid.appendChild(b);
    });
    $('recountOverlay').classList.remove('hidden');
  }
  $('recountCloseBtn').addEventListener('click', () => $('recountOverlay').classList.add('hidden'));

  $('fullscreenBtn').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen().catch(() => {});
  });

  socket.on('connect', () => {
    socket.emit('display_join', {});
  });
  socket.on('display_state', (s) => {
    display = s;
    if (!animating) stageFromState();
    else {
      $('roundPill').textContent = `Ronda ${s.roundNumber || 0}`;
      renderScores(s.scores);
      renderRecent(s.drawn);
      $('drawnCount').textContent = `${s.drawn.length} de 90 bolas`;
      if (s.qrDataUrl) $('qrImg').src = s.qrDataUrl;
      if (s.wifiQrDataUrl) {
        $('wifiQrWrap').classList.remove('hidden');
        $('tvWifiQrImg').src = s.wifiQrDataUrl;
        $('tvWifiSsid').textContent = s.wifiSsid;
      }
      if (s.lanUrl) $('lanUrlBox').textContent = s.lanUrl;
    }
  });
  socket.on('scores_update', (scores) => {
    if (display) {
      display.scores = scores.map((s) => ({ name: s.name, points: s.points }));
      renderScores(display.scores);
    }
  });
  socket.on('ball_drawn', (payload) => {
    if (display) {
      display.drawn = payload.drawn;
      display.lastBall = payload.number;
      display.last5 = payload.last5;
      display.recountActive = false;
    }
    $('recountOverlay').classList.add('hidden');
    playBallAnimation(payload);
    renderRecent(payload.drawn);
    if (display) $('drawnCount').textContent = `${payload.drawn.length} de 90 bolas`;
  });
  socket.on('recount_started', (payload) => {
    if (display) { display.recountActive = true; display.drawn = payload.drawn || display.drawn; }
    showRecount((payload && payload.drawn) || (display && display.drawn) || []);
  });
  socket.on('recount_ended', () => {
    if (display) display.recountActive = false;
    $('recountOverlay').classList.add('hidden');
  });
  socket.on('line_won', (data) => {
    showBanner(`¡${data.playerName} ha hecho LÍNEA!`, `+${data.pointsAwarded} puntos`, false);
  });
  socket.on('bingo_won', (data) => {
    showBanner(
      `🎅 ¡${data.playerName} ha cantado BINGO! 🎄`,
      data.pointsAwarded > 0 ? `+${data.pointsAwarded} puntos` : '',
      true
    );
  });
  socket.on('round_ended', () => {
    if (display && !animating) {
      display.phase = 'ended';
      stageFromState();
    }
  });
})();
