import http from 'node:http';
import net from 'node:net';

/** Seiten, die Paketverwaltungen brauchen. Alles andere trägt der Besitzer selbst ein. */
export const USUAL = ['registry.npmjs.org', 'registry.yarnpkg.com', 'pypi.org', 'files.pythonhosted.org', 'github.com', 'codeload.github.com', 'objects.githubusercontent.com', 'raw.githubusercontent.com', 'cdn.cocoapods.org', 'crates.io', 'static.crates.io', 'index.crates.io'];
export const cleanHosts = list => [...new Set((Array.isArray(list) ? list : []).map(h => String(h).trim().toLowerCase()).filter(Boolean))].map(h => { if (!/^(\*\.)?([a-z0-9-]+\.)+[a-z]{2,}$/.test(h)) throw new Error(`«${h.slice(0, 60)}» ist keine gültige Seite. Beispiel: api.beispiel.ch`); return h; }).slice(0, 100);
export const allowed = (host, list) => list.some(h => h.startsWith('*.') ? host.endsWith(h.slice(1)) : host === h);
/**
 * Türsteher fürs Internet: die Sandbox lässt nur diesen Rechner zu, dieser kleine Vermittler nur eingetragene Seiten.
 * Er sieht bei https nur den Namen der Seite, nie den Inhalt.
 */
export function openGate({hosts, log = () => {}, dial = (port, host) => net.connect(port, host)}) {
  const refused = new Set(), check = (host, port) => {
    if (host && !net.isIP(host) && [80, 443].includes(port) && allowed(host.toLowerCase(), hosts())) return true;
    if (!refused.has(host) && refused.size < 200) { refused.add(host); log(host); } return false;
  };
  const server = http.createServer((request, response) => {
    const url = URL.canParse(request.url) ? new URL(request.url) : null, port = Number(url?.port || 80);
    if (!url || url.protocol !== 'http:' || !check(url.hostname, port)) { response.writeHead(403, {'content-type': 'text/plain; charset=utf-8'}); return response.end('Von RED Loop gesperrt'); }
    const headers = {...request.headers}; delete headers['proxy-connection']; delete headers['proxy-authorization'];
    const out = http.request({host: url.hostname, port, method: request.method, path: url.pathname + url.search, headers}, back => { response.writeHead(back.statusCode, back.headers); back.pipe(response); });
    out.on('error', () => response.headersSent ? response.destroy() : response.writeHead(502).end()); request.pipe(out);
  });
  server.on('connect', (request, socket, head) => {
    const [, host, port] = request.url.match(/^([^:]+):(\d+)$/) ?? []; socket.on('error', () => {});
    if (!check(host, Number(port))) return socket.end('HTTP/1.1 403 Von RED Loop gesperrt\r\n\r\n');
    const out = dial(Number(port), host); out.on('error', () => socket.destroy()); out.on('close', () => socket.destroy()); socket.on('close', () => out.destroy());
    out.once('connect', () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); if (head.length) out.write(head); socket.pipe(out).pipe(socket); });
  });
  return new Promise((yes, no) => { server.once('error', no); server.listen(0, '127.0.0.1', () => { server.unref(); const url = `http://127.0.0.1:${server.address().port}`; yes({url, close: () => server.close(), refused, env: {HTTP_PROXY: url, HTTPS_PROXY: url, ALL_PROXY: url, http_proxy: url, https_proxy: url, NO_PROXY: 'localhost,127.0.0.1,::1', no_proxy: 'localhost,127.0.0.1,::1', NODE_USE_ENV_PROXY: '1', npm_config_proxy: url, npm_config_https_proxy: url}}); }); });
}
