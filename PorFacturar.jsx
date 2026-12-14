/* POR FACTURAR · servicios terminados que todavía no tienen factura, y la solicitud
   semanal a Katia. El servidor arma el corte cada lunes; aquí Iván lo revisa, descarga
   el Excel, manda el correo y lo marca como enviado. Nada se manda solo. */
import { useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, query, where, limit, orderBy, updateDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { BLUE, GREEN, ROSE, AMBER, VIOLET, MUTED, TEXT, BORDER, DISP, boton, dinero, caja, Chip } from "./uiBasico.jsx";
import { ESTADOS_TERMINADOS, DIAS_ALERTA, TEXTO_MOTIVO, porFacturar, correoCorte, folioVisible } from "./functions/lib/porFacturar.js";

const hoyLocal = () => { const d = new Date(), p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const tarjeta = { background: "#fff", border: "1px solid " + BORDER, borderRadius: 14, padding: "14px 16px", marginBottom: 14 };
const titulo = { fontFamily: DISP, fontWeight: 800, fontSize: 16, color: TEXT, margin: "0 0 4px" };
const nota = { fontSize: 12, color: MUTED, margin: "0 0 10px" };
const fila = { display: "grid", gridTemplateColumns: "minmax(110px,auto) minmax(0,1fr) auto", gap: 10, alignItems: "center", padding: "9px 0", borderTop: "1px solid " + BORDER, fontSize: 13 };

/** Servicios terminados con su precio (solo el director lee servicios_precios). */
export function useServiciosTerminados(db){
  const [srv, setSrv] = useState(null), [precios, setPrecios] = useState({});
  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, "servicios"), where("estado", "in", ESTADOS_TERMINADOS), limit(1000)), x => setSrv(x.docs.map(d => ({ id: d.id, ...d.data() }))), () => setSrv([]));
    const u2 = onSnapshot(collection(db, "servicios_precios"), x => setPrecios(Object.fromEntries(x.docs.map(d => [d.id, d.data().precio]))), () => setPrecios({}));
    return () => { u1(); u2(); };
  }, [db]);
  return useMemo(() => srv && srv.map(s => ({ ...s, precio: precios[s.id] })), [srv, precios]);
}

function Acciones({ f, vivas, llamar, avisar }){
  const [abierto, setAbierto] = useState(false), [fid, setFid] = useState(""), [motivo, setMotivo] = useState(""), [ocupado, setOcupado] = useState(false);
  const opciones = useMemo(() => [...vivas].sort((a, b) => String(b.fechaEmision || "").localeCompare(String(a.fechaEmision || ""))).slice(0, 80), [vivas, f.empresa]);
  const guardar = async datos => { setOcupado(true); try { await llamar("ligarServicioFactura", { servicioId: f.id, ...datos }); avisar("Listo: " + f.folio); setAbierto(false); } catch(e){ avisar(e.message, "err"); } finally { setOcupado(false); } };
  if(!abierto) return <button className="btn" onClick={() => setAbierto(true)} style={{ ...boton(MUTED, false), padding: "5px 10px", fontSize: 12 }}>Ya tiene factura / no se factura</button>;
  return <div style={{ gridColumn: "1 / -1", display: "grid", gap: 8, background: "#F7F9FC", borderRadius: 10, padding: 10 }}>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <select value={fid} onChange={e => setFid(e.target.value)} style={{ ...caja, flex: "1 1 260px" }} aria-label="Factura que ya cubre este servicio">
        <option value="">Elige la factura que ya lo cubre…</option>
        {opciones.map(x => <option key={x.id} value={x.id}>{folioVisible(x)} · {x.empresa} · {dinero(x.subtotal)} · {String(x.servicio || "").slice(0, 60)}</option>)}
      </select>
      <button className="btn" disabled={!fid || ocupado} onClick={() => guardar({ facturaId: fid })} style={boton(BLUE)}>Ligar</button>
    </div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <input value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="O escribe por qué no se factura (cortesía, cancelado…)" style={{ ...caja, flex: "1 1 260px" }} />
      <button className="btn" disabled={motivo.trim().length < 4 || ocupado} onClick={() => guardar({ noSeFactura: motivo })} style={boton(ROSE, false)}>No se factura</button>
      <button className="btn" onClick={() => setAbierto(false)} style={boton(MUTED, false)}>Cerrar</button>
    </div>
  </div>;
}

