(function () {
  const $ = (id) => document.getElementById(id);
  const socket = io();
  let admin = null;
  let drawCooldownUntil = 0;
  let selectedPlayerId = null;

  function msg(t) { $('drawMsg').textContent = t || ''; }

  function emit(event, data, cb) {
    socket.emit(event, data, (res) => {
      if (res && !res.ok) msg(res.error || 'Algo ha ido mal.');
      if (cb) cb(res);
    });
  }

  function renderManualGrid() {
    const grid = $('manualGrid');
    grid.innerHTML = '';
    const drawn = admin ? admin.drawn : [];
    for (let n = 1; n <= 90; n++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = n;
      b.disabled = drawn.includes(n) || !admin || admin.phase !== 'playing';
      b.addEventListener('click', () => {
        msg('');
        emit('host_draw_ball', { number: n });
      });
      grid.appendChild(b);
    }
  }

  function renderLast5() {
    const wrap = $('last5');
    wrap.innerHTML = '';
    if (!admin || !admin.last5.length) {
      wrap.innerHTML = '<span style="color:#8a937f;font-weight:700;">Aún no ha salido ninguna bola</span>';
      return;
    }
    const canRemove = admin.phase === 'playing' && !admin.bingoPending;
    admin.last5.forEach((n, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mini-ball mini-ball-btn' + (i === admin.last5.length - 1 ? ' latest' : '');
      b.style.width = '42px'; b.style.height = '42px'; b.style.fontSize = '16px';
      b.textContent = n;
      b.disabled = !canRemove;
      b.title = canRemove ? `Quitar el ${n} del bombo (se desmarcará en los móviles)` : 'Quitar bola';
      b.addEventListener('click', () => {
        if (!confirm(`¿Quitar el número ${n} del bombo?\n\nSe desmarcará en el cartón de quienes lo hayan tachado y volverá a poder salir en el sorteo.`)) return;
        socket.emit('host_remove_ball', { number: n }, (res) => {
          if (res && res.ok) msg(`✅ Número ${n} retirado del bombo`);
          else msg((res && res.error) || 'No se pudo quitar la bola.');
        });
      });
      wrap.appendChild(b);
    });
  }

  function renderPlayers() {
    const tb = $('playersBody');
    tb.innerHTML = '';
    if (!admin || !admin.players.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.textContent = 'Todavía no hay jugadores. Que escaneen el QR 👀';
      tr.appendChild(td); tb.appendChild(tr);
      return;
    }
    const sorted = [...admin.players].sort((a, b) => b.points - a.points);
    sorted.forEach((p) => {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      const dot = document.createElement('span');
      dot.className = 'dot' + (p.connected ? ' on' : '');
      const nameBtn = document.createElement('button');
      nameBtn.type = 'button';
      nameBtn.className = 'player-name-btn';
      nameBtn.title = 'Ver ficha avanzada y su cartón en tiempo real';
      nameBtn.appendChild(dot);
      nameBtn.appendChild(document.createTextNode(p.name));
      nameBtn.addEventListener('click', () => {
        selectedPlayerId = p.playerId;
        $('playerDetailOverlay').classList.remove('hidden');
        renderPlayerDetail();
      });
      tdName.appendChild(nameBtn);
      if (p.queued) {
        const badge = document.createElement('span');
        badge.className = 'wait-badge';
        badge.textContent = 'en espera';
        tdName.appendChild(document.createTextNode(' '));
        tdName.appendChild(badge);
      }
      if (p.missingBingo !== null) {
        const prog = document.createElement('div');
        prog.className = 'progress';
        const bar = document.createElement('div');
        bar.style.width = `${(p.markedCount / 15) * 100}%`;
        prog.appendChild(bar);
        tdName.appendChild(prog);
      }
      tr.appendChild(tdName);

      const tdPts = document.createElement('td');
      tdPts.style.fontWeight = '800';
      tdPts.textContent = p.points;
      const minus = document.createElement('button');
      minus.className = 'pt-btn'; minus.type = 'button'; minus.textContent = '−1'; minus.title = 'Restar 1 punto';
      minus.addEventListener('click', () => emit('host_adjust_points', { playerId: p.playerId, delta: -1 }));
      const plus = document.createElement('button');
      plus.className = 'pt-btn'; plus.type = 'button'; plus.textContent = '+1'; plus.title = 'Sumar 1 punto';
      plus.addEventListener('click', () => emit('host_adjust_points', { playerId: p.playerId, delta: 1 }));
      tdPts.appendChild(document.createTextNode(' '));
      tdPts.appendChild(minus); tdPts.appendChild(plus);
      tr.appendChild(tdPts);

      const tdLine = document.createElement('td');
      tdLine.textContent = p.missingLine === null ? '—' : p.missingLine === 0 ? '✅' : p.missingLine;
      if (p.missingLine === 1 || p.missingLine === 2) tdLine.className = 'close-to';
      tr.appendChild(tdLine);

      const tdBingo = document.createElement('td');
      tdBingo.textContent = p.missingBingo === null ? '—' : p.missingBingo === 0 ? '✅' : p.missingBingo;
      if (p.missingBingo === 1 || p.missingBingo === 2) tdBingo.className = 'close-to';
      tr.appendChild(tdBingo);

      const tdKick = document.createElement('td');
      const kick = document.createElement('button');
      kick.className = 'pt-btn kick'; kick.type = 'button'; kick.textContent = 'Expulsar';
      kick.addEventListener('click', () => {
        if (confirm(`¿Expulsar a ${p.name} de la sala?`)) emit('host_kick', { playerId: p.playerId });
      });
      tdKick.appendChild(kick);
      tr.appendChild(tdKick);

      tb.appendChild(tr);
    });
  }

  function detailRow(parent, label, value) {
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
  function detailSection(parent, text) {
    const h = document.createElement('div');
    h.className = 'detail-sect';
    h.textContent = text;
    parent.appendChild(h);
  }

  function renderPlayerDetail() {
    if (!selectedPlayerId || !admin) return;
    const p = admin.players.find((x) => x.playerId === selectedPlayerId);
    if (!p) {
      selectedPlayerId = null;
      $('playerDetailOverlay').classList.add('hidden');
      return;
    }
    const s = (p.detail && p.detail.stats) || {};
    $('playerDetailTitle').textContent = p.name;
    const body = $('playerDetailBody');
    body.innerHTML = '';

    detailSection(body, '📊 Estadísticas');
    let estado = p.connected ? 'Conectado' : 'Desconectado';
    if (p.queued) estado += ' · En espera (ronda en curso)';
    else if (p.status === 'playing') estado += ' · En partida';
    detailRow(body, 'Estado', estado);
    detailRow(body, 'Puntos', `${p.points}${s.position ? ` (posición ${s.position}.º)` : ''}`);
    detailRow(body, 'Ronda actual', `${s.round ?? '—'}`);
    detailRow(body, 'Números tachados', p.detail && p.detail.card ? `${p.markedCount} de 15` : 'Sin cartón en esta ronda');
    detailRow(body, 'Le faltan para la línea', s.missingLine === null || s.missingLine === undefined ? '—' : `${s.missingLine}`);
    detailRow(body, 'Le faltan para el bingo', s.missingBingo === null || s.missingBingo === undefined ? '—' : `${s.missingBingo}`);
    detailRow(body, 'Líneas esta ronda / total', `${s.linesThisRound || 0} / ${s.linesTotal || 0}`);
    detailRow(body, 'Bingos en total', `${s.bingosTotal || 0}`);
    detailRow(body, 'Rondas jugadas', `${s.roundsPlayed || 0}`);
    detailRow(body, 'Bolas de su cartón que han salido', `${s.drawnInCardCount ?? 0}`);

    detailSection(body, '🔍 Control (posibles trampas)');
    const alertBox = document.createElement('div');
    alertBox.className = 'detail-alert';
    const missed = Array.isArray(s.missedNumbers) ? s.missedNumbers : [];
    const times = Array.isArray(s.markTimesRound) ? s.markTimesRound : [];
    let minInterval = null;
    for (let i = 1; i < times.length; i++) {
      const d = (times[i] - times[i - 1]) / 1000;
      if (minInterval === null || d < minInterval) minInterval = d;
    }
    let alertText =
      `Intentos inválidos rechazados esta ronda: ${s.invalidAttemptsRound || 0} (total torneo: ${s.invalidAttemptsTotal || 0}).`;
    if (s.lastInvalidReason) alertText += ` Último motivo: «${s.lastInvalidReason}»`;
    alertText += missed.length
      ? ` Bolas de su cartón salidas y SIN tachar: ${missed.join(', ')}.`
      : ' No le falta por tachar ninguna bola ya salida.';
    if (s.lastMarkAt) {
      const hace = Math.max(0, Math.round((Date.now() - s.lastMarkAt) / 1000));
      alertText += ` Último número tachado hace ${hace} s.`;
    }
    if (minInterval !== null) alertText += ` Intervalo mínimo entre marcados: ${minInterval.toFixed(1)} s.`;
    alertBox.textContent = alertText;
    body.appendChild(alertBox);

    detailSection(body, '🃏 Cartón en tiempo real');
    const card = p.detail && p.detail.card;
    if (!card) {
      const none = document.createElement('p');
      none.style.cssText = 'color:#5b6b57;font-weight:700;';
      none.textContent = p.queued
        ? 'Todavía no tiene cartón: está esperando a que acabe la ronda en curso.'
        : 'Todavía no tiene cartón en esta ronda.';
      body.appendChild(none);
    } else {
      const drawn = Array.isArray(s.drawnInCard) ? s.drawnInCard : [];
      const pending = Array.isArray(s.pendingNumbers) ? s.pendingNumbers : [];
      const grid = document.createElement('div');
      grid.className = 'grid9 admin-card-grid';
      card.forEach((row) => {
        const nums = row.filter((n) => n !== null);
        const rowDone = nums.length === 5 && nums.every((n) => p.detail.marked.includes(n));
        row.forEach((n) => {
          const cell = document.createElement('div');
          cell.className = 'cell';
          if (n === null) {
            cell.classList.add('empty');
          } else {
            cell.textContent = n;
            if (p.detail.marked.includes(n)) {
              cell.classList.add('marked');
              if (rowDone) cell.classList.add('row-complete');
            } else if (pending.includes(n)) {
              cell.classList.add('pending');
            } else if (drawn.includes(n)) {
              cell.classList.add('drawn-unmarked');
            }
          }
          grid.appendChild(cell);
        });
      });
      body.appendChild(grid);
      const legend = document.createElement('p');
      legend.style.cssText = 'font-size:12px;color:#5b6b57;margin-top:8px;font-weight:700;';
      legend.textContent = '🔴 tachado · ✨ puede tacharlo ahora · 🟠 ha salido pero no lo ha tachado · ⚪ aún no ha salido';
      body.appendChild(legend);
    }

    const actions = document.createElement('div');
    actions.className = 'btn-row';
    actions.style.marginTop = '14px';
    const minus = document.createElement('button');
    minus.type = 'button'; minus.className = 'pt-btn'; minus.textContent = '−1 punto';
    minus.addEventListener('click', () => emit('host_adjust_points', { playerId: p.playerId, delta: -1 }));
    const plus = document.createElement('button');
    plus.type = 'button'; plus.className = 'pt-btn'; plus.textContent = '+1 punto';
    plus.addEventListener('click', () => emit('host_adjust_points', { playerId: p.playerId, delta: 1 }));
    actions.appendChild(minus); actions.appendChild(plus);
    body.appendChild(actions);
    const kick = document.createElement('button');
    kick.type = 'button';
    kick.className = 'btn-danger-ghost';
    kick.style.cssText = 'width:100%;margin-top:10px;';
    kick.textContent = 'Expulsar a este jugador';
    kick.addEventListener('click', () => {
      if (!confirm(`¿Expulsar a ${p.name} de la sala?`)) return;
      selectedPlayerId = null;
      $('playerDetailOverlay').classList.add('hidden');
      emit('host_kick', { playerId: p.playerId });
    });
    body.appendChild(kick);
  }

  function syncSettings(s) {
    const setIfNotFocused = (id, val) => {
      const el = $(id);
      if (document.activeElement !== el) el.value = val;
    };
    setIfNotFocused('pointsLine', s.pointsLine);
    setIfNotFocused('pointsBingo', s.pointsBingo);
    setIfNotFocused('tieWindow', s.tieWindowSeconds);
    $('multiLines').checked = !!s.allowMultipleLines;
    $('modeVirtual').classList.toggle('active', s.mode === 'virtual');
    $('modeManual').classList.toggle('active', s.mode === 'manual');
    $('manualWrap').classList.toggle('hidden', s.mode !== 'manual');
    $('drawBtn').textContent = s.mode === 'manual' ? '🎱 Modo manual: pulsa un número abajo' : '🎄 Sacar bola';
  }

  function render() {
    if (!admin) return;
    $('roundPill').textContent = `Ronda ${admin.roundNumber} · ${admin.phase === 'playing' ? 'En curso' : admin.phase === 'ended' ? 'Terminada' : 'En espera'}`;
    $('currentBallLine').textContent =
      admin.phase === 'playing'
        ? `Bola actual: ${admin.lastBall ?? '—'} · Van ${admin.drawn.length}/90`
        : admin.phase === 'ended'
          ? '🏁 Ronda terminada. Pulsa «Empezar / Siguiente ronda».'
          : 'Pulsa «Empezar partida» para repartir los cartones';
    if (admin.qrDataUrl) $('qrImg').src = admin.qrDataUrl;
    if (admin.wifiQrDataUrl) {
      $('wifiQrWrap').classList.remove('hidden');
      $('wifiQrImg').src = admin.wifiQrDataUrl;
      $('wifiSsidBox').textContent = `📶 Red WiFi: ${admin.wifiSsid}`;
    } else {
      $('wifiQrWrap').classList.add('hidden');
    }
    $('lanUrlBox').textContent = `📱 Móviles: ${admin.lanUrl}`;
    $('localUrlBox').textContent = `💻 Este ordenador (jugador): ${admin.localUrl}`;
    syncSettings(admin.settings);
    renderLast5();
    renderManualGrid();
    renderPlayers();
    if (selectedPlayerId) renderPlayerDetail();

    const playing = admin.phase === 'playing';
    $('drawBtn').disabled = !playing || admin.settings.mode === 'manual' || admin.bingoPending || Date.now() < drawCooldownUntil;
    $('recountBtn').disabled = !playing;
    $('recountBtn').textContent = admin.recountActive ? '✅ Terminar recuento (ya pueden tachar)' : '🔔 Recuento de bolas';
    $('recountBtn').classList.toggle('recount-on', !!admin.recountActive);
  }

  // Controles
  $('drawBtn').addEventListener('click', () => {
    msg('');
    // Espera a que termine la animación completa en los móviles (bombo + bola)
    drawCooldownUntil = Date.now() + 8100;
    BingoFX.drumRoll(2800);
    emit('host_draw_ball', {});
    render();
    setTimeout(render, 8200);
  });
  $('recountBtn').addEventListener('click', () => {
    msg('');
    emit('host_recount', {});
  });
  $('startBtn').addEventListener('click', () => {
    if (!confirm('¿Empezar una nueva ronda? Se reparten cartones nuevos (los puntos se conservan).')) return;
    msg('');
    emit('host_start_round', {});
  });
  $('endGameBtn').addEventListener('click', () => {
    if (!confirm('¿Terminar el juego entero? Se vuelve a la ronda 0, se borran los puntos y todos los jugadores tendrán que volver a poner su nombre para empezar de cero.')) return;
    msg('');
    emit('host_end_game', {});
  });
  $('resetBtn').addEventListener('click', () => {
    if (!confirm('¿Reiniciar el torneo? Todos los puntos volverán a 0 y empezará una partida nueva.')) return;
    msg('');
    emit('host_reset_tournament', {});
  });
  $('modeVirtual').addEventListener('click', () => emit('host_set_settings', { mode: 'virtual' }));
  $('modeManual').addEventListener('click', () => emit('host_set_settings', { mode: 'manual' }));
  $('saveSettingsBtn').addEventListener('click', () => {
    emit('host_set_settings', {
      pointsLine: $('pointsLine').value,
      pointsBingo: $('pointsBingo').value,
      tieWindowSeconds: $('tieWindow').value,
      allowMultipleLines: $('multiLines').checked,
    }, (res) => { if (res && res.ok) msg('✅ Configuración guardada'); });
  });

  let bannerTimer = null;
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

  function tryHostJoin(password) {
    socket.emit('host_join', { password }, (res) => {
      if (res && res.ok) {
        try { sessionStorage.setItem('bingo_admin_password', password); } catch (e) {}
        $('loginError').textContent = '';
        $('adminPassword').value = '';
        $('adminLogin').classList.add('hidden');
        $('adminApp').classList.remove('hidden');
        render();
      } else {
        try { sessionStorage.removeItem('bingo_admin_password'); } catch (e) {}
        $('loginError').textContent = (res && res.error) || 'No se pudo entrar. Comprueba la contraseña.';
        $('adminLogin').classList.remove('hidden');
        $('adminApp').classList.add('hidden');
      }
    });
  }
  $('loginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    tryHostJoin($('adminPassword').value);
  });
  $('playerDetailCloseBtn').addEventListener('click', () => {
    selectedPlayerId = null;
    $('playerDetailOverlay').classList.add('hidden');
  });

  socket.on('connect', () => {
    let saved = null;
    try { saved = sessionStorage.getItem('bingo_admin_password'); } catch (e) {}
    if (saved) tryHostJoin(saved);
  });
  socket.on('admin_state', (s) => { admin = s; render(); });
  socket.on('ball_drawn', (payload) => {
    if (payload.mode === 'manual') BingoFX.pop();
  });
  socket.on('line_won', (data) => {
    showBanner(`¡${data.playerName} ha hecho LÍNEA!`, `+${data.pointsAwarded} puntos`, false);
  });
  socket.on('bingo_won', (data) => {
    showBanner(`🎅 ¡${data.playerName} ha cantado BINGO! 🎄`, data.pointsAwarded > 0 ? `+${data.pointsAwarded} puntos` : '', true);
  });
  socket.on('round_started', () => { msg('🎉 Nueva ronda repartida'); setTimeout(() => msg(''), 3000); });
})();
