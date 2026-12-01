/* SEGUIMIENTO PARA EL CLIENTE · lógica pura.
   Arma lo que el cliente puede ver de SU servicio con el link privado, y la página.
   Nunca sale: precio, costos, notas internas, teléfonos del chofer, placas, direcciones
   escritas ni otros clientes. El chofer, solo con su nombre de pila.
   Mapa (decisión del dueño, nov-2026): el cliente ve SUS puntos de entrega y la camioneta
   SOLO mientras va en camino con su servicio y si la ubicación es reciente (≤ 20 min). */

export const ETAPAS_CLIENTE = ["Recibimos tu pedido", "Confirmado", "Unidad asignada", "En camino", "Entregado"];
const ETAPA_DE_ESTADO = { Solicitud: 0, Cotizada: 0, Confirmada: 1, Asignada: 2, "En ruta": 3, Entregada: 4, Cerrada: 4, Conciliada: 4, Facturada: 4, Cobrada: 4 };
const txt = (v, max = 120) => String(v ?? "").trim().slice(0, max);
const ms = v => (v && typeof v.toMillis === "function") ? v.toMillis() : (typeof v === "number" ? v : null);
const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
export const tokenValido = t => TOKEN_RE.test(String(t ?? ""));

export const UBICACION_MAX_MIN = 20;        // más vieja que esto ya no cuenta como "en vivo"
export const ULTIMA_UBICACION_MAX_H = 12;   // hasta aquí se sigue mostrando la última ubicación conocida ("hace X min")
const r5 = x => Math.round(Number(x) * 1e5) / 1e5;
const coordOk = p => Number.isFinite(Number(p?.lat)) && Number.isFinite(Number(p?.lng)) && !(Number(p.lat) === 0 && Number(p.lng) === 0);
function km(a, b){ const R = 6371, r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }

/** Avisos para el cliente a partir de la bitácora del servicio (solo lo que le importa, sin datos internos). */
export function avisosCliente(eventos = [], paradas = []){
  const tipoDe = id => (paradas.find(p => p.id === id) || {}).tipo;
  const out = [];
  for(const e of eventos || []){
    const t = ms(e.ts), lugar = txt(e.paradaNombre, 80) || "el punto de entrega";
    let texto = "";
    if(e.tipo === "estado" && e.a === "Asignada") texto = "Tu servicio ya tiene unidad asignada.";
    else if(e.tipo === "estado" && e.a === "En ruta") texto = "Tu envío salió a ruta.";
    else if(e.tipo === "estado" && e.a === "Entregada") texto = "Servicio completado: todas las entregas listas.";
    else if(e.tipo === "estado" && e.a === "Cancelada") texto = "Tu servicio fue cancelado.";
    else if(e.tipo === "parada_entregada") texto = tipoDe(e.paradaId) === "carga" ? "Se recogió la mercancía." : `Entregado en ${lugar}${e.receptor ? ` · recibió ${txt(e.receptor, 60)}` : ""}.`;
    else if(e.tipo === "parada_incidencia") texto = `Hubo un detalle en ${lugar}: ${txt(e.incidencia, 60) || "lo revisamos"}.`;
    else if(e.tipo === "llegando") texto = `Tu envío está por llegar a ${lugar}: está a menos de 1 km.`;
    if(texto) out.push({ id: txt(e.id, 60) || String(t), texto, ts: t });
  }
  return out.sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 12);
}

/** Vista pública del servicio. `paradas` son las de la ruta (si ya se armó).
 *  extra: { servicioId, ubicacion (ubicaciones/{chofer}), eventos, ahoraMs } para el mapa en vivo y los avisos. */
