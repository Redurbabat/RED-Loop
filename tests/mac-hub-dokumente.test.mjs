import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {deflateSync} from 'node:zlib';
import {good, settle, setup} from './mac-hub-helfer.mjs';
import {pdfText, readPdf} from '../hub/lib/pdf.mjs';

/** Baut ein kleines PDF: eine Seite pro Text, Inhalt gepackt. */
const pdf = (pages, {extra = '', font = '/Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding', more = []} = {}) => {
  const parts = [], obj = (n, b) => parts.push(Buffer.from(`${n} 0 obj\n`), Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'), Buffer.from('\nendobj\n')), stream = (b, d = '') => { const z = deflateSync(Buffer.from(b, 'latin1')); return Buffer.concat([Buffer.from(`<< ${d} /Filter /FlateDecode /Length ${z.length} >>\nstream\n`), z, Buffer.from('\nendstream')]); };
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${10 + i * 2} 0 R`).join(' ')}] /Resources << /Font << /F1 3 0 R >> >> >>`); obj(3, `<< ${font} >>`); pages.forEach((c, i) => { obj(10 + i * 2, `<< /Type /Page /Parent 2 0 R /Contents ${11 + i * 2} 0 R >>`); obj(11 + i * 2, stream(c)); }); for (const [n, b] of more) obj(n, stream(b));
  return Buffer.concat([Buffer.from('%PDF-1.4\n'), ...parts, Buffer.from(`trailer << /Root 1 0 R ${extra} >>\n%%EOF`)]);
};
const LINE = 'BT /F1 12 Tf 72 700 Td (Gr\\374ezi \\(Z\\374rich\\)) Tj 0 -14 Td [(Kab) 20 (el) -400 (12.50)] TJ ET';

test('PDF: Umlaute, Zeilen, Seiten, Zeichentabelle, Passwort, kaputte Dateien', async t => {
  assert.equal(readPdf(pdf([LINE, 'BT /F1 12 Tf 72 700 Td (Zwei) Tj ET'])).text, '[Seite 1]\nGrüezi (Zürich)\nKabel 12.50\n\n[Seite 2]\nZwei');
  const own = pdf(['BT /F1 12 Tf 72 700 Td <00010002> Tj ET'], {font: '/Type /Font /Subtype /Type0 /ToUnicode 5 0 R', more: [[5, '1 begincodespacerange <0000> <ffff> endcodespacerange 1 beginbfrange <0001> <0002> <00c4> endbfrange']]}); assert.equal(readPdf(own).text, '[Seite 1]\nÄÅ');
  assert.deepEqual(readPdf(pdf([LINE], {extra: '/Encrypt << /V 1 >>'})), {pages: 0, text: '', locked: true}); const {dir} = await setup(t, good), file = path.join(dir, 'x.pdf');
  for (const bad of [Buffer.from('%PDF-1.4 x'), pdf([LINE]).subarray(0, 200), Buffer.concat([Buffer.from('%PDF-1.4 1 0 obj'), Buffer.alloc(100_000, '[')]), Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 1 0 R /Kids [1 0 R] >> endobj trailer << /Root 1 0 R >>')]) { writeFileSync(file, bad); assert.equal((await pdfText(file)).text, ''); }
});
test('Anhang: jede KI bekommt den Text, mit deinem Dateinamen, und nichts davon kommt in den Commit', async t => {
  const seen = [], {hub, p} = await setup(t, async (id, o) => { seen.push({id, ...o}); return good(id, o); }), a = await hub.addUpload(pdf([LINE]), '../../Offerte «März».pdf'), b = await hub.addUpload(Buffer.from('raum;lampe\nküche;4', 'latin1'), 'liste.csv');
  assert.match(b.name, /\.txt$/); assert.equal((await hub.upload(b.name)).type, 'text/plain; charset=utf-8'); await assert.rejects(hub.addUpload(Buffer.from('x'), 'x.exe'), /Es gehen Bilder/); await assert.rejects(hub.addUpload(Buffer.from('a\0b'), 'x.txt'), /keine Textdatei/); await assert.rejects(hub.addUpload(Buffer.alloc(1_000_001, 97), 'x.txt'), /1 MB/);
  const x = await hub.addTask({text: 'Rechne nach', project: p.id, images: [a.name, b.name]}); await settle(hub, x.id, 'freigabe'); assert.deepEqual(hub.task(x.id).fileNames, {[a.name]: 'Offerte März.pdf', [b.name]: 'liste.csv'});
  assert.ok(seen.every(o => /vorlage-1\.pdf \(«Offerte März\.pdf»\), der Text daraus: \.red-loop-anhang\/vorlage-1\.pdf\.txt/.test(o.prompt))); const folder = path.join(hub.task(x.id).worktree, '.red-loop-anhang'); assert.match(readFileSync(path.join(folder, 'vorlage-1.pdf.txt'), 'utf8'), /Kabel 12\.50/); assert.match(readFileSync(path.join(folder, 'vorlage-2.txt'), 'utf8'), /küche;4/);
  const local = await hub.paperText(hub.task(x.id), [path.join(folder, 'vorlage-1.pdf'), path.join(folder, 'vorlage-2.txt')], 'ollama'); assert.match(local, /Offerte März\.pdf:\n\[Seite 1\]\nGrüezi/); assert.match(local, /küche;4/); assert.doesNotMatch(local, /ansehen/);
  await hub.dropUpload(b.name); assert.equal(hub.state.fileNames[b.name], undefined);
});
test('Meine Dokumente: auch Codex und die lokale KI lesen PDF, mit Seitenzahl', async t => {
  let prompt; const {hub} = await setup(t, async (id, o) => { prompt = o.prompt; return {ok: true, text: 'Ja'}; }); await hub.addDoc('Offerte.pdf', pdf(['BT /F1 12 Tf 72 700 Td (Eins) Tj ET', LINE]));
  for (const id of ['codex', 'ollama']) assert.match(await hub.docPrompt(id, 'Was kostet das Kabel?'), /\[Offerte\.pdf, Seite 2\]\nGrüezi \(Zürich\)\nKabel 12\.50/); assert.doesNotMatch(await hub.docPrompt('claude-max', 'Kabel?'), /12\.50/);
  await hub.chat('Was kostet das Kabel?', 'dokumente'); assert.match(prompt, /Offerte\.pdf/);
});
