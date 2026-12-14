/* PLAN DEL DÍA (operaciones, justo después de su entrada): cada chofer con su ruta de hoy
   o con el motivo por el que no sale. Mientras falte alguno no se entra al sistema.
   "Asignar ruta" abre la hoja con ESE chofer ya elegido; "Repetir su última ruta" la copia de un toque.
   Al mandarla se regresa solo al plan. Después de entrar, AvisoPlan sigue avisando arriba si algo falta.
   Lógica en planDia.ts. */
import { suscribirServiciosDelDia } from "./serviciosDelDia.js";
import { terminoAntesDe, rangoServicio } from "./functions/lib/fechasServicio.js";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query, where, limit } from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { Check, ChevronLeft, Clock, RotateCcw, TriangleAlert } from "lucide-react";
import { planDelDia, MOTIVOS } from "./planDia.ts";
import { errorParaPantalla } from "./errores.js";

const AsignarRuta = lazy(() => import("./AsignarRuta.jsx"));
const Seguimiento = lazy(() => import("./AsignarRuta.jsx").then(m => ({ default: m.BotonSeguimiento })));
const AZUL = "#042552", NARANJA = "#F27B13", VERDE = "#047857", ROJO = "#b91c1c", AMBAR = "#b45309", GRIS = "#56637a", LINEA = "#dbe3ef";
const SANS = "-apple-system,BlinkMacSystemFont,'SF Pro Text',system-ui,Segoe UI,Roboto,sans-serif";
const hoyCDMX = () => new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
const fechaCorta = f => { const d = new Date(f + "T12:00:00Z"); return isNaN(d) ? f : d.toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: "UTC" }); };
const clave = (uid, dia) => `dmov_plan_${uid}_${dia}`;
const primerNombre = n => { const ps = String(n || "").trim().replace(/^jos[eé]\s+/i, "").split(/\s+/); const w = ps[0] || ""; return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ""; };
const caja = { minHeight: "100dvh", background: "#f2f4f8", fontFamily: SANS, color: AZUL,
  padding: "calc(18px + env(safe-area-inset-top)) 14px calc(110px + env(safe-area-inset-bottom))" };
const tarjeta = { background: "#fff", borderRadius: 16, padding: 16, border: "1px solid " + LINEA, marginBottom: 10 };
const btn = (fondo, lleno = true) => ({ border: lleno ? 0 : "1.5px solid " + fondo, borderRadius: 12, padding: "12px 0", fontSize: 15, fontWeight: 600,
  color: lleno ? "#fff" : fondo, background: lleno ? fondo : "#fff", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, fontFamily: SANS });
const chip = activo => ({ border: "1.5px solid " + (activo ? AZUL : LINEA), background: activo ? AZUL + "0d" : "#fff", color: AZUL,
  borderRadius: 12, padding: "10px 12px", fontSize: 15, fontWeight: 600, cursor: "pointer", textAlign: "left", fontFamily: SANS });

/** Datos del plan de hoy (choferes, rutas, motivos) y las rutas de días pasados que no se terminaron. */
export function usePlanDelDia(db){
  const dia = hoyCDMX();
  const [choferes, setChoferes] = useState(null), [delDia, setDelDia] = useState([]), [enRuta, setEnRuta] = useState([]), [asignadas, setAsignadas] = useState([]), [sinRuta, setSinRuta] = useState([]);
  const [ahoraMs, setAhoraMs] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAhoraMs(Date.now()), 60000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const docs = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
    const us = [
      onSnapshot(query(collection(db, "choferes"), limit(300)), s => setChoferes(docs(s)), () => setChoferes([])),
      suscribirServiciosDelDia(db, dia, setDelDia),
      onSnapshot(query(collection(db, "servicios"), where("estado", "==", "En ruta"), limit(200)), s => setEnRuta(docs(s)), () => {}),
      onSnapshot(query(collection(db, "servicios"), where("estado", "==", "Asignada"), limit(200)), s => setAsignadas(docs(s)), () => {}),
      onSnapshot(query(collection(db, "dia_sin_ruta"), where("fecha", "==", dia), limit(300)), s => setSinRuta(docs(s)), () => {}),
    ];
    return () => us.forEach(u => u());
  }, [db, dia]);
  const p = useMemo(() => planDelDia({ choferes: choferes || [], servicios: [...delDia, ...enRuta], sinRuta, dia, ahoraMs }), [choferes, delDia, enRuta, sinRuta, dia, ahoraMs]);
  /* Rutas de días pasados que siguen abiertas: el chofer no las terminó o nunca salió. */
  const atrasadas = useMemo(() => [...enRuta, ...asignadas].filter(s => terminoAntesDe(s, dia) && !s.historico && !s.eliminado)
    .filter((s, i, xs) => xs.findIndex(x => x.id === s.id) === i).sort((a, b) => String(a.fechaServicio).localeCompare(String(b.fechaServicio))), [enRuta, asignadas, dia]);
  return { dia, choferes, plan: p, atrasadas, cargando: choferes === null };
}

