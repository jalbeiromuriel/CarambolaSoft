// src/components/CancelarCuenta.jsx — Ventana «Cancelar sin cobrar»: qué se cancela, motivo, productos y PIN de Admin.
import { useState } from 'react';
import { MOTIVOS_CANCELAR, tieneProductos, faltaParaCancelar } from '../cuenta/cancelar.js';
import { PinAdmin } from '../screens/Auth.jsx';

const fmt = (n) => '$' + Math.round(n ?? 0).toLocaleString('es-CO');

export default function CancelarCuenta({ cuenta, grupo, pedidos, valorDe, tiempoTexto, cerrar, confirmar }) {
  const varias = grupo.length > 1;
  const [todas, setTodas] = useState(false);
  const [motivo, setMotivo] = useState(''); const [vuelve, setVuelve] = useState(null);
  const [error, setError] = useState(''); const [pin, setPin] = useState(false); const [ocupado, setOcupado] = useState(false);
  const cuentas = todas || !varias ? grupo : [cuenta];
  const hayProductos = tieneProductos(cuentas.map((c) => c.Id), pedidos);
  const valor = cuentas.reduce((t, c) => t + valorDe(c, cuentas.length === grupo.length), 0);
  const elegir = (m) => { setMotivo(m.t); setVuelve(m.vuelve); setError(''); };
  function seguir() {
    const f = faltaParaCancelar({ motivo, vuelve, hayProductos });
    if (f) { setError(f); return; }
    setPin(true);
  }
  return (
    <div className="pn-velo alto" onClick={(e) => e.target === e.currentTarget && !ocupado && cerrar()}>
      <div className="pn-modal cb cc">
        <h3>✕ Cancelar sin cobrar · {cuenta.NombreLibre}</h3>
        {varias && (<>
          <div className="cb-lab">¿Qué vas a cancelar?</div>
          <div className="cb-quien">
            <button className={!todas ? 'on' : ''} onClick={() => setTodas(false)}>Solo esta cuenta</button>
            <button className={todas ? 'on' : ''} onClick={() => setTodas(true)}>Toda la mesa ({grupo.length} cuentas)</button>
          </div>
        </>)}
        <div className="cb-tot rojo">{fmt(valor)}</div>
        <div className="cb-tl">SE DEJA DE COBRAR{cuentas.length === grupo.length && tiempoTexto ? ` · ⏱ ${tiempoTexto}` : ''}</div>
        <div className="cb-lab">Motivo</div>
        <div className="cb-quien">{MOTIVOS_CANCELAR.map((m) => <button key={m.t} className={motivo === m.t ? 'on' : ''} aria-pressed={motivo === m.t} onClick={() => elegir(m)}>{m.t}</button>)}</div>
        {hayProductos && (<>
          <div className="cb-lab">¿Qué pasa con los productos?</div>
          <div className="cb-quien">
            <button className={vuelve === true ? 'on' : ''} onClick={() => { setVuelve(true); setError(''); }}>↩ Vuelven al inventario</button>
            <button className={vuelve === false ? 'on' : ''} onClick={() => { setVuelve(false); setError(''); }}>🍺 Ya se consumieron</button>
          </div>
        </>)}
        <p className="au-nota">No entra plata a la caja. Queda anotado en el cierre con el motivo y quién lo autorizó.</p>
        {error && <div className="pn-err">{error}</div>}
        <div className="pn-acc"><button className="no" disabled={ocupado} onClick={cerrar}>VOLVER</button>
          <button className="si" disabled={ocupado} onClick={seguir}>✕ CANCELAR SIN COBRAR</button></div>
      </div>
      {pin && <PinAdmin motivo={`Un Admin digita su PIN para cancelar ${fmt(valor)} sin cobrar.`} cancelar={() => setPin(false)}
        ok={async (a) => { setPin(false); setOcupado(true); try { await confirmar({ cuentas, motivo, vuelve: hayProductos ? vuelve : false, autorizo: a }); } catch (e) { setError(`No se canceló: ${e.message ?? e}`); setOcupado(false); } }} />}
    </div>
  );
}
