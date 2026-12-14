/* CENTRO DE MANDO (tipo C5) · solo el director. Una sola pantalla oscura para monitor grande:
   choferes en vivo en el mapa, la oficina en vivo (Ilse), el dinero del mes contra el punto de equilibrio,
   los gastos y las "cosas raras". Lo operativo se actualiza solo (en vivo); el dinero cada 10 minutos.
   La lógica vive en centroMando.ts (probada en centroMando.test.js). Link directo: /c5 */
import { vigenteEn } from "./functions/lib/fechasServicio.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { collection, onSnapshot, query, where, orderBy, limit, getDocs, Timestamp } from "firebase/firestore";
import { choferesEnVivo, oficinaEnVivo, dineroDelMes, cosasRaras, diaCDMX, fmt, dur } from "./centroMando.ts";
import { MESES_CORTOS } from "./finanzas.ts";
import { cargarGoogleMaps } from "./mapaGoogle.js";

/* Paleta del centro de mando (fondo oscuro, contraste alto, nunca solo color: siempre va texto). */
const BG = "#060B16", PANEL = "#0D1526", LINEA = "#1C2A44", TXT = "#E6EDF7", TENUE = "#8A9BB8";
const CYAN = "#22D3EE", VERDE = "#34D399", AMBAR = "#FBBF24", ROJO = "#F87171", NARANJA = "#F27B13";
const FUENTE = "'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";
const NUM = { fontVariantNumeric: "tabular-nums" };
const COLOR_SENAL = { "en vivo": VERDE, "con retraso": AMBAR, "sin señal": ROJO, nunca: TENUE };
const panel = { background: PANEL, border: "1px solid " + LINEA, borderRadius: 14, padding: 14, minWidth: 0, display: "flex", flexDirection: "column" };
const titulo = { fontSize: 11, fontWeight: 800, letterSpacing: ".14em", textTransform: "uppercase", color: CYAN, margin: "0 0 10px", display: "flex", alignItems: "center", gap: 8 };
const hhmm = m => m ? new Date(m).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Mexico_City" }) : "—";
const docs = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
const MAPA_OSCURO = [
  { elementType: "geometry", stylers: [{ color: "#0b1626" }] }, { elementType: "labels.text.fill", stylers: [{ color: "#7f93b2" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#0b1626" }] }, { featureType: "road", elementType: "geometry", stylers: [{ color: "#1b2b45" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#24406b" }] }, { featureType: "water", elementType: "geometry", stylers: [{ color: "#04101f" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] }, { featureType: "transit", stylers: [{ visibility: "off" }] },
];

const Punto = ({ color, vivo }) => <span style={{ width: 9, height: 9, borderRadius: 9, background: color, display: "inline-block", flex: "none", boxShadow: vivo ? `0 0 0 3px ${color}33, 0 0 10px ${color}` : "none" }}/>;

function Kpi({ etiqueta, valor, sub, color = TXT, barra }){
  return <div style={{ ...panel, padding: "12px 14px", gap: 4 }}>
    <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: TENUE }}>{etiqueta}</div>
    <div style={{ fontSize: 26, fontWeight: 800, color, lineHeight: 1.1, ...NUM }}>{valor}</div>
    {barra != null && <div style={{ height: 6, borderRadius: 6, background: LINEA, overflow: "hidden" }} role="img" aria-label={`${Math.round(barra * 100)} por ciento`}>
      <div style={{ width: Math.min(100, Math.max(0, barra * 100)) + "%", height: "100%", background: barra >= 1 ? VERDE : barra >= 0.6 ? AMBAR : ROJO }}/></div>}
    {sub && <div style={{ fontSize: 12, color: TENUE, ...NUM }}>{sub}</div>}
  </div>;
}

/** Mapa con cada chofer y su nombre. Si Google Maps no carga, se muestra la lista (nunca en blanco). */
function MapaVivo({ vivos }){
  const cont = useRef(null), mapa = useRef(null), gmr = useRef(null), marcas = useRef([]), encuadrado = useRef(false);
  const [estado, setEstado] = useState("cargando");
  useEffect(() => {
    let vivo = true;
    const carga = cargarGoogleMaps();
    const antes = window.gm_authFailure;   // Google puede rechazar la llave después de cargar: entonces va el radar
    window.gm_authFailure = () => { antes?.(); if(vivo) setEstado("sin mapa"); };
    carga.then(gm => {
      if(!vivo || !cont.current) return;
      gmr.current = gm;
      mapa.current = new gm.Map(cont.current, { center: { lat: 19.4326, lng: -99.1332 }, zoom: 10, styles: MAPA_OSCURO, disableDefaultUI: true, zoomControl: true, gestureHandling: "greedy", clickableIcons: false, backgroundColor: BG });
      setEstado("listo");
    }).catch(() => vivo && setEstado("sin mapa"));
    return () => { vivo = false; marcas.current.forEach(m => m.setMap(null)); };
  }, []);
  useEffect(() => {
    const gm = gmr.current, m = mapa.current; if(estado !== "listo" || !gm || !m) return;
    marcas.current.forEach(x => x.setMap(null)); marcas.current = [];
    const conPos = vivos.filter(v => v.lat !== null && v.lng !== null);
    class Marca extends gm.OverlayView {
      constructor(v){ super(); this.v = v; }
      onAdd(){
        const c = COLOR_SENAL[this.v.senal] || TENUE, el = this.el = document.createElement("div");
        el.style.cssText = `position:absolute;transform:translate(-9px,-9px);display:flex;align-items:center;gap:6px;pointer-events:none;font:700 12px ${FUENTE};color:${TXT};white-space:nowrap`;
        el.innerHTML = `<span style="width:18px;height:18px;border-radius:50%;background:${c};border:3px solid ${BG};box-shadow:0 0 0 2px ${c},0 0 16px ${c}"></span><span style="background:${BG}cc;border:1px solid ${c};border-radius:6px;padding:2px 6px"></span>`;
        el.lastChild.textContent = `${this.v.nombre.split(" ")[0]} · ${this.v.senal}${this.v.minutos != null && this.v.senal !== "en vivo" ? " " + dur(this.v.minutos) : ""}`;
        this.getPanes()?.overlayMouseTarget?.appendChild(el);
      }
      draw(){ const p = this.getProjection()?.fromLatLngToDivPixel(new gm.LatLng(this.v.lat, this.v.lng)); if(p && this.el){ this.el.style.left = p.x + "px"; this.el.style.top = p.y + "px"; } }
      onRemove(){ this.el?.remove(); this.el = null; }
    }
    for(const v of conPos){ const mk = new Marca(v); mk.setMap(m); marcas.current.push(mk); }
    if(encuadrado.current || !conPos.length) return;
    encuadrado.current = true;
    if(conPos.length === 1){ m.setCenter({ lat: conPos[0].lat, lng: conPos[0].lng }); m.setZoom(13); }
    else { const b = new gm.LatLngBounds(); conPos.forEach(v => b.extend({ lat: v.lat, lng: v.lng })); m.fitBounds(b, 70); }
  }, [estado, vivos]);
  return <div style={{ position: "relative", flex: 1, minHeight: 340, borderRadius: 10, overflow: "hidden", background: BG }}>
    <div ref={cont} style={{ position: "absolute", inset: 0, visibility: estado === "sin mapa" ? "hidden" : "visible" }}/>
    {estado === "cargando" && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: TENUE, fontSize: 14 }}>Cargando mapa…</div>}
    {estado === "sin mapa" && <Radar vivos={vivos}/>}
  </div>;
}