function Lista({ filas, vacio, vivas, llamar, avisar, conAcciones }){
  if(!filas.length) return <p style={{ ...nota, margin: 0 }}>{vacio}</p>;
  return <div>{filas.map(f => <div key={f.id} style={fila}>
    <div><b>{f.folio}</b><div style={{ fontSize: 11, color: f.dias > DIAS_ALERTA ? ROSE : MUTED, fontWeight: f.dias > DIAS_ALERTA ? 700 : 400 }}>{f.dias} día{f.dias === 1 ? "" : "s"} terminado</div></div>
    <div style={{ minWidth: 0 }}>
      <div style={{ overflowWrap: "anywhere" }}>{f.empresa || "Sin cliente"}{f.cotizacion ? " · " + f.cotizacion : ""}</div>
      <div style={{ fontSize: 12, color: MUTED }}>
        {f.factura ? <>Ya está en la factura <b>{f.factura.folio}</b>; se liga sola en el corte</> : f.motivo ? <span style={{ color: AMBER, fontWeight: 600 }}>{TEXTO_MOTIVO[f.motivo]}</span> : "Lista para pedir a Katia"}
      </div>
    </div>
    <div style={{ textAlign: "right", fontWeight: 700 }}>{dinero(f.precio)}</div>
    {conAcciones && <Acciones f={f} vivas={vivas} llamar={llamar} avisar={avisar} />}
  </div>)}</div>;
}

function Corte({ c, facturas, descargar, avisar, db, uid }){
  const [ocupado, setOcupado] = useState(false);
  const docs = (c.facturaIds || []).map(id => facturas.find(f => f.id === id)).filter(Boolean);
  const correo = correoCorte(c);
  const mailto = `mailto:${correo.para}?cc=${encodeURIComponent(correo.cc)}&subject=${encodeURIComponent(correo.asunto)}&body=${encodeURIComponent(correo.cuerpo)}`;
  const copiar = async () => { try { await navigator.clipboard.writeText(`Para: ${correo.para}\nCC: ${correo.cc}\nAsunto: ${correo.asunto}\n\n${correo.cuerpo}`); avisar("Correo copiado"); } catch { avisar("No se pudo copiar", "err"); } };
  const enviado = async () => { setOcupado(true); try { await updateDoc(doc(db, "cortesFacturacion", c.id), { estado: "Enviada", enviadaEn: serverTimestamp(), enviadaPor: uid || "" }); avisar("Corte marcado como enviado"); } catch(e){ avisar(e.message, "err"); } finally { setOcupado(false); } };
  const quitar = async x => {
    if(!window.confirm(`¿Quitar ${x.servicioFolio} de esta solicitud? Su factura queda cancelada y el servicio regresa a "Por facturar".`)) return;
    const resto = (c.facturas || []).filter(y => y.id !== x.id), r2 = n => Math.round(n * 100) / 100;
    const lote = writeBatch(db);
    lote.update(doc(db, "facturas", x.id), { status: "Cancelada", notas: `Quitada del corte ${c.id}` });
    lote.update(doc(db, "cortesFacturacion", c.id), { facturas: resto, facturaIds: resto.map(y => y.id), subtotal: r2(resto.reduce((a, y) => a + y.subtotal, 0)), total: r2(resto.reduce((a, y) => a + y.total, 0)) });
    try { await lote.commit(); avisar("Quitada: " + x.servicioFolio); } catch(e){ avisar(e.message, "err"); }
  };
  const porEnviar = c.estado === "Por enviar";
  return <div style={{ ...tarjeta, borderLeft: "3px solid " + (porEnviar ? VIOLET : GREEN) }}>
    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
      <h3 style={titulo}>Solicitud del {c.fecha} · {(c.facturas || []).length} factura{(c.facturas || []).length === 1 ? "" : "s"} · {dinero(c.subtotal)} + IVA</h3>
      <Chip color={porEnviar ? VIOLET : GREEN}>{porEnviar ? "Por enviar" : "Enviada"}</Chip>
    </div>
    <p style={nota}>Para {correo.para} · CC {correo.cc}</p>
    {(c.facturas || []).map(x => <div key={x.id} style={fila}>
      <b>{x.servicioFolio}</b>
      <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>{x.empresa}<div style={{ fontSize: 12, color: MUTED }}>{x.servicio}</div></div>
      <div style={{ textAlign: "right" }}><b>{dinero(x.subtotal)}</b>{porEnviar && <div><button className="btn" onClick={() => quitar(x)} style={{ background: "none", border: "none", color: ROSE, fontSize: 12, cursor: "pointer", padding: 0 }}>Quitar</button></div>}</div>
    </div>)}
    {porEnviar && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
      <button className="btn" onClick={() => descargar(docs, "Corte-" + c.fecha)} disabled={!docs.length} style={boton(BLUE)}>1. Descargar Excel</button>
      <a className="btn" href={mailto} style={{ ...boton(BLUE, false), textDecoration: "none" }}>2. Abrir el correo</a>
      <button className="btn" onClick={copiar} style={boton(MUTED, false)}>Copiar texto del correo</button>
      <button className="btn" onClick={enviado} disabled={ocupado} style={boton(GREEN)}>3. Ya lo mandé</button>
    </div>}
    {porEnviar && <p style={{ ...nota, margin: "8px 0 0" }}>El correo se abre con destinatarios y texto; adjunta el Excel que descargaste y mándalo tú.</p>}
  </div>;
}

