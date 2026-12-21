// src/cuenta/importarPos.js — Importa desde el backup del POS (MeroParche_backup_*.json): inventario, clientes y fiados pendientes.
// Funciones puras: arman un PLAN (con vista previa); importarPosDb.js lo aplica. No se importan ventas, cierres, gastos, máquinas ni datos de pago.
import { norm } from './catalogo.js';

const hoyIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// La «Garita» del POS tampoco entra: aquí ya existe «Garita (persona/hora)» con su propio precio en Configuración.
export const OMITIR_NOMBRE = (p) => !!(p.oculto || p.tiempo || norm(p.n ?? '').trim() === 'garita');

/** "11:26 p. m." / "9:05 a. m." / "21:05" → "HH:MM:00" (24 h). */
export function hora24(txt) {
  const m = String(txt ?? '').match(/(\d{1,2}):(\d{2})\s*([ap])?/i);
  if (!m) return '12:00:00';
  let h = Number(m[1]); const pm = (m[3] ?? '').toLowerCase();
  if (pm === 'p' && h < 12) h += 12; if (pm === 'a' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2]}:00`;
}
const fechaIso = (v, hFallback) => { const f = v.fecha || hFallback || hoyIso(); return new Date(`${f}T${hora24(v.hora)}`).toISOString(); };

/** Valor original de un fiado (antes de abonos): totalOrig, o la suma de sus productos si es mayor al saldo (fiados viejos). */
export function infoFiado(v) {
  let orig = v.totalOrig;
  if (orig == null) { const is = (v.items ?? []).reduce((t, i) => t + (i.pr ?? 0) * (i.q ?? 0), 0); orig = is > (v.total ?? 0) + 1 ? Math.round(is) : v.total; }
  orig = Math.round(orig); const saldo = Math.round(v.total ?? 0);   // el POS cobra el tiempo por minuto y deja centavos
  return { orig: Math.max(orig, saldo), saldo, abon: Math.max(0, orig - saldo) };
}

/** En el POS no llevan stock Juegos (garita) y Granizados, salvo los marcados `finito`. El Tinto y la Aromática SÍ llevan (cajas de 50). */
const sinLimite = (p) => ['Juegos', 'Granizados'].includes(p.cat) && !p.finito;

export function validarBackup(b) {
  if (!b || typeof b !== 'object' || !Array.isArray(b.productos) || !Array.isArray(b.clientes)) return 'No parece un backup del POS (faltan productos o clientes).';
  return '';
}

/** ¿Dos nombres pueden ser el mismo producto con la ortografía corregida? («Agardiente azul» ↔ «Aguardiente Azul Media») */
export function nombresParecidos(a, b) {
  const pal = (t) => norm(t).split(/[^a-z0-9ñ]+/).filter((x) => x.length > 2);
  const A = pal(a), B = pal(b);
  const dist = (x, y) => { let f = [...Array(y.length + 1).keys()]; for (let i = 1; i <= x.length; i++) { const g = [i]; for (let j = 1; j <= y.length; j++) g[j] = Math.min(f[j] + 1, g[j - 1] + 1, f[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)); f = g; } return f[y.length]; };
  return A.some((x) => B.some((y) => dist(x, y) <= (Math.min(x.length, y.length) >= 5 ? 2 : 0)));
}

/** Saldo que el POS dice hoy de una venta fiada: 0 si ya se pagó o se anuló. */
const saldoPos = (v) => (v.pagado || v.anulado ? 0 : Math.round(v.total ?? 0));

/**
 * Plan de importación. `existentes` = { productos, clientes, facturas } de CarambolaSoft.
 * Productos: por nombre y, si se corrigió aquí, por el código del POS (se respeta el nombre corregido). Clientes: por nombre.
 * Fiados: por OrigenPosId. No se duplican al reimportar; los que en el POS ya se pagaron o abonaron BAJAN su saldo aquí
 * (`fiadosBajan`), salvo que ya se les haya recibido un abono en CarambolaSoft (`conflictos`: los revisa una persona).
 */
export function planImportacion(b, { productos = [], clientes = [], facturas = [], abonos = [], cuentas = [], ignorados = [] } = {}, hoy = hoyIso()) {
  const prodPorNombre = new Map(productos.map((p) => [norm(p.Nombre).trim(), p]));
  const omitidos = [], prods = [], renombrados = [], mismoCodigo = [];
  const conNombre = new Set(b.productos.map((p) => prodPorNombre.get(norm(p?.n ?? '').trim())?.Id).filter(Boolean));
  const prodPorCodigo = new Map(productos.filter((p) => p.Codigo && !conNombre.has(p.Id)).map((p) => [p.Codigo, p]));
  for (const p of b.productos) {
    if (!p?.n || OMITIR_NOMBRE(p)) { if (p?.n) omitidos.push(p.n); continue; }
    const promoVigente = p.promo && p.promo.fin >= hoy;
    let ex = prodPorNombre.get(norm(p.n).trim()) ?? null;
    if (!ex && prodPorCodigo.has(p.id)) {
      const c = prodPorCodigo.get(p.id);
      if (nombresParecidos(p.n, c.Nombre)) { ex = c; renombrados.push({ pos: p.n.trim(), aqui: c.Nombre }); }
      else mismoCodigo.push({ codigo: p.id, pos: p.n.trim(), aqui: c.Nombre });
    }
    prods.push({
      pos: p.id, existenteId: ex?.Id ?? null, catNombre: p.cat, fracOrigenPos: p.frac?.origen ?? null,
      datos: {
        Nombre: ex?.Nombre ?? p.n.trim(), PrecioVenta: p.p ?? 0, CostoCompra: p.c ?? 0, StockActual: p.s ?? 0, StockMinimo: p.sm ?? 0,
        Favorito: !!p.fav, ControlaStock: !sinLimite(p), Activo: true, Codigo: p.id,
        Promo: promoVigente ? { Precio: p.promo.p, Ini: p.promo.ini, Fin: p.promo.fin, HoraIni: p.promo.horaIni ?? null, HoraFin: p.promo.horaFin ?? null } : null,
        ...(p.frac ? { Fraccion: { OrigenId: null, Rinde: p.frac.rinde } } : {}),
      },
    });
  }

  // Clientes: los repetidos por nombre se unen en uno (los ids sobrantes apuntan al que se queda)
  const cliPorNombre = new Map(clientes.filter((c) => c.Activo !== false).map((c) => [norm(c.Nombre).trim(), c]));
  const vistos = new Map(), cli = [], unidos = [];
  for (const c of b.clientes) {
    if (!c?.n) continue;
    const k = norm(c.n).trim();
    if (vistos.has(k)) { vistos.get(k).alias.push(c.id); unidos.push(c.n); continue; }
    const ex = cliPorNombre.get(k) ?? null;
    const fila = { pos: c.id, alias: [], existenteId: ex?.Id ?? null, datos: { Nombre: c.n.trim(), Apodo: c.ap && c.ap !== c.n ? c.ap : '', Visitas: c.vis ?? 0 } };
    vistos.set(k, fila); cli.push(fila);
  }
  const clientePosPorId = new Map(); for (const f of cli) { clientePosPorId.set(f.pos, f); f.alias.forEach((a) => clientePosPorId.set(a, f)); }
  const clientePosPorNombre = new Map(cli.map((f) => [norm(f.datos.Nombre).trim(), f]));

  // Fiados pendientes (en curso + historial de cierres), uno por factura
  const ya = new Set([...facturas.map((f) => f.OrigenPosId).filter(Boolean), ...ignorados]);   // ya importados + los que se eliminaron a propósito
  const todas = [...(b.ventas ?? []).map((v) => ({ v, f: v.fecha })), ...(b.historial ?? []).flatMap((h) => (h.ventas ?? []).map((v) => ({ v, f: v.fecha || h.fecha })))];
  const fiados = [], sinCliente = [];
  for (const { v, f } of todas) {
    if (v.metodo !== 'Fiado' || v.pagado || v.esPagoFiado || v.anulado) continue;
    if (ya.has(v.id)) continue;
    const cl = clientePosPorId.get(v.cliId) ?? clientePosPorNombre.get(norm(v.cuenta ?? '').trim());
    if (!cl) { sinCliente.push(v.cuenta ?? '(sin nombre)'); continue; }
    const i = infoFiado(v);
    fiados.push({ posId: v.id, clientePos: cl.pos, nombreCuenta: v.cuenta || cl.datos.Nombre, numero: v.factura ?? null, fechaHora: fechaIso(v, f), mesa: v.mesa ?? '', ...i,
      items: (v.items ?? []).filter((x) => x.n && !String(x.n).startsWith('Fiado pendiente')).map((x) => ({ nombre: x.n, cant: x.q ?? 1, precio: x.pr ?? 0 })) });
  }
  // Fiados que ya estaban aquí: ¿qué dice hoy el POS?
  const porPos = new Map(todas.map(({ v }) => [v.id, v]));
  const nombreCuenta = new Map(cuentas.map((c) => [c.Id, c.NombreLibre]));
  const fiadosBajan = [], conflictos = [];
  for (const f of facturas) {
    const v = f.OrigenPosId ? porPos.get(f.OrigenPosId) : null;
    if (!v || f.Castigado) continue;
    const aqui = f.TotalPendienteFiado ?? 0, pos = saldoPos(v);
    if (Math.abs(aqui - pos) < 1) continue;   // solo centavos
    const fila = { facturaId: f.Id, numero: f.Numero ?? '', nombre: nombreCuenta.get(f.CuentaId) ?? v.cuenta ?? '', aqui, pos, anulado: !!v.anulado };
    if (abonos.some((a) => a.FacturaId === f.Id && !a.Migrado) || pos > aqui) conflictos.push(fila); else fiadosBajan.push(fila);
  }
  const ultimoNumero = Math.max(0, ...b.historial?.flatMap?.((h) => (h.ventas ?? []).map((v) => Number(String(v.factura ?? '').replace(/\D/g, '')) || 0)) ?? [0], ...(b.ventas ?? []).map((v) => Number(String(v.factura ?? '').replace(/\D/g, '')) || 0), (b.nextFactura ?? 1) - 1);

  const clientesConFiado = new Set(fiados.map((x) => x.clientePos));
  return {
    productos: prods, omitidos, clientes: cli, fiados, fiadosBajan, conflictos, renombrados, mismoCodigo, ultimoNumero,
    resumen: {
      productos: prods.length, productosNuevos: prods.filter((p) => !p.existenteId).length, productosActualizan: prods.filter((p) => p.existenteId).length, omitidos: omitidos.length,
      clientes: cli.length, clientesUnidos: unidos.length, unidos,
      fiados: fiados.length, fiadoTotal: fiados.reduce((t, x) => t + x.saldo, 0), fiadoClientes: clientesConFiado.size, sinCliente, nombresNuevos: prods.filter((p) => !p.existenteId).map((p) => p.datos.Nombre), clientesNuevos: cli.filter((c) => !c.existenteId).length,
      baja: fiadosBajan.reduce((t, x) => t + x.aqui - x.pos, 0),
    },
  };
}