/** Respaldo sin Google: cada chofer en su posición relativa (norte arriba), con anillos cada 5 km. */
function Radar({ vivos }){
  const pts = vivos.filter(v => v.lat !== null && v.lng !== null);
  const W = 640, H = 400, c = { lat: 19.4326, lng: -99.1332 };   // centro: Zócalo
  const kmX = (lng) => (lng - c.lng) * 111.32 * Math.cos(c.lat * Math.PI / 180), kmY = (lat) => (lat - c.lat) * 110.57;
  const alcance = Math.max(12, ...pts.map(p => Math.max(Math.abs(kmX(p.lng)), Math.abs(kmY(p.lat)) * W / H))) * 1.15;
  const esc = (W / 2) / alcance, X = lng => W / 2 + kmX(lng) * esc, Y = lat => H / 2 - kmY(lat) * esc;
  const anillos = [5, 10, 20, 40, 80].filter(k => k * esc < W / 2);
  /* Los que están casi en el mismo lugar (p. ej. todos en la base) se dibujan juntos, con los nombres en lista. */
  const grupos = [];
  for(const v of pts){ const x = X(v.lng), y = Y(v.lat), g = grupos.find(q => Math.hypot(q.x - x, q.y - y) < 26); if(g) g.vs.push(v); else grupos.push({ k: v.id, x, y, vs: [v] }); }
  return <svg viewBox={`0 0 ${W} ${H}`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} role="img" aria-label="Posición de los choferes respecto al centro de la ciudad">
    <defs><radialGradient id="c5g"><stop offset="0" stopColor="#12304f"/><stop offset="1" stopColor={BG}/></radialGradient></defs>
    <rect width={W} height={H} fill="url(#c5g)"/>
    {anillos.map(k => <g key={k}><circle cx={W / 2} cy={H / 2} r={k * esc} fill="none" stroke={LINEA} strokeDasharray="3 5"/>
      <text x={W / 2 + 4} y={H / 2 - k * esc - 3} fontSize="10" fill={TENUE}>{k} km</text></g>)}
    <line x1={W / 2} x2={W / 2} y1="0" y2={H} stroke={LINEA}/><line y1={H / 2} y2={H / 2} x1="0" x2={W} stroke={LINEA}/>
    <text x={W / 2 + 6} y="14" fontSize="10" fill={TENUE}>N</text>
    <circle cx={W / 2} cy={H / 2} r="4" fill={NARANJA}/><text x={W / 2 - 8} y={H / 2 + 14} textAnchor="end" fontSize="10" fill={NARANJA}>Centro CDMX</text>
    {grupos.map(g => { const x = g.x, y = g.y; return <g key={g.k}>
      {g.vs.map((v, i) => { const col = COLOR_SENAL[v.senal] || TENUE; return <g key={v.id}>
        {i === 0 && <circle cx={x} cy={y} r="13" fill={col} opacity=".18"/>}
        <circle cx={x + i * 5} cy={y} r="7" fill={col} stroke={BG} strokeWidth="2"/>
        <text x={x + 14 + (g.vs.length - 1) * 5} y={y + 4 + i * 30} fontSize="12" fontWeight="700" fill={TXT}>{v.nombre.split(" ")[0]}</text>
        <text x={x + 14 + (g.vs.length - 1) * 5} y={y + 17 + i * 30} fontSize="10.5" fill={col}>{v.senal}{v.minutos != null && v.senal !== "en vivo" ? " · " + dur(v.minutos) : ""}</text></g>; })}
    </g>; })}
    {!pts.length && <text x={W / 2} y={H / 2 + 40} textAnchor="middle" fontSize="13" fill={TENUE}>Ningún chofer ha mandado ubicación.</text>}
    <text x={W - 8} y={H - 8} textAnchor="end" fontSize="10" fill={TENUE}>Vista de respaldo: Google Maps no cargó</text>
  </svg>;
}

