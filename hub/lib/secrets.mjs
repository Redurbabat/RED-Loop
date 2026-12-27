/** Sucht in neuen Zeilen nach Schlüsseln und Passwörtern. Der Fund selbst wird nie ausgegeben, nur Ort und Art. */
const KINDS = [
  ['Privater Schlüssel', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?!-----\s*(?:…|\.\.\.))/],
  ['GitHub-Schlüssel', /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{40,}/], ['Anthropic-Schlüssel', /\bsk-ant-[\w-]{20,}/], ['OpenAI-Schlüssel', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/],
  ['AWS-Schlüssel', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/], ['Google-Schlüssel', /\bAIza[\w-]{35}\b/], ['Stripe-Schlüssel', /\b[rs]k_live_[A-Za-z0-9]{16,}/], ['Slack-Schlüssel', /\bxox[abeoprs]-[\w-]{12,}/],
  ['Telegram-Bot-Schlüssel', /\b\d{8,10}:AA[\w-]{33}\b/], ['npm-Schlüssel', /\bnpm_[A-Za-z0-9]{36}\b/], ['Passwort in einer Adresse', /\b[a-z][a-z0-9+.-]+:\/\/[^\s:@/'"`${}]+:[^\s@/'"`${}]{6,}@(?!localhost|127\.|example)/i],
];
const NAMED = /(?:passw(?:or)?t|password|passwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token|private[_-]?key|client[_-]?secret|bot[_-]?token)['"]?\s*[:=]\s*(['"`])([^'"`\s]{12,})\1/i;
const FAKE = /example|beispiel|dummy|test|fake|changeme|placeholder|platzhalter|your[_-]|dein|xxxx|\*{3}|\$\{|process\.env|<\w+>|^[a-z]+(?:[-_. ][a-z]+)+$/i;
const FILES = /(?:^|\/)(?:\.env(?:\.(?!example|sample|template|beispiel)[\w.-]+)?|id_(?:rsa|ed25519|ecdsa)|\.netrc|\.npmrc|credentials\.json|service-account[\w-]*\.json|[^/]+\.(?:p12|pfx|p8|jks|keystore|mobileprovision))$/i;
/** Echte Schlüssel sind durcheinander: gemessen als Bits pro Zeichen. */
const mixed = text => { const n = {}; for (const c of text) n[c] = (n[c] ?? 0) + 1; return -Object.values(n).reduce((sum, x) => sum + x / text.length * Math.log2(x / text.length), 0); };

/** `diff` darf auch die Ausgabe von `git log -p` sein: was in einem Zwischenschritt steht, würde sonst mit hochgeladen. */
export function findSecrets(diff) {
  const found = new Map(), add = (file, line, kind) => { const key = `${file}:${kind}:${line ?? ''}`; if (found.size < 50) found.set(key, {file, line, kind}); };
  let file = '', line = 0, body = false;
  for (const row of diff.split('\n')) {
    if (row.startsWith('diff --git ')) { file = row.replace(/^diff --git "?a\/(.+?)"? "?b\/.+$/, '$1'); body = false; continue; }
    if (!body && row.startsWith('+++ b/')) { file = row.slice(6).replace(/\t$/, ''); if (FILES.test(file)) add(file, null, 'Datei mit Schlüsseln'); continue; }
    if (!body && /^Binary files .+ and b\/(.+) differ$/.test(row)) { const name = row.match(/ and b\/(.+) differ$/)[1]; if (FILES.test(name)) add(name, null, 'Datei mit Schlüsseln'); continue; }
    const at = row.match(/^@@ -\d+(?:,\d+)? \+(\d+)/); if (at) { line = +at[1]; body = true; continue; }
    if (!body) continue;
    if (row[0] === '+') {
      const text = row.slice(1, 4000), known = KINDS.find(([, x]) => x.test(text)); if (known) add(file, line, known[0]);
      else { const m = text.match(NAMED); if (m && !FAKE.test(m[2]) && mixed(m[2]) > 3) add(file, line, 'Passwort oder Schlüssel'); }
      line++;
    } else if (row[0] === ' ') line++; else if (row[0] !== '-' && row[0] !== '\\') body = false;
  }
  return [...found.values()];
}
