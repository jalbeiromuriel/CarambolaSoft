// src/cuenta/cancelarDb.js — Aplica la cancelación en IndexedDB. Reglas en cancelar.js.
import { get, put } from '../db/repository.js';
import { planCancelar } from './cancelar.js';
import { devolverStock } from './inventarioDb.js';
import { cerrarReloj } from './garitaDb.js';
import { cerrarPartidasMesa, guardarPerdedores } from '../marcador/datos.js';

export async function cancelarCuentas(datos) {
  const plan = planCancelar(datos);
  if (plan.heredera) await put('CUENTAS', plan.heredera);
  for (const p of plan.pedidos) await put('PEDIDOS_CUENTAS', p);
  for (const [id, cant] of plan.alInventario) {
    const prod = await get('PRODUCTOS', id);                                // siempre el stock de ahora, no el que tenía la pantalla
    if (prod && prod.ControlaStock !== false) await devolverStock(prod, cant);
  }
  for (const c of plan.cuentas) await put('CUENTAS', c);
  if (!(datos.quedan ?? []).length) {                                       // se fue la mesa entera: queda libre
    const c = datos.cuentas[0];
    if (c.GaritaRelojId) await cerrarReloj(c.GaritaRelojId);
    if (c.MesaId) {
      await cerrarPartidasMesa(c.MesaId); await guardarPerdedores(c.MesaId, null);
      const mesa = await get('MESAS_BILLAR', c.MesaId);
      if (mesa) await put('MESAS_BILLAR', { ...mesa, Estado: 'DISPONIBLE' });
    }
  }
  return plan.cuentas;
}
