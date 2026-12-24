const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.BINGO_ADMIN_PASSWORD || '1234';
const WIFI_SSID = process.env.BINGO_WIFI_SSID || '';
const WIFI_PASSWORD = process.env.BINGO_WIFI_PASSWORD || '';
const SAVE_FILE = path.join(__dirname, 'estado_partida.json');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/puntos', (req, res) => res.sendFile(path.join(__dirname, 'public', 'puntos.html')));
app.get('/api/info', (req, res) => res.json({ lanUrl: getLanUrl(), port: Number(PORT) }));

// ---------- Utilidades ----------
function getLanIp() {
  // IP manual (p. ej. el hotspot de Windows, 192.168.137.1): manda sobre la automática
  if (process.env.BINGO_HOST_IP) return process.env.BINGO_HOST_IP;
  const nets = os.networkInterfaces();
  const all = [];
  for (const [name, list] of Object.entries(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) all.push({ name, address: net.address });
    }
  }
  // Preferir la IP del WiFi: es la red en la que están los móviles.
  // (Si hay varios adaptadores 192.168.x, elegir otro puede dejar el QR inalcanzable)
  const wifi = all.find((i) => /wi-fi|wifi|wlan|^wl/i.test(i.name));
  if (wifi) return wifi.address;
  const candidates = all.map((i) => i.address);
  return (
    candidates.find((ip) => ip.startsWith('192.168.')) ||
    candidates.find((ip) => ip.startsWith('10.')) ||
    candidates.find((ip) => /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) ||
    candidates[0] ||
    'localhost'
  );
}
function getLanUrl() {
  return `http://${getLanIp()}:${PORT}`;
}