export function vistaPublica(s, paradas = [], extra = {}){
  const cancelado = s.estado === "Cancelada";
  const etapa = cancelado ? -1 : (ETAPA_DE_ESTADO[s.estado] ?? 0);
  const ts = s.estadoTs || {};
  const horaEtapa = [ms(ts.Solicitud) ?? ms(s.creadoEn), ms(ts.Confirmada), ms(ts.Asignada), ms(ts["En ruta"]), ms(ts.Entregada)];
  const entregas = (paradas || []).filter(p => p.tipo !== "carga" && p.estado !== "Quitada").map(p => ({
    lugar: txt(p.nombre, 80) || "Entrega",
    estado: p.estado === "Entregada" ? "Entregado" : p.estado === "Incidencia" ? "Con incidencia" : "Pendiente",
    hora: ms(p.cerradaEn),
    recibio: p.estado === "Entregada" ? txt(p.evidencia?.receptor, 60) : "",
  }));
  const destinos = entregas.length ? entregas.map(e => e.lugar) : (s.destinos || []).map(d => txt(d.nombre, 80) || "Entrega").filter(Boolean);
  /* Mapa: sus puntos de entrega; la camioneta solo en camino, con SU servicio y ubicación reciente. */
  const ahoraMs = Number(extra.ahoraMs) || Date.now();
  const puntos = (paradas || []).filter(p => p.tipo !== "carga" && p.estado !== "Quitada" && coordOk(p)).map(p => ({ lat: r5(p.lat), lng: r5(p.lng), lugar: txt(p.nombre, 80) || "Entrega",
    estado: p.estado === "Entregada" ? "Entregado" : p.estado === "Incidencia" ? "Con incidencia" : "Pendiente" }));
  const u = extra.ubicacion;
  const vehiculo = !cancelado && etapa === 3 && u && coordOk(u) && u.confiable !== false && extra.servicioId && u.servicioId === extra.servicioId
    && Number(u.tMs) > 0 && ahoraMs - Number(u.tMs) <= ULTIMA_UBICACION_MAX_H * 3600000
    ? { lat: r5(u.lat), lng: r5(u.lng), tMs: Number(u.tMs), minutos: Math.max(0, Math.round((ahoraMs - Number(u.tMs)) / 60000)),
        reciente: ahoraMs - Number(u.tMs) <= UBICACION_MAX_MIN * 60000 && ahoraMs - Number(u.tMs) <= 3 * 60000 } : null;
  const siguiente = puntos.find(p => p.estado === "Pendiente") || null;
  const distanciaKm = vehiculo && siguiente ? Math.round(km(vehiculo, siguiente) * 10) / 10 : null;
  return {
    folio: txt(s.folio, 30), cliente: txt(s.empresa, 80), fecha: txt(s.fechaServicio, 10), hora: txt(s.horaServicio, 30),
    cancelado, etapa, etapas: ETAPAS_CLIENTE.map((nombre, i) => ({ nombre, hecho: !cancelado && i <= etapa, hora: i <= etapa ? (horaEtapa[i] ?? null) : null })),
    chofer: etapa >= 2 ? txt(s.choferNombre, 60).split(/\s+/)[0] || "" : "",
    destinos, entregas, entregadas: entregas.filter(e => e.estado === "Entregado").length,
    puedeCalificar: !cancelado && etapa >= 4 && !s.encuestaRespondida,
    yaCalifico: !!s.encuestaRespondida,
    mapa: { puntos, vehiculo, siguiente: siguiente ? siguiente.lugar : "", distanciaKm },
    avisos: avisosCliente(extra.eventos, paradas),
    actualizado: ahoraMs,
  };
}

export function validarEncuesta(b){
  const cal = Math.round(Number(b?.calificacion));
  if(!(cal >= 1 && cal <= 5)) return { ok: false, error: "Elige de 1 a 5 estrellas" };
  return { ok: true, calificacion: cal, comentario: txt(b?.comentario, 600) };
}

