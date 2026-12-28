import {readFile} from 'node:fs/promises';

/** Kleiner Telegram-Anschluss ohne Zusatzpaket. Der Bot-Schlüssel steht in der URL, darum nie Fehlertexte von fetch ausgeben. */
export function createTelegram({config, log, onApprove, onCommand, onPick, api = 'https://api.telegram.org'}) {
  let offset = 0, polling = null;
  const ready = () => Boolean(config.telegram.botToken && config.telegram.chatId);
  async function call(method, body, timeout = 20_000, signal) {
    const form = body instanceof FormData;
    let response;
    try {
      response = await fetch(`${api}/bot${config.telegram.botToken}/${method}`, {method: 'POST', body: form ? body : JSON.stringify(body), headers: form ? {} : {'content-type': 'application/json'},
        signal: AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])])});
    } catch { throw new Error('Telegram ist nicht erreichbar'); }
    const data = await response.json().catch(() => ({}));
    if (!data.ok) throw new Error(`Telegram lehnt ab (${response.status}${data.description ? `: ${data.description}` : ''})`);
    return data.result;
  }
  async function send(text, {buttons, photo} = {}) {
    if (!ready()) return false;
    try {
      if (photo) {
        const form = new FormData(); form.set('chat_id', config.telegram.chatId); form.set('photo', new Blob([await readFile(photo)]), 'bild.png');
        await call('sendPhoto', form, 60_000).catch(error => log('warn', error.message));
      }
      await call('sendMessage', {chat_id: config.telegram.chatId, text: text.slice(0, 3900), ...(buttons ? {reply_markup: {inline_keyboard: [buttons]}} : {})});
      return true;
    } catch (error) { log('warn', error.message); return false; }
  }
  async function handle(update) {
    const query = update.callback_query, message = query?.message ?? update.message;
    // Nur der eingetragene Chat darf steuern. Alles andere wird ohne Antwort verworfen.
    if (String(message?.chat?.id) !== String(config.telegram.chatId)) return;
    if (query) {
      const [, id, commit] = query.data?.match(/^ok:([\w-]+):([0-9a-f]+)$/) ?? [];
      let answer = 'Unbekannter Knopf';
      if (id) try { await onApprove(id, commit); answer = 'Freigegeben'; } catch (error) { answer = error.message; }
      const pick = query.data?.match(/^duo:([0-9a-f]{10}):(\d):(claude|codex)$/); if (pick && onPick) try { answer = await onPick(pick[1], Number(pick[2]), pick[3]); } catch (error) { answer = error.message; }
      await call('answerCallbackQuery', {callback_query_id: query.id, text: answer.slice(0, 190)});
    } else if (message.text) { const reply = await onCommand(message.text.trim()); if (reply) await send(reply); }
  }
  async function loop(signal) {
    while (!signal.aborted) {
      try { for (const update of await call('getUpdates', {offset, timeout: 25, allowed_updates: ['message', 'callback_query']}, 40_000, signal)) { offset = update.update_id + 1; try { await handle(update); } catch (error) { log('warn', error.message); } } }
      catch { if (!signal.aborted) await new Promise(done => setTimeout(done, 15_000).unref()); }
    }
  }
  return {ready, send, handle,
    restart() { polling?.abort(); polling = null; offset = 0; if (ready()) { polling = new AbortController(); loop(polling.signal); } },
    stop() { polling?.abort(); }};
}
