import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planImportacion, nombresParecidos } from '../src/cuenta/importarPos.js';
const fi = (id, total, x = {}) => ({ id, cliId: 'K', cuenta: 'Juan', metodo: 'Fiado', total, items: [{ n: 'Cerveza', pr: total, q: 1 }], fecha: '2026-12-01', hora: '9:00 p. m.', factura: 'F-0100', ...x });
const pos = { productos: [{ id: 'P001', n: 'Agardiente Azul', cat: 'Licores', p: 60000, c: 40000, s: 7 }, { id: 'P002', n: 'Chicle', cat: 'Snacks', p: 500, c: 200, s: 9 }, { id: 'P003', n: 'Agua', cat: 'Bebidas frías', p: 2000, c: 900, s: 4 }], clientes: [{ id: 'K', n: 'Juan' }],
  ventas: [fi('v5', 9000)], historial: [{ fecha: '2026-12-01', ventas: [fi('v1', 10000, { pagado: true }), fi('v2', 4000, { totalOrig: 10000 }), fi('v3', 10000, { pagado: true }), fi('v4', 8000)] }] };
const fac = (id, saldo) => ({ Id: 'f' + id, OrigenPosId: id, CuentaId: 'c', Numero: id, TotalPendienteFiado: saldo, EstadoPago: 'FIADO' });
const ex = { clientes: [{ Id: 'k', Nombre: 'Juan' }], facturas: [fac('v1', 10000), fac('v2', 10000), fac('v3', 10000), fac('v4', 8000)], abonos: [{ FacturaId: 'fv3', Monto: 3000 }, { FacturaId: 'fv1', Monto: 1, Migrado: true }],
  productos: [{ Id: 'a', Codigo: 'P001', Nombre: 'Aguardiente Azul' }, { Id: 'b', Codigo: 'P002', Nombre: 'Encendedor' }, { Id: 'c', Codigo: 'P009', Nombre: 'Agua' }] };

test('reimportar: lo pagado en el POS baja, lo que ya se movió aquí no se toca y lo nuevo entra', () => {
  const p = planImportacion(pos, ex);
  assert.deepEqual(p.fiadosBajan.map((x) => [x.numero, x.aqui, x.pos]), [['v1', 10000, 0], ['v2', 10000, 4000]]);
  assert.deepEqual(p.conflictos.map((x) => x.numero), ['v3']);
  assert.deepEqual(p.fiados.map((x) => x.posId), ['v5']);
});
test('reimportar: respeta el nombre corregido aquí y no mezcla dos productos distintos con el mismo código', () => {
  const p = planImportacion(pos, ex);
  assert.deepEqual(p.productos.map((x) => [x.existenteId, x.datos.Nombre]), [['a', 'Aguardiente Azul'], [null, 'Chicle'], ['c', 'Agua']]);
  assert.equal(p.renombrados.length, 1); assert.equal(p.mismoCodigo[0].aqui, 'Encendedor');
  assert.equal(p.productos[0].datos.StockActual, 7);
});
test('primera importación: todo es nuevo y nada baja', () => {
  const p = planImportacion(pos); assert.equal(p.fiadosBajan.length + p.conflictos.length, 0); assert.equal(p.fiados.length, 3); assert.equal(p.resumen.productosNuevos, 3);
});
test('nombres parecidos', () => { assert.ok(nombresParecidos('Agardiente azul', 'Aguardiente Azul Media')); assert.ok(!nombresParecidos('Chicle', 'Encendedor')); });
