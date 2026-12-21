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
/** Ruta de chrome.exe dentro de la respuesta de `reg query` («(Predeterminado)    REG_SZ    C:\...\chrome.exe»). */
export const rutaDelRegistro = (txt) => /REG_(?:EXPAND_)?SZ\s+"?(.+?chrome\.exe)"?\s*$/im.exec(txt ?? '')?.[1] ?? null;
/** Chrome puede estar en otra carpeta u otro disco: 1) carpetas normales, 2) registro de Windows, 3) el Chrome que ya está abierto. */
export function buscarChrome({ env = process.env, existe = existsSync, correr = (c, a) => spawnSync(c, a, { encoding: 'utf8', windowsHide: true, timeout: 8000 }).stdout } = {}) {
  const normales = [env.ProgramFiles, env.ProgramW6432, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).map((d) => join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  const n = normales.find((r) => existe(r)); if (n) return n;
  for (const h of ['HKCU', 'HKLM']) for (const w of ['', 'WOW6432Node\\']) {
    const r = rutaDelRegistro(correr('reg', ['query', `${h}\\SOFTWARE\\${w}Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe`, '/ve']));
    if (r && existe(r)) return r;
  }
  const abierto = (correr('powershell', ['-NoProfile', '-Command', '(Get-Process chrome -ErrorAction SilentlyContinue | Where-Object Path | Select-Object -First 1).Path']) ?? '').trim();
  return abierto && existe(abierto) ? abierto : null;
}
function abrirNavegador() {
  if (process.platform !== 'win32') { console.log(URL_APP); return; }
  const chrome = buscarChrome();
  if (!chrome) { console.error(`La app YA esta prendida, pero no encontre Chrome.\nAbre el Chrome de siempre y escribe: localhost:${PUERTO}`); process.exitCode = 1; return; }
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
