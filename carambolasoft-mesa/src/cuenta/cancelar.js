// src/cuenta/cancelar.js — «Cancelar cuenta» sin cobrar (funciones puras). Ej.: abren billar y a los cinco minutos se van.
// Pide motivo y PIN de Admin, dice qué pasa con los productos y queda en el cierre sin sumar. Nunca se borra nada.
import { esLineaSaldo } from './traspaso.js';

/** vuelve: qué se propone con los productos (true = al inventario, false = ya se consumieron, null = que lo digan). */
export const MOTIVOS_CANCELAR = [
  { t: 'Los clientes se fueron sin jugar', vuelve: true },
  { t: 'Se abrió por error', vuelve: true },
  { t: 'El cliente devolvió los productos', vuelve: true },
  { t: 'El cliente se fue sin pagar', vuelve: false },
  { t: 'Invitación de la casa', vuelve: false },
  { t: 'Otro motivo', vuelve: null },
];

const entregados = (pedidos, ids) => pedidos.filter((p) => ids.has(p.CuentaId) && p.EstadoPedido === 'ENTREGADO');
/** ¿Hay productos físicos? (el tiempo y los saldos de otras cuentas no van al inventario) */
export const tieneProductos = (cuentaIds, pedidos) => entregados(pedidos, new Set(cuentaIds)).some((p) => !esLineaSaldo(p));

/** Lo que falta para poder cancelar ('' = listo). */
export function faltaParaCancelar({ motivo, vuelve, hayProductos }) {
  if (!motivo) return 'Elige el motivo.';
  if (hayProductos && vuelve == null) return 'Di qué pasa con los productos.';
  return '';
}

/**
 * Qué se escribe al cancelar. `cuentas` = las que se cancelan; `quedan` = las otras de la mesa; `valorDe(c)` = lo que se deja de cobrar.
 * Si la cuenta cancelada llevaba el reloj de la mesa y quedan otras, el reloj pasa a la primera que queda (el tiempo no se pierde).
 */
export function planCancelar({ cuentas, quedan = [], pedidos = [], productos = [], valorDe, motivo, vuelve, usuario = null, autorizo = null, ahora = new Date().toISOString() }) {
  const ids = new Set(cuentas.map((c) => c.Id)), nombre = new Map(productos.map((p) => [p.Id, p.Nombre]));
  const suyos = entregados(pedidos, ids);
  const alInventario = new Map();
  const pedidosN = suyos.map((p) => {
    const saldo = esLineaSaldo(p);
    if (!saldo && !vuelve) return { ...p, SinCobro: true };               // se consumió: queda ENTREGADO (salió de la nevera), pero sin cobro
    if (!saldo && p.ProductoId) alInventario.set(p.ProductoId, (alInventario.get(p.ProductoId) ?? 0) + p.Cantidad);
    return { ...p, EstadoPedido: 'CANCELADO' };
  });
  const cuentasN = cuentas.map((c) => ({
    ...c, Estado: 'CANCELADA', HoraCierre: ahora,
    Cancelacion: {
      FechaHora: ahora, Motivo: motivo, Valor: Math.round(valorDe(c)), VuelveInventario: suyos.some((p) => p.CuentaId === c.Id && !esLineaSaldo(p)) ? !!vuelve : null,
      Productos: suyos.filter((p) => p.CuentaId === c.Id).map((p) => ({ nombre: nombre.get(p.ProductoId) ?? p.Detalle ?? 'Producto', cant: p.Cantidad, valor: (p.PrecioUnitarioHist ?? 0) * p.Cantidad })),
      UsuarioId: usuario?.Id ?? null, UsuarioNombre: usuario?.Nombre ?? '', AutorizoId: autorizo?.Id ?? null, AutorizoNombre: autorizo?.Nombre ?? '', TurnoCajaId: null,
    },
  }));
  const taxi = cuentas.find((c) => c.TarifaPorHora > 0);
  let heredera = null;
  if (taxi && quedan.length && !quedan.some((c) => c.TarifaPorHora > 0)) {
    const viejo = taxi.MsAcumulados === undefined;                          // cuentas viejas: el reloj corre desde que abrieron
    heredera = { ...quedan[0], TarifaPorHora: taxi.TarifaPorHora, MsAcumulados: viejo ? 0 : taxi.MsAcumulados, InicioChico: viejo ? taxi.HoraApertura : taxi.InicioChico ?? null, MsAjuste: (quedan[0].MsAjuste ?? 0) + (taxi.MsAjuste ?? 0) };
  }
  return { cuentas: cuentasN, pedidos: pedidosN, alInventario: [...alInventario], heredera };
}

/** Cancelaciones del turno (o de un cierre), recientes primero: { nombre, valor, motivo, … }. */
export function listarCancelaciones(cuentas = [], turnoId = null) {
  return cuentas.filter((c) => c.Cancelacion && c.Cancelacion.Valor > 0 && (c.Cancelacion.TurnoCajaId ?? null) === turnoId)
    .map((c) => ({ id: c.Id, nombre: c.NombreLibre || 'Cuenta', tipo: c.TipoCuenta, valor: c.Cancelacion.Valor, motivo: c.Cancelacion.Motivo, fecha: c.Cancelacion.FechaHora, vuelve: c.Cancelacion.VuelveInventario, autorizo: c.Cancelacion.AutorizoNombre }))
    .sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? ''));
}