function Fila({ f, app, onAsignar }){
  const [abierto, setAbierto] = useState(false), [motivo, setMotivo] = useState(""), [nota, setNota] = useState(""), [ocupado, setOcupado] = useState(false), [error, setError] = useState("");
  const guardar = async () => {
    if(!motivo) return setError("Elige un motivo");
    if(motivo === "otro" && !nota.trim()) return setError("Escribe el motivo");
    setOcupado(true); setError("");
    try { await httpsCallable(getFunctions(app, "us-central1"), "oficinaDiaSinRuta")({ choferId: f.id, motivo, nota: nota.trim() }); setAbierto(false); }
    catch(e){ setError(errorParaPantalla(e, "plan-del-dia", { app })); }
    setOcupado(false);
  };
  const estado = { con_ruta: { c: VERDE, t: "Con ruta: " + f.rutas.join(", ") }, justificado: { c: GRIS, t: "No sale: " + f.motivo + (f.nota ? " · " + f.nota : "") },
    vencido: { c: ROJO, t: "Ya pasaron 2 h esperando pedido. Asígnale ruta o cambia el motivo." }, pendiente: { c: ROJO, t: "Falta: asígnale ruta o di por qué no sale" } }[f.estado];
  const falta = f.estado === "pendiente" || f.estado === "vencido";
  return <div style={{ ...tarjeta, borderLeft: "4px solid " + estado.c }}>
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <div style={{ fontWeight: 700, fontSize: 17, flex: 1 }}>{f.nombre}</div>
      {f.estado === "con_ruta" && <Check size={20} color={VERDE} strokeWidth={2.4} aria-label="Con ruta"/>}
    </div>
    <div style={{ color: estado.c, fontWeight: 600, fontSize: 14, marginTop: 2 }}>{estado.t}</div>
    {(falta || f.estado === "justificado") && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 12 }}>
      <button onClick={() => onAsignar({ choferId: f.id })} style={btn(NARANJA)}>Asignar ruta</button>
      <button onClick={() => onAsignar({ choferId: f.id, repetir: true })} style={btn(AZUL, false)}><RotateCcw size={16}/> Repetir su última</button>
      <button onClick={() => setAbierto(!abierto)} style={{ ...btn(GRIS, false), gridColumn: "1 / -1", borderColor: LINEA }}>{f.estado === "justificado" ? "Cambiar motivo" : "No sale hoy"}</button>
    </div>}
    {abierto && <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
      {MOTIVOS.map(m => <button key={m.k} onClick={() => { setMotivo(m.k); setError(""); }} style={chip(motivo === m.k)}>{m.t}{m.sub ? <div style={{ fontSize: 12, fontWeight: 500, color: GRIS }}>{m.sub}</div> : null}</button>)}
      {motivo && <input value={nota} onChange={e => setNota(e.target.value)} placeholder={motivo === "otro" ? "Escribe el motivo (obligatorio)" : "Nota (opcional)"} maxLength={300}
        style={{ border: "1.5px solid " + LINEA, borderRadius: 12, padding: "12px", fontSize: 16, fontFamily: SANS }}/>}
      {error && <div style={{ color: ROJO, fontWeight: 600 }}>{error}</div>}
      <button onClick={guardar} disabled={ocupado} style={{ ...btn(motivo ? AZUL : "#b9c2d0") }}>{ocupado ? "Guardando…" : "Guardar motivo"}</button>
    </div>}
  </div>;
}

