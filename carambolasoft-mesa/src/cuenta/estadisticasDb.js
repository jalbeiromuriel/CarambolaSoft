// src/cuenta/estadisticasDb.js — Carga los datos del tablero desde IndexedDB.
import { getAll, leerMeta } from '../db/repository.js';
import { cargarFiados } from './fiadosDb.js';
import { MARGEN_OBJETIVO } from './inventario.js';
import { BASE_FONDO } from './maquinas.js';
import { aperturaTurno, conFechaTurno, fechaLocal, mediodia } from './turno.js';

export async function cargarEstadisticas() {
  const [facturas, pedidos, productos, gastos, cuentas, maq, cierres, fi, objetivo, base, mesas, horasAt, turnos, abonos] = await Promise.all([
    getAll('FACTURAS'), getAll('PEDIDOS_CUENTAS'), getAll('PRODUCTOS'), getAll('GASTOS_CAJA'), getAll('CUENTAS'),
    getAll('MAQUINAS_MOVIMIENTOS'), getAll('CIERRE_DIA'), cargarFiados(), leerMeta('negocio.margenObjetivo'), leerMeta('maquinas.base'), getAll('MESAS_BILLAR'), leerMeta('negocio.horasAtencion'), getAll('TURNOS_CAJA'), getAll('ABONOS_FIADO'),
  ]);
  // Cada venta cuenta en el día de su turno, no en el del reloj (una noche no se parte en dos a las 12)
  const libre = (l) => l.filter((x) => x.TurnoCajaId == null);
  const ultimoCierre = cierres.map((c) => c.FechaCierre ?? '').sort().at(-1) ?? null;
  const apertura = aperturaTurno({ facturas: libre(facturas), abonos: libre(abonos), gastos: libre(gastos), cuentas, ultimoCierre });
  const fechaActual = apertura ? fechaLocal(apertura) : null, opc = { turnos, cierres, fechaActual };
  return { facturas: conFechaTurno(facturas, opc), hoy: fechaActual ? mediodia(fechaActual) : undefined, pedidos, productos, gastos: conFechaTurno(gastos, opc), cuentas, maq, cierres, fiados: fi.lista, objetivo: objetivo ?? MARGEN_OBJETIVO, baseFondo: base ?? BASE_FONDO, mesas, horasAtencion: horasAt ?? undefined };
}
