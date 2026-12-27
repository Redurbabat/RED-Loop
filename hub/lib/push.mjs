import {createCipheriv, createECDH, createHash, createPrivateKey, hkdfSync, randomBytes, sign} from 'node:crypto';

/** Mitteilungen aufs iPhone (Web Push). Der Inhalt ist bis zum Gerät verschlüsselt, Apple sieht nur, dass etwas kommt. */
const b64 = data => Buffer.from(data).toString('base64url'), raw = text => Buffer.from(String(text ?? ''), 'base64url');
// Nur die Zustell-Server der Browser. So kann niemand RED Loop eine fremde oder interne Adresse unterschieben.
const SERVERS = [/^web\.push\.apple\.com$/, /^[\w-]+\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[\w-]+\.notify\.windows\.com$/];
const hkdf = (salt, key, info, length) => Buffer.from(hkdfSync('sha256', key, salt, info, length));

/** RFC 8291: ein Paket, ein Empfänger. */
export function seal(text, {p256dh, auth}, {salt = randomBytes(16), secret} = {}) {
  const pair = createECDH('prime256v1'); secret ? pair.setPrivateKey(secret) : pair.generateKeys(); const mine = pair.getPublicKey(), theirs = raw(p256dh);
  const key = hkdf(raw(auth), pair.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine]), 32), cipher = createCipheriv('aes-128-gcm', hkdf(salt, key, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hkdf(salt, key, Buffer.from('Content-Encoding: nonce\0'), 12));
  const size = Buffer.alloc(4); size.writeUInt32BE(4096); return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
}
export function newKeys() { const pair = createECDH('prime256v1'); pair.generateKeys(); return {publicKey: b64(pair.getPublicKey()), privateKey: b64(pair.getPrivateKey())}; }
/** Ausweis gegenüber dem Zustell-Server (VAPID). Bewusst ohne echte Adresse von dir. */
export function ticket(endpoint, {publicKey, privateKey}, now = Date.now()) {
  const point = raw(publicKey), key = createPrivateKey({format: 'jwk', key: {kty: 'EC', crv: 'P-256', x: b64(point.subarray(1, 33)), y: b64(point.subarray(33)), d: privateKey}});
  const head = `${b64(JSON.stringify({typ: 'JWT', alg: 'ES256'}))}.${b64(JSON.stringify({aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'mailto:red-loop@example.com'}))}`;
  return `vapid t=${head}.${b64(sign('sha256', Buffer.from(head), {key, dsaEncoding: 'ieee-p1363'}))}, k=${publicKey}`;
}
const idOf = endpoint => createHash('sha256').update(endpoint).digest('hex').slice(0, 8);

export class Push {
  constructor(store, {fetcher = fetch, log = () => {}} = {}) { Object.assign(this, {store, fetcher, log}); }
  get config() { return this.store.config.push; }
  async key() { if (!this.config.privateKey) { Object.assign(this.config, newKeys()); await this.store.saveConfig(); } return this.config.publicKey; }
  list() { return this.config.devices.map(d => ({id: idOf(d.endpoint), name: d.name, at: d.at})); }
  async add({endpoint, keys}, name) {
    const url = URL.canParse(String(endpoint)) ? new URL(endpoint) : null; if (url?.protocol !== 'https:' || url.port || url.username || !SERVERS.some(s => s.test(url.hostname)) || endpoint.length > 1000) throw new Error('Dieser Browser liefert keine bekannte Adresse für Mitteilungen');
    if (raw(keys?.p256dh).length !== 65 || raw(keys?.p256dh)[0] !== 4 || raw(keys?.auth).length !== 16) throw new Error('Das Gerät hat keinen gültigen Schlüssel geliefert');
    const devices = this.config.devices.filter(d => d.endpoint !== endpoint); if (devices.length >= 10) throw new Error('Höchstens zehn Geräte. Bitte zuerst eines entfernen');
    this.config.devices = [...devices, {endpoint, p256dh: keys.p256dh, auth: keys.auth, name, at: Date.now()}]; await this.store.saveConfig(); return {id: idOf(endpoint)};
  }
  async remove(id) { this.config.devices = this.config.devices.filter(d => idOf(d.endpoint) !== id); await this.store.saveConfig(); }
  /** Erste Zeile wird Titel, der Rest kurz darunter. */
  async send(text, {url = '/', tag = 'red-loop'} = {}) {
    const [title, ...rest] = String(text).split('\n'), body = rest.filter(x => x.trim()).slice(0, 3).join('\n').slice(0, 300), data = JSON.stringify({title: title.slice(0, 140), body, url, tag}); let done = 0; const gone = [];
    await Promise.all(this.config.devices.map(async d => {
      try {
        const answer = await this.fetcher(d.endpoint, {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000), headers: {authorization: ticket(d.endpoint, this.config), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high'}, body: seal(data, d)});
        if (answer.ok) done++; else if ([404, 410].includes(answer.status)) gone.push(d.endpoint); else this.log('warn', `Mitteilung an ${d.name} nicht angenommen (${answer.status})`);
      } catch (error) { this.log('warn', `Mitteilung an ${d.name} nicht gesendet: ${error.message}`); }
    }));
    if (gone.length) { this.config.devices = this.config.devices.filter(d => !gone.includes(d.endpoint)); await this.store.saveConfig(); this.log('info', 'Ein Gerät nimmt keine Mitteilungen mehr an und wurde entfernt'); }
    return done;
  }
}
