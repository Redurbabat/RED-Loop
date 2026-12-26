/** Aktivitätskurve: jede neue Protokollzeile ist ein Ausschlag. Ohne Arbeit bleibt sie flach. */
export function createWave(canvas, label) {
  const N = 120, values = new Float32Array(N), hits = []; let energy = 0, visible = false;
  const paint = () => {
    const scale = devicePixelRatio, w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    const c = canvas.getContext('2d'), css = getComputedStyle(canvas), red = css.getPropertyValue('--accent'), top = Math.max(10, ...values) * 1.15, y = v => h - 6 - v / top * (h - 14), left = 26;
    c.scale(scale, scale); c.font = '13px ui-monospace,Menlo,monospace'; c.fillStyle = css.getPropertyValue('--muted'); c.textAlign = 'right';
    c.fillText(String(Math.round(top)), left - 6, 13); c.fillText('0', left - 6, h - 3);
    c.beginPath(); values.forEach((v, i) => { const x = left + i / (N - 1) * (w - left); i ? c.lineTo(x, y(v)) : c.moveTo(x, y(v)); });
    c.strokeStyle = red; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke(); c.lineTo(w, y(0)); c.lineTo(left, y(0)); c.globalAlpha = .32; c.fillStyle = red; c.fill();
  };
  setInterval(() => {
    const now = Date.now(); while (hits.length && now - hits[0] > 60_000) hits.shift();
    energy *= .74; values.copyWithin(0, 1); values[N - 1] = energy;
    if (visible && !document.hidden) { label.textContent = `${hits.length} ${hits.length === 1 ? 'Ereignis' : 'Ereignisse'}/min`; paint(); }
  }, 500);
  new ResizeObserver(paint).observe(canvas);
  return {hit() { hits.push(Date.now()); energy += 3; }, paint, show(on) { visible = on; if (on) paint(); }};
}

/** Kurze Töne für wichtige Wechsel. Standard ist stumm. */
let audio;
const NOTES = {fertig: [660, 880], freigabe: [587, 784, 988], fehler: [330, 247], limit: [440, 440]};
export function play(status) {
  if (localStorage.getItem('sound') !== 'on' || !NOTES[status]) return;
  audio ??= new AudioContext(); audio.resume();
  NOTES[status].forEach((frequency, i) => {
    const tone = audio.createOscillator(), gain = audio.createGain(), at = audio.currentTime + i * .13;
    tone.type = 'triangle'; tone.frequency.value = frequency; gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(.09, at + .015); gain.gain.exponentialRampToValueAtTime(.0001, at + .3);
    tone.connect(gain).connect(audio.destination); tone.start(at); tone.stop(at + .32);
  });
}
