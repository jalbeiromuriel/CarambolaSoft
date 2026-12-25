// src/components/BuscarProducto.jsx — Un solo campo: se escribe parte del nombre y se elige de lo que va saliendo (clic, o flechas y Enter).
import { useState, useEffect, useRef } from 'react';
import { buscarProductos } from '../cuenta/catalogo.js';
import './BuscarProducto.css';

export default function BuscarProducto({ productos, elegido, elegir, detalle }) {
  const [q, setQ] = useState(''); const [k, setK] = useState(0);
  const caja = useRef(null), lista = useRef(null);
  const l = buscarProductos(productos, q);
  useEffect(() => { if (!elegido) caja.current?.focus(); }, [elegido]);
  useEffect(() => { lista.current?.children[k]?.scrollIntoView({ block: 'nearest' }); }, [k]);
  const tomar = (p) => { setQ(''); setK(0); elegir(p); };
  function tecla(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setK((x) => Math.min(x + 1, l.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setK((x) => Math.max(x - 1, 0)); }
    else if (e.key === 'Enter' && l[k]) { e.preventDefault(); tomar(l[k]); }
  }
  if (elegido) return (
    <div className="bp-ok"><div><b>{elegido.Nombre}</b><small>{detalle?.(elegido)}</small></div><button type="button" onClick={() => elegir(null)}>Cambiar</button></div>
  );
  return (
    <div className="bp">
      <input type="search" ref={caja} value={q} placeholder="Escribe parte del nombre: aguila, ron, papas..." autoComplete="off" aria-label="Buscar producto" onChange={(e) => { setQ(e.target.value); setK(0); }} onKeyDown={tecla} />
      {q.trim() && (l.length
        ? <div className="bp-l" ref={lista}>{l.map((p, i) => <button type="button" key={p.Id} className={i === k ? 'on' : ''} onMouseEnter={() => setK(i)} onClick={() => tomar(p)}><span>{p.Nombre}</span><small>{detalle?.(p)}</small></button>)}</div>
        : <div className="bp-nada">Ningún producto se llama así. Si es nuevo, créalo con «+ Nuevo».</div>)}
    </div>
  );
}
