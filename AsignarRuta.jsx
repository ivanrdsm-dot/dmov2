/* ASIGNAR RUTA · una sola hoja para la oficina (Ilse):
   ¿quién maneja? → ¿qué camioneta? → ¿a dónde va? → indicaciones → Mandar al chofer.
   Por dentro hace lo mismo que el camino largo: guarda los lugares (con su punto confirmado
   en el mapa), crea el servicio con folio, arma la ruta en el servidor (oficinaPrepararRuta,
   que ordena por cercanía) y lo pasa a "Asignada" dejando en la bitácora lo que falta
   (cotización, precio): nada se inventa. Al chofer le aparece solo en su celular. */
import { suscribirServiciosDelDia } from "./serviciosDelDia.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { collection, onSnapshot, query, where, limit, getDocs, orderBy } from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { A, BLUE, GREEN, ROSE, AMBER, MUTED, TEXT, BORDER, DISP, MONO, boton, caja, Chip } from "./uiBasico.jsx";
import { correoDeChofer, telefono10 } from "./lugares.ts";
import { BuscadorLugar, PegarLista, TarjetaParada, buscarRenglon } from "./BuscadorLugar.jsx";
import LlenarConIA from "./LlenarConIA.jsx";
import EditarRuta from "./EditarRuta.jsx";
import { errorParaPantalla } from "./errores.js";
import { guardarBorrador, leerBorrador, quitarBorrador, guardarPendiente, leerPendiente } from "./borradorRuta.js";
const almacen = () => { try { return window.localStorage; } catch { return null; } };

/* Manda al cliente su link privado de seguimiento (mapa en vivo). Abre WhatsApp con el mensaje listo; la oficina lo envía. */
export function BotonSeguimiento({ servicio, telefono = "", llamar, compacto = false }){
  const [estado, setEstado] = useState("");
  const mandar = async () => {
    setEstado("…");
    try {
      const r = await llamar("oficinaLinkSeguimiento", { servicioId: servicio.id });
      const url = `${window.location.origin}/s/${r.token}`, tel = telefono10(telefono);
      const texto = `Hola, soy de D Movimiento. Aquí puedes ver tu envío ${servicio.folio || ""} en el mapa, en vivo; se actualiza solo y te avisa cada entrega:\n${url}`;
      if(tel.length === 10){ window.open(`https://wa.me/52${tel}?text=${encodeURIComponent(texto)}`, "_blank", "noopener"); setEstado("Abrí WhatsApp"); }
      else { await navigator.clipboard?.writeText(url).catch(() => {}); setEstado("Link copiado: pégalo al cliente"); }
    } catch(e){ setEstado("No se pudo: " + mensajeError(e)); }
  };
  return <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
    <button onClick={mandar} style={{ ...boton(GREEN, !compacto), ...(compacto ? { padding: "5px 10px", minHeight: 30, fontSize: 12 } : {}) }}>{compacto ? "Seguimiento" : "Mandar seguimiento al cliente"}</button>
    {estado && <span style={{ fontSize: 12, color: estado.startsWith("No") ? ROSE : MUTED }}>{estado}</span>}</span>;
}
import { guardarLugares, datosServicio, crearServicioRuta, terminarAsignacion, sinUbicacion } from "./asignarRutaFlujo.js";
import ConfirmarRegreso from "./ConfirmarRegreso.jsx";
import { faltaRegreso } from "./functions/lib/fechasServicio.js";

