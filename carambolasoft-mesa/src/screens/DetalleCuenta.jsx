// src/screens/DetalleCuenta.jsx
// Mesa y cuenta — réplica mejorada del POS v6.28: cuentas de la mesa, catálogo por categoría (emoji + color),
// comanda con hora y −/+, resumen por categoría, taxímetro por chico en billar. El cobro (modal) se rediseña en su fase.
import { useState, useEffect, useCallback, useRef } from 'react';
import { put, get, getAll, porIndice } from '../db/repository.js';
import Encabezado from '../components/Encabezado.jsx';
import SelectorCliente, { personasDe, sumarVisita } from '../components/SelectorCliente.jsx';
import { precioVigente, disponible } from '../cuenta/inventario.js';
import { descontarStock, devolverStock } from '../cuenta/inventarioDb.js';
import { categoriaDe, categoriasVisibles, filtrar, masVendidos, loDeSiempre, resumenPorCategoria, colorTiempo } from '../cuenta/catalogo.js';
import { msJugados, msChicoActual, estaCorriendo, iniciarChico, terminarChico, repartirChico, tarifaDe, tiemposMesa, duracionMin, hms } from '../cuenta/tiempo.js';
import { METODOS, METODOS_TODOS, planCobro } from '../cuenta/cobro.js';
import { grupoDe } from '../cuenta/grupos.js';
import { estadoReloj, marcadaPorDefecto, mmss, PRODUCTO_LIBRE_ID } from '../cuenta/garita.js';
import { agregarPersona, cobrarAviso, cerrarReloj } from '../cuenta/garitaDb.js';
import { datosFactura, datosFacturas, leerCuentasPago } from '../cuenta/fiadosDb.js';
import { repartirSubtotales } from '../cuenta/dividir.js';
import DividirCobro from '../components/DividirCobro.jsx';
import PierdePaga from '../components/PierdePaga.jsx';
import { jugadoresDeMesa, preseleccion } from '../cuenta/pierdePaga.js';
import { leerAlineaciones, leerPerdedores, guardarPerdedores, listarClientes, perdedoresEnJuego, cerrarPartidasMesa } from '../marcador/datos.js';
import PasarSaldo from '../components/PasarSaldo.jsx';
import CancelarCuenta from '../components/CancelarCuenta.jsx';
import { cancelarCuentas } from '../cuenta/cancelarDb.js';
import NombreCuenta, { partesNombre } from '../components/NombreCuenta.jsx';
import { revisarAperturas, cuentaQueChoca } from '../cuenta/nombres.js';
import { planTraspaso, lineaSaldo, esLineaSaldo, saldoTraspasado } from '../cuenta/traspaso.js';
import { useSesion } from '../components/Sesion.jsx';
import BotonComprobante from '../components/BotonComprobante.jsx';
import { esDigital, textoComprobante } from '../cuenta/comprobante.js';
import { PinAdmin } from './Auth.jsx';
import { esAdmin } from '../cuenta/auth.js';
import { HojaReciboCuenta } from '../informes/Hoja.jsx';
import { reciboCuenta, textoReciboCuenta } from '../informes/datos.js';
import './Panel.css';
import './Mesa.css';

const fmt = (n) => '$' + Math.round(n).toLocaleString('es-CO');
const horaDe = (iso) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }) : '');

