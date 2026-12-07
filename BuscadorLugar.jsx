/* Buscar lugares para una ruta (lo usan Asignar ruta y Editar ruta):
   catálogo + Mapbox + coordenada/enlace de Google Maps, "Pegar lista" y la tarjeta de cada parada
   con su confirmación en el mapa (nada se manda sin que alguien vea la marca en la puerta). */
import { useEffect, useMemo, useRef, useState } from "react";
import { A, BLUE, GREEN, ROSE, AMBER, MUTED, TEXT, BORDER, MONO, boton, caja } from "./uiBasico.jsx";
import { coordenadaDeTexto, buscarEnCatalogo, lineasDeLista, lugarExacto } from "./lugares.ts";
import { cargarGoogleMaps, hayGoogleMaps } from "./mapaGoogle.js";

export const CDMX = [-99.1332, 19.4326];
export const mapaFijo = (token, c, ancho = 560, alto = 220) =>
  `https://api.mapbox.com/styles/v1/mapbox/streets-v12/static/pin-l+F27B13(${c.lng},${c.lat})/${c.lng},${c.lat},16,0/${ancho}x${alto}@2x?access_token=${token}`;

/* ── Buscador de lugares: guardados + Google (como Google Maps) o Mapbox + links de Google Maps/Waze ──
   `llamar(nombre, datos)` invoca las funciones del servidor; `cerca` = última parada, para que busque
   primero alrededor (sirve en rutas foráneas: "Walmart" cerca de Puebla, no de CDMX). */
const nuevaSesion = () => crypto?.randomUUID?.() || String(Date.now() + Math.random());
const esLink = t => /^https?:\/\//i.test(String(t || "").trim());