/* La dirección del sistema es la misma desde la que se abre (Firebase o Vercel). */
const URL_CHOFER = (typeof window !== "undefined" ? window.location.origin : "https://salesflow-crm-13c4a.web.app") + "/chofer";
const hoyCDMX = () => new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
const fechaMas = (f, n) => { const d = new Date(f + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/* "JOSE ELIAS MUÑOZ DIAZ" → "Elías Muñoz": nombre y primer apellido, sin el "José" de cajón. */
const nombreCorto = n => { const ps = String(n || "").trim().replace(/^jos[eé]\s+/i, "").split(/\s+/).slice(0, 2);
  return ps.map(w => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w).join(" ") || "Chofer"; };
const mensajeError = e => errorParaPantalla(e, "asignar-ruta");
const Paso = ({ n, titulo, children }) => (
  <div style={{ background: "#fff", border: "1px solid " + BORDER, borderRadius: 16, padding: "16px 18px", marginBottom: 14 }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
      <span style={{ width: 28, height: 28, borderRadius: "50%", background: A, color: "#fff", fontWeight: 900, display: "grid", placeItems: "center" }}>{n}</span>
      <span style={{ fontFamily: DISP, fontWeight: 800, fontSize: 18, color: TEXT }}>{titulo}</span>
    </div>
    {children}
  </div>);

/* Local o foránea (lo calcula el sistema al armar la ruta). En foránea, los días fuera se pueden corregir. */
function DiasFuera({ s, llamar, editable }){
  const [estado, setEstado] = useState("");
  if(!s.foraneo) return <Chip color={MUTED}>Local</Chip>;
  if(faltaRegreso(s) && ["Asignada", "En ruta", "Entregada"].includes(s.estado)) return <ConfirmarRegreso s={s} llamar={llamar} compacto/>;
  const cambiar = async v => { setEstado("…"); try { await llamar("oficinaEditarRuta", { servicioId: s.id, diasFuera: Number(v) }); setEstado(""); } catch(e){ setEstado(mensajeError(e)); } };
  return <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
    <Chip color={A}>Foránea{s.kmMaxDesdeBase ? ` · ${s.kmMaxDesdeBase} km` : ""}</Chip>
    {editable ? <select value={s.diasFuera || 1} onChange={e => cambiar(e.target.value)} style={{ ...caja, width: "auto", padding: "3px 6px", fontSize: 12 }} title="Días fuera">
      {Array.from({ length: 15 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n} {n === 1 ? "día" : "días"} fuera</option>)}</select>
      : <span style={{ fontSize: 12, color: MUTED }}>{s.diasFuera || 1} días</span>}
    {s.regresoEstimado && <span style={{ fontSize: 12, color: MUTED }}>regresa {s.regresoEstimado}{s.diasFueraManual ? "" : " (estimado)"}</span>}
    {estado && <span style={{ fontSize: 12, color: ROSE }}>{estado}</span>}</span>;
}

/* ── Acceso del chofer a su app (solo admin): cuenta con su celular + enlace por WhatsApp ── */
function AccesoChofer({ chofer, llamar, esAdmin, enlace, setEnlace }){
  const [error, setError] = useState(""), [ocupado, setOcupado] = useState(false);
  const tel = telefono10(chofer.tel);
  if(!esAdmin) return <div style={{ fontSize: 13, color: AMBER, marginTop: 8 }}>{chofer.nombre} todavía no tiene la app. Pídele al director que le dé acceso.</div>;
  const crear = async () => {
    const correo = correoDeChofer(tel);
    if(!correo){ setError("Primero captura su celular de 10 dígitos en Choferes."); return; }
    setOcupado(true); setError("");
    try { const r = await llamar("oficinaVincularChofer", { choferId: chofer.id, correo }); setEnlace(r.enlace); }
    catch(e){ setError(mensajeError(e)); }
    setOcupado(false);
  };
  const texto = `Hola ${String(chofer.nombre || "").split(" ")[0]}, esta es tu entrada a la app de D Movimiento:\n1) Abre este enlace y pon una contraseña: ${enlace}\n2) Abre ${URL_CHOFER} y ANTES de entrar agrégala a tu pantalla de inicio (menú del navegador → Agregar a pantalla de inicio).\n3) Entra SIEMPRE desde ese ícono, con tu celular ${tel} y tu contraseña.`;
  return (
    <div style={{ background: AMBER + "12", border: "1px solid " + AMBER + "55", borderRadius: 12, padding: 12, marginTop: 8, fontSize: 14 }}>
      {!enlace ? <>
        <div><b>{chofer.nombre}</b> todavía no tiene la app en su celular.</div>
        <button onClick={crear} disabled={ocupado} style={{ ...boton(BLUE), marginTop: 8 }}>{ocupado ? "Creando…" : "Darle acceso con su celular " + (tel || "")}</button>
        {error && <div style={{ color: ROSE, marginTop: 6 }}>{error}</div>}
      </> : <>
        <div>Acceso listo. Mándale este mensaje (se abre tu WhatsApp; tú lo envías):</div>
        <a href={`https://wa.me/52${tel}?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer" style={{ ...boton(GREEN), display: "inline-block", marginTop: 8, textDecoration: "none" }}>Mandar por WhatsApp</a>
        <div style={{ color: MUTED, fontSize: 12, marginTop: 6 }}>El enlace sirve una sola vez. Trátalo como una llave.</div>
      </>}
    </div>);
}

/** `inicio` = { choferId, repetir }: abre con ese chofer (y su última ruta copiada si `repetir`).
 *  `onEnviado(listo)`: al mandar la ruta (el plan del día regresa solo). `choferesListos`: lista ya cargada (no se vuelve a pedir). */
export default function AsignarRuta({ db, app, usuario, mapboxToken, onVer, inicio = null, onEnviado = null, choferesListos = null }){
  const [choferes, setChoferes] = useState([]), [unidades, setUnidades] = useState([]), [cuentas, setCuentas] = useState([]), [lugares, setLugares] = useState([]);
  const [fecha, setFecha] = useState(hoyCDMX()), [hora, setHora] = useState(""), [choferId, setChoferId] = useState(""), [placa, setPlaca] = useState("");
  const [segundoId, setSegundoId] = useState("");   // segundo chofer (opcional): hasta 2 por ruta
  const [cliente, setCliente] = useState(""), [telCliente, setTelCliente] = useState(""), [indicaciones, setIndicaciones] = useState(""), [paradas, setParadas] = useState([]), [ordenar, setOrdenar] = useState(true);
  const [ocupado, setOcupado] = useState(""), [error, setError] = useState(""), [listo, setListo] = useState(null), [delDia, setDelDia] = useState([]);
  const [diaLista, setDiaLista] = useState(hoyCDMX()), [lista, setLista] = useState([]), [editando, setEditando] = useState(""), [copiada, setCopiada] = useState("");
  const [enlaces, setEnlaces] = useState({});           // enlace de acceso recién creado, por chofer (sobrevive a que llegue su authUid)
  const uid = usuario?.uid || "";
  /* Servicio ya creado al que le faltó armar la ruta o asignarse (para reintentar sin duplicar). Sobrevive a recargar la página. */
  const [pendiente, setPendienteEstado] = useState(() => leerPendiente(almacen(), uid));
  const setPendiente = p => { setPendienteEstado(p); guardarPendiente(almacen(), uid, p); };
  const [cargado, setCargado] = useState({}), [recuperado, setRecuperado] = useState(false), [nota, setNota] = useState("");
  const [otroDia, setOtroDia] = useState(false);
  const fns = useMemo(() => getFunctions(app, "us-central1"), [app]);
  const llamar = (n, d) => httpsCallable(fns, n)(d).then(r => r.data);
  const esAdmin = usuario?.rol === "admin";

  useEffect(() => {
    const listo = c => setCargado(x => x[c] ? x : { ...x, [c]: true });
    const l = (c, set) => onSnapshot(query(collection(db, c), limit(1000)), s => { set(s.docs.map(d => ({ id: d.id, ...d.data() }))); listo(c); }, () => { set([]); listo(c); });
    const us = [...(choferesListos ? [] : [l("choferes", setChoferes)]), l("unidades", setUnidades), l("cuentas", setCuentas), l("puntos_entrega", setLugares)];
    return () => us.forEach(u => u());
  }, [db, !!choferesListos]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if(choferesListos){ setChoferes(choferesListos); setCargado(x => x.choferes ? x : { ...x, choferes: true }); } }, [choferesListos]);
  useEffect(() => suscribirServiciosDelDia(db, fecha, xs => setDelDia(xs.filter(x => x.choferId)), () => setDelDia([]), 200), [db, fecha]);

  useEffect(() => { setDiaLista(fecha); }, [fecha]);
  useEffect(() => suscribirServiciosDelDia(db, diaLista, xs => setLista(xs.filter(x => x.choferId && !x.eliminado)), () => setLista([]), 200), [db, diaLista]);

  /* ↺ Repetir: copia al formulario una ruta ya hecha (mismas paradas, cliente, chofer y camioneta) para hoy. Nada se manda hasta tocar "Mandar". */
  const repetir = async s => {
    setError(""); setListo(null); setPendiente(null);
    let ps = [];
    try { ps = (await getDocs(query(collection(db, "servicios", s.id, "paradas"), orderBy("orden")))).docs.map(d => d.data()).filter(p => p.estado !== "Quitada"); } catch {}
    if(!ps.length) ps = [...(s.origenes || []).map(p => ({ ...p, tipo: "carga" })), ...(s.destinos || []).map(p => ({ ...p, tipo: "entrega" }))]
      .map(p => { const l = lugares.find(x => x.id === p.puntoId); return l ? { ...p, lat: Number(l.lat), lng: Number(l.lng) } : p; });
    setParadas(ps.map(p => { const l = lugares.find(x => x.id === p.puntoId);
      return { tipo: p.tipo === "carga" ? "carga" : "entrega", nombre: p.nombre || l?.nombre || "", direccion: p.direccion || l?.direccion || "", lat: Number(p.lat), lng: Number(p.lng),
        puntoId: p.puntoId || "", confirmada: !!(l && l.pinConfirmado === true), contacto: p.contacto || "", telefono: p.telefono || "", horaPactada: p.horaPactada || "", clave: Date.now() + Math.random() }; }));
    setCliente(s.empresa || ""); setTelCliente(s.solicitanteContacto || ""); setIndicaciones(s.indicaciones || "");
    if(activos.some(c => c.id === s.choferId)) setChoferId(s.choferId);
    setSegundoId(activos.some(c => c.id === s.segundoChoferId) ? s.segundoChoferId : "");
    if(s.unidadPlaca) setPlaca(String(s.unidadPlaca).toUpperCase());
    setOrdenar(false); setFecha(hoyCDMX()); setCopiada(s.folio || "la ruta");
    window.scrollTo?.({ top: 0, behavior: "smooth" }); document.querySelector("[data-asignar-ruta]")?.scrollTo?.({ top: 0, behavior: "smooth" });
  };

  /* Última ruta de ese chofer (la que no se canceló), para repetirla de un toque desde el plan del día. */
  const repetirUltima = async id => {
    try {
      const s = await getDocs(query(collection(db, "servicios"), where("choferId", "==", id), limit(40)));
      const ult = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => x.estado !== "Cancelada" && !x.eliminado && !x.historico && ((x.destinos || []).length || x.rutaArmadaEn))
        .sort((a, b) => String(b.fechaServicio || "").localeCompare(String(a.fechaServicio || "")) || String(b.folio || "").localeCompare(String(a.folio || "")))[0];
      if(ult){ await repetir(ult); setChoferId(id); return; }
    } catch {}
    await elegirChofer(id);
    setNota(`${nombreCorto(choferes.find(c => c.id === id)?.nombre)} no tiene rutas anteriores para copiar. Llénala nueva.`);
  };

  /* Choferes de prueba: solo los ve el director (Ilse no les asigna rutas reales por error). */
  const activos = choferes.filter(c => c.status !== "Inactivo" && c.activo !== false && !c.baja && (!c.prueba || esAdmin)).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
  /* Solo las placas de la lista autorizada del director. */
  const camionetas = unidades.filter(u => u.status !== "Baja" && u.autorizada === true).map(u => String(u.placa || u.placas || u.id).toUpperCase()).sort();
  const nombresClientes = [...new Set(cuentas.map(c => String(c.nombre || "").trim()).filter(Boolean))].sort();
  const chofer = activos.find(c => c.id === choferId);
  const ocupadoHoy = id => delDia.find(s => (s.choferId === id || s.segundoChoferId === id) && ["Asignada", "En ruta"].includes(s.estado));
  const segundo = activos.find(c => c.id === segundoId && c.id !== choferId);

  /* Al elegir chofer, se pone sola la camioneta que usó en su ruta más reciente (se puede cambiar). */
  const elegirChofer = async id => {
    setChoferId(id); if(id === segundoId) setSegundoId("");
    try {
      const s = await getDocs(query(collection(db, "servicios"), where("choferId", "==", id), limit(30)));
      const ult = s.docs.map(d => d.data()).filter(x => x.unidadPlaca).sort((a, b) => String(b.fechaServicio || "").localeCompare(String(a.fechaServicio || "")))[0];
      const pl = ult ? String(ult.unidadPlaca).toUpperCase() : "";
      if(pl && camionetas.includes(pl)) setPlaca(pl);
    } catch {}
  };
  /* Borrador: al abrir se recupera lo que se estaba llenando (de ese chofer, o el más reciente). */
  const aplicar = b => {
    setFecha(b.fecha && b.fecha >= hoyCDMX() ? b.fecha : hoyCDMX()); setHora(b.hora || ""); setChoferId(b.choferId || ""); setSegundoId(b.segundoId || "");
    setPlaca(b.placa || ""); setCliente(b.cliente || ""); setTelCliente(b.telCliente || ""); setIndicaciones(b.indicaciones || "");
    setParadas(Array.isArray(b.paradas) ? b.paradas : []); setOrdenar(b.ordenar !== false); setRecuperado(true);
  };
  const borradorListo = useRef(false), saltarGuardado = useRef(false), arrancado = useRef(false), conBorrador = useRef(false);
  useEffect(() => {
    if(!(inicio?.repetir)){ const b = leerBorrador(almacen(), uid, inicio?.choferId || ""); if(b){ aplicar(b); conBorrador.current = true; } }
    borradorListo.current = true;
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if(!borradorListo.current) return;
    if(saltarGuardado.current){ saltarGuardado.current = false; return; }
    guardarBorrador(almacen(), uid, { fecha, hora, choferId, segundoId, placa, cliente, telCliente, indicaciones, paradas, ordenar });
  }, [fecha, hora, choferId, segundoId, placa, cliente, telCliente, indicaciones, paradas, ordenar]);   // eslint-disable-line react-hooks/exhaustive-deps
  const empezarDeCero = () => {
    quitarBorrador(almacen(), uid, choferId); setRecuperado(false); setCopiada(""); setNota("");
    setParadas([]); setCliente(""); setTelCliente(""); setIndicaciones(""); setHora(""); setSegundoId(""); setFecha(hoyCDMX()); setOtroDia(false);
  };
  /* Desde el plan del día: el chofer ya viene elegido (con su camioneta de siempre) o con su última ruta copiada. */
  useEffect(() => {
    if(arrancado.current || !inicio?.choferId || !cargado.choferes || !cargado.unidades || !cargado.puntos_entrega) return;
    arrancado.current = true;
    if(inicio.repetir) repetirUltima(inicio.choferId);
    else if(!conBorrador.current) elegirChofer(inicio.choferId);
  }, [cargado]);   // eslint-disable-line react-hooks/exhaustive-deps

  const agregar = p => setParadas(ps => [...ps, { tipo: "entrega", contacto: "", telefono: "", ...p, clave: Date.now() + Math.random() }]);
  const cambiar = (clave, cambio) => setParadas(ps => ps.map(p => p.clave === clave ? { ...p, ...cambio } : p));
  const quitar = clave => setParadas(ps => ps.filter(p => p.clave !== clave));
  const faltan = [!choferId && "chofer", !placa && "camioneta", !cliente.trim() && "cliente", !paradas.some(p => p.tipo === "entrega") && "al menos una entrega",
    paradas.some(p => !p.confirmada) && "confirmar en el mapa cada lugar", paradas.some(p => !String(p.nombre).trim()) && "nombre de cada lugar"].filter(Boolean);

  const mandar = async () => {
    if(pendiente) return reintentar();   // hay un servicio creado a medias: se termina ese, no se crea otro
    if(faltan.length){ setError("Falta: " + faltan.join(", ") + "."); return; }
    if(!chofer?.authUid){ setError(`${chofer?.nombre || "El chofer"} todavía no tiene la app. Dale acceso primero (arriba).`); return; }
    if(segundo && !segundo.authUid){ setError(`${segundo.nombre} (segundo chofer) todavía no tiene la app.`); return; }
    const malos = sinUbicacion(paradas);
    if(malos.length){ setError("Estos lugares no tienen ubicación en el mapa: " + malos.map(p => p.nombre || p.direccion).join(", ") + ". Quítalos y búscalos otra vez."); return; }
    setError(""); setListo(null);
    if(!navigator.onLine){ setError("No hay internet. Lo que llenaste está guardado: cuando vuelva la señal toca Mandar otra vez."); return; }
    try {
      setOcupado("Guardando lugares…");
      const conId = await guardarLugares(db, usuario, paradas, lugares);
      setOcupado("Creando el servicio…");
      const datos = datosServicio({ usuario, cliente, fecha, hora, paradas: conId, placa, chofer, indicaciones, contactoCliente: telCliente });
      const { id, folio } = await crearServicioRuta(db, usuario, datos);
      const p = { id, folio, datos, choferId, choferNombre: chofer.nombre + (segundo ? " y " + segundo.nombre : ""), segundoChoferId: segundo?.id || "", ordenar };
      setPendiente(p); setCopiada("");
      await terminar(p);
    } catch(e){ setError(mensajeError(e)); }
    setOcupado("");
  };
  /* Pasos 3 y 4 por separado: si fallan, "Reintentar" los repite sobre el MISMO servicio (no crea otro folio). */
  const terminar = async p => {
    setOcupado("Mandando la ruta al chofer…");
    const fin = await terminarAsignacion(db, usuario, llamar, p);
    setPendiente(null); quitarBorrador(almacen(), uid, p.choferId); saltarGuardado.current = true; setRecuperado(false); setNota("");
    const hecho = { folio: p.folio, chofer: p.choferNombre, id: p.id, tel: p.datos?.solicitanteContacto || "", cotizacion: fin?.cotizacionFolio || "", cotizacionLigada: fin?.cotizacionLigada === true,
      faltaRegreso: fin?.faltaRegreso === true, regresoEstimado: fin?.regresoEstimado || "", fechaServicio: p.datos?.fechaServicio || "" };
    setListo(hecho);
    setParadas([]); setIndicaciones(""); setHora("");
    onEnviado?.(hecho);
  };
  const reintentar = async () => {
    setError("");
    try { await terminar(pendiente); } catch(e){ setError(mensajeError(e)); }
    setOcupado("");
  };

  /* "Descríbelo y yo lo lleno": pone en la hoja lo que entendió la IA (ya revisado por el servidor contra las listas).
     Solo cambia lo que la IA sí encontró. Los lugares que llenó la vez anterior se reemplazan (no se duplican);
     los que Ilse agregó a mano se quedan. Los lugares nuevos quedan por confirmar en su mapa. */
  const deIA = useRef(new Set());
  const aplicarIA = async (r, avisar) => {
    const llene = [];
    setListo(null); setError(""); setCopiada("");
    if(r.choferId && activos.some(c => c.id === r.choferId)){ await elegirChofer(r.choferId); llene.push("chofer"); }
    if(r.segundoChoferId && r.segundoChoferId !== (r.choferId || choferId) && activos.some(c => c.id === r.segundoChoferId)){ setSegundoId(r.segundoChoferId); llene.push("segundo chofer"); }
    if(r.placa && camionetas.includes(r.placa)){ setPlaca(r.placa); llene.push("camioneta"); }
    if(r.fecha && r.fecha >= hoyCDMX()){ setFecha(r.fecha); setOtroDia(![hoyCDMX(), fechaMas(hoyCDMX(), 1)].includes(r.fecha)); llene.push("día"); }
    if(r.hora){ setHora(r.hora); llene.push("hora"); }
    if(r.cliente){ setCliente(r.cliente); llene.push("cliente"); }
    if(r.telCliente){ setTelCliente(r.telCliente); llene.push("WhatsApp del cliente"); }
    if(r.indicaciones){ setIndicaciones(r.indicaciones); llene.push("indicaciones"); }
    const nuevas = [], noHallados = [];
    for(const [i, x] of (r.paradas || []).entries()){
      avisar?.(`Buscando lugar ${i + 1} de ${r.paradas.length}…`);
      const extra = { tipo: x.tipo === "carga" ? "carga" : "entrega", ...(x.contacto ? { contacto: x.contacto } : {}), ...(x.telefono ? { telefono: x.telefono } : {}), ...(x.horaPactada ? { horaPactada: x.horaPactada } : {}) };
      const l = x.lugarId ? lugares.find(y => y.id === x.lugarId) : null;
      let p = null;
      if(l && Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lng)) && !(Number(l.lat) === 0 && Number(l.lng) === 0))
        p = { nombre: l.nombre || "", direccion: l.direccion || "", lat: Number(l.lat), lng: Number(l.lng), puntoId: l.id, confirmada: l.pinConfirmado === true, contacto: l.contacto || "", telefono: l.telefono || "" };
      else if(x.busqueda) p = await buscarRenglon(mapboxToken, lugares, x.busqueda, llamar).catch(() => null);
      if(!p){ noHallados.push(x.nombre || x.busqueda); continue; }
      nuevas.push({ contacto: "", telefono: "", horaPactada: "", ...p, nombre: p.nombre || x.nombre || x.busqueda, ...extra, clave: Date.now() + Math.random() + i });
    }
    if(nuevas.length){
      const viejas = deIA.current;
      setParadas(ps => [...ps.filter(p => !viejas.has(p.clave)), ...nuevas]);
      deIA.current = new Set(nuevas.map(p => p.clave));
      if(nuevas.length > 1) setOrdenar(true);
      llene.push(nuevas.length === 1 ? "1 lugar" : nuevas.length + " lugares");
    }
    return { llene, noHallados, porConfirmar: nuevas.filter(p => !p.confirmada).length };
  };

  return (
    <div data-asignar-ruta style={{ flex: 1, overflowY: "auto", padding: "24px 20px", background: "#f1f4fb" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <h1 style={{ fontFamily: DISP, fontWeight: 800, fontSize: 28, color: TEXT, margin: 0 }}>Asignar ruta</h1>
        <p style={{ color: MUTED, fontSize: 14, margin: "4px 0 16px" }}>Llena los 4 pasos y toca <b>Mandar al chofer</b>. Le aparece solo en su celular.</p>
        <LlenarConIA llamar={llamar} aplicar={aplicarIA} mensajeError={mensajeError}/>
        {copiada && !listo && <div style={{ background: BLUE + "10", border: "1.5px solid " + BLUE, borderRadius: 14, padding: 14, marginBottom: 14, fontSize: 15 }}>
          Copié <b style={{ fontFamily: MONO }}>{copiada}</b> para hoy, en el mismo orden. Revisa chofer, camioneta y lugares, y toca <b>Mandar al chofer</b>.
          <button onClick={() => setCopiada("")} aria-label="Cerrar" style={{ marginLeft: 8, background: "none", border: "none", color: MUTED, cursor: "pointer" }}>Cerrar</button></div>}
        {recuperado && !copiada && !listo && <div style={{ background: "#fff", border: "1.5px solid " + BORDER, borderRadius: 14, padding: 14, marginBottom: 14, fontSize: 15, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: 1, minWidth: 200 }}>Recuperé lo que estabas llenando. Revisa y toca <b>Mandar al chofer</b>.</span>
          <button onClick={empezarDeCero} style={{ ...boton(MUTED, false), padding: "6px 12px", minHeight: 34, fontSize: 13 }}>Empezar de cero</button></div>}
        {nota && !listo && <div style={{ background: AMBER + "12", border: "1.5px solid " + AMBER, borderRadius: 14, padding: 14, marginBottom: 14, fontSize: 15 }}>{nota}</div>}
        {listo && <div style={{ background: GREEN + "12", border: "1.5px solid " + GREEN, borderRadius: 14, padding: 14, marginBottom: 14, fontSize: 15 }}>
          Ruta <b style={{ fontFamily: MONO }}>{listo.folio}</b> mandada a <b>{listo.chofer}</b>. Ya la ve en su celular. Síguelo en <button onClick={() => onVer?.("despacho")} style={{ background: "none", border: "none", color: BLUE, fontWeight: 800, cursor: "pointer", fontSize: 15, padding: 0 }}>En vivo</button>.
          {listo.cotizacion && <div style={{ marginTop: 8, fontSize: 14 }}>{listo.cotizacionLigada ? <>Ligada a la cotización aceptada <b style={{ fontFamily: MONO }}>{listo.cotizacion}</b> (ya tiene precio aprobado).</> : <>Cotización <b style={{ fontFamily: MONO }}>{listo.cotizacion}</b> creada y ligada al servicio. El director aprueba el precio.</>}</div>}
          {listo.faltaRegreso && <div style={{ marginTop: 10 }}><div style={{ fontSize: 14, marginBottom: 6 }}>Salió foránea: confirma ahora el día que regresa (el sistema estima el {listo.regresoEstimado || "—"}).</div>
            <ConfirmarRegreso s={{ id: listo.id, fechaServicio: listo.fechaServicio, regresoEstimado: listo.regresoEstimado }} llamar={llamar} onListo={() => setListo(x => x && { ...x, faltaRegreso: false })}/></div>}
          <div style={{ marginTop: 10 }}><BotonSeguimiento servicio={{ id: listo.id, folio: listo.folio }} telefono={listo.tel} llamar={llamar}/></div></div>}

        <Paso n={1} titulo="¿Quién maneja y en qué camioneta?">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
            <div style={{ gridColumn: "1 / -1" }}><span style={{ fontSize: 12, color: MUTED, fontWeight: 700 }}>Chofer</span>
              {/* Botones grandes: en el celular se elige de un toque (sin abrir listas). */}
              <div role="radiogroup" aria-label="Chofer" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
                {activos.map(c => { const sel = c.id === choferId, ocup = ocupadoHoy(c.id);
                  return <button key={c.id} type="button" role="radio" aria-checked={sel} onClick={() => elegirChofer(c.id)}
                    style={{ ...boton(A, sel), padding: "10px 14px", minHeight: 44, fontSize: 15, textAlign: "left", lineHeight: 1.2 }}>
                    {nombreCorto(c.nombre)}{!c.authUid && <small style={{ display: "block", fontSize: 11, opacity: .8 }}>sin app</small>}
                    {ocup && <small style={{ display: "block", fontSize: 11, opacity: .8 }}>ya tiene ruta</small>}</button>; })}
              </div></div>
            {choferId && <div style={{ gridColumn: "1 / -1" }}><span style={{ fontSize: 12, color: MUTED, fontWeight: 700 }}>Segundo chofer (opcional)</span>
              <div role="radiogroup" aria-label="Segundo chofer" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
                <button type="button" role="radio" aria-checked={!segundoId} onClick={() => setSegundoId("")} style={{ ...boton(MUTED, !segundoId), padding: "8px 12px", minHeight: 40, fontSize: 14 }}>Solo uno</button>
                {activos.filter(c => c.id !== choferId).map(c => <button key={c.id} type="button" role="radio" aria-checked={c.id === segundoId} onClick={() => setSegundoId(c.id)}
                  style={{ ...boton(BLUE, c.id === segundoId), padding: "8px 12px", minHeight: 40, fontSize: 14 }}>{nombreCorto(c.nombre)}{!c.authUid ? " · sin app" : ""}</button>)}
              </div></div>}
            <label><span style={{ fontSize: 12, color: MUTED, fontWeight: 700 }}>Camioneta (placas)</span>
              <select style={caja} value={placa} onChange={e => setPlaca(e.target.value)}>
                <option value="">— Elige la camioneta —</option>
                {camionetas.map(p => <option key={p} value={p}>{p}</option>)}
              </select></label>
            <div><span style={{ fontSize: 12, color: MUTED, fontWeight: 700 }}>Día</span>
              {/* Un solo control: Hoy, Mañana u Otro día (solo entonces aparece el calendario). */}
              <span role="radiogroup" aria-label="Día" style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                {[["Hoy", hoyCDMX()], ["Mañana", fechaMas(hoyCDMX(), 1)]].map(([t, f]) => { const sel = !otroDia && fecha === f;
                  return <button key={t} type="button" role="radio" aria-checked={sel} onClick={() => { setOtroDia(false); setFecha(f); }}
                    style={{ ...boton(BLUE, sel), padding: "8px 14px", minHeight: 40, fontSize: 14 }}>{t}</button>; })}
                <button type="button" role="radio" aria-checked={otroDia || ![hoyCDMX(), fechaMas(hoyCDMX(), 1)].includes(fecha)} onClick={() => setOtroDia(true)}
                  style={{ ...boton(BLUE, otroDia || ![hoyCDMX(), fechaMas(hoyCDMX(), 1)].includes(fecha)), padding: "8px 14px", minHeight: 40, fontSize: 14 }}>Otro día</button></span>
              {(otroDia || ![hoyCDMX(), fechaMas(hoyCDMX(), 1)].includes(fecha)) && <input type="date" style={{ ...caja, marginTop: 6 }} value={fecha} min={hoyCDMX()} onChange={e => setFecha(e.target.value)}/>}</div>
            <label><span style={{ fontSize: 12, color: MUTED, fontWeight: 700 }}>Hora de salida (opcional)</span><input type="time" style={caja} value={hora} onChange={e => setHora(e.target.value)}/></label>
          </div>
          {chofer && (!chofer.authUid || enlaces[chofer.id]) && <AccesoChofer chofer={chofer} llamar={llamar} esAdmin={esAdmin}
            enlace={enlaces[chofer.id] || ""} setEnlace={e => setEnlaces(x => ({ ...x, [chofer.id]: e }))}/>}
          <div style={{ fontSize: 12, color: MUTED, marginTop: 8 }}>{esAdmin
            ? <>¿No está el chofer o la camioneta? Agrégalos en <button onClick={() => onVer?.("choferes")} style={{ background: "none", border: "none", color: BLUE, cursor: "pointer", padding: 0, fontSize: 12, fontWeight: 700 }}>Choferes y unidades</button>.</>
            : "¿No está el chofer o la camioneta? Pídele al director que lo dé de alta."}</div>
        </Paso>

        <Paso n={2} titulo="¿Para qué cliente?">
          <input style={caja} list="ar-clientes" value={cliente} onChange={e => setCliente(e.target.value)} placeholder="Escribe o elige el cliente"/>
          <datalist id="ar-clientes">{nombresClientes.map(n => <option key={n} value={n}/>)}</datalist>
          <input style={{ ...caja, marginTop: 8 }} inputMode="tel" value={telCliente} onChange={e => setTelCliente(e.target.value)}
            placeholder="WhatsApp de tu contacto en el cliente (opcional): le mandas su mapa en vivo"/>
        </Paso>

        <Paso n={3} titulo="¿A dónde va?">
          <BuscadorLugar token={mapboxToken} lugares={lugares} onElegir={agregar} llamar={llamar} cerca={paradas[paradas.length - 1]}/>
          <PegarLista token={mapboxToken} lugares={lugares} onAgregar={agregar} llamar={llamar}/>
          <div style={{ fontSize: 12, color: MUTED, margin: "6px 0 10px" }}>Busca cada lugar y confirma en el mapa que la marca cae en la puerta correcta.</div>
          {paradas.map((p, i) => <TarjetaParada key={p.clave} p={p} i={i} token={mapboxToken} cambiar={cambiar} llamar={llamar} quitar={quitar}/>)}
          {paradas.length > 1 && <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, fontSize: 14 }}>
            <input type="checkbox" checked={ordenar} onChange={e => setOrdenar(e.target.checked)}/> Que el sistema acomode las entregas por cercanía (las recolecciones van primero)</label>}
        </Paso>

        <Paso n={4} titulo="Indicaciones para el chofer">
          <textarea style={{ ...caja, minHeight: 80 }} value={indicaciones} onChange={e => setIndicaciones(e.target.value)} placeholder="Ej. Recoger 20 cajas en bodega, pedir firma y sello, entrar por andén 3…"/>
        </Paso>

        {error && <div style={{ color: ROSE, fontWeight: 700, margin: "0 0 10px" }}>{error}</div>}
        {pendiente && !ocupado && <div style={{ background: AMBER + "12", border: "1.5px solid " + AMBER, borderRadius: 12, padding: 12, marginBottom: 10, fontSize: 14 }}>
          La ruta <b style={{ fontFamily: MONO }}>{pendiente.folio}</b>{pendiente.choferNombre ? " de " + pendiente.choferNombre : ""} ya se guardó, pero no se pudo mandar al chofer.
          <span style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <button onClick={reintentar} style={boton(A)}>Terminar de mandarla</button>
            <button onClick={() => setPendiente(null)} style={{ ...boton(MUTED, false), fontSize: 13 }}>Ya no la necesito</button></span></div>}
        {/* Siempre a la vista (también en el celular): dice qué falta o manda la ruta. */}
        <div style={{ position: "sticky", bottom: 0, zIndex: 5, background: "#f1f4fb", padding: "8px 0 calc(8px + env(safe-area-inset-bottom))" }}>
          <button onClick={mandar} disabled={!!ocupado} style={{ ...boton(faltan.length ? MUTED : A), width: "100%", padding: "16px 0", fontSize: 18, opacity: ocupado ? .6 : 1 }}>
            {ocupado || (pendiente ? "Terminar de mandar " + pendiente.folio : faltan.length ? "Completa: " + faltan.join(", ") : "Mandar al chofer")}</button></div>

        <div style={{ marginTop: 24 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
            <span style={{ fontFamily: DISP, fontWeight: 800, fontSize: 18, color: TEXT }}>Rutas del día</span>
            <input type="date" style={{ ...caja, width: "auto", padding: "6px 10px" }} value={diaLista} onChange={e => setDiaLista(e.target.value)}/>
            <span style={{ fontSize: 12, color: MUTED }}>Cambia el día para ver rutas pasadas y repetirlas.</span>
          </div>
          {lista.length === 0 ? <div style={{ color: MUTED, fontSize: 14 }}>No hay rutas asignadas ese día.</div>
            : lista.map(s => { const editable = ["Asignada", "En ruta"].includes(s.estado);
              return <div key={s.id} style={{ background: "#fff", border: "1px solid " + BORDER, borderRadius: 12, padding: "10px 14px", marginBottom: 8 }}>
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <b style={{ fontFamily: MONO }}>{s.folio}</b><span>{s.choferNombre}{s.segundoChoferNombre ? " + " + s.segundoChoferNombre : ""}</span><span style={{ color: MUTED }}>· {s.unidadPlaca} · {s.empresa}</span>
                  {s.foraneo != null && <DiasFuera s={s} llamar={llamar} editable={editable}/>}
                  <span style={{ marginLeft: "auto", display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    {editable && <button onClick={() => setEditando(editando === s.id ? "" : s.id)} style={{ ...boton(A, false), padding: "5px 10px", minHeight: 30, fontSize: 12 }}>{editando === s.id ? "Cerrar" : "Editar paradas"}</button>}
                    <button onClick={() => repetir(s)} style={{ ...boton(BLUE, false), padding: "5px 10px", minHeight: 30, fontSize: 12 }}>Repetir</button>
                    {editable && <BotonSeguimiento servicio={s} telefono={s.solicitanteContacto} llamar={llamar} compacto/>}
                    <Chip color={s.estado === "En ruta" ? BLUE : ["Entregada", "Completada", "Cerrada"].includes(s.estado) ? GREEN : s.estado === "Cancelada" ? MUTED : A}>{s.estado === "Asignada" ? "Asignada · aún no sale" : s.estado}</Chip></span>
                </div>
                {editando === s.id && editable && <EditarRuta db={db} usuario={usuario} servicio={s} lugares={lugares} token={mapboxToken} llamar={llamar} onListo={() => setEditando("")}/>}
              </div>; })}
        </div>
      </div>
    </div>);
}
