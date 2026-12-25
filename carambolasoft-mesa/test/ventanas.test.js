import test from 'node:test';
import assert from 'node:assert/strict';
import { clicBloqueado } from '../src/ui/ventanas.js';

const fondo = (conCuadro) => ({ matches: () => true, querySelector: () => (conCuadro ? {} : null) });
const boton = { matches: () => false };

test('ventana con cuadros de texto: el fondo no la cierra', () => {
  const f = fondo(true);
  assert.equal(clicBloqueado(f, f), true);
  assert.equal(clicBloqueado(f, boton), true);
});
test('ventana sin cuadros: solo cierra si el clic empezó en el fondo', () => {
  const f = fondo(false);
  assert.equal(clicBloqueado(f, f), false);
  assert.equal(clicBloqueado(f, boton), true);
});
test('los botones y productos siguen funcionando', () => {
  assert.equal(clicBloqueado(boton, boton), false);
});