function Barras({ valores, referencia, mesActual }){
  const max = Math.max(1, ...valores, referencia || 0), H = 120, TOP = 16;
  return <svg viewBox={`0 ${-TOP} ${12 * 30} ${H + 18 + TOP}`} style={{ width: "100%", height: "auto" }} role="img" aria-label="Venta facturada por mes contra el punto de equilibrio">
    {valores.map((v, i) => { const h = Math.max(v > 0 ? 2 : 0, v / max * H);
      return <g key={i}><rect x={i * 30 + 5} y={H - h} width={20} height={h} rx={3} fill={i === mesActual ? CYAN : referencia && v >= referencia ? VERDE : "#2B4470"}><title>{`${MESES_CORTOS[i]}: ${fmt(v)}`}</title></rect>
        <text x={i * 30 + 15} y={H + 13} textAnchor="middle" fontSize="9" fill={i === mesActual ? TXT : TENUE}>{MESES_CORTOS[i]}</text></g>; })}
    {referencia ? <g><line x1="0" x2={360} y1={H - referencia / max * H} y2={H - referencia / max * H} stroke={NARANJA} strokeDasharray="5 4" strokeWidth="1.5"/>
      <text x="358" y={H - referencia / max * H - 4} textAnchor="end" fontSize="9" fill={NARANJA}>Equilibrio {fmt(referencia)}</text></g> : null}
  </svg>;
}

