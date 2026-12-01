/* CORTE DEL DÍA + CHECKLIST + INDICADORES (Operación).
   - Corte y checklist: Ilse y el director. Solo registros reales; lo que falta dice "sin registro".
   - Indicadores (solo el director): definiciones a la vista, base de cada número, tendencia mensual,
     periodo equivalente y "tiempo fuera del rango esperado" con los registros que lo explican.
   Tarjetas (sin tablas que se salgan de la pantalla del celular). Lógica en corteOperativo.ts. */
import { useEffect, useMemo, useState } from "react";
import { collection, getDocs, onSnapshot, query, where, limit } from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { errorParaPantalla } from "./errores.js";
import { CircleCheck, CircleAlert, Clock, Filter, Info } from "lucide-react";
import { corteDelDia, checklistDelDia, indicadores, periodoEquivalente, tendenciaMensual, vivo, rutasAtrasadas } from "./corteOperativo.ts";

const AZUL = "#042552", NARANJA = "#F27B13", VERDE = "#047857", ROJO = "#b91c1c", AMBAR = "#b45309", GRIS = "#56637a", LINEA = "#dbe3ef";
const SANS = "-apple-system,BlinkMacSystemFont,'SF Pro Text',system-ui,Segoe UI,Roboto,sans-serif";
const hoyCDMX = () => new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
const hhmm = t => t ? new Date(t).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Mexico_City" }) : "";
const dur = m => m == null ? "—" : m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? " " + (m % 60) + " min" : ""}` : `${m} min`;
const docs = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
const tarjeta = { background: "#fff", border: "1px solid " + LINEA, borderRadius: 14, padding: 14 };
const sel = { border: "1.5px solid " + LINEA, borderRadius: 10, padding: "9px 10px", fontSize: 15, fontFamily: SANS, background: "#fff", color: AZUL, minWidth: 0, width: "100%" };
const COLOR = { incidencia: ROJO, pendiente: AMBAR, "en ruta": "#1d4ed8", "ruta completada": VERDE, "sin actividad": GRIS };
const TEXTO_ESTADO = { incidencia: "Incidencia", pendiente: "Pendiente", "en ruta": "En ruta", "ruta completada": "Ruta completada", "sin actividad": "Sin actividad" };

function Filtros({ children }){
  return <div style={{ ...tarjeta, padding: 10, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 8, marginBottom: 10 }}>{children}</div>;
}
const Etq = ({ t, children }) => <label style={{ display: "grid", gap: 4, fontSize: 12, fontWeight: 600, color: GRIS }}>{t}{children}</label>;

/* ── Rutas de días anteriores abiertas: Ilse las ve; el director las cancela o las da por hechas (con motivo). ── */
function RutaAtrasada({ s, app, esAdmin }){
  const [accion, setAccion] = useState(""), [motivo, setMotivo] = useState(""), [paso, setPaso] = useState(""), [error, setError] = useState(""), [hecho, setHecho] = useState("");
  const mandar = async () => {
    if(motivo.trim().length < 5){ setError("Escribe qué pasó con la ruta."); return; }
    setPaso("Guardando…"); setError("");
    try { const r = await httpsCallable(getFunctions(app, "us-central1"), "oficinaCerrarRutaVieja")({ servicioId: s.id, accion, motivo: motivo.trim() }); setHecho(r.data?.estado === "Cancelada" ? "Cancelada" : "Cerrada como hecha"); }
    catch(e){ setError(errorParaPantalla(e, "cerrar-ruta-vieja", { app, rol: "admin" })); }
    setPaso("");
  };
  return <div style={{ padding: "8px 0", borderTop: "1px solid " + LINEA, fontSize: 14 }}>
    <b style={{ fontVariantNumeric: "tabular-nums" }}>{s.folio || s.id}</b> · {s.choferNombre || "Sin chofer"}{s.segundoChoferNombre ? " y " + s.segundoChoferNombre : ""}{s.empresa ? " · " + s.empresa : ""}
    <div style={{ fontSize: 13, color: GRIS }}>Del {s.fechaServicio} · {s.estado === "Asignada" ? "nunca salió" : "sigue en ruta"}{s.unidadPlaca ? " · placas " + s.unidadPlaca : ""}</div>
    {hecho ? <div style={{ color: VERDE, fontWeight: 600, marginTop: 4 }}>{hecho}. Quedó registrado con tu nombre y el motivo.</div>
      : esAdmin && <>
        <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
          <button onClick={() => { setAccion("terminar"); setError(""); }} style={{ ...sel, width: "auto", cursor: "pointer", fontWeight: 600, borderColor: accion === "terminar" ? VERDE : LINEA, color: accion === "terminar" ? VERDE : AZUL }}>Sí se hizo: cerrar</button>
          <button onClick={() => { setAccion("cancelar"); setError(""); }} style={{ ...sel, width: "auto", cursor: "pointer", fontWeight: 600, borderColor: accion === "cancelar" ? ROJO : LINEA, color: accion === "cancelar" ? ROJO : AZUL }}>No se hizo: cancelar</button>
        </div>
        {accion && <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
          <input value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={300} placeholder={accion === "cancelar" ? "¿Por qué no se hizo?" : "¿Cómo sabes que se hizo? (p. ej. el cliente confirmó)"} style={sel}/>
          <button onClick={mandar} disabled={!!paso} style={{ border: 0, borderRadius: 10, padding: "11px 0", fontWeight: 700, fontSize: 15, color: "#fff", background: accion === "cancelar" ? ROJO : VERDE, cursor: "pointer", fontFamily: SANS }}>
            {paso || (accion === "cancelar" ? "Cancelar la ruta" : "Cerrar como hecha")}</button>
        </div>}
        {error && <div style={{ color: ROJO, fontSize: 13, marginTop: 4 }}>{error}</div>}
      </>}
  </div>;
}

/* ── Corte del día ─────────────────────────────────────────────────────── */
function Corte({ db, app, esAdmin }){
  const [dia, setDia] = useState(hoyCDMX()), [f, setF] = useState({ chofer: "", placa: "", estado: "", cliente: "" });
  const [choferes, setChoferes] = useState(null), [jornadas, setJornadas] = useState([]), [delDia, setDelDia] = useState([]), [enRuta, setEnRuta] = useState([]), [sinRuta, setSinRuta] = useState([]);
  const [paradas, setParadas] = useState({}), [admin, setAdmin] = useState([]), [abierto, setAbierto] = useState(""), [asignadas, setAsignadas] = useState([]);
  useEffect(() => {
    const us = [
      onSnapshot(query(collection(db, "choferes"), limit(300)), s => setChoferes(docs(s)), () => setChoferes([])),
      onSnapshot(query(collection(db, "jornadas"), where("fecha", "==", dia), limit(300)), s => setJornadas(docs(s)), () => setJornadas([])),
      onSnapshot(query(collection(db, "servicios"), where("fechaServicio", "==", dia), limit(300)), s => setDelDia(docs(s)), () => setDelDia([])),
      onSnapshot(query(collection(db, "servicios"), where("estado", "==", "En ruta"), limit(200)), s => setEnRuta(docs(s)), () => setEnRuta([])),
      onSnapshot(query(collection(db, "dia_sin_ruta"), where("fecha", "==", dia), limit(300)), s => setSinRuta(docs(s)), () => setSinRuta([])),
      onSnapshot(query(collection(db, "servicios"), where("estado", "==", "Asignada"), limit(300)), s => setAsignadas(docs(s)), () => setAsignadas([])),
      /* Lo que debe revisar el director (Ilse no lo ve). */
      ...(esAdmin ? [onSnapshot(query(collection(db, "alertas_director"), where("atendida", "==", false), limit(200)), s => setAdmin(docs(s)), () => setAdmin([]))] : []),
    ];
    return () => us.forEach(u => u());
  }, [db, dia, esAdmin]);
  const servicios = useMemo(() => [...delDia, ...(dia === hoyCDMX() ? enRuta : [])].filter((s, i, xs) => xs.findIndex(x => x.id === s.id) === i), [delDia, enRuta, dia]);
  /* Paradas de cada ruta del día (para incidencias y ubicaciones pendientes). */
  useEffect(() => {
    let vivo = true;
    Promise.all(servicios.filter(s => s.estado !== "Cancelada").map(s => getDocs(collection(db, "servicios", s.id, "paradas")).then(p => [s.id, p.docs.map(d => d.data())]).catch(() => [s.id, []])))
      .then(xs => { if(vivo) setParadas(Object.fromEntries(xs)); });
    return () => { vivo = false; };
  }, [db, servicios.map(s => s.id + s.estado).join()]);   // eslint-disable-line react-hooks/exhaustive-deps
  const filas = useMemo(() => corteDelDia({ dia, ahoraMs: Date.now(), choferes: choferes || [], jornadas, servicios, sinRuta, paradasPorServicio: paradas }), [dia, choferes, jornadas, servicios, sinRuta, paradas]);
  const revision = admin.filter(a => ["ubicacion_pendiente", "checkin_dudoso", "km_no_coinciden", "unidad_no_coincide", "cierre_fuera_de_punto", "salida_con_ruta_pendiente"].includes(a.type))
    .map(a => `${a.titulo || a.type}${a.choferNombre ? " · " + a.choferNombre : ""}`);
  const check = checklistDelDia(filas, { esHoy: dia === hoyCDMX(), revisionAdmin: esAdmin ? revision : [] }).filter(p => esAdmin || p.clave !== "admin");
  const placas = [...new Set(filas.flatMap(x => x.placas))].sort(), clientes = [...new Set(servicios.map(s => String(s.empresa || "")).filter(Boolean))].sort();
  const vistas = filas.filter(x => (!f.chofer || x.id === f.chofer) && (!f.placa || x.placas.includes(f.placa)) && (!f.estado || x.estado === f.estado)
    && (!f.cliente || x.rutas.some(r => r.cliente === f.cliente)));
  const cambia = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  const atrasadas = rutasAtrasadas([...enRuta, ...asignadas], hoyCDMX());
  return <div style={{ fontFamily: SANS, color: AZUL }}>
    {atrasadas.length > 0 && <div style={{ ...tarjeta, marginBottom: 10, borderLeft: "4px solid " + AMBAR }}>
      <div style={{ fontWeight: 700, fontSize: 16, color: AMBAR }}>Rutas de días anteriores sin cerrar ({atrasadas.length})</div>
      <div style={{ fontSize: 13, color: GRIS, margin: "2px 0 4px" }}>{esAdmin ? "Confirma con el chofer o el cliente y ciérrala o cancélala con el motivo. Queda el rastro; no se borra nada." : "El director las revisa y las cierra o cancela."}</div>
      {atrasadas.map(s => <RutaAtrasada key={s.id} s={s} app={app} esAdmin={esAdmin}/>)}
    </div>}
    <Filtros>
      <Etq t="Fecha"><input type="date" value={dia} max={hoyCDMX()} onChange={e => setDia(e.target.value || hoyCDMX())} style={sel}/></Etq>
      <Etq t="Chofer"><select value={f.chofer} onChange={cambia("chofer")} style={sel}><option value="">Todos</option>{filas.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></Etq>
      <Etq t="Placas"><select value={f.placa} onChange={cambia("placa")} style={sel}><option value="">Todas</option>{placas.map(p => <option key={p}>{p}</option>)}</select></Etq>
      <Etq t="Estado"><select value={f.estado} onChange={cambia("estado")} style={sel}><option value="">Todos</option>{Object.entries(TEXTO_ESTADO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Etq>
      <Etq t="Cliente"><select value={f.cliente} onChange={cambia("cliente")} style={sel}><option value="">Todos</option>{clientes.map(c => <option key={c}>{c}</option>)}</select></Etq>
    </Filtros>

    {/* Checklist del día: lo urgente arriba, en rojo; lo informativo en gris. */}
    <div style={{ ...tarjeta, marginBottom: 10 }}>
      <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 6 }}>Checklist del día</div>
      {choferes === null ? <div style={{ color: GRIS }}>Cargando…</div> : check.map(p => { const ok = p.hechos >= p.total && !p.urgente;
        return <div key={p.clave} style={{ borderTop: "1px solid " + LINEA, padding: "9px 0" }}>
          <button onClick={() => setAbierto(abierto === p.clave ? "" : p.clave)} disabled={!p.detalle.length}
            style={{ width: "100%", display: "flex", gap: 10, alignItems: "center", background: "none", border: 0, padding: 0, cursor: p.detalle.length ? "pointer" : "default", fontFamily: SANS, color: AZUL, textAlign: "left" }}>
            {ok ? <CircleCheck size={20} color={VERDE}/> : p.urgente ? <CircleAlert size={20} color={ROJO}/> : <Info size={20} color={GRIS}/>}
            <span style={{ flex: 1, fontSize: 15, fontWeight: 600 }}>{p.titulo}</span>
            <span style={{ fontSize: 14, fontWeight: 700, color: p.urgente ? ROJO : ok ? VERDE : GRIS, fontVariantNumeric: "tabular-nums" }}>{p.total === 1 && ["captura", "admin"].includes(p.clave) ? (p.detalle.length ? p.detalle.length + " por revisar" : "Nada") : `${p.hechos} de ${p.total}`}</span>
          </button>
          {abierto === p.clave && <ul style={{ margin: "6px 0 0 30px", padding: 0, fontSize: 14, color: GRIS, display: "grid", gap: 3 }}>{p.detalle.map((d, i) => <li key={i}>{d}</li>)}</ul>}
        </div>; })}
    </div>

    {/* Una tarjeta por chofer: nada de tablas anchas. */}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: 10 }}>
      {vistas.map(x => <div key={x.id} style={{ ...tarjeta, borderLeft: "4px solid " + COLOR[x.estado] }}>
        <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
          <b style={{ fontSize: 16, flex: 1 }}>{x.nombre}</b>
          <span style={{ fontSize: 13, fontWeight: 700, color: COLOR[x.estado] }}>{TEXTO_ESTADO[x.estado]}</span>
        </div>
        <div style={{ fontSize: 13, color: GRIS, marginTop: 2 }}>{x.placas.length ? "Placas " + x.placas.join(", ") : "Placas: sin registro"}</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginTop: 8, fontSize: 14 }}>
          <div>Entrada: <b style={{ color: x.checkInMs ? AZUL : ROJO }}>{x.checkInMs ? hhmm(x.checkInMs) : "sin registro"}</b>{x.tardeMin > 0 && <span style={{ color: AMBAR }}> · {x.tardeMin} min tarde</span>}</div>
          <div>Salida: <b style={{ color: x.checkOutMs ? AZUL : GRIS }}>{x.checkOutMs ? hhmm(x.checkOutMs) : "sin registro"}</b></div>
          <div>Rutas: <b>{x.completadas}/{x.asignadas}</b> <span style={{ color: GRIS }}>({x.iniciadas} iniciadas)</span></div>
          <div>En ruta: <b>{dur(x.minutosEnRuta || (x.rutas.length ? 0 : null))}</b></div>
        </div>
        {x.motivoSinRuta && <div style={{ fontSize: 13, color: GRIS, marginTop: 6 }}>No sale: {x.motivoSinRuta}</div>}
        {x.rutas.map(r => <div key={r.id} style={{ fontSize: 13, marginTop: 6, padding: "6px 8px", background: "#f5f7fb", borderRadius: 8 }}>
          <b style={{ fontVariantNumeric: "tabular-nums" }}>{r.folio}</b>{r.cliente ? " · " + r.cliente : ""} · {r.estado === "Asignada" ? "sin iniciar" : r.estado}{r.deOtroDia ? ` · del ${r.fecha}` : ""}
          {r.inicioMs ? ` · ${hhmm(r.inicioMs)}–${r.finMs ? hhmm(r.finMs) : "…"} (${dur(r.minutos)})` : ""}{r.incidencias ? ` · ${r.incidencias} con problema` : ""}</div>)}
        {[...x.pendientesCorregir, ...x.faltan].length > 0 && <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13, color: ROJO, display: "grid", gap: 2 }}>
          {[...x.pendientesCorregir, ...x.faltan].map((t, i) => <li key={i}>{t}</li>)}</ul>}
      </div>)}
    </div>
    {choferes !== null && !vistas.length && <div style={{ ...tarjeta, color: GRIS }}>Ningún chofer coincide con los filtros.</div>}
  </div>;
}

/* ── Indicadores (solo el director) ────────────────────────────────────── */
const mesDe = (f, n = 0) => { const d = new Date(f.slice(0, 7) + "-01T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
function Indicadores({ db }){
  const hoy = hoyCDMX();
  const [mes, setMes] = useState(hoy.slice(0, 7)), [chofer, setChofer] = useState(""), [tipo, setTipo] = useState("");
  const [datos, setDatos] = useState(null), [ver, setVer] = useState("");
  const inicio = mesDe(hoy, -6) + "-01";
  useEffect(() => {
    let vivo = true;
    Promise.all([getDocs(query(collection(db, "choferes"), limit(300))), getDocs(query(collection(db, "jornadas"), where("fecha", ">=", inicio), limit(4000))),
      getDocs(query(collection(db, "servicios"), where("fechaServicio", ">=", inicio), limit(3000)))])
      .then(([c, j, s]) => { if(vivo) setDatos({ choferes: docs(c), jornadas: docs(j), servicios: docs(s) }); })
      .catch(() => { if(vivo) setDatos({ choferes: [], jornadas: [], servicios: [], error: true }); });
    return () => { vivo = false; };
  }, [db, inicio]);
  const filtrados = useMemo(() => {
    if(!datos) return null;
    const ok = s => (!chofer || s.choferId === chofer || s.segundoChoferId === chofer) && (!tipo || (tipo === "foranea") === (s.foraneo === true));
    return { choferes: datos.choferes.filter(c => !chofer || c.id === chofer), jornadas: datos.jornadas.filter(j => !chofer || j.choferId === chofer), servicios: datos.servicios.filter(ok) };
  }, [datos, chofer, tipo]);
  if(!filtrados) return <div style={{ ...tarjeta, color: GRIS, fontFamily: SANS }}>Cargando indicadores…</div>;
  const desde = mes + "-01", finMes = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10), hasta = finMes > hoy ? hoy : finMes;
  const r = indicadores({ desde, hasta, ...filtrados });
  const eq = periodoEquivalente(desde, hasta), ra = indicadores({ ...eq, ...filtrados });
  const meses = Array.from({ length: 6 }, (_, i) => mesDe(hoy, i - 5));
  const tend = tendenciaMensual(meses, filtrados);
  const valor = (x) => x.valor == null ? "—" : x.unidad === "min" ? dur(x.valor) : x.unidad === "%" ? x.valor + "%" : String(x.valor);
  return <div style={{ fontFamily: SANS, color: AZUL }}>
    <Filtros>
      <Etq t="Mes"><select value={mes} onChange={e => setMes(e.target.value)} style={sel}>{meses.slice().reverse().map(m => <option key={m} value={m}>{new Date(m + "-15T12:00:00Z").toLocaleDateString("es-MX", { month: "long", year: "numeric", timeZone: "UTC" })}</option>)}</select></Etq>
      <Etq t="Chofer"><select value={chofer} onChange={e => setChofer(e.target.value)} style={sel}><option value="">Todos</option>{datos.choferes.filter(vivo).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></Etq>
      <Etq t="Tipo de ruta"><select value={tipo} onChange={e => setTipo(e.target.value)} style={sel}><option value="">Todas</option><option value="local">Local</option><option value="foranea">Foránea</option></select></Etq>
    </Filtros>
    <p style={{ fontSize: 13, color: GRIS, margin: "0 0 10px", display: "flex", gap: 6, alignItems: "center" }}><Filter size={14}/> Del {desde} al {hasta}, comparado con el mismo número de días del mes anterior ({eq.desde} al {eq.hasta}). Toca un indicador para ver cómo se calcula.</p>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(160px,1fr))", gap: 8 }}>
      {r.lista.map(x => { const a = ra.lista.find(y => y.clave === x.clave);
        return <button key={x.clave} onClick={() => setVer(ver === x.clave ? "" : x.clave)} style={{ ...tarjeta, textAlign: "left", cursor: "pointer", fontFamily: SANS, color: AZUL }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: GRIS }}>{x.nombre}</div>
          <div style={{ fontSize: 24, fontWeight: 700, fontVariantNumeric: "tabular-nums", marginTop: 2 }}>{valor(x)}</div>
          <div style={{ fontSize: 12, color: GRIS }}>{x.base}{a && a.valor != null ? ` · antes ${valor(a)}` : ""}</div>
          {ver === x.clave && <div style={{ fontSize: 12, color: AZUL, marginTop: 6, borderTop: "1px solid " + LINEA, paddingTop: 6 }}>{x.definicion}</div>}
        </button>; })}
    </div>

    <div style={{ ...tarjeta, marginTop: 10 }}>
      <div style={{ fontWeight: 700, fontSize: 16 }}>Tiempo fuera del rango esperado</div>
      <div style={{ fontSize: 13, color: GRIS, margin: "2px 0 8px" }}>Rutas que tardaron más que lo normal para su tipo (más allá del 75% de las rutas más 1.5 veces la variación típica, con al menos 6 rutas para comparar). Es un dato para revisar, no una calificación: puede explicarse por número de paradas, distancia, tráfico o incidencias.</div>
      {r.fueraDeRango.length === 0 ? <div style={{ fontSize: 14, color: VERDE }}>Ninguna en este periodo (o aún no hay suficientes rutas para comparar).</div>
        : r.fueraDeRango.map(x => <div key={x.id} style={{ fontSize: 14, padding: "6px 0", borderTop: "1px solid " + LINEA }}>
          <b>{x.folio}</b> · {x.chofer || "—"} · {dur(x.minutos)} <span style={{ color: GRIS }}>(lo esperado para ruta {x.tipo}: hasta {dur(x.limite)})</span>
          <div style={{ fontSize: 13, color: GRIS }}>{[x.paradas != null && x.paradas + " paradas", x.km && x.km + " km", x.incidencias && x.incidencias + " con incidencia"].filter(Boolean).join(" · ") || "sin más datos registrados"}</div></div>)}
    </div>

    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 10, marginTop: 10 }}>
      <div style={tarjeta}>
        <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6 }}>Por chofer (rutas completadas)</div>
        {r.porChofer.length === 0 ? <div style={{ fontSize: 14, color: GRIS }}>Sin rutas en el periodo.</div> : r.porChofer.map(c => <div key={c.id} style={{ fontSize: 14, padding: "6px 0", borderTop: "1px solid " + LINEA }}>
          <b>{c.nombre}</b> · {c.completadas} de {c.asignadas} · total {dur(c.minutosTotal)} · mediana {dur(c.medianaMin)}
          <div style={{ fontSize: 12, color: GRIS }}>{c.local} locales · {c.foranea} foráneas</div></div>)}
      </div>
      <div style={tarjeta}>
        <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6, display: "flex", gap: 6, alignItems: "center" }}><Clock size={16}/> Tendencia mensual</div>
        {tend.map(m => <div key={m.mes} style={{ fontSize: 13, padding: "6px 0", borderTop: "1px solid " + LINEA }}>
          <b>{new Date(m.mes + "-15T12:00:00Z").toLocaleDateString("es-MX", { month: "short", year: "numeric", timeZone: "UTC" })}</b> · {m.rutas} rutas
          <div style={{ color: GRIS }}>Completadas {m.completadas ?? "—"}% · Check-in {m.checkin ?? "—"}% · Check-out {m.checkout ?? "—"}% · Mediana {dur(m.medianaRuta)} · Puntualidad {m.puntualidad ?? "—"}% · Con incidencia {m.incidencias ?? "—"}%</div></div>)}
      </div>
    </div>
    {datos.error && <p style={{ color: ROJO, fontSize: 13 }}>No se pudieron cargar todos los registros. Recarga la página.</p>}
  </div>;
}

export default function CorteOperativo({ db, app, usuario, vista = "corte" }){
  const esAdmin = usuario?.rol === "admin";
  /* Mismo contenedor que las demás pantallas de Operación: centrado, con margen y ancho máximo. */
  return <div style={{ flex: 1, overflowY: "auto", padding: "18px 20px 28px", background: "#F4F6FA" }}>
    <div style={{ maxWidth: 1180, margin: "0 auto" }}>
      {vista === "indicadores" && esAdmin ? <Indicadores db={db}/> : <Corte db={db} app={app} esAdmin={esAdmin}/>}
    </div></div>;
}
