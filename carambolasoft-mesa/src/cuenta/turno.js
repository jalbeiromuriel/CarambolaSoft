// src/cuenta/turno.js — La fecha del turno (funciones puras).
// Regla de la patrona (2026-12-11): el día de la caja no lo decide la hora ni las 12 de la noche, lo decide «Cerrar caja».
// El turno toma la fecha del día en que se ABRIÓ (primer movimiento o primera cuenta después del último cierre)
// y todo lo del turno lleva esa fecha, aunque se venda o se cierre de madrugada.

const ms = (iso) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? t : null; };

/** YYYY-MM-DD en hora del PC (nunca toISOString: en Colombia desde las 7 p. m. ya es «mañana» en UTC). */
export function fechaLocal(x = Date.now()) {
  const d = new Date(x);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Mediodía local de una fecha YYYY-MM-DD: sirve para ubicarla en un día sin riesgo de zona horaria. */
export const mediodia = (f) => new Date(`${f}T12:00:00`).getTime();
/** "Domingo, 20 de diciembre" */
export function fechaBonita(f) {
  if (!f) return '—';
  const t = new Date(mediodia(f)).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Cuándo abrió el turno: lo más antiguo entre movimientos y cuentas, siempre después del último cierre. null = no ha empezado. */
export function aperturaTurno({ facturas = [], abonos = [], gastos = [], maq = [], pers = [], cuentas = [], ultimoCierre = null }) {
  const corte = ms(ultimoCierre) ?? 0;
  const usadas = new Set(facturas.flatMap((f) => [f.CuentaId, ...(f.CuentasIncluidas ?? [])]));
  const deCuentas = cuentas.filter((c) => c.Estado === 'ABIERTA' || usadas.has(c.Id) || (c.Cancelacion && !c.Cancelacion.TurnoCajaId)).map((c) => c.HoraApertura);
  const ts = [...[facturas, abonos, gastos, maq, pers].flat().map((x) => x.FechaHora), ...deCuentas].map(ms).filter((t) => t != null && t > corte);
  return ts.length ? new Date(Math.min(...ts)).toISOString() : null;
}

/**
 * Fecha del turno de un cierre sellado. Los cierres viejos guardaron la fecha del cierre en UTC: no se editan (son inmutables),
 * se leen con la apertura de su turno.
 */
export function fechaDeCierre(cierre, turnos = []) {
  if (cierre?.FechaTurno) return cierre.FechaTurno;
  const t = turnos.find((x) => x.Id === cierre?.TurnoCajaId);
  return fechaLocal(t?.FechaApertura ?? cierre?.FechaCierre ?? cierre?.Fecha);
}

/** Marca cada registro con la fecha de su turno (FechaTurno): sellados por su turno; los abiertos, por el turno en curso. */
export function conFechaTurno(lista, { turnos = [], cierres = [], fechaActual = null }) {
  const por = new Map(turnos.map((t) => [t.Id, fechaLocal(t.FechaApertura)]));
  for (const c of cierres) if (c.FechaTurno) por.set(c.TurnoCajaId, c.FechaTurno);
  return lista.map((x) => {
    const f = x.TurnoCajaId ? por.get(x.TurnoCajaId) : fechaActual;
    return f && !x.Migrado ? { ...x, FechaTurno: f } : x;
  });
}