// ---------- Estado ----------
let state = {
  phase: 'lobby', // 'lobby' | 'playing' | 'ended'
  settings: {
    pointsLine: 3,
    pointsBingo: 10,
    mode: 'virtual', // 'virtual' | 'manual'
    allowMultipleLines: false,
    tieWindowSeconds: 2,
  },
  players: new Map(), // playerId -> player
  drawn: [],
  lastBall: null,
  recountActive: false,
  firstLineAt: null,
  firstBingoAt: null,
  roundNumber: 0,
};
let lastDrawAt = 0;
let endRoundTimer = null;
let qrCache = { url: '', dataUrl: '' };
let wifiQrDataUrl = '';
function wifiQrEscape(s) {
  return String(s).replace(/([\\;,":])/g, '\\$1');
}
async function initWifiQr() {
  if (!WIFI_SSID) return;
  const payload = `WIFI:T:WPA;S:${wifiQrEscape(WIFI_SSID)};P:${wifiQrEscape(WIFI_PASSWORD)};;`;
  wifiQrDataUrl = await QRCode.toDataURL(payload, { width: 320, margin: 2 });
}
// El QR se regenera solo si cambia la IP (antes quedaba la del arranque y fallaba al cambiar de red)
function ensureQr(url) {
  if (qrCache.url === url) return qrCache.dataUrl;
  QRCode.toDataURL(url, { width: 320, margin: 2 })
    .then((dataUrl) => {
      if (getLanUrl() === url) {
        qrCache = { url, dataUrl };
        broadcastAdmin();
        broadcastDisplay();
      }
    })
    .catch(() => {});
  return qrCache.dataUrl;
}

function saveState() {
  try {
    const data = {
      phase: state.phase,
      settings: state.settings,
      drawn: state.drawn,
      lastBall: state.lastBall,
      recountActive: state.recountActive,
      firstLineAt: state.firstLineAt,
      firstBingoAt: state.firstBingoAt,
      roundNumber: state.roundNumber,
      players: [...state.players.values()].map((p) => ({
        playerId: p.playerId,
        name: p.name,
        points: p.points,
        card: p.card,
        marked: p.marked,
        lineRowsAwarded: p.lineRowsAwarded,
        lineAwardPoints: p.lineAwardPoints || {},
        bingoAwarded: p.bingoAwarded,
        status: p.status,
        queued: p.queued,
        joinedRound: p.joinedRound,
        linesThisRound: p.linesThisRound || 0,
        linesTotal: p.linesTotal || 0,
        bingosTotal: p.bingosTotal || 0,
        roundsPlayed: p.roundsPlayed || 0,
        invalidAttemptsRound: p.invalidAttemptsRound || 0,
        invalidAttemptsTotal: p.invalidAttemptsTotal || 0,
        lastInvalidReason: p.lastInvalidReason || null,
        lastInvalidAt: p.lastInvalidAt || null,
        lastMarkAt: p.lastMarkAt || null,
        markTimesRound: p.markTimesRound || [],
      })),
    };
    fs.writeFileSync(SAVE_FILE, JSON.stringify(data, null, 2));
  } catch (e) {
    console.error('No se pudo guardar el estado:', e.message);
  }
}

function loadState() {
  try {
    if (!fs.existsSync(SAVE_FILE)) return;
    const data = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8'));
    if (data.settings) state.settings = { ...state.settings, ...data.settings };
    state.phase = data.phase === 'playing' ? 'playing' : data.phase === 'ended' ? 'ended' : 'lobby';
    state.drawn = Array.isArray(data.drawn) ? data.drawn : [];
    state.lastBall = typeof data.lastBall === 'number' ? data.lastBall : null;
    state.recountActive = !!data.recountActive;
    state.firstLineAt = data.firstLineAt || null;
    state.firstBingoAt = data.firstBingoAt || null;
    state.roundNumber = data.roundNumber || 0;
    if (state.firstBingoAt) state.phase = 'ended';
    for (const p of data.players || []) {
      state.players.set(p.playerId, {
        playerId: p.playerId,
        name: p.name,
        points: p.points || 0,
        card: p.card || null,
        marked: p.marked || [],
        lineRowsAwarded: p.lineRowsAwarded || [],
        lineAwardPoints: p.lineAwardPoints || {},
        bingoAwarded: !!p.bingoAwarded,
        status: p.status || 'waiting',
        queued: !!p.queued,
        joinedRound: p.joinedRound || (data.phase === 'playing' && p.card ? data.roundNumber || 0 : 0),
        linesThisRound: p.linesThisRound || 0,
        linesTotal: p.linesTotal || 0,
        bingosTotal: p.bingosTotal || 0,
        roundsPlayed: p.roundsPlayed || 0,
        invalidAttemptsRound: p.invalidAttemptsRound || 0,
        invalidAttemptsTotal: p.invalidAttemptsTotal || 0,
        lastInvalidReason: p.lastInvalidReason || null,
        lastInvalidAt: p.lastInvalidAt || null,
        lastMarkAt: p.lastMarkAt || null,
        markTimesRound: p.markTimesRound || [],
        socketId: null,
        connected: false,
      });
    }
    if (state.players.size) console.log(`Estado restaurado: ${state.players.size} jugador(es), ronda ${state.roundNumber}.`);
  } catch (e) {
    console.error('No se pudo cargar el estado guardado:', e.message);
  }
}

// ---------- Cartones de Bingo Español (90 bolas, 3x9, 15 números) ----------
function generateCard() {
  const colCount = [1, 1, 1, 1, 1, 1, 1, 1, 1];
  let extra = 6;
  while (extra > 0) {
    const col = Math.floor(Math.random() * 9);
    if (colCount[col] < 3) {
      colCount[col]++;
      extra--;
    }
  }
  const colRange = (c) => {
    const start = c * 10 + 1;
    const end = c === 8 ? 90 : start + 9;
    const arr = [];
    for (let n = start; n <= end; n++) arr.push(n);
    return arr;
  };
  const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);

  for (let attempt = 0; attempt < 20000; attempt++) {
    const card = [Array(9).fill(null), Array(9).fill(null), Array(9).fill(null)];
    const rowCount = [0, 0, 0];
    for (let c = 0; c < 9; c++) {
      const picked = shuffle(colRange(c)).slice(0, colCount[c]).sort((a, b) => a - b);
      const rows = shuffle([0, 1, 2]).slice(0, colCount[c]).sort((a, b) => a - b);
      rows.forEach((r, i) => {
        card[r][c] = picked[i];
        rowCount[r]++;
      });
    }
    if (rowCount.every((n) => n === 5)) return card;
  }
  // Respaldo (prácticamente inalcanzable)
  return generateCard();
}

function cardNumbers(p) {
  if (!p.card) return [];
  return p.card.flat().filter((n) => n !== null);
}
function missingForLine(p) {
  if (!p.card) return null;
  let best = 5;
  p.card.forEach((row, r) => {
    if (p.lineRowsAwarded.includes(r)) return;
    const nums = row.filter((n) => n !== null);
    const remaining = nums.filter((n) => !p.marked.includes(n)).length;
    if (remaining > 0 && remaining < best) best = remaining;
  });
  return best === 5 ? 0 : best;
}
function missingForBingo(p) {
  if (!p.card) return null;
  return 15 - p.marked.length;
}
function playerStatus(p) {
  if (p.card && p.joinedRound === state.roundNumber && state.roundNumber > 0) return 'playing';
  return 'waiting';
}
function pendingNumbersFor(p) {
  if (!p.card || state.phase !== 'playing') return [];
  const nums = cardNumbers(p);
  if (state.recountActive) return nums.filter((n) => state.drawn.includes(n) && !p.marked.includes(n));
  if (state.lastBall && nums.includes(state.lastBall) && !p.marked.includes(state.lastBall)) return [state.lastBall];
  return [];
}
function personalStats(p) {
  const scores = scoresList();
  const idx = scores.findIndex((s) => s.playerId === p.playerId);
  const nums = cardNumbers(p);
  const drawnInCard = nums.filter((n) => state.drawn.includes(n));
  return {
    round: state.roundNumber,
    phase: state.phase,
    status: playerStatus(p),
    queued: !!p.queued,
    points: p.points,
    position: idx >= 0 ? idx + 1 : null,
    totalPlayers: scores.length,
    markedCount: p.marked.length,
    missingLine: nums.length ? missingForLine(p) : null,
    missingBingo: nums.length ? missingForBingo(p) : null,
    ballsDrawn: state.drawn.length,
    drawnInCardCount: drawnInCard.length,
    drawnInCard,
    missedNumbers: drawnInCard.filter((n) => !p.marked.includes(n)),
    pendingNumbers: pendingNumbersFor(p),
    linesThisRound: p.linesThisRound || 0,
    linesTotal: p.linesTotal || 0,
    bingosTotal: p.bingosTotal || 0,
    bingosThisRound: p.bingoAwarded ? 1 : 0,
    roundsPlayed: p.roundsPlayed || 0,
    invalidAttemptsRound: p.invalidAttemptsRound || 0,
    invalidAttemptsTotal: p.invalidAttemptsTotal || 0,
    lastInvalidReason: p.lastInvalidReason || null,
    lastInvalidAt: p.lastInvalidAt || null,
    lastMarkAt: p.lastMarkAt || null,
    markTimesRound: p.markTimesRound || [],
  };
}
function freshPlayerCounters() {
  return {
    linesThisRound: 0,
    linesTotal: 0,
    bingosTotal: 0,
    roundsPlayed: 0,
    invalidAttemptsRound: 0,
    invalidAttemptsTotal: 0,
    lastInvalidReason: null,
    lastInvalidAt: null,
    lastMarkAt: null,
    markTimesRound: [],
  };
}

// ---------- Payloads ----------
function scoresList() {
  return [...state.players.values()]
    .map((p) => ({ playerId: p.playerId, name: p.name, points: p.points, connected: p.connected }))
    .sort((a, b) => b.points - a.points);
}
function playerStateFor(p) {
  return {
    playerId: p.playerId,
    name: p.name,
    points: p.points,
    card: p.card,
    marked: p.marked,
    phase: state.phase,
    drawn: state.drawn,
    lastBall: state.lastBall,
    last5: state.drawn.slice(-5),
    recountActive: state.recountActive,
    settings: state.settings,
    scores: scoresList(),
    roundNumber: state.roundNumber,
    status: playerStatus(p),
    queued: !!p.queued,
    personalStats: personalStats(p),
  };
}
function adminState() {
  return {
    phase: state.phase,
    settings: state.settings,
    drawn: state.drawn,
    lastBall: state.lastBall,
    last5: state.drawn.slice(-5),
    recountActive: state.recountActive,
    roundNumber: state.roundNumber,
    bingoPending: !!state.firstBingoAt && state.phase === 'playing',
    lanUrl: getLanUrl(),
    localUrl: `http://localhost:${PORT}`,
    qrDataUrl: ensureQr(getLanUrl()),
    wifiSsid: WIFI_SSID,
    wifiQrDataUrl,
    players: [...state.players.values()].map((p) => ({
      playerId: p.playerId,
      name: p.name,
      points: p.points,
      connected: p.connected,
      markedCount: p.marked.length,
      missingLine: missingForLine(p),
      missingBingo: missingForBingo(p),
      status: playerStatus(p),
      queued: !!p.queued,
      detail: {
        stats: personalStats(p),
        card: p.card,
        marked: p.marked,
      },
    })),
  };
}
function broadcastAdmin() {
  io.to('hosts').emit('admin_state', adminState());
}
// Vista pública para la TV (/puntos): solo lectura, sin cartones ni datos de admin.
function displayState() {
  return {
    phase: state.phase,
    roundNumber: state.roundNumber,
    drawn: state.drawn,
    lastBall: state.lastBall,
    last5: state.drawn.slice(-5),
    last10: state.drawn.slice(-10),
    recountActive: state.recountActive,
    settings: {
      pointsLine: state.settings.pointsLine,
      pointsBingo: state.settings.pointsBingo,
    },
    scores: scoresList().map((s) => ({ name: s.name, points: s.points })),
    lanUrl: getLanUrl(),
    qrDataUrl: ensureQr(getLanUrl()),
    wifiSsid: WIFI_SSID,
    wifiQrDataUrl,
  };
}
function broadcastDisplay() {
  io.to('displays').emit('display_state', displayState());
}
function broadcastScores() {
  io.emit('scores_update', scoresList());
}
function persistAndBroadcast() {
  saveState();
  broadcastAdmin();
  broadcastDisplay();
  broadcastScores();
}

// ---------- Lógica de Línea / Bingo ----------
function checkLineAndBingo(p) {
  const now = Date.now();
  const isBingo = p.marked.length === 15;

  if (isBingo && !p.bingoAwarded) {
    p.bingoAwarded = true;
    p.bingosTotal = (p.bingosTotal || 0) + 1;
    // Las filas quedan marcadas sin premio extra: el Bingo no suma también Línea en la misma bola.
    p.lineRowsAwarded = [0, 1, 2];
    p.lineAwardPoints = p.lineAwardPoints || {};
    for (let r = 0; r < 3; r++) if (!(r in p.lineAwardPoints)) p.lineAwardPoints[r] = 0;
    const withinTie =
      state.settings.tieWindowSeconds > 0 &&
      state.firstBingoAt !== null &&
      now - state.firstBingoAt <= state.settings.tieWindowSeconds * 1000;
    const isFirst = state.firstBingoAt === null;
    const awarded = (isFirst || withinTie) ? state.settings.pointsBingo : 0;
    if (awarded > 0) p.points += awarded;
    if (isFirst) state.firstBingoAt = now;
    io.emit('bingo_won', { playerId: p.playerId, playerName: p.name, pointsAwarded: awarded });
    if (isFirst) {
      const wait = Math.max(0, state.settings.tieWindowSeconds) * 1000 + 100;
      endRoundTimer = setTimeout(() => endRound(), wait);
    }
    return 'bingo';
  }

  if (!isBingo) {
    for (let r = 0; r < 3; r++) {
      if (p.lineRowsAwarded.includes(r)) continue;
      const nums = p.card[r].filter((n) => n !== null);
      if (nums.length === 5 && nums.every((n) => p.marked.includes(n))) {
        const alreadyHasLinePrize = p.lineRowsAwarded.length > 0;
        p.lineRowsAwarded.push(r);
        p.lineAwardPoints = p.lineAwardPoints || {};
        p.lineAwardPoints[r] = 0;
        const withinTie =
          state.settings.tieWindowSeconds > 0 &&
          state.firstLineAt !== null &&
          now - state.firstLineAt <= state.settings.tieWindowSeconds * 1000;
        const eligible = state.settings.allowMultipleLines
          ? true
          : !alreadyHasLinePrize && (state.firstLineAt === null || withinTie);
        if (!eligible) return null;
        p.lineAwardPoints[r] = state.settings.pointsLine;
        p.points += state.settings.pointsLine;
        p.linesThisRound = (p.linesThisRound || 0) + 1;
        p.linesTotal = (p.linesTotal || 0) + 1;
        if (state.firstLineAt === null) state.firstLineAt = now;
        io.emit('line_won', { playerId: p.playerId, playerName: p.name, pointsAwarded: state.settings.pointsLine, row: r });
        return 'line';
      }
    }
  }
  return null;
}

function endGameEntirely() {
  if (endRoundTimer) {
    clearTimeout(endRoundTimer);
    endRoundTimer = null;
  }
  state.phase = 'lobby';
  state.drawn = [];
  state.lastBall = null;
  state.recountActive = false;
  state.firstLineAt = null;
  state.firstBingoAt = null;
  state.roundNumber = 0;
  lastDrawAt = 0;
  io.to('players').emit('game_ended', {
    reason: 'El anfitrión ha terminado el juego. Vuelve a escribir tu nombre para empezar de cero.',
  });
  const playerSockets = [...state.players.values()]
    .map((p) => (p.socketId ? io.sockets.sockets.get(p.socketId) : null))
    .filter((s) => s);
  state.players.clear();
  for (const s of playerSockets) {
    s.data.playerId = null;
    s.disconnect(true);
  }
  persistAndBroadcast();
}

function endRound() {
  if (state.phase !== 'playing') return;
  state.phase = 'ended';
  state.recountActive = false;
  io.emit('round_ended', {});
  // Quienes esperaban fuera durante la ronda ya están dentro de la sala:
  // jugarán a partir de la siguiente ronda (sin cartón hasta que empiece).
  for (const p of state.players.values()) {
    if (p.queued) {
      p.queued = false;
      p.status = 'waiting';
      if (p.socketId) io.to(p.socketId).emit('player_state', playerStateFor(p));
    }
  }
  persistAndBroadcast();
}

function startRound() {
  if (endRoundTimer) {
    clearTimeout(endRoundTimer);
    endRoundTimer = null;
  }
  state.phase = 'playing';
  state.drawn = [];
  state.lastBall = null;
  state.recountActive = false;
  state.firstLineAt = null;
  state.firstBingoAt = null;
  state.roundNumber++;
  lastDrawAt = 0;
  for (const p of state.players.values()) {
    p.card = generateCard();
    p.marked = [];
    p.lineRowsAwarded = [];
    p.lineAwardPoints = {};
    p.bingoAwarded = false;
    p.queued = false;
    p.status = 'playing';
    p.joinedRound = state.roundNumber;
    p.linesThisRound = 0;
    p.invalidAttemptsRound = 0;
    p.lastInvalidReason = null;
    p.lastInvalidAt = null;
    p.lastMarkAt = null;
    p.markTimesRound = [];
    p.roundsPlayed = (p.roundsPlayed || 0) + 1;
    if (p.socketId) io.to(p.socketId).emit('round_started', playerStateFor(p));
  }
  persistAndBroadcast();
}

// ---------- Sockets ----------
function requireHost(socket, ack) {
  if (!socket.data.isHost) {
    if (typeof ack === 'function') ack({ ok: false, error: 'Acceso de anfitrión requerido. Abre /admin.' });
    return false;
  }
  return true;
}
function playerBySocket(socket) {
  if (socket.data.playerId && state.players.has(socket.data.playerId)) return state.players.get(socket.data.playerId);
  return [...state.players.values()].find((p) => p.socketId === socket.id) || null;
}

io.on('connection', (socket) => {
  socket.on('host_join', (data = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (String((data && data.password) || '') !== ADMIN_PASSWORD) {
      return respond({ ok: false, error: 'Contraseña incorrecta.' });
    }
    socket.data.isHost = true;
    socket.join('hosts');
    socket.emit('admin_state', adminState());
    respond({ ok: true });
  });

  socket.on('display_join', (data, ack) => {
    socket.join('displays');
    socket.emit('display_state', displayState());
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('join_room', (data = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const name = String(data.name || '').trim().slice(0, 24);
    let p = null;

    if (data.playerId && state.players.has(data.playerId)) {
      p = state.players.get(data.playerId);
      if (name) p.name = name;
      // Reconexión: solo recupera el cartón si ya estaba en esta ronda.
      // Si llegó con una ronda empezada, sigue en espera hasta que acabe.
      if (state.phase === 'playing' && p.joinedRound !== state.roundNumber) {
        p.card = null;
        p.marked = [];
        p.queued = true;
        p.status = 'waiting';
      }
    } else {
      if (!name) return respond({ ok: false, error: 'Escribe un nombre para jugar.' });
      const taken = [...state.players.values()].some(
        (x) => x.name.toLowerCase() === name.toLowerCase()
      );
      if (taken) return respond({ ok: false, error: `El nombre “${name}” ya está en uso. Elige otro.` });
      // Con una ronda ya empezada nadie entra a jugarla: queda en espera
      // y entra automáticamente en la sala cuando la ronda termine.
      const roundInProgress = state.phase === 'playing';
      p = {
        playerId: crypto.randomUUID(),
        name,
        points: 0,
        card: null,
        marked: [],
        lineRowsAwarded: [],
        lineAwardPoints: {},
        bingoAwarded: false,
        queued: roundInProgress,
        status: 'waiting',
        joinedRound: 0,
        ...freshPlayerCounters(),
        socketId: null,
        connected: false,
      };
      state.players.set(p.playerId, p);
    }

    p.socketId = socket.id;
    p.connected = true;
    socket.data.playerId = p.playerId;
    socket.join('players');
    respond({ ok: true, playerId: p.playerId, state: playerStateFor(p) });
    persistAndBroadcast();
  });

  socket.on('mark_number', (data = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const p = playerBySocket(socket);
    if (!p) return respond({ ok: false, error: 'Tu sesión no está registrada. Vuelve a entrar.' });
    const fail = (error) => {
      p.invalidAttemptsRound = (p.invalidAttemptsRound || 0) + 1;
      p.invalidAttemptsTotal = (p.invalidAttemptsTotal || 0) + 1;
      p.lastInvalidReason = error;
      p.lastInvalidAt = Date.now();
      respond({ ok: false, error, state: playerStateFor(p) });
      persistAndBroadcast();
    };
    const number = Number(data.number);
    if (state.phase !== 'playing') return fail('La partida no está en curso.');
    if (!p.card || p.joinedRound !== state.roundNumber) return fail('Aún no tienes cartón en esta ronda.');
    if (!cardNumbers(p).includes(number)) return fail('Ese número no está en tu cartón.');
    if (p.marked.includes(number)) return fail('Ese número ya lo tienes tachado.');
    if (!state.drawn.includes(number)) return fail('Ese número todavía no ha salido.');
    if (!state.recountActive && number !== state.lastBall) {
      return fail('Esa bola ya pasó. Espera a que el anfitrión haga un recuento.');
    }
    p.marked.push(number);
    p.lastMarkAt = Date.now();
    p.markTimesRound = [...(p.markTimesRound || []), p.lastMarkAt];
    checkLineAndBingo(p);
    respond({ ok: true, marked: p.marked, points: p.points, state: playerStateFor(p) });
    persistAndBroadcast();
  });

  socket.on('host_set_settings', (data = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!requireHost(socket, respond)) return;
    const s = state.settings;
    if (data.pointsLine !== undefined) s.pointsLine = Math.max(0, Math.min(100, parseInt(data.pointsLine, 10) || 0));
    if (data.pointsBingo !== undefined) s.pointsBingo = Math.max(0, Math.min(200, parseInt(data.pointsBingo, 10) || 0));
    if (data.mode === 'virtual' || data.mode === 'manual') s.mode = data.mode;
    if (data.allowMultipleLines !== undefined) s.allowMultipleLines = !!data.allowMultipleLines;
    if (data.tieWindowSeconds !== undefined) s.tieWindowSeconds = Math.max(0, Math.min(10, Number(data.tieWindowSeconds) || 0));
    io.emit('settings_update', s);
    persistAndBroadcast();
    respond({ ok: true, settings: s });
  });

  socket.on('host_start_round', (data, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!requireHost(socket, respond)) return;
    startRound();
    respond({ ok: true });
  });

  socket.on('host_reset_tournament', (data, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!requireHost(socket, respond)) return;
    for (const p of state.players.values()) {
      p.points = 0;
      p.linesTotal = 0;
      p.bingosTotal = 0;
      p.roundsPlayed = 0;
      p.invalidAttemptsTotal = 0;
    }
    startRound();
    respond({ ok: true });
  });

  socket.on('host_end_game', (data, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!requireHost(socket, respond)) return;
    endGameEntirely();
    respond({ ok: true });
  });

  socket.on('host_draw_ball', (data = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!requireHost(socket, respond)) return;
    if (state.phase !== 'playing') return respond({ ok: false, error: 'Primero pulsa “Empezar partida”.' });
    if (state.firstBingoAt) return respond({ ok: false, error: '¡Ya hay Bingo! La ronda se está cerrando.' });

    let number;
    if (state.settings.mode === 'manual') {
      number = Number(data.number);
      if (!Number.isInteger(number) || number < 1 || number > 90) return respond({ ok: false, error: 'Elige un número del 1 al 90.' });
      if (state.drawn.includes(number)) return respond({ ok: false, error: `El ${number} ya ha salido.` });
    } else {
      if (Date.now() - lastDrawAt < 2000) return respond({ ok: false, error: 'Espera a que termine la animación de la bola anterior.' });
      const remaining = [];
      for (let n = 1; n <= 90; n++) if (!state.drawn.includes(n)) remaining.push(n);
      if (!remaining.length) return respond({ ok: false, error: 'Ya han salido las 90 bolas.' });
      number = remaining[Math.floor(Math.random() * remaining.length)];
    }

    const wasRecount = state.recountActive;
    state.recountActive = false;
    state.drawn.push(number);
    state.lastBall = number;
    lastDrawAt = Date.now();
    const payload = { number, mode: state.settings.mode, drawn: state.drawn, drawnHistory: state.drawn, last5: state.drawn.slice(-5), drawnCount: state.drawn.length };
    io.emit('ball_drawn', payload);
    if (wasRecount) io.emit('recount_ended', {});
    for (const p of state.players.values()) {
      if (p.socketId) io.to(p.socketId).emit('player_state', playerStateFor(p));
    }
    persistAndBroadcast();
    respond({ ok: true, ...payload });
  });

  socket.on('host_remove_ball', (data = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!requireHost(socket, respond)) return;
    const number = Number(data.number);
    if (state.phase !== 'playing') return respond({ ok: false, error: 'Solo se puede quitar una bola durante la partida.' });
    if (state.firstBingoAt) return respond({ ok: false, error: 'Ya hay un bingo cantado: la ronda se está cerrando y no se puede quitar la bola.' });
    if (!Number.isInteger(number) || !state.drawn.includes(number)) {
      return respond({ ok: false, error: `El ${number} no está entre las bolas que han salido.` });
    }
    const wasRecount = state.recountActive;
    const affectedIds = new Set();
    let revokedLines = 0;
    for (const p of state.players.values()) {
      if (!p.marked.includes(number)) continue;
      affectedIds.add(p.playerId);
      if (p.card) {
        let rowIdx = -1;
        p.card.forEach((row, r) => { if (row.includes(number)) rowIdx = r; });
        if (rowIdx >= 0 && p.lineRowsAwarded.includes(rowIdx)) {
          const pts = (p.lineAwardPoints && p.lineAwardPoints[rowIdx]) || 0;
          if (pts > 0) {
            p.points = Math.max(0, p.points - pts);
            p.linesThisRound = Math.max(0, (p.linesThisRound || 0) - 1);
            p.linesTotal = Math.max(0, (p.linesTotal || 0) - 1);
            revokedLines++;
          }
          p.lineRowsAwarded = p.lineRowsAwarded.filter((r) => r !== rowIdx);
          if (p.lineAwardPoints) delete p.lineAwardPoints[rowIdx];
        }
      }
      p.marked = p.marked.filter((n) => n !== number);
    }
    if (revokedLines > 0) {
      const anyScoredLine = [...state.players.values()].some((p) =>
        Object.values(p.lineAwardPoints || {}).some((v) => v > 0)
      );
      if (!anyScoredLine) state.firstLineAt = null;
    }
    state.drawn = state.drawn.filter((n) => n !== number);
    if (state.lastBall === number) state.lastBall = state.drawn.length ? state.drawn[state.drawn.length - 1] : null;
    if (wasRecount) state.recountActive = false;
    for (const p of state.players.values()) {
      if (p.socketId) {
        io.to(p.socketId).emit('number_removed', {
          number,
          wasMarked: affectedIds.has(p.playerId),
          state: playerStateFor(p),
        });
      }
    }
    if (wasRecount) io.emit('recount_ended', {});
    persistAndBroadcast();
    respond({ ok: true, number, affectedCount: affectedIds.size, revokedLines });
  });

  socket.on('host_recount', (data = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!requireHost(socket, respond)) return;
    if (state.phase !== 'playing') return respond({ ok: false, error: 'El recuento solo está disponible durante la partida.' });
    state.recountActive = data.active !== undefined ? !!data.active : !state.recountActive;
    if (state.recountActive) io.emit('recount_started', { drawn: state.drawn });
    else io.emit('recount_ended', {});
    for (const p of state.players.values()) {
      if (p.socketId) io.to(p.socketId).emit('player_state', playerStateFor(p));
    }
    persistAndBroadcast();
    respond({ ok: true, recountActive: state.recountActive });
  });

  socket.on('host_kick', (data = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!requireHost(socket, respond)) return;
    const p = state.players.get(data.playerId);
    if (!p) return respond({ ok: false, error: 'Jugador no encontrado.' });
    if (p.socketId) {
      io.to(p.socketId).emit('kicked', { reason: 'El anfitrión te ha expulsado de la sala.' });
      const s = io.sockets.sockets.get(p.socketId);
      if (s) s.disconnect(true);
    }
    state.players.delete(p.playerId);
    persistAndBroadcast();
    respond({ ok: true });
  });

  socket.on('host_adjust_points', (data = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!requireHost(socket, respond)) return;
    const p = state.players.get(data.playerId);
    if (!p) return respond({ ok: false, error: 'Jugador no encontrado.' });
    const delta = parseInt(data.delta, 10) || 0;
    p.points = Math.max(0, p.points + delta);
    if (p.socketId) io.to(p.socketId).emit('player_state', playerStateFor(p));
    persistAndBroadcast();
    respond({ ok: true, points: p.points });
  });

  socket.on('disconnect', () => {
    const p = playerBySocket(socket);
    if (p && p.socketId === socket.id) {
      p.connected = false;
      p.socketId = null;
      persistAndBroadcast();
    }
  });
});

// ---------- Arranque ----------
loadState();

server.listen(PORT, '0.0.0.0', () => {
  ensureQr(getLanUrl());
  initWifiQr()
    .then(() => { broadcastAdmin(); broadcastDisplay(); })
    .catch((e) => console.error('No se pudo generar el QR del WiFi:', e.message));
  broadcastAdmin();
  broadcastDisplay();
  console.log('');
  console.log('  🎄 BINGO NAVIDEÑO INTERACTIVO 🎄');
  console.log('  ─────────────────────────────────────────────');
  console.log(`  En este ordenador (anfitrión):  http://localhost:${PORT}/admin`);
  console.log(`  En los móviles (misma WiFi):    ${getLanUrl()}`);
  console.log(`  Jugadores: en el móvil abre ${getLanUrl()} o escanea el QR del panel.`);
  console.log(`  TV (pantalla grande):          http://localhost:${PORT}/puntos`);
  console.log('  ─────────────────────────────────────────────');
  console.log('');
});
