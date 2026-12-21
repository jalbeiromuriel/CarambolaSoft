// arranque/abrir.mjs — Lo que hace el acceso directo: revisa si la app ya corre; si no, la prende sin ventana y abre Chrome.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, openSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PUERTO, RAIZ } from './servidor.mjs';

const URL_APP = `http://localhost:${PUERTO}`;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
/** 'nuestra' = nuestro servidor o Vite (npm run dev) · 'ajena' = otro programa usa el puerto · 'libre' */
export async function estadoPuerto(url = URL_APP) {
  try {
    const r = await fetch(`${url}/__meroparche`, { signal: AbortSignal.timeout(2500) });
    const t = await r.text();
    return t === 'ok' || t.includes('Mero Parche') || t.includes('/@vite/client') ? 'nuestra' : 'ajena';
  } catch (e) { return e.cause?.code === 'ECONNREFUSED' || e.cause?.errors?.every?.((x) => x.code === 'ECONNREFUSED') ? 'libre' : 'ajena'; }
}
export function construir() {
  const vite = join(RAIZ, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!existsSync(vite)) { console.error('Falta instalar: abre «Actualizar Mero Parche».'); return false; }
  console.log('Preparando la app (solo la primera vez, menos de un minuto)...');
  return spawnSync(process.execPath, [vite, 'build'], { cwd: RAIZ, stdio: ['ignore', 'ignore', 'inherit'] }).status === 0;
}
export function prender() {
  const dir = join(RAIZ, 'arranque', 'registro'); mkdirSync(dir, { recursive: true });
  const log = openSync(join(dir, 'servidor.log'), 'a');
  spawn(process.execPath, [join(RAIZ, 'arranque', 'servidor.mjs')], { cwd: RAIZ, detached: true, windowsHide: true, stdio: ['ignore', log, log] }).unref();
}
function abrirNavegador() {
  if (process.platform !== 'win32') { console.log(URL_APP); return; }
  const chrome = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).map((d) => join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')).find(existsSync);
  if (!chrome) { console.error('No encuentro Google Chrome. Los datos estan en Chrome: instalalo y vuelve a abrir.'); process.exitCode = 1; return; }
  spawn(chrome, [URL_APP], { detached: true, stdio: 'ignore' }).unref();   // mismo Chrome y mismo perfil de siempre: ahí están los datos
}

if (process.argv[1]?.endsWith('abrir.mjs')) {
  let e = await estadoPuerto();
  if (e === 'ajena') { console.error(`Otro programa esta usando el puerto ${PUERTO}. Reinicia el PC y vuelve a abrir.`); process.exit(1); }
  if (e === 'libre') {
    if (!existsSync(join(RAIZ, 'dist', 'index.html')) && !construir()) { console.error('No se pudo preparar la app.'); process.exit(1); }
    prender();
    for (let i = 0; i < 40 && e !== 'nuestra'; i++) { await esperar(250); e = await estadoPuerto(); }
    if (e !== 'nuestra') { console.error('La app no prendio. Mira arranque/registro/servidor.log'); process.exit(1); }
  }
  abrirNavegador();
}
