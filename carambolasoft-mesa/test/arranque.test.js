import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { escuchar } from '../arranque/servidor.mjs';
import { estadoPuerto, buscarChrome, rutaDelRegistro } from '../arranque/abrir.mjs';

test('servidor local: sirve la app, no deja salir de la carpeta y se reconoce', async () => {
  const base = mkdtempSync(join(tmpdir(), 'mp-')), dist = join(base, 'dist'); mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<title>Mero Parche</title>'); writeFileSync(join(dist, 'assets', 'a.js'), '1'); writeFileSync(join(base, 'secreto.txt'), 'x');
  const P = 45173, url = `http://localhost:${P}`;
  assert.equal(await estadoPuerto(url), 'libre');
  const ss = await escuchar(P, dist);
  try {
    assert.equal(await estadoPuerto(url), 'nuestra');
    assert.match(await (await fetch(url)).text(), /Mero Parche/);
    const js = await fetch(`${url}/assets/a.js`); assert.match(js.headers.get('content-type'), /javascript/);
    assert.equal((await fetch(`${url}/no-existe.js`)).status, 404);
    assert.notEqual((await fetch(`${url}/..%2fsecreto.txt`)).status, 200);
    await assert.rejects(escuchar(P, dist), /EADDRINUSE/);
  } finally { ss.forEach((s) => s.close()); }
});

test('encuentra Chrome aunque no esté en la carpeta normal', () => {
  const raro = 'D:\\Programas\\Chrome App\\chrome.exe', reg = `\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\...\\chrome.exe\r\n    (Predeterminado)    REG_SZ    ${raro}\r\n\r\n`;
  assert.equal(rutaDelRegistro(reg), raro); assert.equal(rutaDelRegistro(''), null); assert.equal(rutaDelRegistro(undefined), null);
  const env = { ProgramFiles: 'C:\\Program Files' }, existe = (r) => r === raro;
  assert.equal(buscarChrome({ env, existe, correr: (c) => (c === 'reg' ? reg : '') }), raro);              // por el registro
  assert.equal(buscarChrome({ env, existe, correr: (c) => (c === 'reg' ? '' : `${raro}\r\n`) }), raro);     // por el Chrome abierto
  assert.equal(buscarChrome({ env, existe, correr: () => undefined }), null);
});
