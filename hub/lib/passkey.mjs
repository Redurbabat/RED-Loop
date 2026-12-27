import {createHash, createPublicKey, randomBytes, verify} from 'node:crypto';

const sha = data => createHash('sha256').update(data).digest(), bytes = text => Buffer.from(String(text ?? ''), 'base64url');
const LIFE = 5 * 60_000;
/**
 * Freigabe mit Touch ID, Face ID oder Windows Hello (WebAuthn). Der private Schlüssel bleibt im Gerät.
 * Jede Bestätigung gilt für genau eine Sache, einmal und fünf Minuten lang.
 */
export class Passkeys {
  constructor(list) { this.list = list; this.open = new Map(); }
  host(host) { return this.list.filter(k => k.host === host); }
  challenge(purpose, host) {
    for (const [k, v] of this.open) if (v.until < Date.now()) this.open.delete(k); if (this.open.size > 100) this.open.clear();
    const text = randomBytes(32).toString('base64url'); this.open.set(text, {purpose, host, until: Date.now() + LIFE}); return text;
  }
  /** Prüft, was Browser und Gerät unterschreiben: richtige Seite, richtige Aufgabe, Person bestätigt. */
  #client(clientData, authData, {type, purpose, origin, host}) {
    let c; try { c = JSON.parse(bytes(clientData)); } catch { throw new Error('Die Bestätigung ist nicht lesbar'); }
    const asked = this.open.get(c.challenge); this.open.delete(c.challenge);
    if (!asked || asked.until < Date.now() || asked.purpose !== purpose || asked.host !== host) throw new Error('Die Bestätigung ist abgelaufen. Bitte nochmals');
    if (c.type !== type || c.origin !== origin || c.crossOrigin === true) throw new Error('Die Bestätigung kommt von einer fremden Seite');
    if (authData.length < 37 || !authData.subarray(0, 32).equals(sha(host))) throw new Error('Die Bestätigung gehört zu einer anderen Adresse');
    if ((authData[32] & 5) !== 5) throw new Error('Das Gerät hat dich nicht erkannt');
  }
  add({clientData, authData, publicKey, name}, {origin, host}) {
    const auth = bytes(authData); this.#client(clientData, auth, {type: 'webauthn.create', purpose: 'neu', origin, host});
    const size = auth.length > 55 ? auth.readUInt16BE(53) : 0, id = auth.subarray(55, 55 + size); if (!size || id.length !== size) throw new Error('Das Gerät hat keinen Schlüssel geliefert');
    let key; try { key = createPublicKey({key: bytes(publicKey), format: 'der', type: 'spki'}); } catch { throw new Error('Der Schlüssel ist nicht lesbar'); } const {namedCurve, modulusLength} = key.asymmetricKeyDetails ?? {};
    // Windows Hello liefert oft RSA statt P-256.
    if (namedCurve !== 'prime256v1' && !(key.asymmetricKeyType === 'rsa' && modulusLength >= 2048)) throw new Error('Diese Art Schlüssel geht nicht');
    const entry = {id: id.toString('base64url'), key: bytes(publicKey).toString('base64url'), host, name: String(name ?? '').trim().slice(0, 40) || 'Gerät', at: Date.now(), count: 0}; if (this.list.some(k => k.id === entry.id)) throw new Error('Dieses Gerät ist schon eingerichtet'); this.list.push(entry); return entry;
  }
  check({id, clientData, authData, signature}, purpose, {origin, host}) {
    const known = this.list.find(k => k.id === id && k.host === host); if (!known) throw new Error('Dieses Gerät ist nicht eingerichtet');
    const auth = bytes(authData); this.#client(clientData, auth, {type: 'webauthn.get', purpose, origin, host});
    if (!verify('sha256', Buffer.concat([auth, sha(bytes(clientData))]), {key: bytes(known.key), format: 'der', type: 'spki'}, bytes(signature))) throw new Error('Die Unterschrift stimmt nicht');
    const count = auth.readUInt32BE(33); if (count && count <= known.count) throw new Error('Die Bestätigung wurde schon benutzt'); known.count = count; return known;
  }
}
