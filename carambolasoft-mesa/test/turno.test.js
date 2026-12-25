import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fechaLocal, aperturaTurno, fechaDeCierre, conFechaTurno, fechaBonita } from '../src/cuenta/turno.js';
import { estadisticas } from '../src/cuenta/estadisticas.js';
const L = (t) => new Date(t).toISOString();   // hora local del PC

test('turno: toma la fecha del día en que abrió, aunque se venda y cierre de madrugada', () => {
  const facturas = [{ CuentaId: 'a', FechaHora: L('2026-12-22T01:35:00') }, { CuentaId: 'b', FechaHora: L('2026-12-21T19:30:00') }];
  const cuentas = [{ Id: 'b', Estado: 'LIQUIDADA', HoraApertura: L('2026-12-21T18:05:00') }, { Id: 'vieja', Estado: 'LIQUIDADA', HoraApertura: L('2026-12-20T18:00:00') }];
  const a = aperturaTurno({ facturas, cuentas, ultimoCierre: L('2026-12-21T02:10:00') });
  assert.equal(a, L('2026-12-21T18:05:00'));
  assert.equal(fechaLocal(a), '2026-12-21');
});
test('turno: nada anterior al último cierre lo mueve; sin movimientos no hay turno', () => {
  assert.equal(aperturaTurno({ cuentas: [{ Id: 'x', Estado: 'ABIERTA', HoraApertura: L('2026-12-19T20:00:00') }], ultimoCierre: L('2026-12-20T02:00:00') }), null);
  assert.equal(aperturaTurno({}), null);
});
test('turno: después de las 7 p. m. la fecha sigue siendo la de hoy', () => assert.equal(fechaLocal(new Date('2026-12-21T21:00:00')), '2026-12-21'));
test('cierre viejo sin FechaTurno: se lee con la apertura de su turno, sin editarlo', () => {
  assert.equal(fechaDeCierre({ TurnoCajaId: 't', Fecha: '2026-11-29', FechaCierre: L('2026-11-29T02:00:00') }, [{ Id: 't', FechaApertura: L('2026-11-28T17:00:00') }]), '2026-11-28');
  assert.match(fechaBonita('2026-12-20'), /^Domingo, 20 de diciembre/);
});
test('estadísticas: la noche no se parte en dos y el saldo traspasado no se cuenta dos veces', () => {
  const turnos = [{ Id: 't', FechaApertura: L('2026-12-19T18:00:00') }];
  const facturas = conFechaTurno([
    { Id: '1', CuentaId: 'a', TurnoCajaId: 't', FechaHora: L('2026-12-19T23:00:00'), TotalPagar: 20000, MetodoPago: 'EFECTIVO', MetodoPagoSecundario: 'TRASPASO', MontoPrimario: 12000, MontoSecundario: 8000 },
    { Id: '2', CuentaId: 'b', TurnoCajaId: 't', FechaHora: L('2026-12-20T01:30:00'), TotalPagar: 11000, SubtotalTraspaso: 8000, MetodoPago: 'NEQUI' },
  ], { turnos });
  const e = estadisticas({ facturas, filtro: 'rango', desde: '2026-12-19', hasta: '2026-12-19', ahora: new Date('2026-12-20T10:00:00').getTime() });
  assert.equal(e.kpi.vendido, 23000); assert.equal(e.kpi.nVentas, 2);
  assert.deepEqual(e.metodos, { EFECTIVO: 12000, NEQUI: 11000 });
  assert.equal(estadisticas({ facturas, filtro: 'rango', desde: '2026-12-20', hasta: '2026-12-20' }).kpi.vendido, 0);
});
