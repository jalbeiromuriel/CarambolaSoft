import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buscarProductos } from '../src/cuenta/catalogo.js';
const P = ['Cerveza Pilsen Vidrio', 'Cerveza Águila Negra Vidrio', 'Aguila lata cero', 'Agua', 'Coca-Cola 400ml', 'Ron Viejo de Caldas Media', 'Papas Margarita'].map((Nombre, i) => ({ Id: i, Nombre, Codigo: `P00${i}` }));
const n = (q) => buscarProductos(P, q).map((p) => p.Nombre);
test('autocompletar: sin tildes, en cualquier orden y primero lo que empieza igual', () => {
  assert.deepEqual(n('agui'), ['Aguila lata cero', 'Cerveza Águila Negra Vidrio']);
  assert.deepEqual(n('agu'), ['Agua', 'Aguila lata cero', 'Cerveza Águila Negra Vidrio']);
  assert.deepEqual(n('vidrio aguila'), ['Cerveza Águila Negra Vidrio']);
  assert.deepEqual(n('p005'), ['Ron Viejo de Caldas Media']);
  assert.deepEqual(n('  '), []); assert.deepEqual(n('whisky'), []);
});