export default function CentroMando({ db, irA }){
  const [ahoraMs, setAhoraMs] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAhoraMs(Date.now()), 20000); return () => clearInterval(t); }, []);
  const hoy = diaCDMX(ahoraMs);
  const [vivo, setVivo] = useState({ choferes: [], ubic: {}, servicios: [], jornadas: [], oficina: [], puntos: [], cotizaciones: [], solicitudes: [], ad: [], al: [], bitacora: [] });
  const [lento, setLento] = useState(null), [error, setError] = useState("");
  const [ultima, setUltima] = useState(Date.now());
  const caja = useRef(null);

  /* En vivo: todo lo operativo. */
  useEffect(() => {
    const inicioHoy = Timestamp.fromMillis(Date.parse(hoy + "T06:00:00Z"));
    const sub = (q, k, f = docs) => onSnapshot(q, s => { setVivo(v => ({ ...v, [k]: f(s) })); setUltima(Date.now()); }, e => setError(String(e?.message || e)));
    const us = [
      sub(collection(db, "choferes"), "choferes"),
      sub(collection(db, "ubicaciones"), "ubic", s => Object.fromEntries(s.docs.map(d => [d.id, d.data()]))),
      sub(query(collection(db, "servicios"), limit(3000)), "servicios"),
      sub(query(collection(db, "jornadas"), where("fecha", "==", hoy)), "jornadas"),
      sub(query(collection(db, "asistencia_oficina"), where("fecha", "==", hoy)), "oficina"),
      sub(query(collection(db, "puntos_entrega"), where("creadoEn", ">=", inicioHoy)), "puntos"),
      sub(query(collection(db, "cotizaciones_logistica"), limit(3000)), "cotizaciones"),
      sub(query(collection(db, "solicitudes"), orderBy("recibidaEn", "desc"), limit(300)), "solicitudes"),
      sub(query(collection(db, "alertas_director"), orderBy("ts", "desc"), limit(400)), "ad"),
      sub(query(collection(db, "alertas"), orderBy("ts", "desc"), limit(400)), "al"),
      sub(query(collection(db, "bitacora"), where("ts", ">=", inicioHoy), orderBy("ts", "desc"), limit(600)), "bitacora"),
    ];
    return () => us.forEach(u => u());
  }, [db, hoy]);

  /* Dinero: cada 10 minutos (no cambia minuto a minuto). */
  useEffect(() => {
    let vivoE = true;
    const cargar = () => Promise.all(["facturas", "viaticos", "cierresContables", "balanzasMensuales"].map(c => getDocs(query(collection(db, c), limit(6000)))))
      .then(([f, g, c, b]) => vivoE && setLento({ facturas: docs(f), gastos: docs(g), cierres: docs(c), balanzas: docs(b) }))
      .catch(e => vivoE && setError(String(e?.message || e)));
    cargar(); const t = setInterval(cargar, 600000);
    return () => { vivoE = false; clearInterval(t); };
  }, [db]);

  const vivos = useMemo(() => choferesEnVivo({ choferes: vivo.choferes, ubicaciones: vivo.ubic, servicios: vivo.servicios, jornadas: vivo.jornadas, hoy, ahoraMs }), [vivo, hoy, ahoraMs]);
  const oficina = useMemo(() => oficinaEnVivo({ oficina: vivo.oficina, servicios: vivo.servicios, puntos: vivo.puntos, cotizaciones: vivo.cotizaciones, bitacora: vivo.bitacora, hoy }), [vivo, hoy]);
  const dinero = useMemo(() => lento ? dineroDelMes({ ...lento, cotizaciones: vivo.cotizaciones, servicios: vivo.servicios, hoy }) : null, [lento, vivo.cotizaciones, vivo.servicios, hoy]);
  const raras = useMemo(() => cosasRaras({ vivos, oficina, dinero, servicios: vivo.servicios, cotizaciones: vivo.cotizaciones, solicitudes: vivo.solicitudes,
    alertasDirector: vivo.ad, alertas: vivo.al, oficinaHoy: vivo.oficina, facturas: lento?.facturas, hoy, ahoraMs }), [vivos, oficina, dinero, vivo, lento, hoy, ahoraMs]);

  const rutasHoy = vivo.servicios.filter(s => vigenteEn(s, hoy) && s.estado !== "Cancelada");
  const entregadas = rutasHoy.filter(s => s.estado === "Entregada").length;
  const transmitiendo = vivos.filter(v => v.senal === "en vivo" || v.senal === "con retraso").length;
  const rojas = raras.filter(r => r.nivel === "rojo").length;
  const pantallaCompleta = () => { const el = caja.current; if(!document.fullscreenElement) el?.requestFullscreen?.(); else document.exitFullscreen?.(); };
  const fechaLarga = new Date(ahoraMs).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Mexico_City" });

  return <div ref={caja} style={{ background: BG, color: TXT, fontFamily: FUENTE, borderRadius: 16, padding: 16, minHeight: "calc(100vh - 120px)", boxSizing: "border-box", overflow: "auto" }}>
    <style>{`@keyframes c5pulso{0%,100%{opacity:1}50%{opacity:.35}} .c5-ir{background:transparent;border:1px solid ${LINEA};color:${CYAN};border-radius:8px;padding:4px 9px;font:700 11px ${FUENTE};cursor:pointer} .c5-ir:hover{border-color:${CYAN}} .c5-ir:focus-visible{outline:2px solid ${CYAN};outline-offset:2px}`}</style>

    {/* Encabezado */}
    <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", marginBottom: 14 }}>
      <div>
        <div style={{ fontSize: 11, letterSpacing: ".24em", color: TENUE, fontWeight: 700 }}>D EN MOVIMIENTO</div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: ".04em" }}>Centro de mando</h1>
      </div>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 7, border: `1px solid ${VERDE}55`, color: VERDE, borderRadius: 20, padding: "4px 11px", fontSize: 12, fontWeight: 800 }}>
        <span style={{ width: 8, height: 8, borderRadius: 8, background: VERDE, animation: "c5pulso 1.6s infinite" }}/>EN VIVO</span>
      <div style={{ flex: 1 }}/>
      <div style={{ textAlign: "right" }}>
        <div style={{ fontSize: 28, fontWeight: 800, ...NUM }}>{hhmm(ahoraMs)}</div>
        <div style={{ fontSize: 12, color: TENUE, textTransform: "capitalize" }}>{fechaLarga} · actualizado {hhmm(ultima)}</div>
      </div>
      <button onClick={pantallaCompleta} className="c5-ir" style={{ padding: "8px 12px", fontSize: 12 }}>Pantalla completa</button>
    </div>
    {error && <div role="alert" style={{ ...panel, borderColor: ROJO, color: ROJO, marginBottom: 12, fontSize: 13 }}>No se pudo leer una parte de los datos: {error}</div>}

    {/* Indicadores */}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: 12 }}>
      <Kpi etiqueta="Choferes transmitiendo" valor={`${transmitiendo} / ${vivos.length}`} color={transmitiendo === vivos.length && vivos.length ? VERDE : transmitiendo ? AMBAR : ROJO}
        sub={`${vivos.filter(v => v.turno === "En turno").length} en turno ahora`}/>
      <Kpi etiqueta="Servicios de hoy" valor={`${entregadas} / ${rutasHoy.length}`} sub={rutasHoy.length ? "entregados / programados" : "No hay servicios hoy"}/>
      <Kpi etiqueta={`Vendido ${dinero ? MESES_CORTOS[dinero.mes].toLowerCase() : "del mes"}`} valor={dinero ? fmt(dinero.vendidoServicios) : "…"} color={CYAN}
        barra={dinero?.avanceServicios ?? null} sub={dinero?.equilibrio ? `${Math.round((dinero.avanceServicios || 0) * 100)}% de ${fmt(dinero.equilibrio)} para no perder` : dinero ? "Falta la balanza para el equilibrio" : ""}/>
      <Kpi etiqueta="Cobrado este mes" valor={dinero ? fmt(dinero.cobradoMes) : "…"} color={VERDE} sub={dinero ? (dinero.cobradoHoy ? `Hoy entraron ${fmt(dinero.cobradoHoy)}` : "Hoy no ha entrado pago") : ""}/>
      <Kpi etiqueta="Por cobrar" valor={dinero ? fmt(dinero.porCobrar) : "…"} color={dinero?.vencido60 ? AMBAR : TXT} sub={dinero ? `${fmt(dinero.vencido60)} con más de 60 días` : ""}/>
      <Kpi etiqueta="Cosas raras" valor={String(raras.length)} color={rojas ? ROJO : raras.length ? AMBAR : VERDE} sub={`${rojas} urgentes · ${raras.length - rojas} por revisar`}/>
    </div>

    {/* Mapa + cosas raras */}
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.7fr) minmax(300px,1fr)", gap: 12, marginBottom: 12 }} className="c5-fila">
      <section style={{ ...panel, minHeight: 420 }} aria-label="Mapa de choferes en vivo">
        <h2 style={titulo}><Punto color={VERDE} vivo/>Choferes en el mapa</h2>
        <MapaVivo vivos={vivos}/>
        <div style={{ display: "flex", gap: 14, marginTop: 8, fontSize: 11.5, color: TENUE, flexWrap: "wrap" }}>
          {Object.entries(COLOR_SENAL).map(([k, c]) => <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Punto color={c}/>{k === "nunca" ? "nunca ha mandado" : k}</span>)}
        </div>
      </section>
      <section style={{ ...panel, maxHeight: 520 }} aria-label="Cosas raras">
        <h2 style={{ ...titulo, color: rojas ? ROJO : AMBAR }}>Cosas raras · {raras.length}</h2>
        <div style={{ overflowY: "auto", display: "grid", gap: 8, paddingRight: 4 }}>
          {raras.length === 0 && <div style={{ color: VERDE, fontSize: 14 }}>Todo en orden. No hay nada raro ahora.</div>}
          {raras.map((r, i) => { const c = r.nivel === "rojo" ? ROJO : AMBAR; return (
            <div key={i} style={{ borderLeft: `4px solid ${c}`, background: "#0A1222", borderRadius: 8, padding: "9px 10px" }}>
              <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                <span style={{ fontSize: 10, fontWeight: 800, color: c, letterSpacing: ".08em", textTransform: "uppercase", flex: "none" }}>{r.nivel === "rojo" ? "Urgente" : "Revisar"} · {r.grupo}</span>
                <span style={{ flex: 1 }}/>{r.cuandoMs ? <span style={{ fontSize: 11, color: TENUE, ...NUM }}>{diaCDMX(r.cuandoMs) === hoy ? hhmm(r.cuandoMs) : new Date(r.cuandoMs).toLocaleDateString("es-MX", { day: "numeric", month: "short" })}</span> : null}
              </div>
              <div style={{ fontWeight: 700, fontSize: 14, margin: "3px 0 2px" }}>{r.titulo}</div>
              {r.detalle && <div style={{ fontSize: 12.5, color: TENUE, lineHeight: 1.4 }}>{r.detalle}</div>}
              {r.ir && irA && <button className="c5-ir" style={{ marginTop: 6 }} onClick={() => irA(r.ir)}>Ir a revisar</button>}
            </div>); })}
        </div>
      </section>
    </div>

    {/* Choferes · Oficina · Dinero y gastos */}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: 12 }}>
      <section style={panel} aria-label="Choferes">
        <h2 style={titulo}>Choferes</h2>
        {vivos.length === 0 && <div style={{ color: TENUE, fontSize: 13 }}>Cargando choferes…</div>}
        <div style={{ display: "grid", gap: 6 }}>
          {vivos.map(v => { const c = COLOR_SENAL[v.senal]; return (
            <div key={v.id} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 2, padding: "8px 10px", background: "#0A1222", borderRadius: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 14, display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}><Punto color={c} vivo={v.senal === "en vivo"}/>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.nombre}</span></div>
              <div style={{ fontSize: 12, color: c, fontWeight: 700, ...NUM }}>{v.senal}{v.minutos != null && v.senal !== "en vivo" ? ` · ${dur(v.minutos)}` : ""}</div>
              <div style={{ fontSize: 12, color: TENUE, gridColumn: "1 / -1" }}>
                {v.turno}{v.entradaMs ? ` desde ${hhmm(v.entradaMs)}` : ""}{v.tarde ? ` (${v.tarde} min tarde)` : ""} · {v.rutasHoy.length ? v.rutasHoy.map(r => `${r.folio} ${r.empresa} (${r.estado}${r.viaje ? " · " + r.viaje : ""})`).join(", ") : "sin ruta hoy"}
              </div>
            </div>); })}
        </div>
      </section>

      <section style={panel} aria-label="Oficina en vivo">
        <h2 style={titulo}>Oficina en vivo</h2>
        {oficina.length === 0 && <div style={{ color: TENUE, fontSize: 13 }}>Nadie de oficina ha registrado nada hoy.</div>}
        {oficina.map(p => { const hace = p.ultimaMs ? Math.round((ahoraMs - p.ultimaMs) / 60000) : null; const activa = hace !== null && hace <= 60 && !p.salidaMs; return (
          <div key={p.nombre} style={{ marginBottom: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <Punto color={p.salidaMs ? TENUE : activa ? VERDE : AMBAR} vivo={activa}/>
              <strong style={{ fontSize: 16 }}>{p.nombre}</strong>
              <span style={{ fontSize: 12, color: TENUE }}>{p.salidaMs ? `salió ${hhmm(p.salidaMs)}` : p.entradaMs ? `entró ${hhmm(p.entradaMs)}${p.tarde ? ` (${p.tarde} min tarde)` : ""}` : "sin registrar entrada"}</span>
              <span style={{ flex: 1 }}/><span style={{ fontSize: 12, color: activa ? VERDE : AMBAR, fontWeight: 700 }}>{hace === null ? "" : hace <= 1 ? "activa ahora" : `último movimiento hace ${dur(hace)}`}</span>
            </div>
            <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4, maxHeight: 230, overflowY: "auto" }}>
              {p.eventos.map((e, i) => <li key={i} style={{ display: "grid", gridTemplateColumns: "46px 1fr", gap: 8, fontSize: 13 }}>
                <span style={{ color: CYAN, fontWeight: 700, ...NUM }}>{hhmm(e.ms)}</span>
                <span><span style={{ fontWeight: 600 }}>{e.que}</span>{e.detalle ? <span style={{ color: TENUE }}> · {e.detalle}</span> : null}</span></li>)}
            </ol>
          </div>); })}
        <div style={{ fontSize: 11, color: TENUE, marginTop: "auto", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: 1 }}>Sale de la bitácora de cambios (todo lo que alguien crea, edita o borra) y de la entrada y salida de oficina.</span>
          {irA && <button className="c5-ir" onClick={() => irA("bitacora")}>Ver bitácora completa</button>}</div>
      </section>

      <section style={panel} aria-label="Dinero y gastos">
        <h2 style={titulo}>Dinero {dinero ? dinero.anio : ""}</h2>
        {!dinero ? <div style={{ color: TENUE, fontSize: 13 }}>Cargando números…</div> : <>
          <Barras valores={dinero.ventas} referencia={dinero.equilibrio} mesActual={dinero.mes}/>
          <div style={{ fontSize: 12, color: TENUE, margin: "4px 0 10px", lineHeight: 1.45 }}>
            Barras: venta facturada sin IVA por mes. {MESES_CORTOS[dinero.mes]}: facturado {fmt(dinero.ventaMes)}; vendido en {dinero.serviciosMes} servicios {fmt(dinero.vendidoServicios)}
            {dinero.sinPrecio ? ` (${dinero.sinPrecio} sin precio aprobado)` : ""}.
            {dinero.equilibrioSinFletes ? ` Sin subcontratar fletes, el equilibrio bajaría a ${fmt(dinero.equilibrioSinFletes)}.` : ""}
          </div>
          <h3 style={{ ...titulo, fontSize: 10.5, margin: "4px 0 8px" }}>Gastos de {dinero.mesGasto >= 0 ? MESES_CORTOS[dinero.mesGasto].toLowerCase() : "—"} · {fmt(dinero.gastoMesReal)}</h3>
          {dinero.porTipo.length === 0 && <div style={{ color: TENUE, fontSize: 13 }}>Todavía no hay una balanza mensual cargada.</div>}
          <div style={{ display: "grid", gap: 6 }}>
            {dinero.porTipo.slice(0, 7).map(x => <div key={x.tipo} style={{ display: "grid", gridTemplateColumns: "minmax(0,1.2fr) 2fr auto", gap: 8, alignItems: "center", fontSize: 12.5 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.nombre}</span>
              <span style={{ height: 8, background: LINEA, borderRadius: 8, overflow: "hidden" }}><span style={{ display: "block", height: "100%", width: (x.total / dinero.porTipo[0].total * 100) + "%", background: NARANJA }}/></span>
              <span style={{ ...NUM, color: TENUE }}>{fmt(x.total)}</span></div>)}
          </div>
          <div style={{ fontSize: 11, color: TENUE, marginTop: 8 }}>Los gastos salen de la balanza del despacho; el mes en curso aparece cuando DFG la manda.</div>
        </>}
      </section>
    </div>
    <style>{`@media (max-width: 900px){ .c5-fila{ grid-template-columns: 1fr !important } }`}</style>
  </div>;
}