/** Rutas de días pasados sin terminar: se ven en el plan para que no se queden abiertas. */
function Atrasadas({ lista }){
  if(!lista.length) return null;
  return <div style={{ ...tarjeta, borderLeft: "4px solid " + AMBAR }}>
    <div style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 700, fontSize: 16, color: AMBAR }}><Clock size={18}/> Rutas de días pasados sin terminar</div>
    <div style={{ fontSize: 13, color: GRIS, margin: "4px 0 10px" }}>Pídele al chofer que la termine en su app. Si ya no va, avísale al director para cancelarla.</div>
    {lista.map(s => <div key={s.id} style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 14, padding: "8px 0", borderTop: "1px solid " + LINEA }}>
      <b style={{ fontVariantNumeric: "tabular-nums" }}>{s.folio || s.id}</b>
      <span>{s.choferNombre || "Sin chofer"}</span>
      <span style={{ color: GRIS }}>· del {rangoServicio(s) || fechaCorta(s.fechaServicio)} · {s.estado === "Asignada" ? "nunca salió" : "sigue en ruta"}</span>
    </div>)}
  </div>;
}

export default function PlanDelDia({ db, app, usuario, mapboxToken, forzar = false, onListo, onSalir }){
  const { dia, choferes, plan: p, atrasadas, cargando } = usePlanDelDia(db);
  const [asignando, setAsignando] = useState(null), [hecho, setHecho] = useState(null);
  /* Si ya lo completó hoy en este equipo, no se le vuelve a pedir (salvo que lo abra desde el aviso de arriba). */
  useEffect(() => { if(forzar) return; try { if(localStorage.getItem(clave(usuario.uid, dia)) === "ok") onListo(); } catch {} }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const entrar = () => { try { localStorage.setItem(clave(usuario.uid, dia), "ok"); } catch {} onListo(); };
  const llamar = (n, d) => httpsCallable(getFunctions(app, "us-central1"), n)(d).then(r => r.data);
  const pendientes = p.filas.filter(f => f.estado === "pendiente" || f.estado === "vencido");

  /* Una sola zona que se desplaza (la hoja); la barra de arriba queda fija. */
  if(asignando) return <div style={{ height: "100dvh", overflow: "hidden", background: "#f1f4fb", display: "flex", flexDirection: "column" }}>
    <div style={{ flexShrink: 0, zIndex: 50, background: AZUL, color: "#fff", padding: "calc(10px + env(safe-area-inset-top)) 12px 10px", display: "flex", alignItems: "center", gap: 10, fontFamily: SANS }}>
      <button onClick={() => setAsignando(null)} style={{ border: 0, borderRadius: 10, background: "rgba(255,255,255,.14)", color: "#fff", fontWeight: 600, fontSize: 15, padding: "8px 12px 8px 6px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 2 }}><ChevronLeft size={18}/> Plan del día</button>
      <span style={{ fontWeight: 500, fontSize: 14, opacity: .9 }}>Lo que llenes se guarda solo</span>
    </div>
    <Suspense fallback={<div style={{ padding: 30, color: GRIS, fontFamily: SANS }}>Abriendo…</div>}>
      <AsignarRuta key={asignando.choferId + (asignando.repetir ? "-r" : "")} db={db} app={app} usuario={usuario} mapboxToken={mapboxToken} inicio={asignando}
        choferesListos={choferes || null} onVer={() => setAsignando(null)} onEnviado={x => { setHecho(x); setAsignando(null); window.scrollTo?.(0, 0); }}/></Suspense>
  </div>;

  return (
    <div style={caja}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <div style={{ fontWeight: 600, fontSize: 12, letterSpacing: ".1em", textTransform: "uppercase", color: NARANJA }}>Plan del día</div>
        <h1 style={{ fontSize: 26, margin: "4px 0 6px", fontWeight: 700, letterSpacing: "-.01em" }}>Buenos días{primerNombre(usuario?.nombre) ? ", " + primerNombre(usuario.nombre) : ""}</h1>
        {/* El aviso al hacer su entrada: qué falta, con nombres. */}
        <p style={{ color: cargando ? GRIS : p.faltan ? ROJO : VERDE, fontSize: 16, fontWeight: 600, margin: "0 0 4px" }}>
          {cargando ? "Revisando a los choferes…" : p.faltan ? `Hoy ${p.faltan === 1 ? "falta 1 chofer" : `faltan ${p.faltan} choferes`} por ruta: ${pendientes.map(f => primerNombre(f.nombre) || f.nombre).join(", ")}.` : "Todos los choferes tienen ruta o motivo."}</p>
        <p style={{ color: GRIS, fontSize: 14, margin: "0 0 14px" }}>Toca <b>Asignar ruta</b> en cada chofer, o <b>No sale hoy</b> si no trabaja. Así el director sabe qué hace cada quien.</p>
        {hecho && <div style={{ ...tarjeta, borderLeft: "4px solid " + VERDE }}>
          <div style={{ fontWeight: 700, color: VERDE, display: "flex", gap: 6, alignItems: "center" }}><Check size={18} strokeWidth={2.4}/> Ruta {hecho.folio} mandada a {hecho.chofer}</div>
          <div style={{ fontSize: 14, color: GRIS, marginTop: 2 }}>Ya la ve en su celular.{hecho.cotizacion ? (hecho.cotizacionLigada ? ` Ligada a la cotización aceptada ${hecho.cotizacion}.` : ` Cotización ${hecho.cotizacion} creada; el director aprueba el precio.`) : ""}</div>
          <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Suspense fallback={null}><Seguimiento servicio={{ id: hecho.id, folio: hecho.folio }} telefono={hecho.tel} llamar={llamar}/></Suspense>
            <button onClick={() => setHecho(null)} style={{ border: 0, background: "none", color: GRIS, fontWeight: 600, cursor: "pointer", fontSize: 14 }}>Cerrar</button>
          </div></div>}
        <Atrasadas lista={atrasadas}/>
        {cargando ? <div style={{ color: GRIS }}>Cargando choferes…</div>
          : p.filas.length === 0 ? <div style={tarjeta}>No hay choferes activos.</div>
          : p.filas.map(f => <Fila key={f.id} f={f} app={app} onAsignar={x => { setHecho(null); setAsignando(x); }}/>)}
      </div>
      <div style={{ position: "fixed", left: 0, right: 0, bottom: 0, background: "rgba(255,255,255,.96)", backdropFilter: "blur(12px)", borderTop: "1px solid " + LINEA, padding: "12px 14px calc(12px + env(safe-area-inset-bottom))", fontFamily: SANS }}>
        <div style={{ maxWidth: 560, margin: "0 auto", display: "flex", gap: 10, alignItems: "center" }}>
          <button onClick={onSalir} style={{ border: 0, background: "none", color: GRIS, fontWeight: 600, fontSize: 15, padding: "12px 6px", cursor: "pointer" }}>Salir</button>
          <button onClick={entrar} disabled={!p.completo || cargando} style={{ ...btn(p.completo && !cargando ? VERDE : "#b9c2d0"), flex: 1, padding: "15px 0", fontSize: 17, borderRadius: 14, cursor: p.completo ? "pointer" : "not-allowed" }}>
            {cargando ? "Cargando…" : p.completo ? `Listo · entrar (${p.conRuta} con ruta${p.sinSalir ? `, ${p.sinSalir} no salen` : ""})` : p.faltan === 1 ? "Falta 1 chofer" : `Faltan ${p.faltan} choferes`}</button>
        </div>
      </div>
    </div>);
}

/** Ya dentro del sistema: si algo del plan quedó pendiente (p. ej. venció un "espera pedido"), avisa arriba hasta que se resuelva. */
export function AvisoPlan({ db, onAbrir }){
  const { plan: p, atrasadas, cargando } = usePlanDelDia(db);
  if(cargando || (!p.faltan && !atrasadas.length)) return null;
  const nombres = p.filas.filter(f => f.estado === "pendiente" || f.estado === "vencido").map(f => primerNombre(f.nombre) || f.nombre).join(", ");
  const texto = p.faltan ? `Plan del día: ${p.faltan === 1 ? "falta 1 chofer" : `faltan ${p.faltan} choferes`} por ruta (${nombres}).` : `Hay ${atrasadas.length === 1 ? "1 ruta" : atrasadas.length + " rutas"} de días pasados sin terminar.`;
  return <div role="status" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", background: p.faltan ? "#fdecec" : "#fdf3e6", color: p.faltan ? ROJO : AMBAR,
    borderBottom: "1px solid " + (p.faltan ? "#f5c2c2" : "#f3d9b5"), padding: "10px 16px", fontFamily: SANS, fontSize: 14, fontWeight: 600 }}>
    <TriangleAlert size={18}/><span style={{ flex: 1, minWidth: 200 }}>{texto}</span>
    <button onClick={onAbrir} style={{ ...btn(p.faltan ? ROJO : AMBAR), padding: "8px 14px", fontSize: 14 }}>Abrir plan del día</button>
  </div>;
}
