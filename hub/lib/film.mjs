/** Macht aus Bildern ein Video. Chrome nimmt es selbst auf, darum braucht es kein weiteres Programm. */
const PAGE = '<!doctype html><meta charset="utf-8"><body><canvas></canvas>';
const PLAYER = `window.film = async ({width, height, prefer, soft}) => {
  const c = document.querySelector('canvas'); c.width = width; c.height = height; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, width, height);
  const type = prefer.find(t => MediaRecorder.isTypeSupported(t)); if (!type) throw new Error('Dieser Browser kann kein Video aufnehmen');
  const stream = c.captureStream(30), rec = new MediaRecorder(stream, {mimeType: type, videoBitsPerSecond: 6e6}), parts = []; let got = 0; rec.ondataavailable = e => { if (e.data.size) { parts.push(e.data); got += e.data.size; } }; const over = new Promise(r => { rec.onstop = r; });
  let now = null, cap = '', dot = null, old = null, since = 0, long = 1; const cover = (img, zoom) => { const z = Math.max(width / img.width, height / img.height) * zoom; g.drawImage(img, (width - img.width * z) / 2, (height - img.height * z) / 2, img.width * z, img.height * z); };
  const paint = () => { if (!now) return; if (soft) { const t = performance.now() - since, k = Math.min(1, t / 450); if (old && k < 1) cover(old, 1.03); g.globalAlpha = old ? k * k * (3 - 2 * k) : 1; cover(now, 1 + .03 * Math.min(1, t / long)); g.globalAlpha = 1; return; } g.fillStyle = '#0b0b10'; g.fillRect(0, 0, width, height); const z = Math.min(width / now.width, height / now.height), w = now.width * z, h = now.height * z, x = (width - w) / 2, y = (height - h) / 2; g.drawImage(now, x, y, w, h);
    if (dot) { g.beginPath(); g.arc(x + dot[0] * z, y + dot[1] * z, 16, 0, 7); g.fillStyle = 'rgba(214,40,75,.45)'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); }
    if (cap) { g.font = '600 22px system-ui, sans-serif'; const t = cap.slice(0, 90), m = Math.min(width - 40, g.measureText(t).width + 32); g.fillStyle = 'rgba(12,12,18,.86)'; g.fillRect((width - m) / 2, height - 62, m, 42); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, width / 2, height - 41, width - 60); } };
  // Ist der Rechner ausgelastet, fallen Bilder aus. Darum bleibt jedes stehen, bis die Aufnahme es wirklich hat, höchstens 3 Sekunden länger.
  const taken = async least => { if (type.includes('mp4')) return; const till = performance.now() + 3000; rec.requestData(); while (got < least && performance.now() < till) { await new Promise(r => setTimeout(r, 100)); rec.requestData(); } };
  const tick = setInterval(paint, 33); let first = true;
  return window.reel = {type, async add(src, text, at, ms) { const img = new Image(); img.src = src; await img.decode(); old = now; since = performance.now(); long = ms; now = img; cap = text || ''; dot = at; paint(); const fresh = first, had = got; if (first) { first = false; rec.start(500); } await new Promise(r => setTimeout(r, ms)); await taken(had + (fresh ? 1500 : 100)); },
    async end() { clearInterval(tick); rec.stop(); await over; const all = new Uint8Array(await new Blob(parts).arrayBuffer()); let s = ''; for (let i = 0; i < all.length; i += 32768) s += String.fromCharCode(...all.subarray(i, i + 32768)); window.data = btoa(s); return window.data.length; }}, type;
}`;
/** Auf einem langsamen Rechner bleibt eine Aufnahme manchmal leer. Dann noch zweimal, danach ein ehrlicher Fehler statt einer leeren Datei. */
export async function film(browser, frames, options) {
  for (let i = 0; i < 3; i++) { const v = await take(browser, frames, options); if (!v || v.data.length > 1000) return v; }
  throw new Error('Die Aufnahme blieb leer. Der Rechner ist gerade zu stark belastet, versuch es später noch einmal');
}
/** `frames`: {data (PNG oder JPEG), text, at: [x, y], ms}. Die Aufnahme dauert so lange wie das Video. */
async function take(browser, frames, {width = 1280, height = 800, prefer = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'], soft = false, signal} = {}) {
  const page = await browser.page({width, height}); try {
    await page.html(PAGE); await page.run(PLAYER); const type = await page.run(`film(${JSON.stringify({width, height, prefer, soft})}).then(() => reel.type)`);
    for (const f of frames) { if (signal?.aborted) return null; const kind = f.data[0] === 0x89 ? 'png' : 'jpeg'; await page.run(`reel.add(${JSON.stringify(`data:image/${kind};base64,${f.data.toString('base64')}`)}, ${JSON.stringify(f.text ?? '')}, ${JSON.stringify(f.at ?? null)}, ${Math.min(8000, f.ms ?? 700)})`); }
    const size = await page.run('reel.end()'), parts = []; for (let i = 0; i < size; i += 4_000_000) parts.push(await page.run(`data.slice(${i}, ${i + 4_000_000})`));
    return {data: Buffer.from(parts.join(''), 'base64'), ext: type.includes('mp4') ? 'mp4' : 'webm'};
  } finally { await page.close().catch(() => {}); }
}