export default function PorFacturar({ db, app, facturas, descargar, avisar, uid }){
  const servicios = useServiciosTerminados(db);
  const [cortes, setCortes] = useState([]), [ocupado, setOcupado] = useState(false), [verHist, setVerHist] = useState(false);
  useEffect(() => onSnapshot(query(collection(db, "cortesFacturacion"), orderBy("fecha", "desc"), limit(8)), x => setCortes(x.docs.map(d => ({ id: d.id, ...d.data() }))), () => setCortes([])), [db]);
  const fns = useMemo(() => getFunctions(app, "us-central1"), [app]);
  const llamar = (n, d) => httpsCallable(fns, n)(d).then(r => r.data);
  const r = useMemo(() => servicios ? porFacturar(servicios, facturas, hoyLocal()) : null, [servicios, facturas]);
  const vivas = useMemo(() => facturas.filter(f => !["Cancelada", "Borrada"].includes(f.status)), [facturas]);
  const armar = async () => {
    setOcupado(true);
    try { const x = await llamar("generarCorteFacturacion", {});
      avisar(x.nuevas ? `Solicitud lista: ${x.nuevas} factura${x.nuevas > 1 ? "s" : ""}${x.ligados ? ` · ${x.ligados} servicios ligados a facturas que ya existían` : ""}` : x.ligados ? `${x.ligados} servicios ligados a facturas que ya existían; nada nuevo por pedir` : "No hay servicios listos para pedir");
    } catch(e){ avisar(e.message, "err"); } finally { setOcupado(false); }
  };
  if(!r) return <p style={nota}>Cargando servicios…</p>;
  const pendientes = cortes.filter(c => c.estado === "Por enviar"), enviados = cortes.filter(c => c.estado !== "Por enviar").slice(0, 3);
  return <div>
    <div style={{ ...tarjeta, display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
      <div>
        <h2 style={{ ...titulo, fontSize: 18 }}>{r.listos.length} listo{r.listos.length === 1 ? "" : "s"} para pedir · {dinero(r.montoListos)}</h2>
        <p style={{ ...nota, margin: 0 }}>
          {r.atrasados.length ? <span style={{ color: ROSE, fontWeight: 700 }}>{r.atrasados.length} con más de {DIAS_ALERTA} días sin factura. </span> : null}
          Cada lunes a las 8:00 el sistema arma la solicitud a Katia con los servicios listos y te avisa.
        </p>
      </div>
      <button className="btn" onClick={armar} disabled={ocupado} style={boton(VIOLET)}>{ocupado ? "Armando…" : "Armar solicitud ahora"}</button>
    </div>
    {pendientes.map(c => <Corte key={c.id} c={c} facturas={facturas} descargar={descargar} avisar={avisar} db={db} uid={uid} />)}
    <div style={tarjeta}>
      <h3 style={titulo}>Listos para pedir</h3>
      <p style={nota}>Tienen cotización enviada o aceptada y precio aprobado. Entran a la siguiente solicitud.</p>
      <Lista filas={r.listos} vacio="Nada pendiente." vivas={vivas} llamar={llamar} avisar={avisar} conAcciones />
    </div>
    <div style={tarjeta}>
      <h3 style={titulo}>No entran todavía</h3>
      <p style={nota}>Sin cotización escrita no se factura. Cuando tengan su cotización enviada y su precio, entran solos al corte.</p>
      <Lista filas={r.faltaCotizacion} vacio="Todos tienen cotización." vivas={vivas} llamar={llamar} avisar={avisar} conAcciones />
    </div>
    {r.sinLigar.length > 0 && <div style={tarjeta}>
      <h3 style={titulo}>Ya facturados, falta ligarlos ({r.sinLigar.length})</h3>
      <p style={nota}>Una factura los menciona por su cotización o folio. El corte los liga sin pedir otra factura.</p>
      <Lista filas={r.sinLigar} vacio="" vivas={vivas} llamar={llamar} avisar={avisar} />
    </div>}
    {r.historicos.length > 0 && <div style={tarjeta}>
      <h3 style={titulo}>Históricos de la bitácora ({r.historicos.length})</h3>
      <p style={nota}>Servicios de mayo y junio capturados después, sin cotización: se facturaron antes del sistema. No generan avisos.</p>
      <button className="btn" onClick={() => setVerHist(v => !v)} style={boton(MUTED, false)}>{verHist ? "Ocultar" : "Ver la lista"}</button>
      {verHist && <Lista filas={r.historicos} vacio="" vivas={vivas} llamar={llamar} avisar={avisar} conAcciones />}
    </div>}
    {enviados.map(c => <Corte key={c.id} c={c} facturas={facturas} descargar={descargar} avisar={avisar} db={db} uid={uid} />)}
  </div>;
}