export default function DetalleCuenta({ cuentaId, volver }) {
  const [activaId, setActivaId] = useState(cuentaId);
  const [grupo, setGrupo] = useState([]);
  const [todasCuentas, setTodasCuentas] = useState([]);
  const [pedidos, setPedidos] = useState([]);
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [cliente, setCliente] = useState(null);
  const [deuda, setDeuda] = useState(0);
  const [filtro, setFiltro] = useState('todos');
  const [q, setQ] = useState('');
  const [cobro, setCobro] = useState(null);
  const [recibo, setRecibo] = useState(null);
  const [retirar, setRetirar] = useState(false); // quitar de la mesa a alguien que no jugó
  const [cierre, setCierre] = useState(false); // "Cerrar mesa" con cuentas sin cobrar
  const [nueva, setNueva] = useState(null);   // { sel, creando, error }
  const [vincular, setVincular] = useState(null); // { sel, creando, error } — ligar un cliente a la cuenta abierta
  const [reloj, setReloj] = useState(null);
  const [avisoSel, setAvisoSel] = useState(null); // { ids:Set } — modal de cobro de la hora
  const [descartado, setDescartado] = useState(0); // Cobros del aviso que se dejó para después
  const { usuario } = useSesion();
  const [carro, setCarro] = useState({ abierto: false, fijo: false }); // carrito: la cuenta del cliente; se oculta solo a los 6 s
  const carroT = useRef(null);
  // Barra del taxímetro y fila de cuentas/buscador fijas al hacer scroll: la fila se pega justo debajo de la barra.
  const barraRef = useRef(null);
  const [altoBarra, setAltoBarra] = useState(0);
  useEffect(() => {
    const el = barraRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setAltoBarra(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  });
  const [verMesa, setVerMesa] = useState(false); // carrito: false = la cuenta activa · true = toda la mesa (total parcial)
  const [finChico, setFinChico] = useState(null); // { modo, destinoId } — cómo se cobra el chico que termina
  const [dividir, setDividir] = useState(false); // dividir la cuenta entre varios pagadores
  const [pierde, setPierde] = useState(null);    // Pierde y Paga: { mesa, jugadores, marcados } — terminar chico en billar
  const [pasar, setPasar] = useState(false);     // "Pasar saldo a…": el resto de la cuenta pasa a la cuenta de un amigo
  const [cancelar, setCancelar] = useState(false); // «Cancelar sin cobrar» (cuenta o mesa entera)
  const [pidePin, setPidePin] = useState(null); // { luego } — un Admin autoriza (fiar siendo Empleado)
  const [aviso, setAviso] = useState('');
  const [ahora, setAhora] = useState(Date.now());
  const avisoT = useRef(null);

  const decir = (t) => { setAviso(t); clearTimeout(avisoT.current); avisoT.current = setTimeout(() => setAviso(''), 2800); };

  const cargar = useCallback(async () => {
    const base = await get('CUENTAS', cuentaId);
    const abiertas = await porIndice('CUENTAS', 'porEstado', 'ABIERTA');
    const todas = await getAll('CUENTAS');
    setTodasCuentas(todas);
    setGrupo(base ? abiertas.filter((c) => grupoDe(c) === grupoDe(base)).sort((a, b) => (a.HoraApertura ?? '').localeCompare(b.HoraApertura ?? '')) : []);   // en el orden en que se abrieron
    setReloj(base?.GaritaRelojId ? (await get('GARITAS_RELOJ', base.GaritaRelojId)) ?? null : null);
    setPedidos(await getAll('PEDIDOS_CUENTAS'));
    setProductos((await getAll('PRODUCTOS')).filter((p) => p.Activo !== false));
    setCategorias(await getAll('CATEGORIAS'));
  }, [cuentaId]);

  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => () => clearTimeout(carroT.current), []);
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 1000); return () => clearInterval(t); }, []);

  const cuenta = grupo.find((c) => c.Id === activaId) ?? grupo[0];

  // Cliente de la cuenta activa (apodo, ⭐) y lo que debe en fiado
  useEffect(() => {
    let vivo = true;
    (async () => {
      if (!cuenta?.ClienteId) { setCliente(null); setDeuda(0); return; }
      const cli = await get('CLIENTES', cuenta.ClienteId);
      const suyas = new Set(todasCuentas.filter((c) => c.ClienteId === cuenta.ClienteId).map((c) => c.Id));
      const d = (await getAll('FACTURAS')).filter((f) => suyas.has(f.CuentaId)).reduce((t, f) => t + (f.TotalPendienteFiado ?? 0), 0);
      if (vivo) { setCliente(cli ?? null); setDeuda(d); }
    })();
    return () => { vivo = false; };
  }, [cuenta?.Id, cuenta?.ClienteId, todasCuentas]);

  const er = reloj ? estadoReloj(reloj, ahora) : null;
  // Al llegar el aviso se abre solo el modal de cobro (marcados: todos menos los recién llegados)
  useEffect(() => {
    if (er?.enAviso && !avisoSel && descartado !== reloj.Cobros && grupo.length) {
      setAvisoSel({ ids: new Set(grupo.filter((c) => marcadaPorDefecto(c)).map((c) => c.Id)) });
    }
  }, [er?.enAviso, reloj?.Cobros, grupo.length]); // eslint-disable-line

  if (!cuenta) return null;
  const esGarita = cuenta.TipoCuenta === 'GARITA';

  const entregadosDe = (c) => pedidos.filter((p) => p.CuentaId === c.Id && p.EstadoPedido === 'ENTREGADO');
  const consumoDe = (c) => entregadosDe(c).reduce((t, p) => t + p.PrecioUnitarioHist * p.Cantidad, 0);
  const tiempos = tiemposMesa(grupo, ahora);   // tiempo por cuenta, con el total de la mesa subido al siguiente $100
  const tiempoDeC = (c) => tiempos[grupo.findIndex((x) => x.Id === c.Id)] ?? 0;
  const totalDe = (c) => consumoDe(c) + tiempoDeC(c);

  const entregados = entregadosDe(cuenta);
  const subTiempo = tiempoDeC(cuenta);
  const total = subTiempo + consumoDe(cuenta);
  const tiempoMesa = tiempos.reduce((t, x) => t + x, 0);
  const totalMesa = grupo.reduce((t, c) => t + totalDe(c), 0);
  const soloTotal = tiempoMesa === totalMesa;   // sin consumo: el tiempo y el total son lo mismo, se muestra uno solo
  // Lo que se está cobrando: la cuenta activa, o toda la mesa cuando paga una sola persona
  const cuentasCobro = cobro?.mesa ? grupo.filter((c) => totalDe(c) > 0) : [cuenta];
  const pagador = (cobro?.mesa && grupo.find((c) => c.Id === cobro.pagadorId)) || cuenta;
  const pedidosCobro = cuentasCobro.flatMap(entregadosDe);
  const subTiempoC = cuentasCobro.reduce((t, c) => t + tiempoDeC(c), 0);
  const totalC = cuentasCobro.reduce((t, c) => t + totalDe(c), 0);
  const resumenC = resumenPorCategoria(pedidosCobro.filter((p) => !esLineaSaldo(p)), productos, categorias);
  const saldoC = saldoTraspasado(pedidosCobro);   // saldos de otras cuentas que llegan a esta: se cobran, pero no son venta nueva
  const esBillar = cuenta.TipoCuenta === 'BILLAR';
  const taxi = esBillar ? grupo.find((c) => c.TarifaPorHora > 0) ?? null : null;   // el reloj es de la mesa: lo lleva la cuenta que lo inició, pero se ve y se maneja desde cualquiera
  const resumen = resumenPorCategoria(entregados.filter((p) => !esLineaSaldo(p)), productos, categorias);
  const resumenMesa = resumenPorCategoria(grupo.flatMap(entregadosDe).filter((p) => !esLineaSaldo(p)), productos, categorias);   // todos los productos de la mesa, sumados
  const saldoRecibido = saldoTraspasado(entregados);
  const chicoCorre = !!(esBillar && taxi && estaCorriendo(taxi));   // con el chico corriendo no se sabe la deuda: no se pasa saldo

  // ── Catálogo
  const cantidadEn = (id) => entregados.filter((p) => p.ProductoId === id).reduce((t, p) => t + p.Cantidad, 0);
  const idsVendidos = masVendidos(pedidos);
  const idsSiempre = loDeSiempre(pedidos, todasCuentas, cuenta.ClienteId, cuenta.Id);
  const claves = categoriasVisibles(productos, categorias); // las del POS siempre, aunque aún no tengan productos

  let lista = productos;
  if (filtro === 'vendidos') lista = idsVendidos.map((id) => productos.find((p) => p.Id === id)).filter(Boolean);
  else if (filtro === 'siempre') lista = idsSiempre.map((id) => productos.find((p) => p.Id === id)).filter(Boolean);
  else if (filtro === 'fav') lista = productos.filter((p) => p.Favorito);
  else if (filtro !== 'todos') lista = productos.filter((p) => categoriaDe(p, categorias).clave === filtro);
  lista = filtrar(lista.filter((p) => !/garita/i.test(p.Nombre) && p.Id !== PRODUCTO_LIBRE_ID), q); // la garita se cobra con ＋ Persona y el aviso, no desde el catálogo

  // ── Pedidos (espejo local del trigger: el stock baja al entregar)
  const SEG_CARRITO = 6000;
  function mostrarCarro() {   // abre el carrito y reinicia la cuenta regresiva para ocultarlo
    clearTimeout(carroT.current);
    setCarro((c) => ({ ...c, abierto: true }));
    carroT.current = setTimeout(() => setCarro((c) => (c.fijo ? c : { ...c, abierto: false })), SEG_CARRITO);
  }
  const alternarCarro = () => (carro.abierto ? (clearTimeout(carroT.current), setCarro((c) => ({ ...c, abierto: false }))) : mostrarCarro());
  const fijarCarro = () => { clearTimeout(carroT.current); setCarro((c) => ({ abierto: true, fijo: !c.fijo })); if (carro.fijo) mostrarCarro(); };

  async function agregar(prod) {
    mostrarCarro();
    const controla = prod.ControlaStock !== false;
    if (controla && disponible(prod, productos.find((x) => x.Id === prod.Fraccion?.OrigenId)) <= 0) { decir(`Sin stock: ${prod.Nombre}`); return; }
    const existente = entregados.find((p) => p.ProductoId === prod.Id);
    if (existente) {
      // Al AGREGAR, la hora pasa a la de ahora (el renglón sube). Al quitar con «−» la hora no cambia.
      await put('PEDIDOS_CUENTAS', { ...existente, Cantidad: existente.Cantidad + 1, FechaHora: new Date().toISOString() });
    } else {
      await put('PEDIDOS_CUENTAS', {
        CuentaId: cuenta.Id, ProductoId: prod.Id, Cantidad: 1,
        PrecioUnitarioHist: precioVigente(prod),     // precio congelado al pedir (promo si está activa)
        CostoCompraHist: prod.CostoCompra ?? 0,      // P&L histórico real
        CategoriaConsumo: prod.CategoriaConsumo ?? 'OTROS',
        EstadoPedido: 'ENTREGADO', FechaHora: new Date().toISOString(),
      });
    }
    if (controla) { const ab = await descontarStock(prod, 1); if (ab) decir(`🍾 Abierto un envase de ${productos.find((x) => x.Id === prod.Fraccion.OrigenId)?.Nombre ?? 'origen'}`); }
    await cargar();
  }

  // Quitar una unidad: a 0 queda CANCELADO (nunca borrado) y el stock vuelve
  async function quitar(pedido) {
    mostrarCarro();
    const prod = productos.find((p) => p.Id === pedido.ProductoId);
    await put('PEDIDOS_CUENTAS', pedido.Cantidad > 1
      ? { ...pedido, Cantidad: pedido.Cantidad - 1 }
      : { ...pedido, EstadoPedido: 'CANCELADO' });
    if (prod && prod.ControlaStock !== false) await devolverStock(prod, 1);
    await cargar();
  }

  // Retirar a quien abrió pero no jugó: sus pedidos quedan CANCELADOS (el stock vuelve) y su cuenta CANCELADA; nunca se borra
  async function retirarCuenta() {
    const prods = entregadosDe(cuenta);
    for (const pe of prods) {
      await put('PEDIDOS_CUENTAS', { ...pe, EstadoPedido: 'CANCELADO' });
      const pr = productos.find((p) => p.Id === pe.ProductoId);
      if (pr && pr.ControlaStock !== false) await devolverStock(pr, pe.Cantidad);
    }
    await put('CUENTAS', { ...cuenta, Estado: 'CANCELADA', HoraCierre: new Date().toISOString() });
    const quedan = grupo.filter((c) => c.Id !== cuenta.Id);
    setRetirar(false); setActivaId(quedan[0].Id); decir(`${cuenta.NombreLibre} retirado ✓`); await cargar();
  }

  async function favorito(prod) {
    await put('PRODUCTOS', { ...prod, Favorito: !prod.Favorito });
    decir(prod.Favorito ? `Quitado de favoritos: ${prod.Nombre}` : `En favoritos: ${prod.Nombre}`);
    await cargar();
  }

  // ── Taxímetro por chico
  async function cambiarChico() {
    if (!taxi) return;
    // Billar · Pierde y Paga (2026-11-24): al terminar el chico la barra marca quién perdió y se le cobra todo el chico.
    if (esBillar && estaCorriendo(taxi) && cuenta.MesaId) {
      const [alineaciones, clientes, finalizados, enJuego, mesa] = await Promise.all([leerAlineaciones(), listarClientes(), leerPerdedores(cuenta.MesaId), perdedoresEnJuego(cuenta.MesaId), get('MESAS_BILLAR', cuenta.MesaId)]);
      // Quién paga: lo que dejó el Contador al «Finalizar»; si no lo finalizaron, el marcador que va en juego.
      const perdedores = finalizados.length ? finalizados : enJuego;
      const jugadores = jugadoresDeMesa(alineaciones[cuenta.MesaId] ?? [], clientes);
      setPierde({ mesa: mesa ? `Mesa ${mesa.Numero}` : 'Mesa', jugadores, marcados: preseleccion(jugadores, perdedores) });
      return;
    }
    if (estaCorriendo(taxi) && grupo.length > 1) { setFinChico({ modo: 'dividir', destinoId: cuenta.Id }); return; }   // con varias cuentas pregunta cómo se cobra, como el POS
    await put('CUENTAS', estaCorriendo(taxi) ? terminarChico(taxi) : iniciarChico(taxi));
    await cargar();
  }
  // Pierde y Paga: detiene el reloj, pone la cuenta del tiempo a nombre del perdedor y abre el cobro de TODA la mesa.
  // En pareja abre «Dividir» con los dos, mitad y mitad. Al cobrar, la mesa sigue abierta con una cuenta nueva en cero.
  async function cobrarPierdePaga(plan, seleccion) {
    const antes = { Id: taxi.Id, NombreLibre: taxi.NombreLibre, ClienteId: taxi.ClienteId ?? null };
    await put('CUENTAS', { ...terminarChico(taxi), ...(plan ? { NombreLibre: plan.nombre, ClienteId: plan.pareja ? null : plan.clienteId } : {}) });
    await cargar();
    const mesa = pierde.mesa;
    setPierde(null);
    setActivaId(taxi.Id);
    setCobro({ metodo: 'EFECTIVO', mixto: false, metodo1: 'EFECTIVO', metodo2: 'NEQUI', monto1: 0, pago: 0, mesa: true, pagadorId: taxi.Id,
      pierdePaga: { antes, mesa, tarifa: taxi.TarifaPorHora, pareja: plan?.pareja ? seleccion.map((j) => ({ nombre: j.corto, clienteId: j.clienteId })) : null } });
    if (plan?.pareja) setDividir(true);
  }
  // Cancelar el cobro de Pierde y Paga: la cuenta vuelve a su nombre (el reloj queda detenido; ▶ Iniciar lo reanuda).
  async function cancelarCobro() {
    const pp = cobro?.pierdePaga;
    setCobro(null); setDividir(false);
    if (pp) { const c = await get('CUENTAS', pp.antes.Id); if (c) await put('CUENTAS', { ...c, NombreLibre: pp.antes.NombreLibre, ClienteId: pp.antes.ClienteId }); await cargar(); }
  }

  async function confirmarFinChico() {
    for (const c of repartirChico(grupo, taxi, finChico, Date.now())) await put('CUENTAS', c);
    const luego = finChico.luego;
    setFinChico(null);
    await cargar();
    if (luego) luego();
  }

  // ── Cuentas de la mesa
  async function crearCuenta() {
    const personas = personasDe(nueva.sel, true);
    if (personas.length === 0) { setNueva({ ...nueva, error: 'Marca un cliente o escribe un nombre.' }); return; }
    const rev = revisarAperturas(todasCuentas.filter((c) => c.Estado === 'ABIERTA'), personas, cuenta.TipoCuenta);
    if (rev.error) { setNueva({ ...nueva, error: rev.error }); return; }
    const creadas = [];
    for (const [i, x] of personas.entries()) {
      if (esGarita) { creadas.push(await agregarPersona(cuenta.GaritaRelojId, x)); continue; }
      creadas.push(await put('CUENTAS', {
        TipoCuenta: cuenta.TipoCuenta, MesaId: cuenta.MesaId ?? null, GrupoMesaId: cuenta.MesaId ? null : grupoDe(cuenta), // las cuentas viejas sin grupo usan su propio Id
        ClienteId: x.cliente?.Id ?? null, NombreLibre: x.etiqueta,
        HoraApertura: new Date(Date.now() + i).toISOString(), HoraCierre: null, TarifaPorHora: null, Estado: 'ABIERTA',
      }));
    }
    for (const x of personas) await sumarVisita(x.cliente);
    setNueva(null); setActivaId(creadas[0].Id); await cargar();
  }

  async function cerrarMesa() {
    if (grupo.some((c) => totalDe(c) > 0)) { setCierre(true); return; } // quedan cuentas por cobrar: ofrece cobrar toda la mesa
    if (cuenta.GaritaRelojId) await cerrarReloj(cuenta.GaritaRelojId);
    for (const c of grupo) await put('CUENTAS', { ...c, Estado: 'CANCELADA', HoraCierre: new Date().toISOString() });
    if (cuenta.MesaId) {
      const mesa = await get('MESAS_BILLAR', cuenta.MesaId);
      if (mesa) await put('MESAS_BILLAR', { ...mesa, Estado: 'DISPONIBLE' });
    }
    volver();
  }

  // ── Cancelar sin cobrar (cuenta/cancelar.js): los clientes se fueron, se abrió por error… Con motivo y PIN; queda en el cierre.
  // El tiempo solo se pierde si se cancela la mesa entera; si quedan cuentas, el reloj sigue en la mesa.
  const valorCancelar = (c, mesaEntera) => (mesaEntera ? totalDe(c) : consumoDe(c));
  async function confirmarCancelar({ cuentas, motivo, vuelve, autorizo }) {
    const quedan = grupo.filter((c) => !cuentas.some((x) => x.Id === c.Id));
    await cancelarCuentas({ cuentas, quedan, pedidos, productos, valorDe: (c) => valorCancelar(c, !quedan.length), motivo, vuelve, usuario, autorizo });
    setCancelar(false);
    if (!quedan.length) { volver(); return; }
    setActivaId(quedan[0].Id); decir('Cuenta cancelada ✓ · queda en el cierre'); await cargar();
  }

  // ── Vincular cliente a la cuenta abierta (habilita fiado y ⭐ visitas)
  async function vincularCliente() {
    const c = vincular.sel.cliente;
    if (!c) { setVincular({ ...vincular, error: 'Elige un cliente o crea uno nuevo.' }); return; }
    const otra = cuentaQueChoca(todasCuentas.filter((x) => x.Estado === 'ABIERTA'), c.Id, cuenta.TipoCuenta, cuenta.Id);
    if (otra) { setVincular({ ...vincular, error: `Ese cliente ya tiene otra cuenta abierta (${otra.NombreLibre}). Cóbrale o pásale el saldo primero.` }); return; }
    await put('CUENTAS', { ...cuenta, ClienteId: c.Id });
    await sumarVisita(c);
    setVincular(null); decir(`Cuenta vinculada a ${c.Nombre} ✓`); await cargar();
  }

  // ── Cobro: las reglas viven en cuenta/cobro.js
  const abrirCobro = () => {
    // la cuenta que lleva el reloj no puede cobrarse sola con el chico sin repartir: primero se pregunta cómo se reparte el tiempo
    if (taxi && grupo.length > 1 && cuenta.Id === taxi.Id && estaCorriendo(taxi)) { setFinChico({ modo: 'dividir', destinoId: cuenta.Id, luego: abrirCobroDirecto }); return; }
    abrirCobroDirecto();
  };
  const abrirCobroDirecto = () => setCobro({ metodo: 'EFECTIVO', mixto: false, metodo1: 'EFECTIVO', metodo2: 'NEQUI', monto1: 0, pago: 0 });

  async function confirmarCobro() {
    const plan = planCobro({ ...cobro, total: totalC, tieneCliente: !!pagador.ClienteId });
    if (plan.error) { decir(plan.error); return; }
    const { met1, met2, m1, m2, pendienteFiado } = plan;
    const { mixto } = cobro;
    const suma = (f) => pedidosCobro.filter(f).reduce((t, p) => t + p.PrecioUnitarioHist * p.Cantidad, 0);
    await put('FACTURAS', {
      ...(await datosFactura()), CuentaId: pagador.Id, TurnoCajaId: pagador.TurnoCajaId ?? null, SubtotalTiempo: subTiempoC,
      ...(cobro.mesa ? { CuentasIncluidas: cuentasCobro.map((c) => c.Id) } : {}),
      SubtotalLicor: suma((p) => p.CategoriaConsumo === 'BEBIDAS_ALCOHOLICAS'),
      SubtotalSnacks: suma((p) => p.CategoriaConsumo === 'SNACKS'),
      SubtotalOtros: suma((p) => !['BEBIDAS_ALCOHOLICAS', 'SNACKS', 'TIEMPO', 'TRASPASO'].includes(p.CategoriaConsumo)),
      SubtotalTraspaso: saldoC,
      TotalPagar: totalC, TotalPendienteFiado: pendienteFiado, UsuarioId: usuario?.Id ?? null, AutorizoId: cobro.autorizoId ?? null,
      MetodoPago: met1, MetodoPagoSecundario: met2,
      MontoPrimario: mixto ? m1 : null, MontoSecundario: mixto ? m2 : null,
      EstadoPago: pendienteFiado > 0 ? 'FIADO' : 'PAGADO',
    });
    await terminarCobro(new Date().toISOString());
  }

  // Tras facturar: liquida las cuentas cobradas, libera la mesa y vuelve (lo comparten el cobro normal y el dividido)
  async function terminarCobro(ahoraIso) {
    // Al cobrar, un chico en curso se termina; en "toda la mesa" se liquidan todas las cuentas cobradas
    for (const c of cuentasCobro) await put('CUENTAS', { ...terminarChico(c), Estado: 'LIQUIDADA', HoraCierre: ahoraIso, ...(c.Id !== pagador.Id ? { PagadaPorCuentaId: pagador.Id } : {}) });
    if (cobro.mesa) for (const c of grupo.filter((x) => !cuentasCobro.some((y) => y.Id === x.Id))) await put('CUENTAS', { ...c, Estado: 'CANCELADA', HoraCierre: ahoraIso });
    const quedan = cobro.mesa ? [] : grupo.filter((c) => c.Id !== cuenta.Id);
    if (cobro.pierdePaga && cuenta.MesaId) {
      // Pierde y Paga: la mesa NO se libera. Queda una cuenta nueva en cero para el siguiente chico (los jugadores siguen cargados).
      const pp = cobro.pierdePaga;
      const nueva = await put('CUENTAS', {
        TipoCuenta: 'BILLAR', MesaId: cuenta.MesaId, ClienteId: null, NombreLibre: pp.mesa, HoraApertura: new Date().toISOString(),
        GrupoMesaId: null, HoraCierre: null, TarifaPorHora: pp.tarifa, MsAcumulados: 0, InicioChico: null, Estado: 'ABIERTA',
      });
      await guardarPerdedores(cuenta.MesaId, null);
      await cerrarPartidasMesa(cuenta.MesaId);   // el marcador del chico cobrado no pasa al siguiente
      setCobro(null); setDividir(false);
      setActivaId(nueva.Id); decir('Cobrado ✓ · listo el siguiente chico: dale ▶ Iniciar'); await cargar();
      return;
    }
    if (quedan.length === 0 && cuenta.MesaId) {
      const mesa = await get('MESAS_BILLAR', cuenta.MesaId);
      if (mesa) await put('MESAS_BILLAR', { ...mesa, Estado: 'DISPONIBLE' });
    }
    setCobro(null);
    if (quedan.length === 0) { if (cuenta.GaritaRelojId) await cerrarReloj(cuenta.GaritaRelojId); volver(); return; }
    setActivaId(quedan[0].Id); decir('Cobrado ✓'); await cargar();
  }

  // Dividir: una factura por pagador (cada uno con su método, o fiado a su nombre). La primera lleva las cuentas con sus pedidos
  // (el costo y las unidades cuentan una sola vez) y las demás se marcan como parte de esa venta.
  async function confirmarDivision(pagos) {
    const suma = (fn) => pedidosCobro.filter(fn).reduce((t, p) => t + p.PrecioUnitarioHist * p.Cantidad, 0);
    const sub = { SubtotalTiempo: subTiempoC, SubtotalLicor: suma((p) => p.CategoriaConsumo === 'BEBIDAS_ALCOHOLICAS'), SubtotalSnacks: suma((p) => p.CategoriaConsumo === 'SNACKS'),
      SubtotalOtros: suma((p) => !['BEBIDAS_ALCOHOLICAS', 'SNACKS', 'TIEMPO', 'TRASPASO'].includes(p.CategoriaConsumo)), SubtotalTraspaso: saldoC };
    const partes = repartirSubtotales(sub, pagos.map((p) => p.monto));
    const { Numeros, FechaHora } = await datosFacturas(pagos.length);
    let principalId = null;
    for (let i = 0; i < pagos.length; i++) {
      const p = pagos[i]; const fiado = p.metodo === 'FIADO';
      const quien = await put('CUENTAS', { TipoCuenta: pagador.TipoCuenta, MesaId: null, ClienteId: p.cliente?.Id ?? null, NombreLibre: p.nombre?.trim() || p.cliente?.Nombre || `Jugador ${i + 1}`,
        Estado: 'LIQUIDADA', HoraCierre: FechaHora, TurnoCajaId: pagador.TurnoCajaId ?? null, DivisionDeCuentaId: pagador.Id });
      const f = await put('FACTURAS', {
        Numero: Numeros[i], FechaHora, CuentaId: quien.Id, TurnoCajaId: pagador.TurnoCajaId ?? null, ...partes[i],
        ...(i === 0 ? { CuentasIncluidas: cuentasCobro.map((c) => c.Id) } : { DivisionDeFacturaId: principalId }),
        TotalPagar: p.monto, TotalPendienteFiado: fiado ? p.monto : 0, UsuarioId: usuario?.Id ?? null, AutorizoId: cobro?.autorizoId ?? null,
        MetodoPago: p.metodo, MetodoPagoSecundario: null, MontoPrimario: null, MontoSecundario: null, EstadoPago: fiado ? 'FIADO' : 'PAGADO',
      });
      if (i === 0) principalId = f.Id;
    }
    setDividir(false);
    await terminarCobro(FechaHora);
  }

  // ── Pasar saldo a… (cuenta/traspaso.js): se factura esta cuenta con lo que paga y el resto entra como una línea a la del amigo
  async function confirmarTraspaso({ paga, metodo, destinoId, nueva }) {
    const plan = planTraspaso({ total, paga, metodo, chicoCorriendo: chicoCorre, destinoId: nueva ? 'nueva' : destinoId, origenId: cuenta.Id });
    if (plan.error) return plan.error;
    let destino = nueva ? null : todasCuentas.find((c) => c.Id === destinoId && c.Estado === 'ABIERTA');
    if (!nueva && !destino) return 'Esa cuenta ya no está abierta. Elige otra.';
    if (nueva) {
      const rev = revisarAperturas(todasCuentas.filter((c) => c.Estado === 'ABIERTA' && c.Id !== cuenta.Id), [nueva], cuenta.TipoCuenta);
      if (rev.error) return rev.error;
      destino = await put('CUENTAS', {
        TipoCuenta: cuenta.TipoCuenta, MesaId: cuenta.MesaId ?? null, GrupoMesaId: cuenta.MesaId ? null : grupoDe(cuenta), GaritaRelojId: cuenta.GaritaRelojId ?? null,
        ClienteId: nueva.cliente?.Id ?? null, NombreLibre: nueva.etiqueta,
        HoraApertura: new Date().toISOString(), HoraCierre: null, TarifaPorHora: null, Estado: 'ABIERTA',
      });
      await sumarVisita(nueva.cliente);
    }
    const suma = (f) => entregados.filter(f).reduce((t, p) => t + p.PrecioUnitarioHist * p.Cantidad, 0);
    const datos = await datosFactura();
    const { met1, met2, m1, m2, saldo } = plan;
    const factura = await put('FACTURAS', {
      ...datos, CuentaId: cuenta.Id, TurnoCajaId: cuenta.TurnoCajaId ?? null, SubtotalTiempo: subTiempo,
      SubtotalLicor: suma((p) => p.CategoriaConsumo === 'BEBIDAS_ALCOHOLICAS'),
      SubtotalSnacks: suma((p) => p.CategoriaConsumo === 'SNACKS'),
      SubtotalOtros: suma((p) => !['BEBIDAS_ALCOHOLICAS', 'SNACKS', 'TIEMPO', 'TRASPASO'].includes(p.CategoriaConsumo)),
      SubtotalTraspaso: saldoRecibido,
      TotalPagar: total, TotalPendienteFiado: 0, UsuarioId: usuario?.Id ?? null, AutorizoId: null,
      MetodoPago: met1, MetodoPagoSecundario: met2, MontoPrimario: met2 ? m1 : null, MontoSecundario: met2 ? m2 : null,
      EstadoPago: 'PAGADO', TraspasoACuentaId: destino.Id,
    });
    await put('PEDIDOS_CUENTAS', lineaSaldo({ cuentaDestinoId: destino.Id, facturaId: factura.Id, numeroFactura: factura.Numero, nombreOrigen: cuenta.NombreLibre, saldo, fechaHora: datos.FechaHora }));
    await put('CUENTAS', { ...terminarChico(cuenta), Estado: 'LIQUIDADA', HoraCierre: datos.FechaHora, SaldoPasadoACuentaId: destino.Id });
    setPasar(false);
    const quedan = grupo.filter((c) => c.Id !== cuenta.Id);
    const aqui = nueva || grupoDe(destino) === grupoDe(cuenta);
    decir(`Saldo de ${fmt(saldo)} pasado a ${destino.NombreLibre} ✓`);
    if (aqui) { setActivaId(destino.Id); await cargar(); return ''; }
    if (quedan.length) { setActivaId(quedan[0].Id); await cargar(); return ''; }
    if (cuenta.MesaId) { const mesa = await get('MESAS_BILLAR', cuenta.MesaId); if (mesa) await put('MESAS_BILLAR', { ...mesa, Estado: 'DISPONIBLE' }); }
    if (cuenta.GaritaRelojId) await cerrarReloj(cuenta.GaritaRelojId);
    volver();
    return '';
  }

  // Quitar la línea de un saldo traspasado = perder esa plata: siempre con PIN de Admin
  async function quitarSaldo(p) {
    await put('PEDIDOS_CUENTAS', { ...p, EstadoPedido: 'CANCELADO' });
    decir('Saldo quitado de la cuenta'); await cargar();
  }

  const puedeFiar = esAdmin(usuario?.Rol) || cobro?.fiadoOk;
  function elegir(campo, v) {
    const aplicar = (extra = {}) => setCobro((c) => ({ ...c, [campo]: v, ...extra }));
    if (v === 'FIADO' && !puedeFiar) setPidePin({ luego: () => aplicar({ fiadoOk: true }) });
    else aplicar();
  }
  const devuelta = cobro && !cobro.mixto && cobro.metodo === 'EFECTIVO' && cobro.pago >= totalC ? cobro.pago - totalC : null;
  const soloDigitos = (v) => Number(String(v).replace(/\D/g, '')) || 0;
  const nombreDe = (v) => METODOS_TODOS.find((m) => m.v === v)?.t;
  const ordenados = [...entregados].sort((a, b) => (b.FechaHora ?? '').localeCompare(a.FechaHora ?? ''));
  const dueno = grupo[0]?.NombreLibre ?? cuenta.NombreLibre; // la mesa lleva el nombre de su primera cuenta
  const titulo = esGarita ? `⏱ Garita · ${dueno}` : esBillar ? `Billar · ${dueno}` : `${dueno} · Licores`;

  async function abrirRecibo() {
    const d = reciboCuenta({ pedidos: pedidos.filter((p) => p.CuentaId === cuenta.Id), productos, tiempo: subTiempo });
    setRecibo({ d, cuentas: (await leerCuentasPago()).filter((c) => c.activa !== false).sort((a, b) => Number(!!b.principal) - Number(!!a.principal)) });
  }

  return (
    <div className="pn ms" style={{ '--alto-barra': `${altoBarra}px` }}>
      <Encabezado activo="panel" irPanel={volver} />
      {recibo && <HojaReciboCuenta d={recibo.d} nombre={cuenta.NombreLibre} apodo={cliente?.Apodo !== cuenta.NombreLibre && !partesNombre(cuenta.NombreLibre).apodo ? cliente?.Apodo : null} sitio={esGarita ? 'Garita' : esBillar ? 'Billar' : 'Licores'} cuentas={recibo.cuentas}
        telefono={esAdmin(usuario?.Rol) ? cliente?.Telefono : null} texto={textoReciboCuenta(recibo.d, cuenta.NombreLibre, recibo.cuentas)} cerrar={() => setRecibo(null)} />}

      <div ref={barraRef} className={`ms-mesa ms-uno ${esBillar && taxi ? 'bi' : ''} ${taxi && estaCorriendo(taxi) ? 'run' : ''}`}>
        <button className="ms-volver" onClick={volver}>← Volver</button>
        <div className="mb-tit"><h2>{titulo}</h2><span>{grupo.length} {grupo.length === 1 ? 'cuenta' : 'cuentas'}</span></div>
        <div className="mb-vs" />
        {esBillar && taxi && (<>
          <div className="mb-id">🎱 TAXÍMETRO<small>{fmt(taxi.TarifaPorHora)} por hora</small></div>
          <div className="mb-cc"><div className="mb-cr">{hms(msChicoActual(taxi, ahora))}</div>
            <span className={`mb-chip ${estaCorriendo(taxi) ? 'on' : ''}`}><i />{estaCorriendo(taxi) ? 'EN JUEGO' : 'DETENIDO'}</span></div>
          <div className="mb-vs" />
          {!soloTotal && <div className="mb-n"><small>TIEMPO MESA</small><b className="v">{fmt(tiempoMesa)}</b></div>}
        </>)}
        <div className="mb-n"><small>TOTAL MESA{grupo.length > 1 ? ` · ${grupo.length} CUENTAS` : ''}</small><b className={esBillar && taxi && !soloTotal ? '' : 'v'}>{fmt(totalMesa)}</b></div>
        <div className="mb-sp" />
        <button className="mb-b" onClick={abrirRecibo}>🧾 Recibo</button>
        <button className="mb-b rojo" onClick={() => (totalMesa > 0 || chicoCorre ? setCancelar(true) : cerrarMesa())} title="No se va a cobrar: pide motivo y PIN de Admin">✕ Cancelar</button>
        <button className="mb-b oro" onClick={cerrarMesa}>{esGarita ? 'Terminar garita' : 'Cerrar mesa'}</button>
        {esBillar && taxi && <button className={`mb-b ${estaCorriendo(taxi) ? 'stop' : 'go'}`} onClick={cambiarChico}>{estaCorriendo(taxi) ? '■ Terminar chico' : '▶ Iniciar'}</button>}
      </div>

      <div className="ms-grid">
        <section className="ms-card">
          <div className="ms-linea">
          <div className="ms-tabs">
            {grupo.map((c) => {
              const n = entregadosDe(c).filter((p) => !esLineaSaldo(p)).reduce((t, p) => t + p.Cantidad, 0);
              return (
                <button key={c.Id} title={c.NombreLibre} className={`ms-tab ${c.Id === cuenta.Id ? 'on' : ''}`} onClick={() => setActivaId(c.Id)}>
                  <b>👤 <NombreCuenta texto={c.NombreLibre} /></b><small>{n} prod.{esBillar && tiempoDeC(c) > 0 ? ` · ⏱ ${fmt(tiempoDeC(c))}` : ''}</small><em>{fmt(totalDe(c))}</em>
                </button>
              );
            })}
            <button className="ms-tab nueva" onClick={() => setNueva({ sel: { cliente: null, nombre: '', lista: [] }, creando: false, error: '' })}>＋ Nueva cuenta</button>
          </div>
          <div className="ms-busca">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && lista[0]) { agregar(lista[0]); setQ(''); } }}
              placeholder="🔍 Buscar o escribir + Enter para agregar…" />
            {q && <span onClick={() => setQ('')}>✕</span>}
          </div>
          <button className={`ms-pill ${carro.abierto ? 'on' : ''}`} onClick={alternarCarro}>🛒 <i>{entregados.reduce((t, p) => t + p.Cantidad, 0)}</i> <b>{fmt(total)}</b></button>
          </div>

          {esGarita && reloj && (
            <div className={`ms-bil ga ${er.enAviso ? 'al' : 'run'}`}>
              <div className="ga-id">
                <div className="ms-lab rosa">⏱ Garita · {fmt(reloj.Valor)}/persona/hora</div>
                <small>{er.enAviso ? '⏰ ¡Cumple la hora! cobra otra' : `aviso en ${mmss(er.faltaAviso)}`} · hora {reloj.Cobros}</small>
              </div>
              <div className="ms-cr ga-cr">{hms(er.transcurrido)}</div>
              <div className="mb-sp" />
              <div className="ms-acum">
                <small>👥 {grupo.length} {grupo.length === 1 ? 'persona' : 'personas'}</small>
                <strong>{fmt(grupo.length * reloj.Valor)}/h</strong>
              </div>
              {er.enAviso
                ? <button className="ini" onClick={() => setAvisoSel({ ids: new Set(grupo.filter((c) => marcadaPorDefecto(c)).map((c) => c.Id)) })}>COBRAR HORA</button>
                : <button className="ini" onClick={() => setNueva({ sel: { cliente: null, nombre: '', lista: [] }, creando: false, error: '' })}>＋ Persona</button>}
            </div>
          )}

          <div className="ms-chips">
            <button className={filtro === 'todos' ? 'on' : ''} onClick={() => setFiltro('todos')}>Todos</button>
            <button className={`sp ${filtro === 'vendidos' ? 'on' : ''}`} onClick={() => setFiltro('vendidos')}>⭐ Más vendidos</button>
            <button className={filtro === 'fav' ? 'on' : ''} onClick={() => setFiltro('fav')}>❤️ Favoritos</button>
            <button className={`ls ${filtro === 'siempre' ? 'on' : ''}`} onClick={() => setFiltro('siempre')}>🔄 Lo de siempre</button>
            {claves.map((c) => (
              <button key={c.clave} className={filtro === c.clave ? 'on' : ''} onClick={() => setFiltro(c.clave)}>{c.nombre}</button>
            ))}
          </div>

          <div className="ms-prods">
            {lista.length === 0 && <div className="ms-vacio">
              {filtro === 'fav' ? 'Toca el ♥ de un producto para dejarlo aquí.' : filtro === 'siempre' ? (cuenta.ClienteId ? 'Este cliente aún no tiene historial.' : 'Esta cuenta no tiene cliente registrado.') : 'Sin productos.'}
            </div>}
            {lista.map((p) => {
              const cat = categoriaDe(p, categorias);
              const stock = disponible(p, productos.find((x) => x.Id === p.Fraccion?.OrigenId));
              const cant = cantidadEn(p.Id);
              return (
                <div key={p.Id} className={`ms-p ${stock <= 0 ? 'out' : ''}`} style={{ '--c': cat.color }}
                  onClick={() => agregar(p)} role="button">
                  <span className="e">{cat.emoji}</span>
                  <div className="t"><b>{p.Nombre}</b>
                    <i>{fmt(precioVigente(p))}</i>
                    <span className={`st ${stock <= 3 ? 'lo' : ''}`}>{stock <= 0 ? 'Agotado' : stock <= 3 ? `⚠ ${stock}` : stock}</span>
                  </div>
                  <span className={`h ${p.Favorito ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); favorito(p); }}>♥</span>
                  {cant > 0 && <span className="q">{cant}</span>}
                </div>
              );
            })}
          </div>
        </section>

        <aside className={`ms-carrito ${carro.abierto ? 'open' : ''}`} onPointerDown={() => carro.abierto && !carro.fijo && mostrarCarro()} onClick={(e) => e.stopPropagation()}>
          <div className="ms-ch"><b>🛒 Cuenta</b><span><button className={carro.fijo ? 'on' : ''} title="Dejar abierto" onClick={fijarCarro}>📌</button><button title="Ocultar" onClick={() => { clearTimeout(carroT.current); setCarro({ abierto: false, fijo: false }); }}>✕</button></span></div>
          {grupo.length > 1 && (
            <div className="ms-tabs">
              <button className={!verMesa ? 'on' : ''} onClick={() => setVerMesa(false)}>Esta cuenta</button>
              <button className={verMesa ? 'on' : ''} onClick={() => setVerMesa(true)}>Toda la mesa</button>
            </div>
          )}
          {verMesa && grupo.length > 1 ? (
            <>
              <div className="ms-nom">{titulo}</div>
              <div className="ms-ap">{grupo.length} cuentas · total parcial hasta ahora</div>
              <div className="ms-res">
                <div className="ms-lab chico">Resumen por categoría · toda la mesa</div>
                {esBillar && tiempoMesa > 0 && <div><span style={{ color: colorTiempo }}>🎱 Tiempo de mesa</span><b style={{ color: colorTiempo }}>{fmt(tiempoMesa)}</b></div>}
                {resumenMesa.map((r) => <div key={r.clave}><span>{r.emoji} {r.nombre}</span><b>{fmt(r.total)}</b></div>)}
                {saldoTraspasado(grupo.flatMap(entregadosDe)) > 0 && <div><span style={{ color: '#fbbf24' }}>⇄ Saldos de otras cuentas</span><b style={{ color: '#fbbf24' }}>{fmt(saldoTraspasado(grupo.flatMap(entregadosDe)))}</b></div>}
                <div className="t"><b>TOTAL PARCIAL</b><span>{fmt(totalMesa)}</span></div>
              </div>
              <div className="ms-lab gris">Por cuenta</div>
              {grupo.map((c) => (
                <button key={c.Id} className={`ms-cta ${c.Id === cuenta.Id ? 'on' : ''}`} onClick={() => { setActivaId(c.Id); setVerMesa(false); }}>
                  <b>{c.ClienteId ? '⭐ ' : ''}{c.NombreLibre}</b><span>{fmt(totalDe(c))}</span>
                </button>
              ))}
              <div className="ms-acc">
                <button className="ms-cobrar" disabled={totalMesa <= 0}
                  onClick={() => setCobro({ metodo: 'EFECTIVO', mixto: false, metodo1: 'EFECTIVO', metodo2: 'NEQUI', monto1: 0, pago: 0, mesa: true, pagadorId: cuenta.Id })}>
                  💳 Cobrar toda la mesa {fmt(totalMesa)}
                </button>
              </div>
            </>
          ) : (<>
          <div className="ms-nom"><NombreCuenta texto={cuenta.NombreLibre} /></div>
          <div className="ms-ap">
            {cliente?.Apodo && cliente.Apodo !== cuenta.NombreLibre && !partesNombre(cuenta.NombreLibre).apodo && <>“{cliente.Apodo}” · </>}
            {cliente ? <>⭐ {cliente.Visitas ?? 0} visitas</> : <span className="rojo">Sin cliente registrado</span>}
            {!cuenta.ClienteId && <button className="ms-vinc" onClick={() => setVincular({ sel: { cliente: null, nombre: '' }, creando: false, error: '' })}>+ Vincular cliente</button>}
            {deuda > 0 && <> · <span className="rojo">Fía {fmt(deuda)}</span></>}
          </div>
          {grupo.length > 1 && (esGarita || totalDe(cuenta) === 0) && <button className="ms-ret" onClick={() => setRetirar(true)}>{esGarita ? '↩ Retirar de la garita' : '↩ Quitar esta cuenta'}</button>}

          <div className="ms-res">
            <div className="ms-lab chico">Resumen por categoría</div>
            {esBillar && subTiempo > 0 && <div><span style={{ color: colorTiempo }}>🎱 Tiempo de mesa</span><b style={{ color: colorTiempo }}>{fmt(subTiempo)}</b></div>}
            {resumen.map((r) => <div key={r.clave}><span>{r.emoji} {r.nombre}</span><b>{fmt(r.total)}</b></div>)}
            {saldoRecibido > 0 && <div><span style={{ color: '#fbbf24' }}>⇄ Saldos de otras cuentas</span><b style={{ color: '#fbbf24' }}>{fmt(saldoRecibido)}</b></div>}
            <div className="t"><b>TOTAL</b><span>{fmt(total)}</span></div>
          </div>

          <div className="ms-lab gris">Pedidos · reciente → antiguo</div>
          {ordenados.length === 0 && <div className="ms-vacio">Sin consumos todavía.</div>}
          {ordenados.map((p) => {
            const prod = productos.find((x) => x.Id === p.ProductoId);
            if (esLineaSaldo(p)) return (
              <div key={p.Id} className="ms-ped saldo">
                <time>{horaDe(p.FechaHora)}</time>
                <b>⇄ {p.Detalle}</b>
                <div className="s"><button title="Quitar saldo (PIN de Admin)" aria-label={`Quitar ${p.Detalle} (pide PIN de Admin)`}
                  onClick={() => setPidePin({ motivo: `Quitar «${p.Detalle}» de la cuenta es perder ${fmt(p.PrecioUnitarioHist)}. Un Admin digita su PIN para autorizar.`, luego: () => quitarSaldo(p) })}>🔒 ✕</button></div>
                <span className="m">{fmt(p.PrecioUnitarioHist * p.Cantidad)}</span>
              </div>
            );
            return (
              <div key={p.Id} className="ms-ped">
                <time>{horaDe(p.FechaHora)}</time>
                <b>{prod?.Nombre ?? '¿?'}</b>
                <div className="s">
                  <button onClick={() => quitar(p)}>−</button>{p.Cantidad}
                  <button onClick={() => prod && agregar(prod)}>+</button>
                </div>
                <span className="m">{fmt(p.PrecioUnitarioHist * p.Cantidad)}</span>
              </div>
            );
          })}

          <div className="ms-acc">
            <button className="ms-cobrar" disabled={total <= 0}
              onClick={abrirCobro}>
              💳 Cobrar {fmt(total)}
            </button>
          </div>
          {!esGarita && <button className="ms-pasar" disabled={total <= 0} onClick={() => setPasar(true)}>⇄ Pasar saldo a…</button>}
          </>)}
        </aside>
      </div>

      {nueva && (
        <div className="pn-velo" onClick={(e) => e.target === e.currentTarget && setNueva(null)}>
          <div className="pn-modal">
            <h3>{esGarita ? 'Agregar personas a la garita' : 'Nuevas cuentas'}</h3>
            <SelectorCliente varios valor={nueva.sel} onChange={(sel) => setNueva((n) => ({ ...n, sel }))}
              onModoNuevo={(creando) => setNueva((n) => ({ ...n, creando }))}
              error={nueva.error} setError={(error) => setNueva((n) => ({ ...n, error }))} />
            {!nueva.creando && nueva.error && <div className="pn-err">{nueva.error}</div>}
            {!nueva.creando && <div className="pn-acc">
              <button className="no" onClick={() => setNueva(null)}>CANCELAR</button>
              <button className="si" onClick={crearCuenta}>AGREGAR{nueva.sel.lista?.length > 1 ? ` ${nueva.sel.lista.length} CUENTAS` : ''}</button>
            </div>}
          </div>
        </div>
      )}

      {vincular && (
        <div className="pn-velo alto" onClick={(e) => e.target === e.currentTarget && setVincular(null)}>
          <div className="pn-modal">
            <h3>Vincular cliente · {cuenta.NombreLibre}</h3>
            <SelectorCliente soloCliente valor={vincular.sel} onChange={(sel) => setVincular((v) => ({ ...v, sel }))}
              onModoNuevo={(creando) => setVincular((v) => ({ ...v, creando }))}
              error={vincular.error} setError={(error) => setVincular((v) => ({ ...v, error }))} />
            {!vincular.creando && vincular.error && <div className="pn-err">{vincular.error}</div>}
            {!vincular.creando && <div className="pn-acc">
              <button className="no" onClick={() => setVincular(null)}>CANCELAR</button>
              <button className="si" onClick={vincularCliente}>VINCULAR</button>
            </div>}
          </div>
        </div>
      )}

      {cobro && (
        <div className="pn-velo" onClick={(e) => e.target === e.currentTarget && cancelarCobro()}>
          <div className="pn-modal cb">
            <h3>{cobro.mesa ? `Cobrar toda la mesa · ${dueno}` : `Cobrar · ${cuenta.NombreLibre}`}</h3>
            {cobro.mesa && (
              <>
                <div className="cb-lab">¿Quién paga? ({cuentasCobro.length} {cuentasCobro.length === 1 ? 'cuenta' : 'cuentas'} · una sola factura)</div>
                <div className="cb-quien">{grupo.map((c) => (
                  <button key={c.Id} className={pagador.Id === c.Id ? 'on' : ''} onClick={() => setCobro({ ...cobro, pagadorId: c.Id, ...(c.ClienteId ? {} : { metodo: cobro.metodo === 'FIADO' ? 'EFECTIVO' : cobro.metodo, metodo1: cobro.metodo1 === 'FIADO' ? 'EFECTIVO' : cobro.metodo1, metodo2: cobro.metodo2 === 'FIADO' ? 'NEQUI' : cobro.metodo2 }) })}>
                    {c.ClienteId ? '⭐ ' : ''}{c.NombreLibre}</button>))}</div>
              </>
            )}
            <div className="cb-tot">{fmt(totalC)}</div>
            <div className="cb-tl">TOTAL A COBRAR</div>
            <div className="cb-cats">
              {subTiempoC > 0 && <span>🎱 Tiempo {fmt(subTiempoC)}</span>}
              {resumenC.map((r) => <span key={r.clave}>{r.emoji} {r.nombre} {fmt(r.total)}</span>)}
              {saldoC > 0 && <span style={{ color: '#fbbf24' }}>⇄ Saldos {fmt(saldoC)}</span>}
            </div>

            {!cobro.mixto && (
              <>
                <div className="cb-lab">Método de pago</div>
                <div className="cb-met">
                  {METODOS.map((m) => {
                    const bloqueado = m.v === 'FIADO' && !pagador.ClienteId;
                    return (
                      <button key={m.v} className={`${m.v === 'FIADO' ? 'fi' : ''} ${cobro.metodo === m.v ? 'on' : ''}`} disabled={bloqueado}
                        title={bloqueado ? 'Vincula un cliente para fiar' : ''} onClick={() => elegir('metodo', m.v)}>
                        {m.t}{bloqueado || (m.v === 'FIADO' && !puedeFiar) ? ' 🔒' : ''}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {!pagador.ClienteId && (
              <div className="cb-alerta">
                🚫 {pagador.NombreLibre} no es cliente registrado: el fiado no está disponible.
                <button onClick={() => setVincular({ sel: { cliente: null, nombre: '' }, creando: false, error: '' })}>Vincular cliente</button>
              </div>
            )}
            {pagador.ClienteId && cliente && (
              <div className="cb-cli">A nombre de <b>{cliente.Nombre}{cliente.Apodo ? ` · “${cliente.Apodo}”` : ''}</b>{deuda > 0 && <span>Debe <b>{fmt(deuda)}</b></span>}</div>
            )}

            {(cobro.mixto ? [cobro.metodo1, cobro.metodo2] : [cobro.metodo]).some(esDigital) && (
              <BotonComprobante texto={textoComprobante({ cliente: cliente?.Nombre ?? pagador.NombreLibre, monto: totalC, metodos: (cobro.mixto ? [cobro.metodo1, cobro.metodo2] : [cobro.metodo]).filter(esDigital), usuario: usuario?.Nombre, motivo: `Cobro de cuenta · ${titulo}` })} />
            )}

            {!cobro.mixto && cobro.metodo === 'EFECTIVO' && (
              <>
                <div className="cb-lab">💵 Pago del cliente</div>
                <div className="cb-fila">
                  <div className="p"><small>PAGO</small>
                    <input type="search" inputMode="numeric" placeholder="$ —" value={cobro.pago ? '$' + cobro.pago.toLocaleString('es-CO') : ''}
                      onChange={(e) => setCobro({ ...cobro, pago: soloDigitos(e.target.value) })} /></div>
                  <div className="d"><small>DEVOLVER</small>
                    <div className="n">{devuelta !== null ? fmt(devuelta) : cobro.pago > 0 ? 'Falta ' + fmt(totalC - cobro.pago) : '—'}</div></div>
                </div>
                <div className="cb-tc">Total cuenta <b>{fmt(totalC)}</b></div>
              </>
            )}

            {cobro.mixto && (
              <>
                <div className="cb-lab">Dos métodos</div>
                <div className="cb-mx">
                  <div className="c a"><div className="t">MÉTODO 1</div>
                    <input type="search" className="v" inputMode="numeric" placeholder="✎ Escribe el valor" autoFocus value={cobro.monto1 ? '$' + cobro.monto1.toLocaleString('es-CO') : ''}
                      onChange={(e) => setCobro({ ...cobro, monto1: soloDigitos(e.target.value) })} />
                    <div className="mm">{METODOS.map((m) => (
                      <button key={m.v} disabled={m.v === 'FIADO' && !pagador.ClienteId} className={cobro.metodo1 === m.v ? 'on' : ''}
                        onClick={() => elegir('metodo1', m.v)}>{m.t}</button>))}</div></div>
                  <div className="c"><div className="t">MÉTODO 2 · EL RESTO</div>
                    <div className="v ver">{cobro.monto1 > 0 && cobro.monto1 < totalC ? fmt(totalC - cobro.monto1) : '$ —'}</div>
                    <div className="mm">{METODOS.map((m) => (
                      <button key={m.v} disabled={m.v === 'FIADO' && !pagador.ClienteId} className={cobro.metodo2 === m.v ? 'on' : ''}
                        onClick={() => elegir('metodo2', m.v)}>{m.t}</button>))}</div></div>
                </div>
              </>
            )}

            {!esGarita && cobro.mesa && totalC > 0 && <button className="cb-foto" style={{ borderColor: '#e8c06a99', color: '#e8c06a' }} onClick={() => setDividir(true)}>👥 Dividir la cuenta entre varios pagadores</button>}

            <label className="cb-chk">
              <input type="checkbox" checked={cobro.mixto} onChange={(e) => setCobro({ ...cobro, mixto: e.target.checked })} />
              <span className="box">{cobro.mixto ? '✓' : ''}</span>
              💳 Pagar con dos métodos (ej: efectivo + Nequi)
            </label>

            <div className="pn-acc">
              <button className="no" onClick={cancelarCobro}>CANCELAR</button>
              <button className="si" onClick={confirmarCobro}>✓ CONFIRMAR COBRO</button>
            </div>
          </div>
        </div>
      )}

      {finChico && (() => {
        const ms = msChicoActual(taxi, ahora), min = Math.ceil(ms / 60000), tarifa = tarifaDe(taxi), n = grupo.length;
        return (
          <div className="pn-velo" onClick={(e) => e.target === e.currentTarget && setFinChico(null)}>
            <div className="pn-modal">
              <h3>⏹ Finalizar tiempo de billar</h3>
              <div style={{ textAlign: 'center', marginBottom: 14 }}>
                <div style={{ fontSize: 34, fontWeight: 800, color: '#e8c06a', fontVariantNumeric: 'tabular-nums', letterSpacing: 1 }}>{hms(ms)}</div>
                <small className="au-nota">{duracionMin(min)} a {fmt(tarifa)}/h = <b style={{ color: '#35d07f' }}>{fmt(Math.round((min * tarifa) / 60))}</b></small>
              </div>
              <div className="cb-lab">¿Cómo se cobra el tiempo?</div>
              <div className="cb-quien">
                <button className={finChico.modo === 'dividir' ? 'on' : ''} onClick={() => setFinChico({ ...finChico, modo: 'dividir' })}>➗ Dividir entre las {n} cuentas (~{duracionMin(Math.floor(min / n))} c/u)</button>
                <button className={finChico.modo === 'una' ? 'on' : ''} onClick={() => setFinChico({ ...finChico, modo: 'una' })}>🎱 Todo a una sola cuenta</button>
              </div>
              {finChico.modo === 'una' && (<><div className="cb-lab" style={{ marginTop: 10 }}>Cuenta que asume el tiempo</div>
                <div className="cb-quien">{grupo.map((c) => <button key={c.Id} className={finChico.destinoId === c.Id ? 'on' : ''} onClick={() => setFinChico({ ...finChico, destinoId: c.Id })}>{c.NombreLibre}</button>)}</div></>)}
              <p className="au-nota">El tiempo se carga a la cuenta como "Tiempo de mesa". El taxímetro se detiene ya mismo.</p>
              <div className="pn-acc"><button className="no" onClick={() => setFinChico(null)}>CANCELAR</button><button className="si" onClick={confirmarFinChico}>✓ DETENER Y CARGAR</button></div>
            </div>
          </div>
        );
      })()}

      {pierde && (
        <PierdePaga mesa={pierde.mesa} jugadores={pierde.jugadores} marcados={pierde.marcados} total={totalMesa}
          cerrar={() => setPierde(null)} cobrar={cobrarPierdePaga} aNombreDeMesa={() => cobrarPierdePaga(null, [])} />
      )}

      {cobro && dividir && (
        <DividirCobro total={totalC} jugadores={cobro.pierdePaga?.pareja ?? grupo.map((c) => ({ nombre: c.NombreLibre, clienteId: c.ClienteId ?? null }))} puedeFiar={puedeFiar} pedirPin={(luego) => setPidePin({ luego })}
          cerrar={() => setDividir(false)} confirmar={confirmarDivision} />
      )}

      {avisoSel && reloj && (
        <div className="pn-velo alto" onClick={(e) => e.target === e.currentTarget && (setDescartado(reloj.Cobros), setAvisoSel(null))}>
          <div className="pn-modal ga">
            <h3>⏰ Cobrar otra hora · garita</h3>
            <small className="ga-sub">Marca a quienes siguen. Los recién llegados salen sin marcar.</small>
            <div className="ga-lista">
              {grupo.map((c) => {
                const on = avisoSel.ids.has(c.Id);
                return (
                  <label key={c.Id} className={`cb-chk ${on ? 'on' : ''}`}>
                    <input type="checkbox" checked={on} onChange={() => setAvisoSel((a) => {
                      const ids = new Set(a.ids); on ? ids.delete(c.Id) : ids.add(c.Id); return { ids };
                    })} />
                    <span className="box">{on ? '✓' : ''}</span>
                    {c.NombreLibre}<em>{fmt(reloj.Valor)}</em>
                  </label>
                );
              })}
            </div>
            <div className="ga-tot">A cobrar <b>{fmt(avisoSel.ids.size * reloj.Valor)}</b></div>
            <div className="pn-acc">
              <button className="no" onClick={() => { setDescartado(reloj.Cobros); setAvisoSel(null); }}>DESPUÉS</button>
              <button className="si" onClick={async () => {
                await cobrarAviso(reloj, grupo.filter((c) => avisoSel.ids.has(c.Id)));
                setAvisoSel(null); decir('Hora cobrada ✓'); await cargar();
              }}>COBRAR {avisoSel.ids.size} {avisoSel.ids.size === 1 ? 'PERSONA' : 'PERSONAS'}</button>
            </div>
          </div>
        </div>
      )}

      {retirar && (
        <div className="pn-velo" onClick={(e) => e.target === e.currentTarget && setRetirar(false)}>
          <div className="pn-modal">
            <h3>{esGarita ? 'Retirar de la garita' : 'Quitar cuenta'} · {cuenta.NombreLibre}</h3>
            <p className="au-nota">{esGarita ? 'No jugó: se anula la hora que se le había cargado' : 'Se anula esta cuenta'} ({fmt(totalDe(cuenta))}) y deja de contar en la mesa. Queda en el historial como cancelada.</p>
            <div className="pn-acc"><button className="no" onClick={() => setRetirar(false)}>VOLVER</button>
              <button className="si" onClick={retirarCuenta}>↩ RETIRAR</button></div>
          </div>
        </div>
      )}

      {cierre && (
        <div className="pn-velo" onClick={(e) => e.target === e.currentTarget && setCierre(false)}>
          <div className="pn-modal">
            <h3>{esGarita ? 'Terminar garita' : 'Cerrar mesa'} · faltan cuentas por cobrar</h3>
            <div className="cb-quien lista">{grupo.filter((c) => totalDe(c) > 0).map((c) => <div key={c.Id}><span>👤 {c.NombreLibre}</span><b>{fmt(totalDe(c))}</b></div>)}</div>
            <div className="cb-tot">{fmt(totalMesa)}</div><div className="cb-tl">TOTAL DE LA MESA</div>
            <p className="au-nota">¿Paga una sola persona? Cobra <b>toda la mesa</b> de una vez. O cobra cada cuenta por separado con el botón Cobrar.</p>
            {!esGarita && <button className="cb-foto" style={{ borderColor: '#e8c06a99', color: '#e8c06a', marginTop: 12 }} onClick={() => { setCierre(false); setCobro({ metodo: 'EFECTIVO', mixto: false, metodo1: 'EFECTIVO', metodo2: 'NEQUI', monto1: 0, pago: 0, mesa: true, pagadorId: cuenta.Id }); setDividir(true); }}>👥 Dividir la mesa entre varios pagadores</button>}
            <div className="pn-acc"><button className="no" onClick={() => setCierre(false)}>VOLVER</button>
              <button className="si" onClick={() => { setCierre(false); setCobro({ metodo: 'EFECTIVO', mixto: false, metodo1: 'EFECTIVO', metodo2: 'NEQUI', monto1: 0, pago: 0, mesa: true, pagadorId: cuenta.Id }); }}>💳 COBRAR TODA LA MESA</button></div>
          </div>
        </div>
      )}

      {pidePin && <PinAdmin motivo={pidePin.motivo ?? 'Un Empleado no puede fiar. Un Admin digita su PIN para autorizar este fiado.'}
        cancelar={() => setPidePin(null)}
        ok={(a) => { pidePin.luego(a); if (cobro) setCobro((c) => ({ ...c, autorizoId: a.Id })); setPidePin(null); }} />}

      {cancelar && <CancelarCuenta cuenta={cuenta} grupo={grupo} pedidos={pedidos} valorDe={valorCancelar}
        tiempoTexto={esBillar && taxi && tiempoMesa > 0 ? `${duracionMin(Math.ceil(msJugados(taxi, ahora) / 60000))} de mesa` : ''}
        cerrar={() => setCancelar(false)} confirmar={confirmarCancelar} />}

      {pasar && <PasarSaldo cuenta={cuenta} total={total} abiertas={todasCuentas.filter((c) => c.Estado === 'ABIERTA')} totalDe={(c) => (grupo.some((x) => x.Id === c.Id) ? totalDe(c) : consumoDe(c))}
        chicoCorriendo={chicoCorre} terminarChico={() => { setPasar(false); cambiarChico(); }} confirmar={confirmarTraspaso} cerrar={() => setPasar(false)} />}

      {aviso && <div className="ms-aviso">{aviso}</div>}
    </div>
  );
}
