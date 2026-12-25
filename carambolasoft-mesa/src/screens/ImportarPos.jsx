// src/screens/ImportarPos.jsx — Importar desde el POS (solo Admin): elige el backup, ve la vista previa y confirma.
import { useState } from 'react';
import { validarBackup, planImportacion } from '../cuenta/importarPos.js';
import { datosExistentes, aplicarImportacion } from '../cuenta/importarPosDb.js';
import { exportarTodo, descargar } from '../db/respaldo.js';
import { nombreArchivo } from '../db/respaldoLogica.js';
import './Panel.css';
import './Caja.css';

const fmt = (n) => '$' + Math.round(n ?? 0).toLocaleString('es-CO');

const Lista = ({ titulo, filas, color = '#cbd0dc', abierta = false }) => (
  <details open={abierta} className="cj-nota" style={{ margin: '8px 0' }}><summary style={{ cursor: 'pointer', color }}>{titulo}</summary>
    <div style={{ maxHeight: 150, overflow: 'auto', padding: '6px 0 0 16px' }}>{filas.map((x, i) => <div key={i}>{x}</div>)}</div></details>
);

export default function ImportarPos({ cerrar, listo }) {
  const [plan, setPlan] = useState(null); const [archivo, setArchivo] = useState(''); const [error, setError] = useState(''); const [ocupado, setOcupado] = useState(false);
  const [sel, setSel] = useState({ productos: true, clientes: true, fiados: true });
  async function elegir(e) {
    const f = e.target.files?.[0]; if (!f) return;
    setError(''); setPlan(null); setArchivo(f.name);
    try {
      const b = JSON.parse(await f.text()); const err = validarBackup(b);
      if (err) { setError(err); return; }
      setPlan(planImportacion(b, await datosExistentes()));
    } catch { setError('No pude leer el archivo. ¿Es el .json que descarga el POS?'); }
  }
  async function importar() {
    setOcupado(true);
    try {
      const p = { ...plan, productos: sel.productos ? plan.productos : [], clientes: sel.clientes || sel.fiados ? plan.clientes : [], fiados: sel.fiados ? plan.fiados : [], fiadosBajan: sel.fiados ? plan.fiadosBajan : [], ultimoNumero: sel.fiados ? plan.ultimoNumero : 0 };
      const copia = await exportarTodo(); descargar(copia, nombreArchivo());   // red de seguridad: así estaba todo antes de importar
      await aplicarImportacion(p); listo(`Importado: ${p.productos.length} productos · ${p.clientes.length} clientes · ${p.fiados.length} fiados nuevos · ${p.fiadosBajan.length} actualizados ✓`);
    } catch (e) { setError(`Falló la importación: ${e.message}`); setOcupado(false); }
  }
  const r = plan?.resumen;
  const Ck = ({ k, t }) => <label className="cj-ck" style={{ display: 'flex', gap: 8, alignItems: 'center', letterSpacing: 0, textTransform: 'none', fontSize: 13, color: '#cbd0dc', margin: '6px 0' }}><input type="checkbox" style={{ width: 'auto' }} checked={sel[k]} onChange={(e) => setSel({ ...sel, [k]: e.target.checked })} />{t}</label>;
  return (
    <div className="pn-velo" onClick={(e) => e.target === e.currentTarget && !ocupado && cerrar()}>
      <div className="pn-modal cj-mod" style={{ width: 'min(620px,100%)' }}>
        <h3>📂 Importar desde el POS</h3>
        <p className="cj-nota">Elige el archivo <b>MeroParche_backup_….json</b>. Solo se leen inventario, clientes y fiados pendientes.</p>
        <input type="file" accept=".json,application/json" onChange={elegir} />
        {archivo && !plan && !error && <p className="cj-nota">Leyendo {archivo}…</p>}
        {error && <div className="pn-err">{error}</div>}
        {plan && <>
          <div className="cj-g2" style={{ gridTemplateColumns: 'repeat(3,1fr)', marginTop: 12 }}>
            <div className="cj-card"><small className="cj-nota">PRODUCTOS</small><b style={{ display: 'block', fontSize: 22, color: '#4ade80' }}>{r.productos}</b><span className="cj-nota">{r.productosNuevos} nuevos · {r.productosActualizan} se actualizan</span></div>
            <div className="cj-card"><small className="cj-nota">CLIENTES</small><b style={{ display: 'block', fontSize: 22, color: '#4ade80' }}>{r.clientes}</b><span className="cj-nota">{r.clientesUnidos ? `${r.clientesUnidos} repetido${r.clientesUnidos > 1 ? 's' : ''} unido${r.clientesUnidos > 1 ? 's' : ''}` : 'sin repetidos'}</span></div>
            <div className="cj-card"><small className="cj-nota">FIADOS QUE ENTRAN</small><b style={{ display: 'block', fontSize: 22, color: '#f5c04a' }}>{fmt(r.fiadoTotal)}</b><span className="cj-nota">{r.fiados} facturas · {r.fiadoClientes} clientes</span></div>
          </div>
          <Ck k="productos" t="Productos y categorías (los sueltos y copas quedan ligados a su envase)" />
          <Ck k="clientes" t="Clientes (nombre y apodo)" />
          <Ck k="fiados" t="Fiados pendientes con su saldo, factura original y lo ya abonado" />
          {plan.fiadosBajan.length > 0 && <Lista color="#4ade80" titulo={`✓ ${plan.fiadosBajan.length} fiado(s) que ya estaban aquí se pagaron o abonaron en el POS: bajan ${fmt(r.baja)}`} filas={plan.fiadosBajan.map((x) => `${x.numero} · ${x.nombre}: ${fmt(x.aqui)} → ${fmt(x.pos)}`)} />}
          {plan.conflictos.length > 0 && <Lista color="#fb7185" abierta titulo={`⚠️ ${plan.conflictos.length} fiado(s) NO se tocan: aquí ya hubo abonos o el saldo no concuerda. Revísalos a mano`} filas={plan.conflictos.map((x) => `${x.numero} · ${x.nombre}: aquí ${fmt(x.aqui)} · POS ${fmt(x.pos)}`)} />}
          {plan.renombrados.length > 0 && <Lista titulo={`${plan.renombrados.length} producto(s) con nombre corregido aquí: se respeta tu nombre`} filas={plan.renombrados.map((x) => `${x.pos} → ${x.aqui}`)} />}
          {plan.mismoCodigo.length > 0 && <Lista color="#f5c04a" abierta titulo={`${plan.mismoCodigo.length} producto(s) se crean aparte: mismo código, nombre muy distinto`} filas={plan.mismoCodigo.map((x) => `${x.codigo}: POS «${x.pos}» · aquí «${x.aqui}»`)} />}
          {r.nombresNuevos.length > 0 && r.productosActualizan > 0 && <Lista titulo={`${r.nombresNuevos.length} producto(s) nuevos: revisa que no sean repetidos con otro nombre`} filas={r.nombresNuevos} />}
          <p className="cj-nota">El precio, el costo y el stock quedan como en el POS. Antes de importar se descarga un respaldo de lo que hay aquí.</p>
          {r.sinCliente.length > 0 && <div className="cj-nota" style={{ color: '#f5c04a' }}>⚠️ {r.sinCliente.length} fiado(s) sin cliente identificable no se importan: {[...new Set(r.sinCliente)].slice(0, 4).join(', ')}</div>}
          <p className="cj-nota">Omitidos: {plan.omitidos.join(', ') || 'ninguno'}. No se importan ventas, cierres, gastos, máquinas ni datos de pago. Los fiados importados no cuentan como ventas nuevas. La próxima factura continúa en F-{String((plan.ultimoNumero || 0) + 1).padStart(4, '0')}. Si importas dos veces no se duplica.</p>
        </>}
        <div className="cj-acc"><button onClick={cerrar} disabled={ocupado}>Cancelar</button><button className="g" disabled={!plan || ocupado || (!sel.productos && !sel.clientes && !sel.fiados)} onClick={importar}>{ocupado ? 'Importando…' : 'Importar ahora'}</button></div>
      </div>
    </div>
  );
}
