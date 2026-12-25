// src/ui/ventanas.js — que un descuido con el mouse no cierre una ventana y se pierda lo escrito.
// Las ventanas se cierran al hacer clic en su fondo oscuro. El navegador también cuenta como "clic en el fondo"
// presionar dentro de un cuadro de texto y soltar por fuera. Aquí se filtra antes de que llegue a React:
//   · ventana con cuadros para escribir: el fondo no la cierra nunca (solo sus botones).
//   · las demás: solo si el clic empezó Y terminó en el fondo.

export const FONDOS = '.pn-velo, .ca-modal, .ct-modal, .ct-selector';
const CUADROS = 'input:not([type=checkbox]):not([type=file]), textarea, select';

/** ¿Este clic se debe ignorar? `inicio` es el elemento donde se presionó el mouse. */
export function clicBloqueado(destino, inicio) {
  if (!destino?.matches?.(FONDOS)) return false;      // clic normal en un botón, producto, etc.
  return inicio !== destino || Boolean(destino.querySelector(CUADROS));
}

export function protegerVentanas(doc = document) {
  let inicio = null;
  doc.addEventListener('pointerdown', (e) => { inicio = e.target; }, true);
  doc.addEventListener('click', (e) => { if (clicBloqueado(e.target, inicio)) e.stopPropagation(); }, true);
}
