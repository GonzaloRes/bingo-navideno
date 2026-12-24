// Efectos compartidos: confeti y sonidos sintetizados (sin archivos externos).
(function () {
  let audioCtx = null;
  function ctx() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  document.addEventListener('pointerdown', () => ctx(), { once: true });

  function tone(freq, start, dur, type, vol) {
    const ac = ctx();
    if (!ac) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    const t = ac.currentTime + (start || 0);
    gain.gain.setValueAtTime(vol || 0.16, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + (dur || 0.25));
    osc.connect(gain).connect(ac.destination);
    osc.start(t);
    osc.stop(t + (dur || 0.25) + 0.05);
  }

  window.BingoFX = {
    pop() {
      tone(520, 0, 0.1, 'sine', 0.22);
      tone(880, 0.07, 0.2, 'sine', 0.2);
    },
    drumRoll(ms) {
      const end = Date.now() + (ms || 1600);
      const tick = () => {
        if (Date.now() > end) return;
        tone(160 + Math.random() * 60, 0, 0.05, 'square', 0.045);
        setTimeout(tick, 90);
      };
      tick();
    },
    fanfare() {
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.35, 'triangle', 0.22));
    },
    bingoJingle() {
      // Primeras notas de "Jingle Bells" (dominio público)
      const notes = [659, 659, 659, 659, 659, 659, 659, 784, 523, 587, 659, 698, 698, 659, 659, 659, 659, 587, 587, 659, 587, 784];
      notes.forEach((f, i) => tone(f, i * 0.16, 0.28, 'triangle', 0.22));
      tone(1047, notes.length * 0.16, 0.7, 'triangle', 0.25);
    },
    confetti() {
      const canvas = document.getElementById('confettiCanvas');
      if (!canvas) return;
      const c = canvas.getContext('2d');
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      const colors = ['#d4af37', '#b3232a', '#2e9e62', '#fff8e7', '#f6d978'];
      const parts = Array.from({ length: 170 }, () => ({
        x: Math.random() * canvas.width,
        y: -20 - Math.random() * canvas.height * 0.4,
        w: 6 + Math.random() * 7,
        h: 9 + Math.random() * 8,
        vy: 2.2 + Math.random() * 3.2,
        vx: -1.4 + Math.random() * 2.8,
        rot: Math.random() * Math.PI,
        vr: -0.12 + Math.random() * 0.24,
        color: colors[Math.floor(Math.random() * colors.length)],
      }));
      const start = Date.now();
      (function frame() {
        c.clearRect(0, 0, canvas.width, canvas.height);
        let alive = false;
        for (const p of parts) {
          p.x += p.vx; p.y += p.vy; p.rot += p.vr;
          if (p.y < canvas.height + 30) alive = true;
          c.save();
          c.translate(p.x, p.y);
          c.rotate(p.rot);
          c.fillStyle = p.color;
          c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          c.restore();
        }
        if (alive && Date.now() - start < 7000) requestAnimationFrame(frame);
        else c.clearRect(0, 0, canvas.width, canvas.height);
      })();
    },
  };
})();