export function BuscadorLugar({ token, lugares, onElegir, llamar, cerca = null }){
  const [q, setQ] = useState(""), [sug, setSug] = useState([]), [fuente, setFuente] = useState(""), [cargando, setCargando] = useState(false), [aviso, setAviso] = useState("");
  const sesion = useRef(nuevaSesion());
  const coord = coordenadaDeTexto(q), link = !coord && esLink(q);
  const delCatalogo = useMemo(() => coord || link ? [] : buscarEnCatalogo(lugares, q, 4), [lugares, q, coord, link]);
  const centro = cerca && Number.isFinite(Number(cerca.lat)) ? { lat: Number(cerca.lat), lng: Number(cerca.lng) } : { lat: CDMX[1], lng: CDMX[0] };
  const limpiar = () => { setQ(""); setSug([]); setAviso(""); sesion.current = nuevaSesion(); };

  /* Un link de Google Maps o Waze (también los cortos): el servidor lo abre y da la ubicación exacta. */
  useEffect(() => {
    if(!link || !llamar) return;
    let vivo = true; setCargando(true); setAviso("");
    llamar("oficinaResolverEnlace", { url: q.trim() }).then(r => {
      if(!vivo) return;
      if(r.sinCoordenada || !Number.isFinite(Number(r.lat)) || !Number.isFinite(Number(r.lng))){ setAviso(r.texto ? `Ese link no trae la ubicación exacta. Busca: "${r.texto}"` : "Ese link no trae la ubicación. Abre el lugar en Google Maps, toca Compartir y copia el link otra vez."); if(r.texto) setQ(r.texto); return; }
      onElegir({ nombre: r.nombre || "", direccion: r.direccion || `${r.lat}, ${r.lng}`, lat: r.lat, lng: r.lng, puntoId: "", confirmada: false, fuente: "link" });
      limpiar();
    }).catch(e => vivo && setAviso("No se pudo leer el link: " + String(e?.message || "").replace(/^.*?:\s*/, ""))).finally(() => vivo && setCargando(false));
    return () => { vivo = false; };
  }, [q, link]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* Sugerencias mientras escribe: SIEMPRE Google (el mismo buscador de Google Maps). Si Google tarda, se avisa;
     nunca se cambia en silencio a otro buscador menos exacto. Mapbox solo si la llave de Google no existe. */
  useEffect(() => {
    if(coord || link || q.trim().length < 3){ setSug([]); return; }
    const t = setTimeout(async () => {
      setCargando(true);
      try {
        if(llamar){
          const r = await llamar("oficinaBuscarLugar", { q, sesion: sesion.current, cerca: centro }).catch(() => ({ fuente: "google", error: true, sugerencias: [] }));
          if(r.fuente === "google"){
            setSug(r.sugerencias || []); setFuente("google"); setCargando(false);
            if(r.error) setAviso("Google no respondió. Vuelve a escribir en un momento o pega el link de Google Maps del lugar.");
            return;
          }
        }
        if(token){
          const r = await fetch(`https://api.mapbox.com/search/searchbox/v1/suggest?q=${encodeURIComponent(q)}&access_token=${token}&session_token=${sesion.current}&country=MX&language=es&limit=8&proximity=${centro.lng},${centro.lat}`);
          const d = await r.json();
          setSug((d.suggestions || []).map(s => ({ id: s.mapbox_id, nombre: s.name, detalle: s.full_address || s.place_formatted || "" }))); setFuente("mapbox");
        }
      } catch { setSug([]); }
      setCargando(false);
    }, 280);
    return () => clearTimeout(t);
  }, [q, token]);   // eslint-disable-line react-hooks/exhaustive-deps

  const elegir = async s => {
    setCargando(true);
    try {
      if(fuente === "google"){
        const d = await llamar("oficinaDetalleLugar", { id: s.id, sesion: sesion.current });
        /* Un estado, ciudad, colonia o código postal no es un punto de entrega: el punto caería en el centro de la zona. */
        if(d.precision === "zona"){ setAviso(`«${s.nombre}» es una zona (estado, ciudad o colonia), no un lugar exacto. Busca la calle y número, el nombre del negocio, o pega el link de Google Maps.`); setCargando(false); return; }
        onElegir({ nombre: s.nombre || d.nombre || "", direccion: d.direccion || s.detalle || "", lat: d.lat, lng: d.lng, puntoId: "", confirmada: false, fuente: "google",
          placeId: d.placeId || s.id, precision: d.precision || "exacta", tamanoM: d.tamanoM ?? null });
      } else {
        const r = await fetch(`https://api.mapbox.com/search/searchbox/v1/retrieve/${encodeURIComponent(s.id)}?access_token=${token}&session_token=${sesion.current}&language=es`);
        const f = (await r.json()).features?.[0], [lng, lat] = f?.geometry?.coordinates || [];
        if(!Number.isFinite(lat)) throw new Error();
        onElegir({ nombre: s.nombre || f.properties?.name || "", direccion: f.properties?.full_address || s.detalle || "", lat, lng, puntoId: "", confirmada: false, fuente: "mapbox" });
      }
      limpiar();
    } catch { setAviso("No se pudo leer ese lugar. Prueba con otro resultado o pega el link de Google Maps."); }
    setCargando(false);
  };
  const elegirCoordenada = async () => {
    let direccion = "";
    try { direccion = (await llamar("oficinaDireccionDe", { lat: coord.lat, lng: coord.lng })).direccion || ""; } catch {}
    onElegir({ nombre: "", direccion: direccion || `${coord.lat}, ${coord.lng}`, lat: coord.lat, lng: coord.lng, puntoId: "", confirmada: false, fuente: "coordenada" });
    limpiar();
  };
  const opcion = { display: "block", width: "100%", textAlign: "left", background: "#fff", border: "none", borderBottom: "1px solid " + BORDER, padding: "11px 12px", cursor: "pointer", fontSize: 14, fontFamily: "inherit" };
  const hay = coord || delCatalogo.length > 0 || sug.length > 0;
  return (
    <div style={{ position: "relative" }}>
      <input style={{ ...caja, fontSize: 16 }} value={q} onChange={e => { setQ(e.target.value); setAviso(""); }}
        placeholder="Busca como en Google Maps: Walmart Coyoacán, una calle y número… o pega un link de Google Maps o Waze"/>
      {cargando && <div style={{ fontSize: 12, color: MUTED, marginTop: 4 }}>{link ? "Leyendo el link…" : "Buscando…"}</div>}
      {aviso && <div style={{ fontSize: 13, color: AMBER, marginTop: 6 }}>{aviso}</div>}
      {hay && <div style={{ border: "1px solid " + BORDER, borderRadius: 12, marginTop: 6, overflow: "hidden", boxShadow: "0 6px 20px rgba(0,0,0,.08)" }}>
        {coord && <button onClick={elegirCoordenada} style={opcion}><b>Usar esta ubicación</b> <span style={{ color: MUTED, fontFamily: MONO }}>{coord.lat}, {coord.lng}</span></button>}
        {delCatalogo.map(l => <button key={l.id} onClick={() => { if(!Number.isFinite(Number(l.lat)) || !Number.isFinite(Number(l.lng)) || (Number(l.lat) === 0 && Number(l.lng) === 0)){ setAviso(`"${l.nombre}" está guardado sin ubicación. Búscalo por su dirección o pega el link de Google Maps.`); return; } onElegir({ nombre: l.nombre || "", direccion: l.direccion || "", lat: Number(l.lat), lng: Number(l.lng), puntoId: l.id,
            confirmada: l.pinConfirmado === true, contacto: l.contacto || "", telefono: l.telefono || "" }); limpiar(); }} style={opcion}>
          <b>{l.nombre}</b> <span style={{ color: MUTED }}>· {l.direccion}</span> {l.revisarUbicacion ? <span style={{ color: AMBER, fontSize: 12, fontWeight: 600 }}>· revisar ubicación</span> : <span style={{ color: GREEN, fontSize: 12 }}>· ya guardado</span>}</button>)}
        {sug.map(s => <button key={s.id} onClick={() => elegir(s)} style={opcion}><b>{s.nombre}</b> <span style={{ color: MUTED }}>· {s.detalle}</span></button>)}
        {sug.length > 0 && <div style={{ fontSize: 10, color: MUTED, padding: "4px 12px", textAlign: "right" }}>{fuente === "google" ? "Resultados de Google" : "Resultados de Mapbox"}</div>}
      </div>}
    </div>);
}

/* ── Mapa para ajustar la marca con GOOGLE MAPS: la marca queda fija al centro y se mueve el mapa debajo
   (como en Google o Uber) hasta que la punta caiga en la puerta exacta. Satélite para ver el edificio. ── */
function MapaAjustableGoogle({ lat, lng, onMover, alFallar }){
  const cont = useRef(null), ref = useRef({});
  const [satelite, setSatelite] = useState(false), [listo, setListo] = useState(false);
  useEffect(() => {
    let vivo = true;
    cargarGoogleMaps().then(gm => {
      if(!vivo || !cont.current) return;
      const mapa = new gm.Map(cont.current, { center: { lat, lng }, zoom: 18, gestureHandling: "greedy", mapTypeControl: false, streetViewControl: false, fullscreenControl: false, clickableIcons: false, tilt: 0 });
      let movidoPorUsuario = false;
      mapa.addListener("dragstart", () => { movidoPorUsuario = true; });
      mapa.addListener("click", e => { movidoPorUsuario = true; mapa.panTo(e.latLng); });
      mapa.addListener("idle", () => { if(!movidoPorUsuario) return; movidoPorUsuario = false;
        const c = mapa.getCenter(); onMover?.({ lat: Math.round(c.lat() * 1e6) / 1e6, lng: Math.round(c.lng() * 1e6) / 1e6 }); });
      ref.current = { mapa }; setListo(true);
    }).catch(() => vivo && alFallar?.());
    return () => { vivo = false; ref.current = {}; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { ref.current.mapa?.setMapTypeId(satelite ? "hybrid" : "roadmap"); }, [satelite, listo]);
  useEffect(() => { const m = ref.current.mapa; if(m && Number.isFinite(lat)){ const c = m.getCenter(); if(Math.abs(c.lat() - lat) > 1e-6 || Math.abs(c.lng() - lng) > 1e-6) m.setCenter({ lat, lng }); } }, [lat, lng]);
  return <div style={{ position: "relative" }}>
    <div ref={cont} style={{ width: "100%", height: 300, borderRadius: 12, overflow: "hidden", border: "1px solid " + BORDER, background: "#eef2f7" }}/>
    {/* La marca fija al centro: la punta es el lugar exacto. */}
    <svg width="34" height="46" viewBox="0 0 34 46" aria-hidden="true" style={{ position: "absolute", left: "50%", top: 150, transform: "translate(-50%,-100%)", pointerEvents: "none", filter: "drop-shadow(0 3px 4px rgba(0,0,0,.35))" }}>
      <path d="M17 45C17 45 33 27.5 33 17A16 16 0 0 0 1 17C1 27.5 17 45 17 45Z" fill="#F27B13" stroke="#fff" strokeWidth="2"/><circle cx="17" cy="17" r="6" fill="#fff"/></svg>
    <button type="button" onClick={() => setSatelite(x => !x)} style={{ position: "absolute", left: 8, top: 8, zIndex: 2, border: "1px solid " + BORDER, background: "#fff", borderRadius: 8, padding: "6px 10px", fontSize: 13, fontWeight: 600, cursor: "pointer", boxShadow: "0 1px 3px rgba(0,0,0,.12)" }}>
      {satelite ? "Ver calles" : "Ver satélite"}</button>
  </div>;
}
export function MapaAjustable(props){
  const [sinGoogle, setSinGoogle] = useState(!hayGoogleMaps());
  return sinGoogle ? <MapaAjustableMapbox {...props}/> : <MapaAjustableGoogle {...props} alFallar={() => setSinGoogle(true)}/>;
}
/* Respaldo (Mapbox) si Google Maps no está disponible: la marca se arrastra a la puerta exacta. */
function MapaAjustableMapbox({ token, lat, lng, onMover }){
  const contenedor = useRef(null), ref = useRef({});
  const [satelite, setSatelite] = useState(false);
  useEffect(() => { ref.current.mapa?.setStyle(satelite ? "mapbox://styles/mapbox/satellite-streets-v12" : "mapbox://styles/mapbox/streets-v12"); }, [satelite]);
  useEffect(() => {
    let vivo = true;
    (async () => {
      const [{ default: mapboxgl }] = await Promise.all([import("mapbox-gl"), import("mapbox-gl/dist/mapbox-gl.css")]);
      if(!vivo || !contenedor.current) return;
      mapboxgl.accessToken = token;
      const mapa = new mapboxgl.Map({ container: contenedor.current, style: "mapbox://styles/mapbox/streets-v12", center: [lng, lat], zoom: 17, attributionControl: false });
      mapa.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
      const marca = new mapboxgl.Marker({ color: "#F27B13", draggable: true }).setLngLat([lng, lat]).addTo(mapa);
      const fijar = ({ lng: x, lat: y }) => onMover?.({ lat: Math.round(y * 1e6) / 1e6, lng: Math.round(x * 1e6) / 1e6 });
      marca.on("dragend", () => fijar(marca.getLngLat()));
      mapa.on("click", e => { marca.setLngLat(e.lngLat); fijar(e.lngLat); });
      ref.current = { mapa, marca };
    })().catch(() => {});
    return () => { vivo = false; ref.current.mapa?.remove(); ref.current = {}; };
  }, [token]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const { marca, mapa } = ref.current; if(marca && Number.isFinite(lat)){ const a = marca.getLngLat(); if(Math.abs(a.lat - lat) > 1e-6 || Math.abs(a.lng - lng) > 1e-6){ marca.setLngLat([lng, lat]); mapa.setCenter([lng, lat]); } } }, [lat, lng]);
  return <div style={{ position: "relative" }}>
    <div ref={contenedor} style={{ width: "100%", height: 280, borderRadius: 12, overflow: "hidden", border: "1px solid " + BORDER }}/>
    {/* Satélite: se ve el edificio y la puerta real (como en Google Maps). */}
    <button type="button" onClick={() => setSatelite(x => !x)} style={{ position: "absolute", left: 8, top: 8, zIndex: 2, border: "1px solid " + BORDER, background: "#fff", borderRadius: 8, padding: "6px 10px", fontSize: 13, fontWeight: 600, cursor: "pointer", boxShadow: "0 1px 3px rgba(0,0,0,.12)" }}>
      {satelite ? "Ver calles" : "Ver satélite"}</button>
  </div>;
}

/* ── Pegar lista: un lugar por renglón. Cada uno queda por confirmar en su mapa. ── */
export async function buscarRenglon(token, lugares, linea, llamar){
  const guardado = lugarExacto(lugares, linea);
  if(guardado && Number.isFinite(Number(guardado.lat)) && Number.isFinite(Number(guardado.lng)))
    return { nombre: guardado.nombre || "", direccion: guardado.direccion || "", lat: Number(guardado.lat), lng: Number(guardado.lng), puntoId: guardado.id, confirmada: true, contacto: guardado.contacto || "", telefono: guardado.telefono || "" };
  const c = coordenadaDeTexto(linea);
  if(c) return { nombre: "", direccion: `${c.lat}, ${c.lng}`, lat: c.lat, lng: c.lng, puntoId: "", confirmada: false };
  if(llamar && esLink(linea)){
    const r = await llamar("oficinaResolverEnlace", { url: linea }).catch(() => null);
    return r && !r.sinCoordenada && Number.isFinite(Number(r.lat)) ? { nombre: r.nombre || "", direccion: r.direccion || `${r.lat}, ${r.lng}`, lat: r.lat, lng: r.lng, puntoId: "", confirmada: false } : null;
  }
  if(llamar){
    const sesion = nuevaSesion();
    const r = await llamar("oficinaBuscarLugar", { q: linea, sesion }).catch(() => null);
    if(r?.fuente === "google"){
      const s0 = r.sugerencias?.[0];
      if(!s0) return null;
      const d = await llamar("oficinaDetalleLugar", { id: s0.id, sesion });
      if(d.precision === "zona") return null;   // una zona no sirve: se queda en el cuadro para buscarla bien
      return { nombre: s0.nombre || d.nombre || linea, direccion: d.direccion || s0.detalle || "", lat: d.lat, lng: d.lng, puntoId: "", confirmada: false,
        fuente: "google", placeId: d.placeId || s0.id, precision: d.precision || "exacta", tamanoM: d.tamanoM ?? null };
    }
  }
  if(!token) return null;
  /* Igual que el buscador de arriba (sugerencia + detalle, cerca de CDMX): da mejores resultados que la búsqueda directa. */
  const sesion = crypto?.randomUUID?.() || String(Date.now() + Math.random());
  const s = (await (await fetch(`https://api.mapbox.com/search/searchbox/v1/suggest?q=${encodeURIComponent(linea)}&access_token=${token}&session_token=${sesion}&country=MX&language=es&limit=1&proximity=${CDMX[0]},${CDMX[1]}`)).json()).suggestions?.[0];
  if(!s?.mapbox_id) return null;
  const f = (await (await fetch(`https://api.mapbox.com/search/searchbox/v1/retrieve/${encodeURIComponent(s.mapbox_id)}?access_token=${token}&session_token=${sesion}&language=es`)).json()).features?.[0];
  const [lng, lat] = f?.geometry?.coordinates || [];
  if(!Number.isFinite(lat)) return null;
  return { nombre: s.name || f.properties?.name || linea, direccion: f.properties?.full_address || s.full_address || s.place_formatted || linea, lat, lng, puntoId: "", confirmada: false };
}

export function PegarLista({ token, lugares, onAgregar, llamar }){
  const [abierto, setAbierto] = useState(false), [texto, setTexto] = useState(""), [estado, setEstado] = useState("");
  const lineas = lineasDeLista(texto);
  const buscar = async () => {
    const noHallados = [];
    for(const [i, l] of lineas.entries()){
      setEstado(`Buscando ${i + 1} de ${lineas.length}…`);
      try { const p = await buscarRenglon(token, lugares, l, llamar); if(p) onAgregar(p); else noHallados.push(l); }
      catch { noHallados.push(l); }
    }
    setTexto(noHallados.join("\n"));
    setEstado(noHallados.length ? `No encontré ${noHallados.length}: se quedaron en el cuadro. Búscalos uno por uno arriba.` : "Listo. Revisa cada mapa abajo y confirma.");
  };
  if(!abierto) return <button onClick={() => setAbierto(true)} style={{ ...boton(BLUE, false), marginTop: 8 }}>Pegar lista de direcciones</button>;
  return (
    <div style={{ border: "1px dashed " + BLUE, borderRadius: 12, padding: 12, marginTop: 8 }}>
      <div style={{ fontSize: 13, color: MUTED, marginBottom: 6 }}>Pega un lugar por renglón (nombre de tienda guardada, dirección o ubicación de Google Maps).</div>
      <textarea style={{ ...caja, minHeight: 110 }} value={texto} onChange={e => setTexto(e.target.value)} placeholder={"Walmart Coyoacán\nAv. Insurgentes Sur 1234, Benito Juárez\n19.4326, -99.1332"}/>
      <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button disabled={!lineas.length || estado.startsWith("Buscando")} onClick={buscar} style={boton(A)}>Buscar {lineas.length || ""} {lineas.length === 1 ? "lugar" : "lugares"}</button>
        <button onClick={() => { setAbierto(false); setTexto(""); setEstado(""); }} style={boton(MUTED, false)}>Cerrar</button>
        {estado && <span style={{ fontSize: 13, color: estado.startsWith("No") ? AMBER : MUTED }}>{estado}</span>}
      </div>
    </div>);
}

/* ── Tarjeta de una parada nueva: recoger/entregar, nombre, confirmación en el mapa y quién recibe ── */
export function TarjetaParada({ p, i, token, cambiar, quitar, llamar }){
  /* Al mover la marca, la dirección se vuelve a leer de Google (para que el chofer vea la correcta). */
  const mover = async c => {
    cambiar(p.clave, { ...c, ajustadaAMano: true });
    if(llamar) try { const r = await llamar("oficinaDireccionDe", c); if(r?.direccion) cambiar(p.clave, { direccion: r.direccion }); } catch {}
  };
  return (
            <div style={{ border: "1.5px solid " + (p.confirmada ? BORDER : A), borderRadius: 14, padding: 12, marginTop: 10 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <b style={{ fontFamily: MONO }}>{i + 1}.</b>
                {[["carga", "Recoger"], ["entrega", "Entregar"]].map(([k, l]) => <button key={k} onClick={() => cambiar(p.clave, { tipo: k })}
                  style={{ ...boton(k === "carga" ? BLUE : GREEN, p.tipo === k), padding: "6px 12px", minHeight: 34, fontSize: 13 }}>{l}</button>)}
                <button onClick={() => quitar(p.clave)} style={{ marginLeft: "auto", background: "none", border: "none", color: ROSE, cursor: "pointer", fontWeight: 700 }}>Quitar</button>
              </div>
              <input style={{ ...caja, marginTop: 8 }} value={p.nombre} onChange={e => cambiar(p.clave, { nombre: e.target.value })} placeholder="Nombre del lugar (ej. Walmart Coyoacán)"/>
              <div style={{ fontSize: 13, color: MUTED, marginTop: 4 }}>{p.direccion}{p.fuente === "google" && <span style={{ color: GREEN, fontWeight: 600 }}> · ubicación de Google</span>}</div>
              {p.precision === "calle" && !p.confirmada && <div style={{ fontSize: 13, color: AMBER, marginTop: 4, fontWeight: 600 }}>Google solo encontró la calle, sin número: pon la marca en la puerta exacta.</div>}
              {Number(p.tamanoM) > 250 && !p.confirmada && <div style={{ fontSize: 13, color: AMBER, marginTop: 4, fontWeight: 600 }}>Es un lugar grande (unos {Math.round(Number(p.tamanoM) / 10) * 10} m): pon la marca en la puerta o andén donde se entrega.</div>}
              {!p.confirmada && (token || hayGoogleMaps()) && <div style={{ marginTop: 8 }}>
                <MapaAjustable token={token} lat={Number(p.lat)} lng={Number(p.lng)} onMover={mover}/>
                <div style={{ fontSize: 13, color: TEXT, marginTop: 6, fontWeight: 700 }}>{hayGoogleMaps() ? "Mueve el mapa hasta que la punta de la marca naranja quede en la puerta exacta (o toca el lugar)" : "Arrastra la marca naranja a la puerta exacta (o toca el lugar en el mapa)"}{p.ajustadaAMano ? " · ajustada" : ""}.</div>
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  <button onClick={() => cambiar(p.clave, { confirmada: true })} style={{ ...boton(GREEN), flex: 1 }}>Sí, es aquí</button>
                  <button onClick={() => quitar(p.clave)} style={{ ...boton(MUTED, false), flex: 1 }}>No, buscar otro</button>
                </div>

              </div>}
              {p.confirmada && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
                <input style={caja} value={p.contacto} onChange={e => cambiar(p.clave, { contacto: e.target.value })} placeholder="Quién recibe (opcional)"/>
                <input style={caja} inputMode="tel" value={p.telefono} onChange={e => cambiar(p.clave, { telefono: e.target.value })} placeholder="Teléfono (opcional)"/>
                <label style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: 13, color: MUTED, fontWeight: 700 }}>
                  Hora pactada con el cliente
                  <input type="time" style={{ ...caja, width: "auto", flex: "0 0 130px" }} value={p.horaPactada || ""} onChange={e => cambiar(p.clave, { horaPactada: e.target.value })}/>
                  <span style={{ fontWeight: 400 }}>(opcional; con esto se mide si llegó a tiempo)</span></label>
              </div>}
            </div>
  );
}