const textoMinutos = n => n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? " " + (n % 60) + " min" : ""}`;
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hora = t => t ? new Date(t).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Mexico_City" }) : "";

/** Partes de la página que se refrescan solas (las pide el navegador cada 15 s). Todo valor va escapado. */
/* Íconos de línea (sin emojis): se ven igual en cualquier celular. */
const svg = (d, w = 22) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONO = { ok: svg('<path d="M20 6 9 17l-5-5"/>'), pedido: svg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>'),
  camion: svg('<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>'),
  campana: svg('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>', 40) };
export function seccionesHTML(v){
  const m = v.mapa || {};
  const vivo = v.cancelado ? `<div class="vivo gris">Este servicio fue cancelado.</div>`
    : v.etapa >= 4 ? `<div class="vivo verde"><span class="ic">${ICONO.ok}</span><div><b>¡Entregado!</b><small>${v.entregadas} de ${v.entregas.length || v.entregadas} entregas listas</small></div></div>`
    : v.etapa === 3 ? `<div class="vivo azul"><span class="pulso"></span><div><b>Tu envío va en camino</b><small>${m.vehiculo
        ? (m.siguiente ? `Próxima entrega: ${esc(m.siguiente)}${m.distanciaKm != null ? ` · a ${esc(m.distanciaKm)} km` : ""}` : "Siguiendo la ruta")
          + (m.vehiculo.reciente ? "" : `<br>Última ubicación conocida: hace ${esc(textoMinutos(m.vehiculo.minutos))}. Se actualiza sola en cuanto la unidad tenga señal.`)
        : "Ubicación en camino de actualizarse…"}</small></div></div>`
    : v.etapa === 2 ? `<div class="vivo naranja"><span class="ic">${ICONO.camion}</span><div><b>Unidad asignada</b><small>${v.chofer ? `Te atiende ${esc(v.chofer)}. ` : ""}Pronto sale a ruta.</small></div></div>`
    : `<div class="vivo gris"><span class="ic">${ICONO.pedido}</span><div><b>Recibimos tu pedido</b><small>Te avisamos aquí cuando salga a ruta.</small></div></div>`;
  const etapas = v.cancelado ? "" : `<ol>${v.etapas.map(e =>
    `<li class="${e.hecho ? "ok" : ""}"><span class="dot"></span><div><b>${esc(e.nombre)}</b>${e.hora ? `<small>${esc(hora(e.hora))}</small>` : ""}</div></li>`).join("")}</ol>`;
  const entregas = v.entregas.length ? `<h2>Entregas (${v.entregadas} de ${v.entregas.length})</h2><ul class="ent">${v.entregas.map(e =>
    `<li><b>${esc(e.lugar)}</b><span class="${e.estado === "Entregado" ? "ok" : e.estado === "Con incidencia" ? "warn" : ""}">${esc(e.estado)}${e.hora ? " · " + esc(hora(e.hora)) : ""}${e.recibio ? " · recibió " + esc(e.recibio) : ""}</span></li>`).join("")}</ul>`
    : v.destinos.length ? `<h2>Destinos</h2><ul class="ent">${v.destinos.map(d => `<li><b>${esc(d)}</b></li>`).join("")}</ul>` : "";
  const avisos = (v.avisos || []).length ? `<h2>Avisos</h2><ul class="avisos">${v.avisos.map(a => `<li><span>${esc(a.texto)}</span><small>${esc(hora(a.ts))}</small></li>`).join("")}</ul>` : "";
  return { vivo, etapas, entregas, avisos };
}

/** Lo que pide la página cada 15 s (JSON): secciones ya armadas + datos del mapa. Sin datos internos. */
export const estadoJSON = v => { const sec = seccionesHTML(v);
  return { vivo: sec.vivo, etapas: v.cancelado ? "" : sec.etapas, entregas: sec.entregas, avisosHTML: sec.avisos, mapa: v.mapa,
    avisos: (v.avisos || []).map(a => ({ id: a.id, texto: a.texto })), final: v.cancelado || v.etapa >= 4, actualizado: v.actualizado }; };

/** Página HTML completa. Todo valor va escapado. El mapa usa Mapbox (solo si hay token) y el script lleva nonce. */
export function paginaSeguimiento(v, { gracias = false, error = "", nonce = "", mapboxToken = "", googleKey = "", vapidPublica = "" } = {}){
  const sec = seccionesHTML(v);
  const conMapa = (!!mapboxToken || !!googleKey) && !v.cancelado && (v.mapa?.puntos || []).length > 0;
  const encuesta = gracias || v.yaCalifico ? `<div class="card ok"><b>¡Gracias por tu opinión!</b></div>`
    : v.puedeCalificar ? `<form method="POST" class="card"><b>¿Cómo te fue con este servicio?</b>
      <div class="stars">${[1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="calificacion" value="${n}" required><span>${"★".repeat(n)}</span></label>`).join("")}</div>
      <textarea name="comentario" maxlength="600" placeholder="¿Algo que quieras contarnos? (opcional)"></textarea>
      ${error ? `<p class="err">${esc(error)}</p>` : ""}<button type="submit">Enviar</button></form>` : "";
  const datos = JSON.stringify({ mapa: v.mapa, token: conMapa ? mapboxToken : "", gkey: conMapa ? googleKey : "", vapid: vapidPublica, final: v.cancelado || v.etapa >= 4, avisos: (v.avisos || []).map(a => a.id) }).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#042552"><link rel="manifest" href="?formato=manifest">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Mi envío"><link rel="apple-touch-icon" href="/icon.svg"><title>Seguimiento ${esc(v.folio)} · D Movimiento</title>
${conMapa && !googleKey ? `<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">` : ""}
<style>
:root{--azul:#042552;--naranja:#F27B13;--gris:#607080;--borde:#e3e8f0;--verde:#059669}
*{box-sizing:border-box}html,body{margin:0}body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#eef2f9;color:#0c1829;-webkit-font-smoothing:antialiased}
header{background:linear-gradient(150deg,#042552,#0b3b7d 70%,#13509f);color:#fff;padding:calc(16px + env(safe-area-inset-top)) 18px 22px;border-radius:0 0 24px 24px}
header .m{color:var(--naranja);font-weight:900;font-size:13px;letter-spacing:.06em;text-transform:uppercase}header h1{font-size:22px;margin:6px 0 2px;color:#fff}header p{color:rgba(255,255,255,.75);margin:0;font-size:14px}
main{max-width:620px;margin:0 auto;padding:14px 14px 30px}.card{background:#fff;border-radius:20px;padding:16px;margin-bottom:14px;box-shadow:0 6px 22px rgba(4,37,82,.07)}
h2{font-size:13px;margin:16px 0 8px;color:var(--gris);text-transform:uppercase;letter-spacing:.06em}p{margin:4px 0;color:var(--gris)}
.vivo{display:flex;gap:12px;align-items:center;border-radius:16px;padding:14px 16px;font-size:22px}.vivo b{display:block;font-size:17px}.vivo small{display:block;font-size:14px;opacity:.85;margin-top:2px}
.vivo.azul{background:#e0f2fe;color:#075985}.vivo.verde{background:#ecfdf5;color:#047857}.vivo.naranja{background:#fff7ed;color:#9a3412}.vivo.gris{background:#f1f5f9;color:#334155}
.pulso{width:14px;height:14px;border-radius:50%;background:#0284c7;flex:none;animation:p 1.8s infinite}@keyframes p{0%{box-shadow:0 0 0 0 rgba(2,132,199,.55)}70%{box-shadow:0 0 0 14px rgba(2,132,199,0)}100%{box-shadow:0 0 0 0 rgba(2,132,199,0)}}
#mapa{height:min(52vh,380px);border-radius:18px;overflow:hidden;margin-top:12px;background:#dfe7f2}
.act{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:10px;font-size:13px;color:var(--gris)}
#avisame{background:#fff;border:2px solid var(--azul);color:var(--azul);border-radius:999px;padding:8px 14px;font-weight:800;font-size:13px;width:auto;margin:0}
ol{list-style:none;padding:0;margin:8px 0}ol li{display:flex;gap:12px;align-items:flex-start;padding:7px 0;color:var(--gris)}ol li.ok{color:#0c1829}
.dot{width:14px;height:14px;border-radius:50%;border:2px solid var(--borde);margin-top:3px;flex-shrink:0}li.ok .dot{background:var(--naranja);border-color:var(--naranja)}
small{display:block;color:var(--gris);font-size:12px}.ent,.avisos{list-style:none;padding:0;margin:0}.ent li,.avisos li{display:flex;flex-direction:column;padding:9px 0;border-bottom:1px solid var(--borde)}
.ent span{color:var(--gris);font-size:13px}.ent span.ok{color:#047857;font-weight:700}.ent span.warn{color:#c2410c;font-weight:700}.avisos li span{font-size:15px}
.cancel{color:#be123c;font-weight:700}.stars{display:flex;flex-direction:column;gap:6px;margin:10px 0}.stars label{display:flex;gap:8px;align-items:center;font-size:20px;color:var(--naranja)}
textarea{width:100%;min-height:70px;border:1.5px solid var(--borde);border-radius:12px;padding:10px;font:inherit}
button{margin-top:10px;background:var(--naranja);color:#fff;border:0;border-radius:12px;padding:12px 18px;font-weight:800;font-size:15px;width:100%}
.err{color:#be123c}.card.ok{background:#ecfdf5}footer{text-align:center;color:var(--gris);font-size:12px;padding:10px 0 24px}
#toast{position:fixed;left:12px;right:12px;top:calc(12px + env(safe-area-inset-top));max-width:600px;margin:0 auto;background:var(--azul);color:#fff;border-radius:14px;padding:14px 16px;font-weight:700;box-shadow:0 10px 30px rgba(0,0,0,.25);transform:translateY(-140%);transition:transform .3s;z-index:3001}
#toast.si{transform:none}.pedir{position:fixed;inset:0;background:rgba(4,37,82,.55);z-index:3000;display:flex;align-items:flex-end;justify-content:center}.pedir[hidden]{display:none}.hoja{background:#fff;border-radius:24px 24px 0 0;padding:22px 20px calc(22px + env(safe-area-inset-bottom));max-width:560px;width:100%;text-align:center;animation:sube .3s ease both}@keyframes sube{from{transform:translateY(100%)}to{transform:none}}.secundario{background:#fff!important;color:#607080!important;border:2px solid #e3e8f0!important}.leaflet-container{font:inherit;background:#dfe7f2}.leaflet-div-icon{background:none;border:0}.ios{margin-top:10px;background:#fff7ed;border-radius:12px;padding:10px 12px;font-size:13px;color:#7c2d12;line-height:1.4}.camion{width:42px;height:42px;border-radius:50%;background:var(--naranja);border:3px solid #fff;display:grid;place-items:center;color:#fff;box-shadow:0 4px 14px rgba(242,123,19,.6)}
.gpin{position:absolute;transform:translate(-50%,-100%)}.gcam{position:absolute;transform:translate(-50%,-50%);transition:none}.vivo .ic{display:grid;place-items:center;flex:none}.camion.vieja{background:#94a3b8;box-shadow:0 4px 14px rgba(100,116,139,.5)}
.pin{width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.25);display:grid;place-items:center}.pin i{display:block;transform:rotate(45deg);font-style:normal;color:#fff;font-weight:900;font-size:13px;line-height:1}
</style></head><body><div id="toast"></div>
<div id="pedir" class="pedir" hidden><div class="hoja"><div style="color:#F27B13;display:grid;place-items:center">${ICONO.campana}</div><h2 style="color:#042552;font-size:20px;text-transform:none;letter-spacing:0;margin:6px 0">¿Te avisamos cada novedad de tu envío?</h2>
<p id="pedir-txt">Te llega un aviso cuando salga a ruta, cuando esté por llegar y cuando se entregue, aunque cierres esta página.</p>
<button id="pedir-si" type="button">Sí, avísame</button><button id="pedir-no" type="button" class="secundario">Ahora no</button></div></div>
<header><div class="m">D Movimiento</div><h1>Tu servicio ${esc(v.folio)}</h1><p>${[v.cliente, v.fecha && "Fecha: " + v.fecha, v.hora].filter(Boolean).map(esc).join(" · ")}</p></header>
<main>
<div class="card"><div id="vivo">${sec.vivo}</div>${conMapa ? `<div id="mapa" aria-label="Mapa de tu envío"></div>` : ""}
<div class="act"><span id="actualizado">Actualizado hace un momento</span>${v.cancelado || v.etapa >= 4 ? "" : `<button id="avisame" type="button">Avísame en este celular</button>`}</div>
<div id="ios" class="ios" hidden><b>En iPhone:</b> toca <b>Compartir</b> <span aria-hidden="true">⎋</span> → <b>Agregar a inicio</b>, abre "Mi envío" desde tu pantalla y ahí toca <b>Avísame</b>. Así te llegan los avisos aunque cierres la página.</div></div>
<div class="card"><div id="avisos">${sec.avisos || "<h2>Avisos</h2><p>Aquí verás cada novedad de tu envío, al momento.</p>"}</div></div>
<div class="card">${v.chofer ? `<p>Te atiende: <b>${esc(v.chofer)}</b></p>` : ""}<div id="etapas">${v.cancelado ? `<p class="cancel">Este servicio fue cancelado.</p>` : sec.etapas}</div><div id="entregas">${sec.entregas}</div></div>
${encuesta}</main><footer>D Movimiento · Logística · Esta página se actualiza sola</footer>
<script nonce="${esc(nonce)}">
(function(){
  var D=${datos}, conocidos=new Set(D.avisos), ultima=Date.now(), mapa=null, camion=null, capaPins=null, encuadrado=false, anim=null;
  function $(id){return document.getElementById(id)}
  function toast(t){var e=$("toast");e.textContent=t;e.className="si";setTimeout(function(){e.className=""},6000)}
  function avisar(t){toast(t);try{navigator.vibrate&&navigator.vibrate([120,60,120])}catch(_){}}
  var CAMION_SVG='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>';
  function colorPin(p){return p.estado==="Entregado"?"#059669":p.estado==="Con incidencia"?"#c2410c":"#042552"}
  function htmlPin(p,i){return '<div class="pin" style="background:'+colorPin(p)+'"><i>'+(p.estado==="Entregado"?"✓":(i+1))+'</i></div>'}
  function htmlCamion(v){return '<div class="camion'+(v.reciente?'':' vieja')+'">'+CAMION_SVG+'</div>'}
  var motor=null;
  /* GOOGLE MAPS (el mismo mapa de Google): pines de entrega, camión que se mueve suave y vista satélite. */
  function motorGoogle(){var gm=google.maps,pins=[],cam=null,info=new gm.InfoWindow();
    var c=(D.mapa.vehiculo||(D.mapa.puntos||[])[0]||{lat:19.4326,lng:-99.1332});
    mapa=new gm.Map($("mapa"),{center:{lat:c.lat,lng:c.lng},zoom:13,gestureHandling:"cooperative",mapTypeControl:true,mapTypeControlOptions:{mapTypeIds:["roadmap","hybrid"],position:gm.ControlPosition.TOP_LEFT,style:gm.MapTypeControlStyle.HORIZONTAL_BAR},streetViewControl:false,fullscreenControl:true,clickableIcons:false});
    function Marca(lat,lng,html,clase,titulo){this.lat=lat;this.lng=lng;this.html=html;this.clase=clase;this.titulo=titulo;this.setMap(mapa)}
    Marca.prototype=new gm.OverlayView();
    Marca.prototype.onAdd=function(){var el=this.el=document.createElement("div");el.className=this.clase;el.innerHTML=this.html;var y=this;
      el.addEventListener("click",function(e){e.stopPropagation();if(y.titulo){info.setContent(y.titulo);info.setPosition({lat:y.lat,lng:y.lng});info.open({map:mapa})}});this.getPanes().overlayMouseTarget.appendChild(el)};
    Marca.prototype.draw=function(){var p=this.getProjection()&&this.getProjection().fromLatLngToDivPixel(new gm.LatLng(this.lat,this.lng));if(p&&this.el){this.el.style.left=p.x+"px";this.el.style.top=p.y+"px"}};
    Marca.prototype.onRemove=function(){if(this.el)this.el.remove();this.el=null};
    Marca.prototype.mover=function(lat,lng){var y=this,a={lat:y.lat,lng:y.lng},t0=performance.now(),dur=1500;if(anim)cancelAnimationFrame(anim);
      (function paso(t){var k=Math.min(1,(t-t0)/dur),e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;y.lat=a.lat+(lat-a.lat)*e;y.lng=a.lng+(lng-a.lng)*e;y.draw();if(k<1)anim=requestAnimationFrame(paso)})(t0)};
    return {pintar:function(m){pins.forEach(function(x){x.setMap(null)});pins=[];var b=new gm.LatLngBounds(),n=0;
      (m.puntos||[]).forEach(function(p,i){pins.push(new Marca(p.lat,p.lng,htmlPin(p,i),"gpin",p.lugar+" · "+p.estado));b.extend({lat:p.lat,lng:p.lng});n++});
      if(m.vehiculo){if(!cam)cam=new Marca(m.vehiculo.lat,m.vehiculo.lng,htmlCamion(m.vehiculo),"gcam","Tu envío");else{if(cam.el)cam.el.innerHTML=htmlCamion(m.vehiculo);cam.mover(m.vehiculo.lat,m.vehiculo.lng)}b.extend({lat:m.vehiculo.lat,lng:m.vehiculo.lng});n++}
      else if(cam){cam.setMap(null);cam=null}
      if(!encuadrado&&n){if(n===1){mapa.setCenter(b.getCenter());mapa.setZoom(15)}else mapa.fitBounds(b,{top:80,bottom:50,left:50,right:50});encuadrado=true}}};
  }
  /* Respaldo: mapa ligero (Leaflet + calles de Mapbox) si Google Maps no carga. */
  function icono(html,w,h,ax,ay){return L.divIcon({className:"",html:html,iconSize:[w,h],iconAnchor:[ax,ay]})}
  function motorLeaflet(){var c=(D.mapa.vehiculo||(D.mapa.puntos||[])[0]||{lat:19.4326,lng:-99.1332});
    mapa=L.map("mapa",{scrollWheelZoom:false,zoomControl:true,attributionControl:true}).setView([c.lat,c.lng],13);
    L.tileLayer("https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/512/{z}/{x}/{y}{r}?access_token="+D.token,{tileSize:512,zoomOffset:-1,maxZoom:19,
      attribution:'© <a href="https://www.mapbox.com/about/maps/">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(mapa);
    capaPins=L.layerGroup().addTo(mapa);
    function moverCamion(destino){if(!camion)return;var ini=camion.getLatLng(),t0=performance.now(),dur=1500;if(anim)cancelAnimationFrame(anim);
      (function paso(t){var k=Math.min(1,(t-t0)/dur),e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;camion.setLatLng([ini.lat+(destino[0]-ini.lat)*e,ini.lng+(destino[1]-ini.lng)*e]);if(k<1)anim=requestAnimationFrame(paso)})(t0)}
    return {pintar:function(m){capaPins.clearLayers();var b=[];
      (m.puntos||[]).forEach(function(p,i){L.marker([p.lat,p.lng],{icon:icono(htmlPin(p,i),30,30,15,32)}).bindPopup(p.lugar+" · "+p.estado).addTo(capaPins);b.push([p.lat,p.lng])});
      if(m.vehiculo){var ll=[m.vehiculo.lat,m.vehiculo.lng],ic=icono(htmlCamion(m.vehiculo),42,42,21,21);
        if(!camion)camion=L.marker(ll,{icon:ic,zIndexOffset:1000}).addTo(mapa);else{camion.setIcon(ic);moverCamion(ll)}b.push(ll)}
      else if(camion){mapa.removeLayer(camion);camion=null}
      if(!encuadrado&&b.length){if(b.length===1)mapa.setView(b[0],15);else mapa.fitBounds(b,{padding:[40,40],maxZoom:15});encuadrado=true}}};
  }
  function pintar(m){if(motor&&m)motor.pintar(m)}
  function cargarLeaflet(){if(!D.token)return;var l=document.createElement("link");l.rel="stylesheet";l.href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";document.head.appendChild(l);
    var s=document.createElement("script");s.src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";s.nonce="${esc(nonce)}";s.onload=function(){motor=motorLeaflet();pintar(D.mapa)};document.head.appendChild(s)}
  if(D.gkey){var falla=false,t=setTimeout(function(){if(!motor){falla=true;cargarLeaflet()}},12000);
    window.gm_authFailure=function(){if(!falla){falla=true;clearTimeout(t);$("mapa").innerHTML="";motor=null;cargarLeaflet()}};
    window.__dmGoogle=function(){if(falla)return;clearTimeout(t);try{motor=motorGoogle();pintar(D.mapa)}catch(_){falla=true;cargarLeaflet()}};
    var g=document.createElement("script");g.src="https://maps.googleapis.com/maps/api/js?key="+encodeURIComponent(D.gkey)+"&v=weekly&language=es&region=MX&loading=async&callback=__dmGoogle";g.nonce="${esc(nonce)}";g.async=true;
    g.onerror=function(){if(!falla){falla=true;clearTimeout(t);cargarLeaflet()}};document.head.appendChild(g)}
  else if(D.token){cargarLeaflet()}
  /* Avisos al celular aunque la página esté cerrada (Web Push). Se piden al abrir el link, con un solo toque. */
  var b=$("avisame"), ios=/iP(hone|ad|od)/.test(navigator.userAgent), app=window.navigator.standalone===true||matchMedia("(display-mode: standalone)").matches;
  var puedePush="serviceWorker" in navigator&&"PushManager" in window&&!!window.Notification&&!!D.vapid;
  function b64(s){var p="=".repeat((4-s.length%4)%4),r=atob((s+p).replace(/-/g,"+").replace(/_/g,"/")),o=new Uint8Array(r.length);for(var i=0;i<r.length;i++)o[i]=r.charCodeAt(i);return o}
  async function suscribir(){var reg=await navigator.serviceWorker.register("/sw-seguimiento.js",{scope:"/s/"});await navigator.serviceWorker.ready;
    var sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64(D.vapid)});
    var r=await fetch(location.pathname+"?accion=suscribir",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(sub)});if(!r.ok)throw new Error("no")}
  async function activar(){try{var p=await Notification.requestPermission();if(p!=="granted"){if(b)b.textContent="Avisos bloqueados en este navegador";return false}
      if(b)b.textContent="Activando…";if(puedePush)await suscribir();if(b)b.textContent="Avisos activados";toast("Listo: te avisamos en este celular cada novedad.");return true}
    catch(_){if(b)b.textContent="Avisos activados (con la página abierta)";return false}}
  function guardado(k){try{return localStorage.getItem(k)}catch(_){return null}}
  function guardar(k,v){try{localStorage.setItem(k,v)}catch(_){}}
  var clave="dm-avisos-"+location.pathname;
  if(!D.final){
    if(ios&&!app&&!puedePush){if(b)b.style.display="none";$("ios").hidden=false;
      if(!guardado(clave)){$("pedir-txt").innerHTML="En iPhone: toca <b>Compartir</b> → <b>Agregar a inicio</b> y abre <b>Mi envío</b> desde tu pantalla. Ahí te pedimos permiso para avisarte.";$("pedir-si").textContent="Entendido";$("pedir-no").hidden=true;$("pedir").hidden=false}}
    else if(window.Notification&&Notification.permission==="granted"){if(b)b.textContent="Avisos activados";if(puedePush)suscribir().catch(function(){})}
    else if(window.Notification&&Notification.permission==="default"&&!guardado(clave)){$("pedir").hidden=false}
  }
  $("pedir-si").onclick=async function(){$("pedir").hidden=true;guardar(clave,"1");if(!(ios&&!app&&!puedePush))await activar()};
  $("pedir-no").onclick=function(){$("pedir").hidden=true;guardar(clave,"no")};
  if(b){if(!window.Notification)b.style.display="none";b.onclick=activar}
  setInterval(function(){var s=Math.round((Date.now()-ultima)/1000);$("actualizado").textContent="Actualizado hace "+(s<10?"un momento":s<60?s+" s":Math.round(s/60)+" min")},5000);
  async function refrescar(){if(D.final)return;try{var r=await fetch(location.pathname+"?formato=json",{cache:"no-store"});if(!r.ok)return;var j=await r.json();
    ["vivo","etapas","entregas"].forEach(function(k){if($(k)&&j[k]!=null)$(k).innerHTML=j[k]});if(j.avisosHTML&&$("avisos"))$("avisos").innerHTML=j.avisosHTML;
    (j.avisos||[]).slice().reverse().forEach(function(a){if(!conocidos.has(a.id)){conocidos.add(a.id);avisar(a.texto)}});
    D.mapa=j.mapa;pintar(j.mapa);ultima=Date.now();if(j.final){D.final=true;setTimeout(function(){location.reload()},1500)}}catch(_){}}
  setInterval(refrescar,10000);document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible")refrescar()});
})();
</script></body></html>`;
}

/** Notificación al celular del cliente para un evento (o null si no es algo que le importe). */
export function notificacionDeEvento(e, paradas, s, token){
  const [a] = avisosCliente([e], paradas);
  if(!a) return null;
  return { title: `D Movimiento · ${txt(s?.folio, 30) || "tu envío"}`, body: a.texto, url: `/s/${token}`, tag: `dmov-${txt(s?.folio, 30)}-${txt(e.id, 60)}` };
}

/** Suscripción push que manda el navegador: solo https, llaves con formato y tamaño razonables. */
export function suscripcionValida(b){
  const ep = String(b?.endpoint ?? ""), p256dh = String(b?.keys?.p256dh ?? ""), auth = String(b?.keys?.auth ?? "");
  if(!/^https:\/\/[^\s]{10,800}$/.test(ep)) return null;
  if(!/^[A-Za-z0-9_-]{40,200}$/.test(p256dh) || !/^[A-Za-z0-9_-]{8,60}$/.test(auth)) return null;
  return { endpoint: ep, keys: { p256dh, auth } };
}

/** Manifest para que en iPhone se pueda "Agregar a inicio" esta página y así recibir avisos. */
export const manifestCliente = (ruta, folio) => ({ name: `D Movimiento · ${txt(folio, 30)}`, short_name: "Mi envío", start_url: ruta, scope: "/s/",
  display: "standalone", background_color: "#042552", theme_color: "#042552", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }] });

export const paginaNoEncontrada = () => `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>D Movimiento</title></head>
<body style="font-family:system-ui,sans-serif;background:#f4f6fa;color:#0c1829;padding:40px 16px;text-align:center"><h1 style="color:#042552">D Movimiento</h1><p>Este link de seguimiento no existe o ya no está activo. Pide uno nuevo a tu contacto de D Movimiento.</p></body></html>`;
