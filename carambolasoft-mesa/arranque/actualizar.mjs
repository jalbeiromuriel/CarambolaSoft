// arranque/actualizar.mjs — Después de bajar la versión nueva: instala, prueba y construye. Si algo falla, queda la versión anterior.
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ } from './servidor.mjs';

const correr = (cmd, args, opc = {}) => spawnSync(cmd, args, { cwd: RAIZ, stdio: 'inherit', ...opc }).status === 0;
const salir = (m) => { console.error(`\nNO SE ACTUALIZO: ${m}\nPuedes seguir abriendo la version anterior.`); process.exit(1); };
const nueva = join(RAIZ, 'dist-nueva'), dist = join(RAIZ, 'dist'), vieja = join(RAIZ, 'dist-anterior');

console.log('1/3 Instalando...');
if (!correr('npm install --no-audit --no-fund', [], { shell: true })) salir('fallo npm install (revisa el internet).');
console.log('2/3 Probando las reglas...');
if (!correr('npm test --silent', [], { shell: true, stdio: ['ignore', 'ignore', 'inherit'] })) salir('fallaron las pruebas.');
console.log('3/3 Construyendo...');
rmSync(nueva, { recursive: true, force: true });
if (!correr(process.execPath, [join(RAIZ, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', 'dist-nueva', '--emptyOutDir'], { stdio: ['ignore', 'ignore', 'inherit'] })) salir('fallo la construccion.');
rmSync(vieja, { recursive: true, force: true });
if (existsSync(dist)) renameSync(dist, vieja);
renameSync(nueva, dist);
console.log('\nLISTO. Abre Mero Parche con el acceso directo. Si ya estaba abierto, presiona F5.');
