import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planCancelar, listarCancelaciones, faltaParaCancelar } from '../src/cuenta/cancelar.js';
import { inventarioVendido } from '../src/cuenta/caja.js';
const billar = { Id: 'c1', NombreLibre: 'Mesa 1', TipoCuenta: 'BILLAR', Estado: 'ABIERTA', TarifaPorHora: 8000, MsAcumulados: 0, InicioChico: '2026-12-22T00:00:00Z', HoraApertura: '2026-12-22T00:00:00Z' };
const pedidos = [{ Id: 'p1', CuentaId: 'c1', ProductoId: 'cer', Cantidad: 2, PrecioUnitarioHist: 4000, EstadoPedido: 'ENTREGADO' }, { Id: 'p2', CuentaId: 'c1', ProductoId: 'cer', Cantidad: 1, PrecioUnitarioHist: 4000, EstadoPedido: 'ENTREGADO' }, { Id: 's', CuentaId: 'c1', Detalle: 'Saldo de Juan', CategoriaConsumo: 'TRASPASO', Cantidad: 1, PrecioUnitarioHist: 5000, EstadoPedido: 'ENTREGADO' }, { Id: 'x', CuentaId: 'otra', ProductoId: 'cer', Cantidad: 9, EstadoPedido: 'ENTREGADO' }];
const base = { cuentas: [billar], pedidos, productos: [{ Id: 'cer', Nombre: 'Cerveza' }], valorDe: () => 17700, motivo: 'Los clientes se fueron sin jugar', autorizo: { Id: 'u', Nombre: 'Dahiana' } };

test('cancelar: devuelve todo el stock una sola vez y deja motivo, valor y quién autorizó', () => {
  const p = planCancelar({ ...base, vuelve: true });
  assert.deepEqual(p.alInventario, [['cer', 3]]);
  assert.ok(p.pedidos.every((x) => x.EstadoPedido === 'CANCELADO') && p.pedidos.length === 3);
  assert.equal(p.cuentas[0].Estado, 'CANCELADA');
  const [c] = listarCancelaciones(p.cuentas);
  assert.deepEqual([c.valor, c.motivo, c.autorizo, c.vuelve], [17700, base.motivo, 'Dahiana', true]);
  assert.equal(listarCancelaciones(p.cuentas, 'turno-1').length, 0);
});
test('cancelar consumido: no vuelve al inventario y aparece para cuadrar la nevera; el saldo recibido no', () => {
  const p = planCancelar({ ...base, vuelve: false });
  assert.deepEqual(p.alInventario, []);
  const v = inventarioVendido({ pedidos: p.pedidos, productos: base.productos, canceladas: ['c1'] });
  assert.deepEqual(v, { filas: [{ nombre: 'Cerveza (cancelado, consumido)', cant: 3 }], total: 3 });
  assert.equal(inventarioVendido({ pedidos: p.pedidos, productos: base.productos }).total, 0);
});
test('cancelar solo la cuenta que lleva el reloj: el reloj pasa a la que queda', () => {
  const p = planCancelar({ ...base, vuelve: true, quedan: [{ Id: 'c2', TipoCuenta: 'BILLAR', TarifaPorHora: null }] });
  assert.equal(p.heredera.Id, 'c2'); assert.equal(p.heredera.TarifaPorHora, 8000); assert.equal(p.heredera.InicioChico, billar.InicioChico);
  assert.equal(planCancelar({ ...base, vuelve: true }).heredera, null);
});
test('cancelar: pide motivo y qué pasa con los productos', () => {
  assert.match(faltaParaCancelar({ motivo: '' }), /motivo/); assert.match(faltaParaCancelar({ motivo: 'x', vuelve: null, hayProductos: true }), /productos/);
  assert.equal(faltaParaCancelar({ motivo: 'x', vuelve: null, hayProductos: false }), '');
});
