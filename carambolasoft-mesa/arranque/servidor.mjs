// arranque/servidor.mjs — Sirve la app ya construida (dist) en http://localhost:5173, sin terminal y sin internet.
// [IMPORTANTE] Los datos de Chrome están atados a esta dirección: no cambiar «localhost» ni el puerto 5173.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PUERTO = 5173;
export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.ico': 'image/x-icon' };

export function crearServidor(dist = join(RAIZ, 'dist')) {
  return createServer(async (req, res) => {
    try {
      const ruta = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (ruta === '/__meroparche') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
      let archivo = normalize(join(dist, ruta));
      if (archivo !== dist && !archivo.startsWith(dist + sep)) { res.writeHead(403); return res.end(); }
      const info = await stat(archivo).catch(() => null);
      if (!info || info.isDirectory()) {
        if (extname(ruta)) { res.writeHead(404); return res.end(); }
        archivo = join(dist, 'index.html');
      }
      const datos = await readFile(archivo);
      const fijo = ruta.startsWith('/assets/');       // llevan huella en el nombre: se pueden guardar en caché
      res.writeHead(200, { 'Content-Type': TIPOS[extname(archivo)] ?? 'application/octet-stream', 'Cache-Control': fijo ? 'public, max-age=31536000, immutable' : 'no-cache' });
      res.end(datos);
    } catch { res.writeHead(500); res.end('Error al leer la app. Corre «Actualizar Mero Parche».'); }
  });
}

/** Escucha solo en este PC (127.0.0.1 y ::1, porque Windows resuelve «localhost» a cualquiera de los dos). */
export async function escuchar(puerto = PUERTO, dist) {
  const abiertos = [];
  for (const host of ['127.0.0.1', '::1']) {
    const s = crearServidor(dist);
    await new Promise((ok, mal) => { s.once('error', mal); s.listen(puerto, host, ok); }).then(() => abiertos.push(s)).catch((e) => { if (e.code === 'EADDRINUSE') { abiertos.forEach((x) => x.close()); throw e; } });
  }
  if (!abiertos.length) throw new Error('No se pudo abrir el puerto.');
  return abiertos;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  escuchar().then(() => console.log(`${new Date().toISOString()} Mero Parche en http://localhost:${PUERTO}`))
    .catch((e) => { console.error(`${new Date().toISOString()} ${e.message}`); process.exit(1); });
}
