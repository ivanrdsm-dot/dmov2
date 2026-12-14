/* DMOV · App del chofer en el navegador del celular (<dirección del sistema>/chofer).
   Sirve desde hoy, sin instalar nada: entra con su celular y contraseña, ve sus rutas,
   empieza su día, navega a cada parada, entrega con foto y manda su ubicación.
   Usa las MISMAS funciones del servidor que la app nativa: el servidor valida todo
   (equipo, check-in, geocerca, evidencia). Límite honesto: el navegador solo manda la
   ubicación mientras esta pantalla está abierta; por eso se pide mantenerla encendida. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorKmSalida, errorKmEntrada, rutaVigente } from "./functions/lib/jornadaReglas.js";
import { etiquetaViaje, preguntarRegreso } from "./functions/lib/fechasServicio.js";
import { createPortal } from "react-dom";
import { Camera, MapPin, Check, Truck, Gauge, Fuel, Flag, TriangleAlert, WifiOff, User, Users, Phone, Navigation, Map as Mapa, Package, Moon, Sun, Receipt, Plus,
  FileText, Bell, RefreshCw, Eye, EyeOff, Building2, CircleCheck, ScanFace, Siren, ThumbsUp, Route, UtensilsCrossed, Hotel, Wrench, File as Archivo, Ban } from "lucide-react";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { collection, doc, onSnapshot, query, where, orderBy } from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { getStorage, ref as refStorage, uploadBytes } from "firebase/storage";
import { correoDeChofer, enlaceNavegar, enlaceRutaCompleta } from "./lugares.ts";
import { leerCola, agregarACola, quitarDeCola, marcarError, esErrorDeRed, yaEstabaCerrada } from "./colaChofer.ts";
import FirmaPad from "./FirmaPad.jsx";
import { tokenNativo } from "./nativo.js";
import { leerPendientes, agregarPendiente, quitarPendiente } from "./ubicacionPendiente.js";
import AvisoPrivacidad, { useAvisoAutorizado } from "./AvisoPrivacidad.jsx";

const LETRA = '-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,"Segoe UI",Roboto,sans-serif';
const AZUL = "#042552", NARANJA = "#F27B13", VERDE = "#059669", ROJO = "#dc2626", GRIS = "#5b6b80", FONDO = "#f1f4fb";
const INCIDENCIAS = ["Cliente ausente", "Entrega rechazada", "Entrega parcial", "Faltantes", "Daños", "Devolución al origen"];
/* App nativa (Android / iPhone, carpeta app-nativa): abre esta misma página y agrega el GPS en segundo plano.
   En el navegador todo sigue igual. */
const NATIVO = typeof window !== "undefined" && !!window.Capacitor?.isNativePlatform?.();
const plugin = nombre => { try { return NATIVO ? window.Capacitor.registerPlugin(nombre) : null; } catch { return null; } };
const GPS_FONDO = plugin("BackgroundGeolocation"), HTTP_NATIVO = plugin("CapacitorHttp"), AVISOS_NATIVOS = plugin("LocalNotifications");
/* Versión de la app nativa (la pone la app en el user agent: "DMovApp/1.0.0 android"). */
export const VERSION_APP = (() => { const m = typeof navigator !== "undefined" && /DMovApp\/([\d.]+)/.exec(navigator.userAgent || ""); return m ? m[1] : ""; })();
/* Con el GPS nativo llega una lectura por segundo: se guarda una cada 10 s, o antes si se movió 15 m.
   Así, aunque esté parado (cargando en bodega), la oficina sigue viendo que la app está viva. */
export function guardarLectura(ultima, nueva, cadaMs = 10000, metros = 15){
  if(!ultima) return true;
  if(nueva.tMs - ultima.tMs >= cadaMs) return true;
  const R = 6371000, r = x => x * Math.PI / 180, dLat = r(nueva.lat - ultima.lat), dLng = r(nueva.lng - ultima.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(ultima.lat)) * Math.cos(r(nueva.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h)) >= metros;
}
export const puntoNativo = (l, bateria) => ({ lat: l.latitude, lng: l.longitude, tMs: Math.round(l.time || Date.now()), precisionM: l.accuracy,
  velocidadMs: l.speed ?? null, bateria, simulada: l.simulated === true });
const ENVIO_MS = 15000;   // cada 15 s: el cliente ve la camioneta casi en tiempo real

const fechaCDMX = (ms = Date.now()) => new Date(ms - 6 * 3600000).toISOString().slice(0, 10);
const mensaje = e => String(e?.message || "No se pudo. Intenta otra vez.").replace(/^(functions\/[a-z-]+:?\s*|Firebase:\s*)/i, "")
  .replace(/\(auth\/(invalid-credential|wrong-password|user-not-found|invalid-login-credentials)\)\.?/i, "Celular o contraseña incorrectos.")
  .replace(/\(auth\/too-many-requests\)\.?/i, "Demasiados intentos. Espera unos minutos.")
  .replace(/\(auth\/network-request-failed\)\.?/i, "Sin internet. Revisa tu señal.")
  .replace(/.*storage\/unauthorized.*/i, "No se pudo subir la foto: tu cuenta no tiene permiso. Avisa a la oficina.")
  .replace(/.*storage\/(retry-limit-exceeded|canceled|unknown).*/i, "No se pudo subir la foto por la señal. Intenta otra vez.")
  .replace(/^Error\s+/, "")
  .replace(/ligada a otro equipo\. Avisa a operaciones\./, "ligada a otro celular. Pide a la oficina que autorice este (Operación → En vivo → Cambió de teléfono). Ya les llegó el aviso.");
function dispositivoId(){
  try {
    let d = localStorage.getItem("dmov_disp");
    if(!d){ d = (crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)) + "-web"; localStorage.setItem("dmov_disp", d); }
    return d;
  } catch { return "web-" + navigator.userAgent.length + "-" + screen.width + "x" + screen.height; }
}
export const posicionAhora = (timeout = 15000, maximumAge = 0) => new Promise((ok, mal) => {
  if(!navigator.geolocation) return mal(new Error("Este celular no da ubicación"));
  navigator.geolocation.getCurrentPosition(p => ok(p), e => mal(new Error(e.code === 1 ? "Permite la ubicación para esta página (candado junto a la dirección)." : "No se pudo leer tu ubicación. Sal a cielo abierto.")),
    { enableHighAccuracy: true, timeout, maximumAge });
});
const aPunto = (p, bateria) => ({ lat: p.coords.latitude, lng: p.coords.longitude, tMs: Math.round(p.timestamp || Date.now()), precisionM: p.coords.accuracy,
  velocidadMs: p.coords.speed ?? null, bateria, simulada: false });
/* Foto más ligera: máximo 1600 px, JPEG. Así sube rápido con poca señal y queda bajo el límite de 5 MB. */
export async function comprimir(file, maximo = 1600, calidad = 0.8){
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, maximo / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, "image/jpeg", calidad));
    if(b) return b;
  } catch {}
  if(file.size >= 5 * 1024 * 1024) throw new Error("La foto pesa mucho. Tómala con la cámara (no de la galería) y vuelve a intentar.");
  return file;
}

/* Sello visible en las fotos de check-in/out: quién, cuándo y dónde. El servidor además guarda la hora real
   de subida y la huella del archivo: la foto no se puede cambiar después. */
const FOTO_VIGENTE_MIN = 14;   // el servidor acepta fotos subidas hace menos de 15 min
const horaLocal = ms => new Date(ms).toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
/* Carga la foto para dibujar el sello: primero createImageBitmap y, si el celular no lo soporta, con <img>. */
async function cargarImagen(file){
  try { return await createImageBitmap(file); } catch {}
  const url = URL.createObjectURL(file);
  try { return await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; }); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 30000); }
}
/* Imprime en la foto quién, cuándo y DÓNDE (dirección y coordenadas). La foto regresa marcada:
   foto.selloImpreso = true/false (si falla, el servidor lo registra como duda). */
export async function conSello(file, lineas, maximo = 1280){
  if(file?.selloImpreso === true) return file;   // ya salió sellada de la cámara: no se vuelve a procesar
  try {
    const img = await cargarImagen(file);
    const k = Math.min(1, maximo / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext("2d"); g.drawImage(img, 0, 0, c.width, c.height);
    dibujarSello(g, c, lineas);
    const b = await new Promise(r => c.toBlob(r, "image/jpeg", 0.82));
    if(b){ b.selloImpreso = true; b.enVivo = file?.enVivo === true; return b; }
  } catch {}
  const sin = await comprimir(file);
  try { sin.selloImpreso = false; sin.enVivo = file?.enVivo === true; } catch {}
  return sin;
}
/* Dirección donde está el chofer (Google, desde el servidor). Si tarda más de 4 s, sigue sin ella (las coordenadas siempre van). */
export async function lugarDe(llamar, p){
  try { const r = await Promise.race([llamar("choferLugar", { lat: p.coords.latitude, lng: p.coords.longitude }), new Promise(ok => setTimeout(() => ok(null), 4000))]);
    return String(r?.lugar || ""); } catch { return ""; }
}
export const lineasSello = (titulo, tomadaMs, lugar, p) => [titulo, horaLocal(tomadaMs), ...(lugar ? [lugar] : []),
  `${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)} ±${Math.round(p.coords.accuracy || 0)} m`];
export const metaSello = (lineas, tomadaMs, foto) => ({ sello: lineas.join(" | "), tomadaMs: String(tomadaMs), selloImpreso: foto?.selloImpreso ? "si" : "no", enVivo: foto?.enVivo ? "si" : "no" });

/* Borradores en el celular: si Android recarga la página al abrir la cámara, no se pierde lo capturado. */
const BORR_DIA = "dm_borrador_dia", BORR_ENTREGA = "dm_borrador_entrega";
const leerBorrador = k => { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch { return null; } };
const guardarBorrador = (k, v) => { try { v ? sessionStorage.setItem(k, JSON.stringify(v)) : sessionStorage.removeItem(k); } catch {} };
const aDataURL = async archivo => { if(!archivo) return ""; try { const b = await comprimir(archivo, 1280, 0.72);
  return await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(b); }); } catch { return ""; } };
const almacenLocal = () => { try { return window.localStorage; } catch { return null; } };
const blobADataURL = b => b ? new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(b); }) : Promise.resolve("");
const deDataURL = async url => { if(!url) return null; try { return await (await fetch(url)).blob(); } catch { return null; } };

/* ── Diseño: limpio y profesional, al estilo iOS (letra del sistema, superficies planas, íconos de línea) ── */
const CSS = `
html,body{margin:0;padding:0;background:#f2f3f7;overscroll-behavior-y:none}
.dm *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
.dm{font-family:${LETRA};color:#0b1f3a;min-height:100dvh;background:#f2f3f7;-webkit-font-smoothing:antialiased;padding-bottom:calc(104px + env(safe-area-inset-bottom));letter-spacing:-.01em}
.dm svg{flex:none}
.dm-hdr{background:${AZUL};color:#fff;padding:calc(12px + env(safe-area-inset-top)) 18px 30px;position:relative}
.dm-top{display:flex;align-items:center;gap:10px}
.dm-marca{font-weight:600;color:rgba(255,255,255,.7);font-size:13px;letter-spacing:.02em}
.dm-hola{font-size:30px;font-weight:700;margin:14px 0 2px;letter-spacing:-.03em}
.dm-fecha{color:rgba(255,255,255,.7);font-size:15px;text-transform:capitalize}
.dm-chip{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:5px 11px;font-size:13px;font-weight:600}
.dm-sos{margin-left:auto;display:inline-flex;align-items:center;gap:6px;background:#e11d48;color:#fff;border:0;border-radius:999px;padding:8px 14px;font-weight:700;font-size:14px;letter-spacing:.02em;cursor:pointer}
.dm-salir{background:rgba(255,255,255,.12);color:#fff;border:0;border-radius:999px;padding:8px 12px;font-weight:600;font-size:13px;cursor:pointer}
.dm-pasos{display:grid;grid-template-columns:repeat(4,1fr);gap:0;margin:-18px 14px 0;position:relative;z-index:2;background:#fff;border-radius:14px;padding:10px 6px;box-shadow:0 1px 2px rgba(16,24,40,.06),0 6px 16px rgba(16,24,40,.06)}
.dm-paso{text-align:center;font-size:11px;font-weight:600;color:#8a94a6;position:relative}
.dm-paso b{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;margin:0 auto 4px;background:#eef1f6;color:#8a94a6;font-size:12px;font-weight:700}
.dm-paso.hecho{color:#15803d}.dm-paso.hecho b{background:#16a34a;color:#fff}
.dm-paso.ahora{color:${AZUL}}.dm-paso.ahora b{background:${NARANJA};color:#fff;box-shadow:0 0 0 4px rgba(242,123,19,.18)}
.dm-cuerpo{max-width:560px;margin:0 auto;padding:16px 14px 0}
.dm-card{background:#fff;border-radius:16px;padding:18px;margin-bottom:12px;box-shadow:0 1px 2px rgba(16,24,40,.05);border:1px solid rgba(15,23,42,.05);animation:dmSube .25s ease both}
.dm-titulo{font-size:21px;font-weight:700;letter-spacing:-.02em;margin:0;display:flex;align-items:center;gap:8px}
.dm-sub{color:#5f6b7d;font-size:15px;margin:4px 0 0;line-height:1.45}
.dm-et{font-size:12px;font-weight:600;color:#7a8597;margin:18px 0 7px;text-transform:uppercase;letter-spacing:.05em}
.dm-in{width:100%;border:1px solid #d7dde7;border-radius:12px;padding:14px 14px;font-size:17px;font-family:inherit;background:#fff;color:#0b1f3a;outline:none;transition:border-color .15s,box-shadow .15s}
.dm-in:focus{border-color:${NARANJA};box-shadow:0 0 0 4px rgba(242,123,19,.14)}
.dm-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:52px;border-radius:14px;border:0;font-family:inherit;font-size:17px;font-weight:600;letter-spacing:-.01em;cursor:pointer;text-decoration:none;transition:transform .1s,opacity .15s,background .15s}
.dm-btn:active{transform:scale(.98);opacity:.9}.dm-btn:disabled{opacity:.5}
.dm-naranja{background:${NARANJA};color:#fff}
.dm-verde{background:#16a34a;color:#fff}
.dm-azul{background:${AZUL};color:#fff}
.dm-linea{background:rgba(4,37,82,.06);color:${AZUL}}
.dm-gris{background:#e7eaf0;color:#8a94a6}
.dm-fotos{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.dm-foto{position:relative;aspect-ratio:1/1;border-radius:14px;border:1.5px dashed #c5cede;background:#f7f9fc;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;cursor:pointer;overflow:hidden;transition:transform .1s;color:${AZUL}}
.dm-foto:active{transform:scale(.97)}
button.dm-foto{padding:0;font:inherit;color:${AZUL};width:100%;-webkit-appearance:none;appearance:none}
.dm-foto small{font-size:12px;font-weight:600;color:#5f6b7d;text-align:center;padding:0 4px;line-height:1.15}
.dm-foto img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.dm-foto.lista{border:2px solid #16a34a}
.dm-foto .ok{position:absolute;right:6px;top:6px;background:#16a34a;color:#fff;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:700;z-index:1;font-style:normal}
.dm-seg{display:grid;grid-template-columns:repeat(5,1fr);background:#eceff4;border-radius:12px;padding:3px;gap:3px}
.dm-seg button{border:0;background:transparent;border-radius:10px;padding:11px 2px;font-weight:600;font-size:14px;color:#5f6b7d;font-family:inherit;cursor:pointer;transition:all .15s}
.dm-seg button.si{background:#fff;color:${AZUL};box-shadow:0 1px 3px rgba(16,24,40,.12)}
.dm-sig{border:1.5px solid ${NARANJA}}
.dm-kicker{display:inline-flex;align-items:center;gap:5px;background:${NARANJA};color:#fff;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;border-radius:6px;padding:4px 8px}
.dm-dos{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}
.dm-barra{height:6px;background:#eceff4;border-radius:999px;overflow:hidden;margin:10px 0 4px}
.dm-barra i{display:block;height:100%;background:#16a34a;border-radius:999px;transition:width .5s ease}
.dm-tl{position:relative;margin-top:6px}
.dm-tl-item{position:relative;padding:4px 0 16px 40px}
.dm-tl-item:before{content:"";position:absolute;left:13px;top:30px;bottom:0;width:2px;background:#e6eaf1}
.dm-tl-item:last-child:before{display:none}
.dm-tl-dot{position:absolute;left:0;top:2px;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:700;background:#eef1f6;color:#8a94a6}
.dm-tl-item.hecha .dm-tl-dot{background:#16a34a;color:#fff}.dm-tl-item.prob .dm-tl-dot{background:${NARANJA};color:#fff}.dm-tl-item.sig .dm-tl-dot{background:${AZUL};color:#fff;box-shadow:0 0 0 4px rgba(4,37,82,.12)}
.dm-ind{background:#f6f8fb;border-left:3px solid ${NARANJA};border-radius:10px;padding:12px 14px;font-size:15px;margin-top:12px;line-height:1.45}
.dm-vivo{display:flex;align-items:center;gap:10px;border-radius:12px;padding:11px 14px;font-weight:600;font-size:14px;margin-bottom:12px}
.dm-pulso{width:10px;height:10px;border-radius:50%;background:#16a34a;box-shadow:0 0 0 0 rgba(22,163,74,.5);animation:dmPulso 2s infinite;flex:none}
.dm-pie{position:fixed;left:0;right:0;bottom:0;padding:12px 14px calc(12px + env(safe-area-inset-bottom));background:rgba(242,243,247,.86);-webkit-backdrop-filter:saturate(180%) blur(14px);backdrop-filter:saturate(180%) blur(14px);border-top:1px solid rgba(15,23,42,.06);z-index:30}
.dm-pie>div{max-width:560px;margin:0 auto}
.dm-toast{position:fixed;left:14px;right:14px;top:calc(10px + env(safe-area-inset-top));z-index:80;border-radius:14px;padding:13px 16px;color:#fff;font-weight:600;font-size:15px;box-shadow:0 10px 30px rgba(0,0,0,.18);animation:dmBaja .25s ease both;max-width:560px;margin:0 auto}
.dm-velo{position:fixed;inset:0;background:rgba(10,20,40,.4);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);z-index:60;animation:dmAparece .2s ease both}
.dm-hoja{position:fixed;left:0;right:0;bottom:0;max-height:92dvh;overflow-y:auto;background:#fff;border-radius:20px 20px 0 0;z-index:61;padding:8px 18px calc(20px + env(safe-area-inset-bottom));animation:dmHoja .3s cubic-bezier(.2,.8,.2,1) both;max-width:620px;margin:0 auto}
.dm-asa{width:36px;height:5px;border-radius:999px;background:#d5dbe5;margin:0 auto 14px}
.dm-vacio{text-align:center;padding:28px 18px;color:#8a94a6}.dm-vacio>div:first-child{display:grid;place-items:center;margin-bottom:8px}
.dm-login{min-height:100dvh;background:${AZUL};padding:calc(56px + env(safe-area-inset-top)) 20px 30px;display:flex;flex-direction:column}
.dm-logo{width:56px;height:56px;border-radius:16px;background:${NARANJA};display:grid;place-items:center;color:#fff;margin-bottom:18px}
.dm-ojo{position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:0;cursor:pointer;padding:8px;color:#7a8597;display:grid;place-items:center}
.dm-subiendo{position:absolute;right:6px;top:6px;width:22px;height:22px;border-radius:50%;border:2.5px solid rgba(255,255,255,.65);border-top-color:${NARANJA};animation:dmGira .8s linear infinite;z-index:1;background:rgba(4,37,82,.35)}
.dm-pasos-envio{display:grid;gap:10px;margin-top:16px;background:#f7f9fc;border-radius:12px;padding:14px}
.dm-pasos-envio div{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:600;color:#8a94a6}
.dm-pasos-envio div.ok{color:#15803d}.dm-pasos-envio div.ya{color:${AZUL}}
.dm-gps{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:5px 10px;font-size:12px;font-weight:600}
.dm-guia{display:grid;gap:8px;margin:12px 0 0;padding:0;list-style:none;counter-reset:g}
.dm-guia li{display:flex;gap:10px;align-items:flex-start;font-size:14px;color:#5f6b7d;line-height:1.4}
.dm-guia li:before{counter-increment:g;content:counter(g);flex:none;width:20px;height:20px;border-radius:50%;background:#eef1f6;color:${AZUL};font-size:12px;font-weight:700;display:grid;place-items:center;margin-top:1px}
@keyframes dmGira{to{transform:rotate(360deg)}}
@keyframes dmSube{from{opacity:.4;transform:translateY(4px)}to{opacity:1;transform:none}}
@keyframes dmBaja{from{transform:translateY(-10px);opacity:0}to{transform:none;opacity:1}}
@keyframes dmAparece{from{opacity:0}to{opacity:1}}
@keyframes dmHoja{from{transform:translateY(100%)}to{transform:none}}
@keyframes dmPulso{0%{box-shadow:0 0 0 0 rgba(22,163,74,.45)}70%{box-shadow:0 0 0 10px rgba(22,163,74,0)}100%{box-shadow:0 0 0 0 rgba(22,163,74,0)}}
@media (prefers-reduced-motion:reduce){.dm *{animation:none!important;transition:none!important}}
`;
export const Estilos = () => <style>{CSS}</style>;
const Falla = ({ children }) => children ? <div style={{ background: "#fef2f2", color: ROJO, borderRadius: 12, padding: "10px 12px", fontWeight: 700, marginTop: 12, fontSize: 15 }}>{children}</div> : null;
const hoyTexto = () => new Date().toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });

/* ── Cámara EN VIVO dentro de la app ──────────────────────────────────────
   Todas las fotos del chofer (check-in, check-out, tickets y entregas) se toman aquí, del video de la
   cámara en este momento. No existe forma de elegir una foto de la galería. La foto sale marcada
   (foto.enVivo = true) y el servidor revisa esa marca.
   Rápida: abre a 1280 px, y si se le pasa `sello`, la foto sale YA sellada (un solo proceso, sin volver a comprimir).
   Con `pasos` toma varias seguidas sin cerrar la cámara (p. ej. tú → placas → tablero). */
export const MAX_FOTO = 1280;
export function dibujarSello(g, c, lineas){
  const t = Math.max(14, Math.round(c.width / 38)), alto = Math.round(t * 1.45 * lineas.length + t * 0.8);
  g.fillStyle = "rgba(4,37,82,.78)"; g.fillRect(0, c.height - alto, c.width, alto);
  g.fillStyle = "#fff"; g.font = `700 ${t}px system-ui, sans-serif`; g.textBaseline = "top";
  lineas.forEach((l, i) => g.fillText(l, Math.round(t * 0.6), c.height - alto + Math.round(t * 0.4) + i * Math.round(t * 1.45), c.width - t));
}
export function CamaraEnVivo({ frente = false, titulo, onFoto, onCerrar, pasos = null, sello = null, onListo = null }){
  const [lista] = useState(() => pasos && pasos.length ? pasos : [{ clave: "", titulo, frente }]);   // fija desde que se abre (no cambia a medio camino)
  const [i, setI] = useState(0);
  const paso = lista[Math.min(i, lista.length - 1)];
  const video = useRef(null), flujo = useRef(null), modo = useRef(null), ocupado = useRef(false), urls = useRef([]);
  const [usarFrente, setUsarFrente] = useState(!!paso.frente), [error, setError] = useState(""), [lista2, setLista] = useState(false), [flash, setFlash] = useState(false), [minis, setMinis] = useState([]);
  useEffect(() => { setUsarFrente(!!lista[Math.min(i, lista.length - 1)].frente); }, [i]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let vivo = true;
    (async () => {
      if(flujo.current && modo.current === usarFrente){ setLista(true); return; }   // misma cámara: no se vuelve a abrir
      setLista(false); setError("");
      try {
        flujo.current?.getTracks().forEach(t => t.stop());
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: usarFrente ? "user" : { ideal: "environment" }, width: { ideal: MAX_FOTO }, height: { ideal: 960 } }, audio: false });
        if(!vivo){ s.getTracks().forEach(t => t.stop()); return; }
        flujo.current = s; modo.current = usarFrente;
        if(video.current){ video.current.srcObject = s; await video.current.play().catch(() => {}); setLista(true); }
      } catch(e){
        setError(e?.name === "NotAllowedError" ? "Permite la cámara: toca el candado junto a la dirección → Cámara → Permitir, y vuelve a intentar."
          : "No se pudo abrir la cámara. Cierra otras apps que la usen y vuelve a intentar.");
      }
    })();
    return () => { vivo = false; };
  }, [usarFrente]);
  useEffect(() => () => { flujo.current?.getTracks().forEach(t => t.stop()); urls.current.forEach(u => URL.revokeObjectURL(u)); }, []);
  const cerrar = () => { flujo.current?.getTracks().forEach(t => t.stop()); flujo.current = null; onCerrar(); };
  const tomar = async () => {
    const v = video.current;
    if(!v || !v.videoWidth || ocupado.current) return;
    ocupado.current = true;
    try { navigator.vibrate?.(25); } catch {}
    setFlash(true); setTimeout(() => setFlash(false), 150);
    const tomadaMs = Date.now();
    const k = Math.min(1, MAX_FOTO / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas"); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    const g = c.getContext("2d");
    if(usarFrente){ g.save(); g.translate(c.width, 0); g.scale(-1, 1); g.drawImage(v, 0, 0, c.width, c.height); g.restore(); }   // la selfie se ve como en un espejo
    else g.drawImage(v, 0, 0, c.width, c.height);
    const lineas = sello ? sello(paso.clave, tomadaMs) : null;
    if(lineas) dibujarSello(g, c, lineas);
    const b = await new Promise(r => c.toBlob(r, "image/jpeg", 0.82));
    ocupado.current = false;
    if(!b) return;
    const f = new File([b], "foto.jpg", { type: "image/jpeg", lastModified: tomadaMs });
    try { f.enVivo = true; f.selloImpreso = !!lineas; f.lineas = lineas || null; } catch {}
    const ultimo = i >= lista.length - 1;
    if(ultimo){ flujo.current?.getTracks().forEach(t => t.stop()); flujo.current = null; }
    if(lista.length > 1){ const u = URL.createObjectURL(b); urls.current.push(u); setMinis(m => [...m, u]); }
    onFoto(f, paso.clave);
    if(ultimo) onListo?.();
    else { if(!!lista[i + 1].frente !== usarFrente) setLista(false); setI(i + 1); }   // cambia de cámara: no se puede disparar hasta que abra la otra
  };
  /* Encima de toda la pantalla (fuera de las tarjetas animadas, que atraparían el "fixed"). */
  return createPortal(<div role="dialog" aria-label={paso.titulo || titulo} style={{ position: "fixed", inset: 0, zIndex: 95, background: "#000", display: "flex", flexDirection: "column", fontFamily: LETRA }}>
    <div style={{ color: "#fff", fontWeight: 700, fontSize: 18, padding: "calc(12px + env(safe-area-inset-top)) 16px 10px", display: "flex", alignItems: "center", gap: 10 }}>
      <span style={{ flex: 1 }}>{lista.length > 1 ? <span style={{ background: NARANJA, borderRadius: 999, padding: "3px 10px", fontSize: 13, marginRight: 8 }}>{i + 1} de {lista.length}</span> : null}{paso.titulo || titulo}</span>
      <button onClick={cerrar} style={{ background: "rgba(255,255,255,.15)", color: "#fff", border: 0, borderRadius: 999, padding: "8px 14px", fontWeight: 600, fontSize: 15 }}>{minis.length ? "Listo" : "Cancelar"}</button>
    </div>
    <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
      <video ref={video} playsInline muted autoPlay style={{ width: "100%", height: "100%", objectFit: "cover", transform: usarFrente ? "scaleX(-1)" : "none" }}/>
      {flash && <div style={{ position: "absolute", inset: 0, background: "#fff", opacity: .75 }}/>}
      {!lista2 && !error && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#fff", fontWeight: 700 }}>Abriendo la cámara…</div>}
      {error && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 24 }}><div style={{ background: "#fff", color: ROJO, borderRadius: 16, padding: 16, fontWeight: 600, fontSize: 16, textAlign: "center" }}>{error}</div></div>}
      {paso.ayuda && lista2 && <div style={{ position: "absolute", left: 0, right: 0, top: 14, textAlign: "center" }}><span style={{ background: "rgba(0,0,0,.55)", color: "#fff", borderRadius: 999, padding: "7px 14px", fontSize: 14, fontWeight: 600 }}>{paso.ayuda}</span></div>}
      {minis.length > 0 && <div style={{ position: "absolute", left: 12, bottom: 12, display: "flex", gap: 8 }}>
        {minis.map((u, n) => <img key={u} src={u} alt={"Foto " + (n + 1)} style={{ width: 54, height: 54, objectFit: "cover", borderRadius: 12, border: "3px solid " + VERDE }}/>)}</div>}
    </div>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-around", padding: "16px 16px calc(20px + env(safe-area-inset-bottom))" }}>
      <button onClick={() => { modo.current = null; setUsarFrente(x => !x); }} aria-label="Cambiar de cámara" style={{ width: 54, height: 54, borderRadius: 999, border: 0, background: "rgba(255,255,255,.18)", color: "#fff", fontSize: 22, display: "grid", placeItems: "center" }}><RefreshCw size={22}/></button>
      <button onClick={tomar} disabled={!lista2} aria-label="Tomar foto" style={{ width: 78, height: 78, borderRadius: 999, border: "4px solid rgba(255,255,255,.9)", background: lista2 ? "#fff" : "#555", boxShadow: "inset 0 0 0 3px #000", transition: "transform .1s" }}/>
      <span style={{ width: 54 }}/>
    </div>
  </div>, document.body);
}

/* Cuadro de foto: muestra la foto y cómo va (subiendo, lista o con error para volver a tomarla). */
function Foto({ titulo, icono, archivo, onCambio, camara = "", onError, estado = "", sello = null, clave = "" }){
  const url = useMemo(() => archivo ? URL.createObjectURL(archivo) : "", [archivo]);
  useEffect(() => () => url && URL.revokeObjectURL(url), [url]);
  const [abierta, setAbierta] = useState(false);
  const color = estado === "error" ? ROJO : estado === "subiendo" ? NARANJA : VERDE;
  return (<>
    <button type="button" className={"dm-foto" + (archivo ? " lista" : "")} style={archivo ? { borderColor: color } : undefined} onClick={() => setAbierta(true)} aria-label={`Tomar foto: ${titulo}`}>
      {archivo ? <><img src={url} alt=""/>
        {estado === "subiendo" ? <i className="dm-subiendo" aria-label="Subiendo"/> : estado === "error" ? <i className="ok" style={{ background: ROJO }}>!</i> : <i className="ok"><Check size={13} strokeWidth={3}/></i>}
        <small style={{ position: "absolute", left: 0, right: 0, bottom: 0, background: "rgba(4,37,82,.7)", color: "#fff", padding: "3px 0", fontSize: 11 }}>{estado === "error" ? "Toca para repetir" : estado === "subiendo" ? "Guardando…" : titulo}</small></>
        : <><span>{icono}</span><small>{titulo}</small></>}
    </button>
    {abierta && <CamaraEnVivo frente={camara === "user"} titulo={titulo} onCerrar={() => setAbierta(false)} sello={sello} pasos={sello ? [{ clave, titulo, frente: camara === "user" }] : null}
      onFoto={f => { setAbierta(false); onError?.(""); onCambio(f); }}/>}
  </>);
}

/* ── Entrar ───────────────────────────────────────────────────────────────── */
function Entrar({ auth, telInicial = "", aviso = "" }){
  const [usuario, setUsuario] = useState(telInicial), [clave, setClave] = useState(""), [ver, setVer] = useState(false), [error, setError] = useState(""), [ocupado, setOcupado] = useState(false);
  const entrar = async () => {
    const correo = correoDeChofer(usuario);
    if(!correo){ setError("Escribe tu celular de 10 dígitos."); return; }
    if(!clave){ setError("Escribe tu contraseña."); return; }
    setOcupado(true); setError("");
    try { await signInWithEmailAndPassword(auth, correo, clave); }
    catch(e){ setError(mensaje(e)); setOcupado(false); }
  };
  return (
    <div className="dm"><Estilos/>
      <div className="dm-login">
        <div style={{ maxWidth: 420, width: "100%", margin: "0 auto" }}>
          <div className="dm-logo"><Truck size={28}/></div>
          <div style={{ color: "#fff", fontSize: 30, fontWeight: 700, letterSpacing: "-.02em" }}>Hola, chofer</div>
          <div style={{ color: "rgba(255,255,255,.75)", fontSize: 16, margin: "6px 0 26px" }}>Entra para ver tus rutas de hoy.</div>
          <div className="dm-card" style={{ padding: 20 }}>
            {aviso && <div style={{ background: "#eff6ff", color: AZUL, borderRadius: 12, padding: "10px 12px", fontWeight: 700, marginBottom: 14, fontSize: 15 }}>{aviso}</div>}
            <div className="dm-et" style={{ marginTop: 0 }}>Tu celular</div>
            <input className="dm-in" inputMode="tel" autoComplete="username" value={usuario} onChange={e => setUsuario(e.target.value)} placeholder="55 1234 5678"/>
            <div className="dm-et">Tu contraseña</div>
            <div style={{ position: "relative" }}>
              <input className="dm-in" type={ver ? "text" : "password"} autoComplete="current-password" value={clave} onChange={e => setClave(e.target.value)} onKeyDown={e => e.key === "Enter" && entrar()} style={{ paddingRight: 48 }}/>
              <button type="button" className="dm-ojo" onClick={() => setVer(v => !v)} aria-label={ver ? "Ocultar contraseña" : "Ver contraseña"}>{ver ? <EyeOff size={20}/> : <Eye size={20}/>}</button>
            </div>
            <Falla>{error}</Falla>
            <button onClick={entrar} disabled={ocupado} className="dm-btn dm-naranja" style={{ marginTop: 18 }}>{ocupado ? "Entrando…" : "Entrar"}</button>
          </div>
          <p style={{ color: "rgba(255,255,255,.7)", fontSize: 14, textAlign: "center", marginTop: 8 }}>¿No tienes contraseña? Pídele a la oficina tu enlace por WhatsApp.</p>
          {NATIVO && <a href="/" style={{ display: "block", color: "#fff", fontWeight: 600, fontSize: 15, textAlign: "center", marginTop: 14, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}><Building2 size={17}/> Soy de la oficina</a>}
        </div>
      </div>
    </div>
  );
}

/* ── Activar la cuenta (enlace que manda la oficina por WhatsApp) ────────────
   Dura 7 días. Si ya se usó o venció, no hay pantalla de error: sale "Entrar" con su celular escrito. */
const tokenActivar = () => { try { return new URLSearchParams(window.location.search).get("activar") || ""; } catch { return ""; } };
const quitarToken = () => { try { const u = new URL(window.location.href); u.searchParams.delete("activar"); window.history.replaceState(null, "", u.pathname + u.search + u.hash); } catch {} };
function Activar({ auth, app, token }){
  const [info, setInfo] = useState(null), [clave, setClave] = useState(""), [ver, setVer] = useState(false), [error, setError] = useState(""), [ocupado, setOcupado] = useState(false);
  const activar = useCallback(datos => httpsCallable(getFunctions(app, "us-central1"), "choferActivar")({ token, ...datos }).then(r => r.data), [app, token]);
  useEffect(() => { activar({}).then(setInfo).catch(() => setInfo({ estado: "sin-red" })); }, [activar]);
  const crear = async () => {
    if(clave.length < 6){ setError("Usa al menos 6 letras o números."); return; }
    setOcupado(true); setError("");
    try {
      const r = await activar({ clave });
      if(r.estado !== "creada"){ setInfo(r); setOcupado(false); return; }
      quitarToken();
      await signInWithEmailAndPassword(auth, r.correo, clave);
    } catch(e){ setError(mensaje(e)); setOcupado(false); }
  };
  if(!info) return <div className="dm"><Estilos/><div className="dm-vacio" style={{ paddingTop: 120 }}><div><Truck size={40} strokeWidth={1.6}/></div><p className="dm-sub">Cargando…</p></div></div>;
  if(info.estado === "sin-red") return <Entrar auth={auth} aviso="No hay señal. Cuando regrese, vuelve a abrir el enlace."/>;
  if(info.estado !== "lista"){
    const aviso = info.estado === "usada" ? "Ya creaste tu contraseña. Escríbela para entrar." : "Este enlace ya no sirve. Si no tienes contraseña, pide uno nuevo a la oficina.";
    return <Entrar auth={auth} telInicial={info.tel || ""} aviso={aviso}/>;
  }
  return (
    <div className="dm"><Estilos/>
      <div className="dm-login">
        <div style={{ maxWidth: 420, width: "100%", margin: "0 auto" }}>
          <div className="dm-logo"><Truck size={28}/></div>
          <div style={{ color: "#fff", fontSize: 30, fontWeight: 700, letterSpacing: "-.02em" }}>Hola{info.nombre ? ", " + info.nombre : ""}</div>
          <div style={{ color: "rgba(255,255,255,.75)", fontSize: 16, margin: "6px 0 26px" }}>Crea tu contraseña y listo.</div>
          <div className="dm-card" style={{ padding: 20 }}>
            <div className="dm-et" style={{ marginTop: 0 }}>Tu celular</div>
            <div className="dm-in" style={{ display: "flex", alignItems: "center", color: AZUL, fontWeight: 600 }}>{info.tel}</div>
            <div className="dm-et">Tu nueva contraseña</div>
            <div style={{ position: "relative" }}>
              <input className="dm-in" type={ver ? "text" : "password"} autoComplete="new-password" value={clave} onChange={e => setClave(e.target.value)} onKeyDown={e => e.key === "Enter" && crear()} placeholder="Mínimo 6" style={{ paddingRight: 48 }}/>
              <button type="button" className="dm-ojo" onClick={() => setVer(v => !v)} aria-label={ver ? "Ocultar contraseña" : "Ver contraseña"}>{ver ? <EyeOff size={20}/> : <Eye size={20}/>}</button>
            </div>
            <p className="dm-sub" style={{ fontSize: 14, margin: "8px 0 0" }}>Apúntala. Con tu celular y esta contraseña entras siempre.</p>
            <Falla>{error}</Falla>
            <button onClick={crear} disabled={ocupado} className="dm-btn dm-naranja" style={{ marginTop: 18 }}>{ocupado ? "Creando…" : "Crear y entrar"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Empezar el día (check-in) ─────────────────────────────────────────────
   Rápido: el GPS y la dirección se buscan desde que se abre la pantalla; las 3 fotos se toman seguidas
   (la cámara no se cierra), salen ya selladas y se suben en ese momento. Al tocar "Listo" solo falta registrar. */
const FOTOS_DIA = [{ clave: "selfie", titulo: "Tu cara", ayuda: "Centra tu cara y toca el botón", corto: "Tú", icono: <ScanFace size={28} strokeWidth={1.7}/>, frente: true, archivo: "selfie.jpg" },
  { clave: "placas", titulo: "Placas de la camioneta", ayuda: "Que se lean las placas", corto: "Placas", icono: <Truck size={28} strokeWidth={1.7}/>, frente: false, archivo: "placas.jpg" },
  { clave: "tablero", titulo: "Tablero (kilómetros)", ayuda: "Que se lean los kilómetros", corto: "Tablero", icono: <Gauge size={28} strokeWidth={1.7}/>, frente: false, archivo: "odometro.jpg" }];
/** GPS desde que se abre la pantalla: guarda la última lectura y pide la dirección una vez. */
function useGpsListo(llamar){
  const fix = useRef(null), lugar = useRef(""), pidio = useRef(false);
  const [estado, setEstado] = useState("buscando");   // buscando · listo · permiso · error
  useEffect(() => {
    if(!navigator.geolocation){ setEstado("error"); return; }
    const w = navigator.geolocation.watchPosition(p => {
      fix.current = p; setEstado("listo");
      if(!pidio.current){ pidio.current = true; lugarDe(llamar, p).then(l => { lugar.current = l; }); }
    }, e => setEstado(e.code === 1 ? "permiso" : fix.current ? "listo" : "error"), { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
    return () => navigator.geolocation.clearWatch(w);
  }, [llamar]);
  /** La lectura si es de hace menos de 2 min; si no, una nueva. */
  /* Máximo 8 s esperando al GPS: sin señal, el registro sigue y queda "ubicación pendiente de validar". */
  const ahora = async () => fix.current && Date.now() - (fix.current.timestamp || 0) < 120000 ? fix.current : (fix.current = await posicionAhora(8000, 60000));
  return { fix, lugar, estado, ahora };
}
const ChipGps = ({ estado }) => estado === "listo" ? <span className="dm-gps" style={{ background: "#ecfdf5", color: VERDE }}><MapPin size={13}/> Ubicación lista</span>
  : estado === "permiso" ? <span className="dm-gps" style={{ background: "#fef2f2", color: ROJO }}><MapPin size={13}/> Permite la ubicación</span>
  : <span className="dm-gps" style={{ background: "#fff7ed", color: NARANJA }}><MapPin size={13}/> Buscando señal…</span>;
/** Una foto que se sella al tomarla y se sube en ese momento (gastos, salida). */
function useFotoSubida({ gps, titulo, rutaDe, subir }){
  const [f, setF] = useState(null), pr = useRef(null);
  const sello = (k, t) => gps.fix.current ? lineasSello(titulo(), t, gps.lugar.current, gps.fix.current) : null;
  const tomar = archivo => {
    const t = archivo.lastModified || Date.now();
    setF({ archivo, t, estado: "subiendo", ruta: "" });
    const p = (async () => {
      let foto = archivo, lineas = archivo.lineas;
      if(!archivo.selloImpreso){ const pos = await gps.ahora(); lineas = lineasSello(titulo(), t, gps.lugar.current, pos); foto = await conSello(archivo, lineas); }
      const ruta = await subir(rutaDe(t), foto, metaSello(lineas, t, foto));
      setF(x => x?.t === t ? { ...x, estado: "lista", ruta } : x);
      return ruta;
    })();
    p.catch(() => setF(x => x?.t === t ? { ...x, estado: "error" } : x));
    pr.current = p;
  };
  return { f, tomar, sello, subida: () => pr.current || Promise.reject(new Error("Falta la foto")) };
}
const miniDataURL = async b => { try { return await blobADataURL(await comprimir(b, 240, 0.6)); } catch { return ""; } };

export function EmpezarDia({ chofer, placaSugerida, llamar, subir, onListo }){
  const lista = Array.isArray(chofer?.placas) ? chofer.placas : [];
  const gps = useGpsListo(llamar);
  const [fotos, setFotos] = useState({});   // clave → { archivo, t, estado: subiendo|lista|error, ruta, mini }
  const subidas = useRef({});               // clave → promesa de la subida (ruta)
  const [placa, setPlaca] = useState(placaSugerida || ""), [km, setKm] = useState(""), [gas, setGas] = useState("");
  const [error, setError] = useState(""), [paso, setPaso] = useState(""), [guiada, setGuiada] = useState(false), [kmRevisado, setKmRevisado] = useState("");
  useEffect(() => { if(placaSugerida && !placa) setPlaca(placaSugerida); }, [placaSugerida]);   // eslint-disable-line react-hooks/exhaustive-deps
  const titulo = `D MOVIMIENTO · CHECK-IN · ${chofer.nombre || ""}`;
  const sello = (k, t) => gps.fix.current ? lineasSello(titulo, t, gps.lugar.current, gps.fix.current) : null;
  /* Cada foto se sube en cuanto se toma (en segundo plano). Si se tomó sin GPS todavía, se sella al llegar la señal. */
  const guardarFoto = (archivo, k) => {
    const d = FOTOS_DIA.find(x => x.clave === k); if(!d) return;
    const t = archivo.lastModified || Date.now();
    setError("");
    setFotos(x => ({ ...x, [k]: { archivo, t, estado: "subiendo", ruta: "", mini: "" } }));
    const pr = (async () => {
      let foto = archivo, lineas = archivo.lineas;
      if(!archivo.selloImpreso){ const p = await gps.ahora(); lineas = lineasSello(titulo, t, gps.lugar.current, p); foto = await conSello(archivo, lineas); }
      const ruta = await subir(`jornadas/${chofer.id}/${fechaCDMX()}_${t}_${d.archivo}`, foto, metaSello(lineas, t, foto));
      const mini = await miniDataURL(foto);
      setFotos(x => x[k]?.t === t ? { ...x, [k]: { ...x[k], estado: "lista", ruta, mini } } : x);
      return ruta;
    })();
    pr.catch(() => setFotos(x => x[k]?.t === t ? { ...x, [k]: { ...x[k], estado: "error" } } : x));
    subidas.current[k] = pr;
  };
  /* Borrador ligero: si el celular recarga la página, se recuperan las fotos YA subidas (ruta + miniatura) y los datos.
     Solo cambia cuando cambia algo de verdad (antes se volvían a procesar las 3 fotos en cada tecla). */
  const listoBorr = useRef(false);
  useEffect(() => { (async () => { const b = leerBorrador(BORR_DIA);
    if(b && b.choferId === chofer.id){
      const rec = {};
      for(const d of FOTOS_DIA){ const f = b.fotos?.[d.clave];
        if(f?.ruta && Date.now() - f.t < FOTO_VIGENTE_MIN * 60000){ rec[d.clave] = { archivo: await deDataURL(f.mini), t: f.t, estado: "lista", ruta: f.ruta, mini: f.mini }; subidas.current[d.clave] = Promise.resolve(f.ruta); } }
      setFotos(rec); if(b.placa) setPlaca(b.placa); setKm(b.km || ""); setGas(b.gas || ""); }
    listoBorr.current = true; })(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const resumen = JSON.stringify(Object.fromEntries(Object.entries(fotos).filter(([, f]) => f.estado === "lista").map(([k, f]) => [k, { ruta: f.ruta, t: f.t, mini: f.mini }])));
  useEffect(() => { if(listoBorr.current) guardarBorrador(BORR_DIA, { choferId: chofer.id, fotos: JSON.parse(resumen), placa, km, gas }); }, [resumen, placa, km, gas]);   // eslint-disable-line react-hooks/exhaustive-deps

  const faltan = [...FOTOS_DIA.filter(d => !fotos[d.clave]).map(d => "foto: " + d.corto.toLowerCase()), !placa.trim() && "placas", !(Number(km) > 0) && "kilómetros (los del tablero)", gas === "" && "gasolina"].filter(Boolean);
  const subiendo = FOTOS_DIA.filter(d => fotos[d.clave]?.estado === "subiendo").length;
  const listas = FOTOS_DIA.filter(d => fotos[d.clave]?.estado === "lista").length;
  const enviar = async () => {
    if(faltan.length){ setError("Falta: " + faltan.join(", ") + "."); return; }
    const viejas = FOTOS_DIA.filter(d => !(Date.now() - (fotos[d.clave]?.t || 0) < FOTO_VIGENTE_MIN * 60000));
    if(viejas.length){ setError("Vuelve a tomar: " + viejas.map(d => d.corto).join(", ") + " (deben ser de este momento)."); return; }
    /* Si los km no cuadran con la última lectura de esa camioneta, se pide revisar UNA vez (casi siempre es otra placa o un dígito de más o de menos). */
    const pl = placa.trim().toUpperCase().replace(/[^A-Z0-9]/g, ""), ultimoKm = lista.find(x => x.placa === pl)?.ultimoKm;
    const errKm = errorKmEntrada(km, ultimoKm ? { km: ultimoKm } : null, pl);
    const clave = pl + "|" + km;
    if(errKm && kmRevisado !== clave){ setKmRevisado(clave); setError(errKm + " Si todo está bien, toca otra vez Empezar mi día."); return; }
    setError("");
    try {
      /* Sin señal de GPS la entrada se registra igual, marcada "ubicación pendiente de validar". */
      setPaso("ubicacion"); const p = await gps.ahora().catch(() => null);
      setPaso("fotos");
      const rutas = await Promise.all(FOTOS_DIA.map(d => subidas.current[d.clave] || Promise.reject(new Error("Falta la foto: " + d.corto))))
        .catch(() => { throw new Error("Una foto no se pudo guardar (marcada en rojo). Tócala para tomarla otra vez."); });
      setPaso("registrando");
      await llamar("choferCheckIn", { appVersion: VERSION_APP, selfieRuta: rutas[0], fotoPlacasRuta: rutas[1], fotoOdometroRuta: rutas[2], unidadPlaca: placa.trim().toUpperCase(),
        odometroKm: Number(km), kmConfirmado: !!errKm, combustiblePct: Number(gas), ...(p ? { lat: p.coords.latitude, lng: p.coords.longitude, precisionM: p.coords.accuracy, posTMs: Math.round(p.timestamp || Date.now()) } : {}), simulada: false })
        .then(r => { if(r?.ubicacionPendiente) agregarPendiente(almacenLocal(), chofer.id, { tipo: "entrada", fecha: r.fecha, etiqueta: "Tu entrada de hoy" }); });
      setPaso("listo"); guardarBorrador(BORR_DIA, null);
      setTimeout(onListo, 700);
      return;
    } catch(e){ setError(mensaje(e)); }
    setPaso("");
  };
  const etapa = ["ubicacion", "fotos", "registrando", "listo"].indexOf(paso);
  return (
    <div className="dm-card">
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}><h2 className="dm-titulo" style={{ flex: 1 }}><Sun size={22} color={NARANJA}/> Empieza tu día</h2><ChipGps estado={gps.estado}/></div>
      <p className="dm-sub" style={{ margin: "6px 0 0" }}>Lo puedes hacer donde estés.</p>
      <ol className="dm-guia"><li><span>Toca <b>Tomar las 3 fotos</b>: tu cara, las placas y el tablero.</span></li><li><span>Escribe los kilómetros y marca la gasolina.</span></li><li><span>Toca <b>Empezar mi día</b>.</span></li></ol>
      {listas + subiendo < 3 && <button type="button" onClick={() => setGuiada(true)} className="dm-btn dm-naranja" style={{ marginTop: 14 }}><Camera size={20}/> {Object.keys(fotos).length ? "Tomar las que faltan" : "Tomar las 3 fotos"}</button>}
      <div className="dm-fotos" style={{ marginTop: 12 }}>
        {FOTOS_DIA.map(d => <Foto key={d.clave} titulo={d.corto} icono={d.icono} archivo={fotos[d.clave]?.archivo} estado={fotos[d.clave]?.estado}
          onCambio={f => guardarFoto(f, d.clave)} camara={d.frente ? "user" : "environment"} onError={setError} sello={sello} clave={d.clave}/>)}
      </div>
      {subiendo > 0 && <p className="dm-sub" style={{ fontSize: 13, marginTop: 8 }}>Guardando {subiendo} foto{subiendo > 1 ? "s" : ""}… puedes seguir llenando.</p>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {/* Solo las camionetas autorizadas por el director: se elige de un toque (sin escribir). */}
        {lista.length ? <div style={{ gridColumn: "1 / -1" }}><div className="dm-et">Tu camioneta</div>
          <div role="radiogroup" aria-label="Tu camioneta" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(130px,1fr))", gap: 8 }}>
            {lista.map(u => { const sel = placa.replace(/[^A-Z0-9]/g, "") === u.placa;
              return <button key={u.placa} type="button" role="radio" aria-checked={sel} onClick={() => setPlaca(u.placa)} className={"dm-btn " + (sel ? "dm-azul" : "dm-linea")}
                style={{ minHeight: 58, padding: "8px 10px", display: "grid", gap: 2, textAlign: "center" }}>
                <span style={{ fontWeight: 700, letterSpacing: ".04em" }}>{u.placa}</span>{u.modelo && <span style={{ fontSize: 12, opacity: .8, fontWeight: 500 }}>{u.modelo}</span>}</button>; })}
          </div></div>
          : <div><div className="dm-et">Placas</div><input className="dm-in" value={placa} onChange={e => setPlaca(e.target.value.toUpperCase())} placeholder="ABC1234" autoCapitalize="characters"/></div>}
        <div style={lista.length ? { gridColumn: "1 / -1" } : undefined}><div className="dm-et">Kilómetros que marca el tablero</div><input className="dm-in" inputMode="numeric" value={km} onChange={e => setKm(e.target.value.replace(/[^\d]/g, ""))} placeholder="85230"/></div>
      </div>
      <div className="dm-et">Gasolina</div>
      <div className="dm-seg">
        {[["Reserva", 10], ["1/4", 25], ["1/2", 50], ["3/4", 75], ["Lleno", 100]].map(([l, v]) => (
          <button key={v} type="button" className={gas === String(v) ? "si" : ""} onClick={() => setGas(String(v))}>{l}</button>))}
      </div>
      <Falla>{error}</Falla>
      {paso ? <div className="dm-pasos-envio" role="status">
          {[["Ubicación", 0], [`Fotos (${listas}/3)`, 1], ["Registrando tu entrada", 2]].map(([t, n]) =>
            <div key={n} className={etapa > n ? "ok" : etapa === n ? "ya" : ""}>{etapa > n ? <CircleCheck size={18}/> : etapa === n ? <i className="dm-subiendo" style={{ position: "static" }}/> : "○"} {t}</div>)}
          {paso === "listo" && <div className="ok" style={{ fontSize: 17 }}><CircleCheck size={20}/> Listo. Buen día.</div>}
        </div>
        : <button onClick={enviar} className={"dm-btn " + (faltan.length ? "dm-gris" : "dm-verde")} style={{ marginTop: 18 }}>
          {faltan.length ? `Faltan ${faltan.length} cosa${faltan.length > 1 ? "s" : ""}` : "Empezar mi día"}</button>}
      {guiada && <CamaraEnVivo pasos={FOTOS_DIA.filter(d => !fotos[d.clave] || fotos[d.clave].estado === "error").map(d => ({ clave: d.clave, titulo: d.titulo, ayuda: d.ayuda, frente: d.frente }))}
        sello={sello} onFoto={guardarFoto} onListo={() => setGuiada(false)} onCerrar={() => setGuiada(false)}/>}
    </div>
  );
}

/* ── Entregar en una parada (hoja que sube desde abajo) ─────────────────── */
function Entregar({ chofer, servicio, parada, llamar, subir, mandarAhora, onCerrar, onEnCola }){
  const [foto, setFoto] = useState(null), [foto2, setFoto2] = useState(null), [recibe, setRecibe] = useState(""), [notas, setNotas] = useState("");
  const [problema, setProblema] = useState(""), [error, setError] = useState(""), [paso, setPaso] = useState(""), [firma, setFirma] = useState(null), [hayProblema, setHayProblema] = useState(false);
  const carga = parada.tipo === "carga";
  /* Cada foto se sube en cuanto se toma (en segundo plano). Si no hay señal, al mandar se guarda en el celular como antes. */
  const subidas = useRef({}), [estados, setEstados] = useState({});
  const tomarFoto = (n, set) => f => {
    set(f); setError("");
    const t = Date.now(), ruta = `evidencias/${chofer.id}/${servicio.id}/${parada.id}_${t}_${n}.jpg`;
    setEstados(x => ({ ...x, [n]: "subiendo" }));
    const pr = subir(ruta, f);
    pr.then(() => setEstados(x => ({ ...x, [n]: "lista" })), () => setEstados(x => ({ ...x, [n]: "error" })));
    subidas.current[n] = pr;
  };
  /* Borrador: la foto se convierte UNA vez al tomarla (antes se volvía a convertir en cada tecla). */
  const datos = useRef({ foto: "", foto2: "" });
  const listoBorr = useRef(false), cerrada = useRef(false);
  const guardarB = () => { if(listoBorr.current && !cerrada.current) guardarBorrador(BORR_ENTREGA, { servicioId: servicio.id, paradaId: parada.id, ...datos.current, recibe, notas, problema, hayProblema }); };
  useEffect(() => { (async () => { const b = leerBorrador(BORR_ENTREGA);
    if(b && b.servicioId === servicio.id && b.paradaId === parada.id){ setFoto(await deDataURL(b.foto)); setFoto2(await deDataURL(b.foto2));
      datos.current = { foto: b.foto || "", foto2: b.foto2 || "" };
      setRecibe(b.recibe || ""); setNotas(b.notas || ""); setProblema(b.problema || ""); setHayProblema(!!b.hayProblema); }
    listoBorr.current = true; })(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let vivo = true; aDataURL(foto).then(d => { if(vivo){ datos.current.foto = d; guardarB(); } }); return () => { vivo = false; }; }, [foto]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let vivo = true; aDataURL(foto2).then(d => { if(vivo){ datos.current.foto2 = d; guardarB(); } }); return () => { vivo = false; }; }, [foto2]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { guardarB(); }, [recibe, notas, problema, hayProblema]);   // eslint-disable-line react-hooks/exhaustive-deps
  const cerrar = ok => { cerrada.current = true; guardarBorrador(BORR_ENTREGA, null); onCerrar(ok); };
  const [puedePendiente, setPuedePendiente] = useState(false);
  const enviar = async ({ ubicacionPendiente = false } = {}) => {
    if(hayProblema && !problema){ setError("Elige qué problema hubo."); return; }
    if(!foto){ setError(problema ? "Toma una foto del lugar (sirve de prueba)." : "Toma la foto de la entrega."); return; }
    if(!problema && !recibe.trim()){ setError(carga ? "Escribe quién te entregó la mercancía." : "Escribe el nombre de quien recibe."); return; }
    setError(""); setPuedePendiente(false);
    const cerradaMs = Date.now();   // la hora real de la entrega (aunque se mande después)
    try {
      setPaso("Guardando la entrega…");
      const base = `evidencias/${chofer.id}/${servicio.id}/${parada.id}_${Date.now()}_`;
      /* Ubicación, fotos y firma al mismo tiempo (las fotos normalmente ya se subieron al tomarlas). */
      const subida = (n, f) => subidas.current[n] ? subidas.current[n].catch(() => subir(base + n + ".jpg", f)) : subir(base + n + ".jpg", f);
      const [, f1, f2, firmaRuta] = await Promise.all([mandarAhora().catch(() => {}), subida("1", foto), foto2 ? subida("2", foto2) : "", firma ? subir(base + "firma.png", firma) : ""]);
      const fotos = [f1, ...(f2 ? [f2] : [])];
      setPaso("Cerrando la parada…");
      const r = await llamar("choferCerrarParada", { servicioId: servicio.id, paradaId: parada.id, ubicacionPendiente, evidencia: { fotos, firmaRuta, receptor: recibe.trim(), notas: notas.trim(), incidencia: problema } });
      if(r?.ubicacionPendiente) agregarPendiente(almacenLocal(), chofer.id, { tipo: "parada", servicioId: servicio.id, paradaId: parada.id, etiqueta: parada.nombre || "Entrega" });
      cerrar(true);
    } catch(e){
      /* Sin señal: se guarda en el celular con su hora y se manda sola al volver la señal. */
      if(esErrorDeRed(e, navigator.onLine)){
        setPaso("Sin señal: guardando la entrega en tu celular…");
        const r = agregarACola(almacenLocal(), { id: `${servicio.id}_${parada.id}`, servicioId: servicio.id, paradaId: parada.id, paradaNombre: parada.nombre || "", cerradaMs,
          fotos: [await aDataURL(foto), foto2 ? await aDataURL(foto2) : ""].filter(Boolean), firma: await blobADataURL(firma),
          evidencia: { receptor: recibe.trim(), notas: notas.trim(), incidencia: problema } });
        if(r.ok){ onEnCola?.(); cerrar(true); setPaso(""); return; }
        setError(r.motivo);
      } else { setError(mensaje(e)); setPuedePendiente(e?.details?.puedePendiente === true); }
    }
    setPaso("");
  };
  return (<>
    <div className="dm-velo"/>
    <div className="dm-hoja" role="dialog" aria-label={"Cerrar parada " + parada.nombre}>
      <div className="dm-asa"/>
      <span className="dm-kicker" style={{ background: carga ? AZUL : VERDE }}>{carga ? "Recoger" : "Entregar"}</span>
      <h2 className="dm-titulo" style={{ marginTop: 8 }}>{parada.nombre}</h2>
      <p className="dm-sub">{parada.direccion}</p>
      <div className="dm-et">¿Cómo salió?</div>
      <div className="dm-seg" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <button type="button" className={!hayProblema ? "si" : ""} onClick={() => { setHayProblema(false); setProblema(""); }}>Todo bien</button>
        <button type="button" className={hayProblema ? "si" : ""} onClick={() => setHayProblema(true)}>Hubo un problema</button>
      </div>
      {hayProblema && <select className="dm-in" style={{ marginTop: 10 }} value={problema} onChange={e => setProblema(e.target.value)}>
        <option value="">— ¿Qué pasó? —</option>{INCIDENCIAS.map(x => <option key={x} value={x}>{x}</option>)}</select>}
      <div className="dm-et">{problema ? "Foto del lugar" : carga ? "Foto de la carga" : "Foto de la entrega"}</div>
      <div className="dm-fotos">
        <Foto titulo="Foto" icono={<Camera size={28} strokeWidth={1.7}/>} archivo={foto} estado={estados["1"]} onCambio={tomarFoto("1", setFoto)}/>
        {foto && <Foto titulo="Otra (opcional)" icono={<Plus size={28} strokeWidth={1.7}/>} archivo={foto2} estado={estados["2"]} onCambio={tomarFoto("2", setFoto2)}/>}
      </div>
      <div className="dm-et">{problema ? "¿Quién te atendió? (si hubo alguien)" : carga ? "¿Quién te entregó?" : "¿Quién recibió?"}</div>
      <input className="dm-in" value={recibe} onChange={e => setRecibe(e.target.value)} placeholder="Nombre de la persona"/>
      {!problema && <><div className="dm-et">Firma (opcional)</div><FirmaPad onCambio={setFirma}/></>}
      <div className="dm-et">Comentarios (opcional)</div>
      <textarea className="dm-in" style={{ minHeight: 70, resize: "vertical" }} value={notas} onChange={e => setNotas(e.target.value)}/>
      <Falla>{error}</Falla>
      {/* El GPS no ayuda (sin señal, lectura vieja o imprecisa): la entrega se guarda igual y la oficina valida la ubicación. */}
      {puedePendiente && !paso && <div className="dm-card" style={{ marginTop: 12, borderLeft: "4px solid " + NARANJA }}>
        <p className="dm-sub" style={{ fontSize: 15, margin: 0 }}>Si ya estás en el lugar, cierra la entrega ahora. Quedará con <b>ubicación pendiente de validar</b> y luego puedes reintentar la ubicación.</p>
        <button onClick={() => enviar({ ubicacionPendiente: true })} className="dm-btn dm-naranja" style={{ marginTop: 10 }}>Cerrar con ubicación pendiente</button></div>}
      <button onClick={() => enviar()} disabled={!!paso} className="dm-btn dm-verde" style={{ marginTop: 16 }}>{paso || "Mandar"}</button>
      <button onClick={() => cerrar(false)} disabled={!!paso} className="dm-btn dm-linea" style={{ marginTop: 10 }}>Regresar</button>
    </div>
  </>);
}

/* "hoy", "ayer" o "el 4 dic": para que un aviso de otro día no parezca de hoy. */
/* Viaje foráneo ya entregado: el día del regreso se le pregunta si ya volvió. Con eso se cierra el viaje
   (o avisa a la oficina qué día regresa). Lo guarda el servidor (choferConfirmarRegreso). */
function RegresoForaneo({ s, llamar, avisar }){
  const [paso, setPaso] = useState("pregunta"), [fecha, setFecha] = useState(""), [ocupado, setOcupado] = useState(false);
  const manana = fechaCDMX(Date.now() + 86400000);
  const mandar = async datos => {
    setOcupado(true);
    try { await llamar("choferConfirmarRegreso", { servicioId: s.id, ...datos }); avisar(datos.regrese ? "Listo: viaje cerrado. Bienvenido de regreso." : "Listo: la oficina ya sabe que regresas el " + datos.fechaRegreso); }
    catch(e){ avisar(mensaje(e), true); }
    finally { setOcupado(false); }
  };
  return <div className="dm-card" style={{ borderLeft: "5px solid " + NARANJA }}>
    <b style={{ fontSize: 18 }}>¿Ya regresaste a la base?</b>
    <p className="dm-sub" style={{ margin: "4px 0 12px" }}>Viaje {s.folio || ""}{s.empresa ? " · " + s.empresa : ""}. Ya entregaste todo; hoy era el día de regreso.</p>
    {paso === "pregunta" ? <>
      <button disabled={ocupado} onClick={() => mandar({ regrese: true })} className="dm-btn dm-azul" style={{ marginBottom: 8 }}><Check size={19}/> {ocupado ? "Guardando…" : "Sí, ya regresé"}</button>
      <button disabled={ocupado} onClick={() => { setFecha(manana); setPaso("fecha"); }} className="dm-btn dm-linea">Todavía no</button>
    </> : <>
      <div className="dm-et">¿Qué día regresas?</div>
      <input className="dm-in" type="date" value={fecha} min={manana} onChange={e => setFecha(e.target.value)} aria-label="Día que regresas" style={{ marginBottom: 10 }}/>
      <button disabled={ocupado || !fecha} onClick={() => mandar({ regrese: false, fechaRegreso: fecha })} className="dm-btn dm-azul" style={{ marginBottom: 8 }}>{ocupado ? "Guardando…" : "Avisar a la oficina"}</button>
      <button disabled={ocupado} onClick={() => setPaso("pregunta")} className="dm-btn dm-linea">Regresar</button>
    </>}
  </div>;
}

const cuandoFue = fecha => { const hoy = fechaCDMX(); if(!fecha || fecha === hoy) return "hoy"; if(fecha === fechaCDMX(Date.now() - 86400000)) return "ayer";
  return "el " + new Date(fecha + "T12:00:00Z").toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: "UTC" }); };

/* Una entrega guardada sin señal que el sistema no aceptó (por ejemplo, la ruta ya la cerró la oficina).
   Ya no se reintenta sola: el chofer ve qué pasó y puede quitar el aviso de su celular. */
function EntregaConError({ x, onQuitar }){
  const [seguro, setSeguro] = useState(false);
  const dia = cuandoFue(fechaCDMX(x.cerradaMs || Date.now()));
  return <div style={{ background: "#fef2f2", borderRadius: 12, padding: "10px 12px", marginTop: 10 }}>
    <div style={{ color: ROJO, fontWeight: 700, fontSize: 15 }}>{x.paradaNombre || "Una entrega"} ({dia}): {x.error}</div>
    {!seguro ? <button onClick={() => setSeguro(true)} className="dm-btn dm-linea" style={{ marginTop: 8, minHeight: 44, fontSize: 15 }}>Quitar este aviso</button>
      : <div style={{ marginTop: 8 }}>
        <p className="dm-sub" style={{ fontSize: 14, margin: "0 0 8px", color: AZUL }}>Esta entrega no quedó registrada. Quítala solo si la oficina ya lo sabe o ya la arregló.</p>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={onQuitar} className="dm-btn" style={{ background: ROJO, color: "#fff", minHeight: 44, fontSize: 15 }}>Sí, quitar</button>
          <button onClick={() => setSeguro(false)} className="dm-btn dm-linea" style={{ minHeight: 44, fontSize: 15 }}>No</button></div></div>}
  </div>;
}

/* ── Registros con ubicación pendiente de validar: se reintenta cuando haya señal ── */
/* "Tu entrada de hoy", "Tu salida de ayer", "Walmart Toreo (el 4 dic)". */
const etiquetaPendiente = x => { const dia = cuandoFue(x.fecha || fechaCDMX(Number(x.ts) || Date.now()));
  const de = dia.startsWith("el ") ? "del " + dia.slice(3) : "de " + dia;   // "de hoy", "de ayer", "del 4 dic"
  return x.tipo === "entrada" ? `Tu entrada ${de}` : x.tipo === "salida" ? `Tu salida ${de}` : `${x.etiqueta || "Una entrega"}${dia === "hoy" ? "" : ` (${dia})`}`; };
function UbicacionesPendientes({ chofer, llamar }){
  const [lista, setLista] = useState(() => leerPendientes(almacenLocal(), chofer.id)), [paso, setPaso] = useState(""), [nota, setNota] = useState(""), [seguro, setSeguro] = useState(false);
  useEffect(() => { const f = () => setLista(leerPendientes(almacenLocal(), chofer.id)); window.addEventListener("dm-ubic-pend", f); return () => window.removeEventListener("dm-ubic-pend", f); }, [chofer.id]);
  if(!lista.length) return null;
  const reintentar = async () => {
    setNota(""); setPaso("Leyendo tu ubicación…");
    try {
      const p = await posicionAhora(20000, 30000);
      for(const x of lista){
        await llamar("choferReintentarUbicacion", { ...x, lat: p.coords.latitude, lng: p.coords.longitude, precisionM: p.coords.accuracy, posTMs: Math.round(p.timestamp || Date.now()) });
        quitarPendiente(almacenLocal(), chofer.id, x);
      }
      setNota("Listo. Tu ubicación se actualizó.");
    } catch(e){ setNota(mensaje(e) || "Todavía no hay buena señal. Intenta en un momento."); }
    setPaso(""); setLista(leerPendientes(almacenLocal(), chofer.id));
  };
  return <div className="dm-card" style={{ borderLeft: "4px solid " + NARANJA }}>
    <div style={{ fontWeight: 700, fontSize: 16, display: "flex", gap: 8, alignItems: "center" }}><MapPin size={18} color={NARANJA}/> Ubicación pendiente de validar</div>
    <p className="dm-sub" style={{ fontSize: 14, margin: "4px 0 10px" }}>{lista.map(etiquetaPendiente).join(", ")} se {lista.length === 1 ? "guardó" : "guardaron"} sin buena señal de GPS. Tu registro ya está hecho; cuando tengas señal, toca el botón.</p>
    <button onClick={reintentar} disabled={!!paso} className="dm-btn dm-naranja">{paso || "Reintentar ubicación"}</button>
    {!seguro ? <button onClick={() => setSeguro(true)} disabled={!!paso} className="dm-btn dm-linea" style={{ marginTop: 8, minHeight: 44, fontSize: 15 }}>Quitar este aviso</button>
      : <div style={{ marginTop: 8 }}>
        <p className="dm-sub" style={{ fontSize: 14, margin: "0 0 8px", color: AZUL }}>Tu registro ya está guardado; la oficina revisa la ubicación. ¿Quitar el aviso?</p>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => { lista.forEach(x => quitarPendiente(almacenLocal(), chofer.id, x)); setSeguro(false); setLista(leerPendientes(almacenLocal(), chofer.id)); }} className="dm-btn dm-azul" style={{ minHeight: 44, fontSize: 15 }}>Sí, quitar</button>
          <button onClick={() => setSeguro(false)} className="dm-btn dm-linea" style={{ minHeight: 44, fontSize: 15 }}>No</button></div></div>}
    {nota && <p className="dm-sub" style={{ fontSize: 14, marginTop: 8 }} aria-live="polite">{nota}</p>}
  </div>;
}

/* ── Un servicio: siguiente parada en grande + línea de tiempo ──────────── */
function Servicio({ db, chofer, servicio, jornadaAbierta, llamar, subir, mandarAhora, avisar, onPaso, enCola = [], onEnCola }){
  const [paradas, setParadas] = useState([]), [abierta, setAbierta] = useState(null), [ocupado, setOcupado] = useState(false);
  useEffect(() => onSnapshot(query(collection(db, "servicios", servicio.id, "paradas"), orderBy("orden")),
    s => setParadas(s.docs.map(d => ({ id: d.id, ...d.data() })).filter(p => p.estado !== "Quitada")), () => setParadas([])), [db, servicio.id]);   // las quitadas por la oficina desaparecen
  const enRuta = servicio.estado === "En ruta";
  const reabierta = useRef(false);
  useEffect(() => {
    if(reabierta.current || !paradas.length) return;
    reabierta.current = true;
    const b = leerBorrador(BORR_ENTREGA), p = b && b.servicioId === servicio.id && paradas.find(x => x.id === b.paradaId && !["Entregada", "Incidencia"].includes(x.estado));
    if(p && enRuta) setAbierta(p);
  }, [paradas, enRuta, servicio.id]);
  const guardada = p => enCola.includes(`${servicio.id}_${p.id}`);   // cerrada sin señal, por mandar
  const hecha = p => ["Entregada", "Incidencia"].includes(p.estado) || guardada(p);
  const hechas = paradas.filter(hecha).length;
  const detenida = p => p?.detenida?.activa === true;   // ⛔ la oficina la frenó: no se entrega
  const companero = servicio.segundoChoferId ? (servicio.choferId === chofer.id ? servicio.segundoChoferNombre : servicio.choferNombre) || "" : "";
  const siguiente = paradas.find(p => !hecha(p) && !detenida(p)) || paradas.find(p => !hecha(p));
  /* Cambio de ruta que hay que confirmar con "Enterado" (no se quita hasta tocarlo). */
  const [yaEnterado, setYaEnterado] = useState("");   // id confirmado aquí: la hoja se cierra sin esperar al servidor
  const cambio = servicio.cambioPendiente && !(Number(servicio.cambioPendiente.enteradoMs) > 0) && servicio.cambioPendiente.id !== yaEnterado ? servicio.cambioPendiente : null;
  const [confirmando, setConfirmando] = useState(false);
  useEffect(() => { if(cambio?.id) try { navigator.vibrate?.([300, 120, 300, 120, 300]); } catch {} }, [cambio?.id]);
  const enterado = async () => {
    setConfirmando(true);
    try { await llamar("choferEnterado", { servicioId: servicio.id, cambioId: cambio.id }); setYaEnterado(cambio.id); avisar("Enterado. La oficina ya lo vio."); }
    catch(e){ avisar(mensaje(e), true); }
    setConfirmando(false);
  };
  useEffect(() => { onPaso?.(servicio.id, { enRuta, total: paradas.length, hechas }); }, [enRuta, paradas.length, hechas]);   // eslint-disable-line react-hooks/exhaustive-deps
  const iniciar = async () => {
    setOcupado(true);
    try { await llamar("choferIniciarRuta", { servicioId: servicio.id }); await mandarAhora(servicio.id).catch(() => {}); avisar("Buen viaje. Ya te vemos en el mapa."); }
    catch(e){ avisar(mensaje(e), true); }
    setOcupado(false);
  };
  const pct = paradas.length ? Math.round(hechas / paradas.length * 100) : 0;
  return (<>
    <div className="dm-card">
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
        <div><div className="dm-et" style={{ margin: 0 }}>Tu ruta</div><h2 className="dm-titulo">{servicio.empresa || "Ruta"}</h2></div>
        <span className="dm-chip" style={{ background: enRuta ? "#e0f2fe" : "#fff7ed", color: enRuta ? "#0369a1" : "#c2410c" }}>{enRuta ? "En camino" : "Por salir"}</span>
      </div>
      <p className="dm-sub">{[etiquetaViaje(servicio, fechaCDMX()), servicio.horaServicio && "Sale " + servicio.horaServicio, servicio.unidadPlaca && "Unidad " + servicio.unidadPlaca, servicio.folio].filter(Boolean).join(" · ")}</p>
      {(servicio.indicaciones || servicio.notas) && <div className="dm-ind"><b>Indicaciones:</b> {servicio.indicaciones || servicio.notas}</div>}
      {paradas.length > 0 && <><div className="dm-barra"><i style={{ width: pct + "%" }}/></div>
        <div style={{ fontSize: 13, fontWeight: 600, color: GRIS }}>{hechas} de {paradas.length} paradas listas</div></>}
      {paradas.filter(p => !hecha(p)).length > 1 && <a className="dm-btn dm-linea" style={{ marginTop: 12 }} target="_blank" rel="noreferrer"
        href={enlaceRutaCompleta(paradas.filter(p => !hecha(p)))}><Mapa size={18}/> Ver toda la ruta en Google Maps</a>}
    </div>

    {cambio && <><div className="dm-velo" style={{ zIndex: 80 }}/>
      <div className="dm-hoja" role="alertdialog" aria-label="La oficina cambió tu ruta" style={{ zIndex: 81, borderTop: "6px solid " + ROJO }}>
        <div style={{ textAlign: "center", color: NARANJA }}><Bell size={40} strokeWidth={1.7}/></div>
        <h2 className="dm-titulo" style={{ textAlign: "center", marginTop: 4 }}>La oficina cambió tu ruta</h2>
        <div style={{ margin: "14px 0", display: "flex", flexDirection: "column", gap: 10 }}>
          {(cambio.lineas || []).map((l, i) => <div key={i} style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.3, color: l.startsWith("⛔") ? ROJO : AZUL,
            background: l.startsWith("⛔") ? "#fef2f2" : "#eff6ff", borderRadius: 14, padding: "12px 14px" }}>{l}</div>)}
        </div>
        <p className="dm-sub" style={{ textAlign: "center" }}>Lo mandó {cambio.porNombre || "la oficina"}. Si tienes duda, llama antes de seguir.</p>
        <button onClick={enterado} disabled={confirmando} className="dm-btn dm-verde" style={{ marginTop: 6, fontSize: 20 }}>{confirmando ? "Enviando…" : <><ThumbsUp size={20}/> Enterado</>}</button>
      </div></>}

    {enRuta && siguiente && detenida(siguiente) && <div className="dm-card" key={"det-" + siguiente.id} style={{ border: "3px solid " + ROJO, background: "#fef2f2" }}>
      <span className="dm-kicker" style={{ background: ROJO }}><Ban size={12}/> No entregar</span>
      <h2 className="dm-titulo" style={{ marginTop: 10, fontSize: 24 }}>{siguiente.nombre}</h2>
      <p style={{ fontSize: 18, fontWeight: 700, color: ROJO, margin: "6px 0" }}>{siguiente.detenida.motivo || "La oficina detuvo esta entrega"}</p>
      <p className="dm-sub">No descargues aquí. Si ya estás en el lugar, espera y llama a la oficina.</p>
    </div>}
    {enRuta && siguiente && !detenida(siguiente) && <div className="dm-card dm-sig" key={siguiente.id}>
      <span className="dm-kicker">Siguiente · {siguiente.tipo === "carga" ? "Recoger" : "Entregar"}</span>
      <h2 className="dm-titulo" style={{ marginTop: 10, fontSize: 24 }}>{siguiente.nombre}</h2>
      <p className="dm-sub" style={{ fontSize: 16 }}>{siguiente.direccion}</p>
      {companero && <div style={{ fontSize: 15, fontWeight: 600, color: AZUL, marginTop: 4, display: "flex", alignItems: "center", gap: 6 }}><Users size={16}/> Vas con {companero}</div>}
      {siguiente.horaPactada && <div style={{ display: "inline-block", background: "#fff7ed", color: "#c2410c", borderRadius: 10, padding: "6px 10px", fontWeight: 700, fontSize: 16, marginTop: 4 }}>⏰ Llega antes de las {siguiente.horaPactada}</div>}
      {(siguiente.contacto || siguiente.telefono) && <p className="dm-sub" style={{ color: AZUL, fontWeight: 700 }}><User size={14} style={{ verticalAlign: -2 }}/> {siguiente.contacto} {siguiente.telefono && <a href={"tel:" + siguiente.telefono} style={{ color: AZUL }}><Phone size={14} style={{ verticalAlign: -2 }}/> {siguiente.telefono}</a>}</p>}
      <div className="dm-dos">
        <a className="dm-btn dm-linea" href={enlaceNavegar({ lat: siguiente.lat, lng: siguiente.lng })} target="_blank" rel="noreferrer"><Navigation size={18}/> Cómo llegar</a>
        <button className="dm-btn dm-verde" onClick={() => { setAbierta(siguiente); llamar("choferLlegue", { servicioId: servicio.id, paradaId: siguiente.id }).catch(() => {}); }}><MapPin size={18}/> Llegué</button>
      </div>
    </div>}

    {paradas.length > 0 && <div className="dm-card">
      <div className="dm-et" style={{ marginTop: 0 }}>Paradas</div>
      <div className="dm-tl">
        {paradas.map(p => {
          const lista = hecha(p), esSig = enRuta && siguiente?.id === p.id;
          return (
            <div key={p.id} className={"dm-tl-item" + (p.estado === "Incidencia" ? " prob" : lista ? " hecha" : esSig ? " sig" : "")}>
              <div className="dm-tl-dot">{p.estado === "Incidencia" ? "!" : lista ? <Check size={14} strokeWidth={3}/> : p.orden}</div>
              <div style={{ fontWeight: 700, fontSize: 16 }}>{p.tipo === "carga" ? "Recoger · " : "Entregar · "}{p.nombre}{p.horaPactada ? ` · ⏰ ${p.horaPactada}` : ""}</div>
              <div style={{ color: GRIS, fontSize: 14 }}>{p.direccion}</div>
              {detenida(p) && !lista && <div style={{ color: ROJO, fontWeight: 700, fontSize: 14, marginTop: 2 }}>No entregar · {p.detenida.motivo || "detenida por la oficina"}</div>}
              {p.estado === "Incidencia" && <div style={{ color: "#c2410c", fontWeight: 600, fontSize: 13, marginTop: 2 }}>{p.incidencia || "Con problema"}</div>}
              {guardada(p) && !["Entregada", "Incidencia"].includes(p.estado) && <div style={{ color: "#b45309", fontWeight: 600, fontSize: 13, marginTop: 2 }}>Guardada sin señal · se manda sola</div>}
              {!lista && !esSig && <a href={enlaceNavegar({ lat: p.lat, lng: p.lng })} target="_blank" rel="noreferrer" style={{ color: AZUL, fontWeight: 600, fontSize: 14, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}><Navigation size={14}/> Cómo llegar</a>}
            </div>);
        })}
      </div>
    </div>}

    {!enRuta && paradas.length > 0 && <div className="dm-pie"><div>
      <button onClick={iniciar} disabled={ocupado || !jornadaAbierta} className={"dm-btn " + (jornadaAbierta ? "dm-naranja" : "dm-gris")}>
        {jornadaAbierta ? (ocupado ? "Saliendo…" : <><Route size={20}/> Salir a la ruta</>) : "Primero empieza tu día"}</button></div></div>}
    {abierta && <Entregar chofer={chofer} servicio={servicio} parada={abierta} llamar={llamar} subir={subir} mandarAhora={() => mandarAhora(servicio.id)}
      onEnCola={() => { onEnCola?.(); avisar("Sin señal: la entrega quedó guardada con su hora y se manda sola cuando vuelva la señal."); }}
      onCerrar={ok => { setAbierta(null); if(ok && !enCola.includes(`${servicio.id}_${abierta.id}`)) avisar(abierta.tipo === "carga" ? "Carga registrada." : "Entrega registrada."); }}/>}
  </>);
}

/* ── Gasolina o gasto: foto del ticket en este momento, monto y (en gasolina) litros y km del tablero.
      El servidor calcula precio por litro y rendimiento, y avisa a la oficina si algo no cuadra. ── */
const TIPOS = [["gasolina", "Gasolina", Fuel], ["caseta", "Caseta", Route], ["comida", "Comida", UtensilsCrossed], ["hotel", "Hotel", Hotel], ["refaccion", "Refacción", Wrench], ["otro", "Otro", Archivo]];
function RegistrarGasto({ chofer, llamar, subir, onCerrar, onListo }){
  const [tipo, setTipo] = useState("gasolina"), [monto, setMonto] = useState(""), [litros, setLitros] = useState(""), [km, setKm] = useState("");
  const [lleno, setLleno] = useState(true), [nota, setNota] = useState(""), [error, setError] = useState(""), [paso, setPaso] = useState("");
  const gas = tipo === "gasolina", tipoRef = useRef(tipo); tipoRef.current = tipo;
  const gps = useGpsListo(llamar);
  const foto = useFotoSubida({ gps, subir, titulo: () => `D MOVIMIENTO · ${tipoRef.current.toUpperCase()} · ${chofer.nombre || ""}`, rutaDe: t => `jornadas/${chofer.id}/${fechaCDMX()}_${t}_ticket_${tipoRef.current}.jpg` });
  const ticket = foto.f?.archivo || null, setTicket = foto.tomar;
  const enviar = async () => {
    const faltan = [!ticket && "foto del ticket", !(Number(monto) > 0) && "cuánto pagaste", gas && !(Number(litros) > 0) && "litros", gas && !(Number(km) > 0) && "km del tablero"].filter(Boolean);
    if(faltan.length){ setError("Falta: " + faltan.join(", ") + "."); return; }
    if(Date.now() - (foto.f?.t || 0) > FOTO_VIGENTE_MIN * 60000){ setError("Vuelve a tomar la foto del ticket: debe ser de este momento."); return; }
    setError("");
    try {
      setPaso("Leyendo tu ubicación…"); const p = await gps.ahora();
      setPaso("Guardando el ticket…");
      const ruta = await foto.subida().catch(() => { throw new Error("La foto no se pudo guardar. Tócala para tomarla otra vez."); });
      setPaso("Registrando…");
      const r = await llamar("choferRegistrarGasto", { tipo, monto: Number(monto), litros: gas ? Number(litros) : null, odometroKm: gas ? Number(km) : null, tanqueLleno: lleno,
        nota: nota.trim(), fotoTicketRuta: ruta, lat: p.coords.latitude, lng: p.coords.longitude });
      onListo(r);
    } catch(e){ setError(mensaje(e)); }
    setPaso("");
  };
  return (<>
    <div className="dm-velo" onClick={() => !paso && onCerrar()}/>
    <div className="dm-hoja" role="dialog" aria-label="Registrar gasto">
      <div className="dm-asa"/>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}><h2 className="dm-titulo" style={{ flex: 1 }}><Fuel size={22} color={NARANJA}/> Gasolina o gasto</h2><ChipGps estado={gps.estado}/></div>
      <p className="dm-sub">Toma la foto del ticket con la cámara. Se guarda con tu ubicación y la hora.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "10px 0" }}>
        {TIPOS.map(([k, t, Ic]) => <button key={k} type="button" onClick={() => setTipo(k)} className="dm-btn" aria-pressed={tipo === k}
          style={{ width: "auto", flex: "1 1 30%", padding: "10px 8px", fontSize: 15, background: tipo === k ? AZUL : "#fff", color: tipo === k ? "#fff" : AZUL, border: "1px solid " + (tipo === k ? AZUL : "#d7dde7"), display: "flex", gap: 6 }}><Ic size={17}/>{t}</button>)}
      </div>
      <div className="dm-fotos" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        <Foto titulo="Foto del ticket" icono={<Receipt size={28} strokeWidth={1.7}/>} archivo={ticket} estado={foto.f?.estado} sello={foto.sello} clave="ticket" onCambio={f => { setError(""); setTicket(f); }} camara="environment" onError={setError}/>
      </div>
      <div className="dm-et">¿Cuánto pagaste? ($)</div>
      <input className="dm-in" inputMode="decimal" value={monto} onChange={e => setMonto(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="Ej. 1200"/>
      {gas && <>
        <div className="dm-et">¿Cuántos litros?</div>
        <input className="dm-in" inputMode="decimal" value={litros} onChange={e => setLitros(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="Ej. 50"/>
        <div className="dm-et">Kilómetros que marca el tablero</div>
        <input className="dm-in" inputMode="numeric" value={km} onChange={e => setKm(e.target.value.replace(/[^0-9]/g, ""))} placeholder="Ej. 85400"/>
        <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 17, fontWeight: 700, color: AZUL, marginTop: 12 }}>
          <input type="checkbox" checked={lleno} onChange={e => setLleno(e.target.checked)} style={{ width: 24, height: 24 }}/> Llené el tanque</label>
      </>}
      <div className="dm-et">Nota (opcional)</div>
      <input className="dm-in" value={nota} onChange={e => setNota(e.target.value)} placeholder={gas ? "Ej. Gasolinera en la México-Querétaro" : "¿Para qué fue?"}/>
      <Falla>{error}</Falla>
      <button onClick={enviar} disabled={!!paso} className="dm-btn dm-naranja" style={{ marginTop: 16 }}>{paso || "Registrar"}</button>
      <button onClick={onCerrar} disabled={!!paso} className="dm-btn dm-linea" style={{ marginTop: 10 }}>Cancelar</button>
    </div>
  </>);
}

/* ── Terminar el día (check-out): foto del tablero en este momento, kilómetros y ubicación ── */
function TerminarDia({ chofer, jornada, llamar, subir, onCerrar, onListo }){
  const kmIni = Number(jornada?.odometroKm) || 0;
  const [km, setKm] = useState(""), [error, setError] = useState(""), [paso, setPaso] = useState(""), [revisado, setRevisado] = useState(false);
  const gps = useGpsListo(llamar);
  const foto = useFotoSubida({ gps, subir, titulo: () => `D MOVIMIENTO · CHECK-OUT · ${chofer.nombre || ""}`, rutaDe: t => `jornadas/${chofer.id}/${fechaCDMX()}_${t}_odometro_salida.jpg` });
  const tablero = foto.f?.archivo || null;
  const enviar = async () => {
    if(!tablero){ setError("Toma la foto del tablero."); return; }
    if(!km){ setError("Escribe los kilómetros que marca el tablero."); return; }
    /* Si no cuadran con los de la mañana, se pide revisar UNA vez; si el número está bien, se cierra igual y la oficina lo revisa. */
    const errKm = errorKmSalida(kmIni, Number(km));
    if(errKm && !revisado){ setRevisado(true); setError(errKm + " Si el número está bien, toca otra vez Cerrar mi día."); return; }
    if(Date.now() - (foto.f?.t || 0) > FOTO_VIGENTE_MIN * 60000){ setError("Vuelve a tomar la foto: debe ser de este momento."); return; }
    setError("");
    try {
      setPaso("Leyendo tu ubicación…"); const p = await gps.ahora().catch(() => null);   // sin señal: la salida se registra igual, pendiente de validar
      setPaso("Guardando la foto…");
      const ruta = await foto.subida().catch(() => { throw new Error("La foto no se pudo guardar. Tócala para tomarla otra vez."); });
      setPaso("Cerrando tu día…");
      const r = await llamar("choferTerminarJornada", { ...(p ? { lat: p.coords.latitude, lng: p.coords.longitude, precisionM: p.coords.accuracy, posTMs: Math.round(p.timestamp || Date.now()) } : {}), odometroKm: Number(km), fotoOdometroRuta: ruta });
      if(r?.ubicacionPendiente) agregarPendiente(almacenLocal(), chofer.id, { tipo: "salida", fecha: r.fecha || "", etiqueta: "Tu salida" });
      onListo();
    } catch(e){ setError(mensaje(e)); }
    setPaso("");
  };
  return (<>
    <div className="dm-velo" onClick={() => !paso && onCerrar()}/>
    <div className="dm-hoja" role="dialog" aria-label="Terminar mi día">
      <div className="dm-asa"/>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}><h2 className="dm-titulo" style={{ flex: 1 }}><Flag size={22} color={NARANJA}/> Terminar mi día</h2><ChipGps estado={gps.estado}/></div>
      <p className="dm-sub">Lo puedes hacer donde estés. Toma la foto del tablero y escribe los kilómetros. Se guarda con tu ubicación y la hora.</p>
      <div className="dm-fotos" style={{ gridTemplateColumns: "1fr" }}>
        <Foto titulo="Tablero (kilómetros)" icono={<Gauge size={28} strokeWidth={1.7}/>} archivo={tablero} estado={foto.f?.estado} sello={foto.sello} clave="tablero" camara="environment" onError={setError} onCambio={f => { setError(""); foto.tomar(f); }}/>
      </div>
      <div className="dm-et">Kilómetros</div>
      <input className="dm-in" inputMode="numeric" value={km} onChange={e => { setKm(e.target.value.replace(/[^\d]/g, "")); setRevisado(false); }} placeholder={kmIni ? String(kmIni) : "85412"}/>
      {kmIni > 0 && <div className="dm-sub" style={{ fontSize: 14, marginTop: 8 }}>En la mañana marcaste <b>{kmIni.toLocaleString("es-MX")} km</b>
        {Number(km) > 0 && <> · hoy recorriste <b style={{ color: errorKmSalida(kmIni, Number(km)) ? ROJO : VERDE }}>{(Number(km) - kmIni).toLocaleString("es-MX")} km</b></>}</div>}
      <Falla>{error}</Falla>
      <button onClick={enviar} disabled={!!paso} className={"dm-btn " + (tablero && km ? "dm-verde" : "dm-gris")} style={{ marginTop: 16 }}>{paso || "Cerrar mi día"}</button>
      <button onClick={onCerrar} disabled={!!paso} className="dm-btn dm-linea" style={{ marginTop: 10 }}>Todavía no</button>
    </div>
  </>);
}

/* ── Pantalla principal ──────────────────────────────────────────────────── */
export default function ChoferWeb({ db, auth, app }){
  const [usuario, setUsuario] = useState(undefined);
  const [chofer, setChofer] = useState(null), [errorCuenta, setErrorCuenta] = useState("");
  const [avisoOk, setAvisoOk] = useAvisoAutorizado(db, usuario?.uid);   // aviso de privacidad autorizado (versión vigente)
  const [servicios, setServicios] = useState(null), [jornada, setJornada] = useState(undefined);
  const [aviso, setAviso] = useState(null), [ultimoEnvio, setUltimoEnvio] = useState(0), [errorGps, setErrorGps] = useState("");
  const [intentoCuenta, setIntentoCuenta] = useState(0), [vuelta, setVuelta] = useState(0), [errorRutas, setErrorRutas] = useState(""), [avance, setAvance] = useState({});
  const [, setReloj] = useState(0);
  const disp = useRef(dispositivoId()), buffer = useRef([]), bateria = useRef(null), ultimoEnvioMs = useRef(0);
  const fns = useRef(getFunctions(app, "us-central1")), almacen = useRef((() => { const s = getStorage(app); s.maxUploadRetryTime = 60000; s.maxOperationRetryTime = 60000; return s; })());

  useEffect(() => {
    const l = document.querySelector('link[rel="manifest"]'); if(l) l.href = "/manifest-chofer.json";
    document.title = "D Movimiento · Choferes";
    let tema = document.querySelector('meta[name="theme-color"]');
    if(!tema){ tema = document.createElement("meta"); tema.name = "theme-color"; document.head.appendChild(tema); }
    tema.content = AZUL;
  }, []);
  useEffect(() => onAuthStateChanged(auth, u => { setUsuario(u || null); if(!u){ setChofer(null); setErrorCuenta(""); } }), [auth]);
  useEffect(() => { navigator.getBattery?.().then(b => { bateria.current = Math.round(b.level * 100); b.onlevelchange = () => { bateria.current = Math.round(b.level * 100); }; }).catch(() => {}); }, []);
  useEffect(() => { const t = setInterval(() => setReloj(x => x + 1), 15000); return () => clearInterval(t); }, []);

  const llamar = useCallback((nombre, datos = {}) => httpsCallable(fns.current, nombre)({ dispositivoId: disp.current, ...datos }).then(r => r.data), []);
  const subir = useCallback(async (ruta, archivo, meta = null) => { const b = meta || archivo?.enVivo === true ? archivo : await comprimir(archivo);
    await uploadBytes(refStorage(almacen.current, ruta), b, { contentType: /^image\//.test(b.type) ? b.type : "image/jpeg", ...(meta ? { customMetadata: meta } : {}) }); return ruta; }, []);
  const avisar = (texto, error = false) => { setAviso({ texto, error }); setTimeout(() => setAviso(null), 5000); };

  /* Al entrar: el servidor liga este celular a su cuenta (la primera vez) y dice quién es. */
  useEffect(() => {
    if(!usuario) return;
    if(usuario.isAnonymous || !usuario.email){ setErrorCuenta("Esta sesión no es de chofer."); return; }
    llamar("choferRegistrarDispositivo", { modelo: navigator.userAgent.slice(0, 80), nativo: NATIVO, appVersion: VERSION_APP })
      /* Token nuevo: trae el permiso de subir sus fotos (choferId dentro de la cuenta). */
      .then(async r => { await usuario.getIdToken(true).catch(() => {}); setChofer({ id: r.choferId, nombre: r.nombre, placas: Array.isArray(r.placas) ? r.placas : [] }); })
      .catch(e => setErrorCuenta(mensaje(e)));
  }, [usuario, llamar, intentoCuenta]);

  useEffect(() => {
    if(!chofer) return;
    /* Sus rutas como chofer principal y como segundo chofer (hasta 2 por ruta): se juntan las dos listas. */
    const partes = { a: null, b: null };
    /* Solo las rutas de hoy, las próximas y la que va manejando: una ruta de un día que ya pasó no aparece (la oficina la cierra). */
    const juntar = () => { if(partes.a === null || partes.b === null) return; setErrorRutas(""); const hoy = fechaCDMX();
      setServicios([...new Map([...partes.a, ...partes.b].map(x => [x.id, x])).values()].filter(x => rutaVigente(x, hoy)).sort((a, b) => (b.estado === "En ruta") - (a.estado === "En ruta") || String(a.fechaServicio || "").localeCompare(String(b.fechaServicio || "")))); };
    const fallo = e => { setServicios([]); setErrorRutas("No se pudieron cargar tus rutas (" + mensaje(e) + "). Revisa tu señal y vuelve a abrir la app."); };
    const u1 = onSnapshot(query(collection(db, "servicios"), where("choferId", "==", chofer.id), where("estado", "in", ["Asignada", "En ruta"])),
      s => { partes.a = s.docs.map(d => ({ id: d.id, ...d.data() })); juntar(); }, fallo);
    const u3 = onSnapshot(query(collection(db, "servicios"), where("segundoChoferId", "==", chofer.id), where("estado", "in", ["Asignada", "En ruta"])),
      s => { partes.b = s.docs.map(d => ({ id: d.id, ...d.data() })); juntar(); }, fallo);
    /* Su jornada de hoy; si no hay y la de ayer sigue abierta (pasó la medianoche, menos de 16 h), vale la de ayer. */
    const dias = { hoy: undefined, ayer: undefined };
    const elegir = () => { if(dias.hoy === undefined) return;
      const ayer = dias.ayer, abiertaAyer = ayer?.estado === "Abierta" && Date.now() - (ayer.checkInEn?.toMillis?.() || 0) < 16 * 3600000;
      setJornada(dias.hoy || (abiertaAyer ? ayer : null)); };
    const u2 = onSnapshot(doc(db, "jornadas", `${chofer.id}_${fechaCDMX()}`), s => { dias.hoy = s.exists() ? s.data() : null; elegir(); }, () => { dias.hoy = null; elegir(); });
    const u4 = onSnapshot(doc(db, "jornadas", `${chofer.id}_${fechaCDMX(Date.now() - 86400000)}`), s => { dias.ayer = s.exists() ? s.data() : null; elegir(); }, () => { dias.ayer = null; elegir(); });
    return () => { u1(); u2(); u3(); u4(); };
  }, [db, chofer, vuelta]);

  /* Viajes foráneos ya entregados a los que les toca la pregunta "¿Ya regresaste?". */
  const [foraneos, setForaneos] = useState([]);
  useEffect(() => {
    if(!chofer) return;
    const partes = { a: [], b: [] }, juntar = () => setForaneos([...new Map([...partes.a, ...partes.b].map(x => [x.id, x])).values()]);
    const u1 = onSnapshot(query(collection(db, "servicios"), where("choferId", "==", chofer.id), where("foraneo", "==", true)), s => { partes.a = s.docs.map(d => ({ id: d.id, ...d.data() })); juntar(); }, () => {});
    const u2 = onSnapshot(query(collection(db, "servicios"), where("segundoChoferId", "==", chofer.id), where("foraneo", "==", true)), s => { partes.b = s.docs.map(d => ({ id: d.id, ...d.data() })); juntar(); }, () => {});
    return () => { u1(); u2(); };
  }, [db, chofer, vuelta]);
  const regresos = foraneos.filter(s => preguntarRegreso(s, fechaCDMX()));
  const enRuta = (servicios || []).find(s => s.estado === "En ruta");
  const jornadaAbierta = jornada?.estado === "Abierta";
  /* App nativa: recordatorio en el celular a las 17:15 para cerrar el día (1 de cada 3 jornadas se quedaba sin salida).
     Se programa al abrir el día y se quita al cerrarlo. En la página web no hay recordatorio: ahí avisa la oficina. */
  useEffect(() => {
    if(!AVISOS_NATIVOS) return;
    const ID = 7015, hoy = fechaCDMX(), cuando = Date.parse(hoy + "T23:15:00Z");   // 17:15 CDMX
    if(jornadaAbierta && cuando > Date.now() + 60000)
      AVISOS_NATIVOS.requestPermissions?.().then(() => AVISOS_NATIVOS.schedule({ notifications: [{ id: ID, title: "Cierra tu día", body: "Cuando termines, toca Cerrar mi día y toma la foto del tablero. Si no, no se cuentan tus horas.", schedule: { at: new Date(cuando), allowWhileIdle: true } }] })).catch(() => {});
    else AVISOS_NATIVOS.cancel?.({ notifications: [{ id: ID }] }).catch(() => {});
  }, [jornadaAbierta]);

  /* Ubicación: TODA la jornada (del check-in al check-out), con la pantalla abierta.
     En ruta cada 15 s (el cliente la ve); sin ruta, cada minuto (la oficina la ve). */
  /* Sesión para los envíos de la app nativa. Con la pantalla apagada más de 1 h, la página puede no renovarla a tiempo:
     entonces se renueva por la vía nativa con el mismo servicio de Google que usa Firebase. */
  /* Un envío a la vez: si ya va uno, el siguiente espera su turno (no se duplican puntos ni se pisan). */
  const cadena = useRef(Promise.resolve()), enviando = useRef(false);
  const enviarUno = useCallback(async (servicioId) => {
    const lote = buffer.current.splice(0, 400);   // el servidor acepta hasta 500 por envío
    if(!lote.length) return;
    try {
      if(NATIVO && HTTP_NATIVO && usuario){
        /* Misma función del servidor (choferSubirPosiciones), llamada por la vía nativa del celular. */
        const token = await tokenNativo(app);
        const r = await HTTP_NATIVO.post({ url: `https://us-central1-${app.options.projectId}.cloudfunctions.net/choferSubirPosiciones`,
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, data: { data: { dispositivoId: disp.current, servicioId, posiciones: lote } } });
        if(!(r.status >= 200 && r.status < 300)) throw new Error("envío " + r.status);
      } else await llamar("choferSubirPosiciones", { servicioId, posiciones: lote });
      setUltimoEnvio(Date.now()); ultimoEnvioMs.current = Date.now();
    }
    catch(e){ buffer.current.unshift(...(NATIVO ? lote : lote.slice(-200))); throw e; }   // sin señal: en la app se guarda todo para mandarlo después
  }, [llamar, usuario, app]);
  const enviar = useCallback(servicioId => {
    const p = cadena.current.catch(() => {}).then(() => { enviando.current = true; return enviarUno(servicioId); }).finally(() => { enviando.current = false; });
    cadena.current = p; return p;
  }, [enviarUno]);
  const mandarAhora = useCallback(async (servicioId) => {
    const p = await posicionAhora(15000, 20000);
    buffer.current.push(aPunto(p, bateria.current));
    await enviar(servicioId || enRuta?.id);
  }, [enviar, enRuta]);
  const rastrear = jornadaAbierta, idRastreo = enRuta?.id || "";
  /* App nativa: GPS en segundo plano (sigue con la pantalla apagada). Solo durante la jornada; se apaga al cerrar el día. */
  useEffect(() => {
    if(!rastrear || !GPS_FONDO) return;
    let id = null, vivo = true;
    const intervalo = idRastreo ? ENVIO_MS : 60000;
    let ultima = null;
    AVISOS_NATIVOS?.requestPermissions?.().catch(() => {});   // Android 13+: para mostrar el aviso fijo "ruta en curso"
    GPS_FONDO.addWatcher({ backgroundTitle: idRastreo ? "D Movimiento · ruta en curso" : "D Movimiento · jornada en curso", backgroundMessage: "Tu ubicación se registra solo durante tu jornada. Se quita sola al terminar tu día.", requestPermissions: true, stale: false, distanceFilter: 0 },
      (l, e) => {
        if(e){ setErrorGps(e.code === "NOT_AUTHORIZED" ? "Permite la ubicación «Todo el tiempo» en los ajustes del celular para esta app." : "Buscando señal de GPS…"); return; }
        if(!l) return;
        const p = puntoNativo(l, bateria.current);
        if(!guardarLectura(ultima, p)) return;
        ultima = p;
        setErrorGps(""); buffer.current.push(p); if(buffer.current.length > 3000) buffer.current.splice(0, 500);   // ~8 h sin señal
        /* El envío sale desde aquí: con la pantalla apagada los relojes de la página se detienen, pero el GPS sigue avisando. */
        if(!enviando.current && Date.now() - ultimoEnvioMs.current >= intervalo) enviar(idRastreo).catch(() => {});
      }).then(x => { if(vivo) id = x; else GPS_FONDO.removeWatcher({ id: x }).catch(() => {}); }).catch(() => setErrorGps("No se pudo encender el GPS de la app."));
    const t = setInterval(() => enviar(idRastreo).catch(() => {}), intervalo);
    return () => { vivo = false; clearInterval(t); if(id) GPS_FONDO.removeWatcher({ id }).catch(() => {}); };
  }, [rastrear, idRastreo, enviar]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if(!rastrear || GPS_FONDO || !navigator.geolocation) return;
    const w = navigator.geolocation.watchPosition(p => { setErrorGps(""); buffer.current.push(aPunto(p, bateria.current)); if(buffer.current.length > 300) buffer.current.splice(0, 100); },
      e => setErrorGps(e.code === 1 ? "Permite la ubicación: toca el candado junto a la dirección → Ubicación → Permitir." : "Buscando señal de GPS…"),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
    const t = setInterval(() => enviar(idRastreo).catch(() => {}), idRastreo ? ENVIO_MS : 60000);
    let candado = null;
    const pedirCandado = () => navigator.wakeLock?.request("screen").then(l => { candado = l; }).catch(() => {});
    /* Al volver a la app (p. ej. desde Google Maps) se manda la ubicación al instante y, si estuvo fuera más de 1 min, se le recuerda. */
    let ocultoDesde = 0;
    const alVolver = () => {
      if(document.visibilityState === "hidden"){ ocultoDesde = Date.now(); return; }
      pedirCandado();
      posicionAhora(8000).then(p => { buffer.current.push(aPunto(p, bateria.current)); }).catch(() => {}).finally(() => enviar(idRastreo).catch(() => {}));
      if(ocultoDesde && Date.now() - ocultoDesde > 60000) avisar("Mientras estuviste fuera de la app no se vio tu ubicación y la oficina recibe una alerta. Déjala abierta.");
      ocultoDesde = 0;
    };
    pedirCandado(); document.addEventListener("visibilitychange", alVolver);
    return () => { navigator.geolocation.clearWatch(w); clearInterval(t); document.removeEventListener("visibilitychange", alVolver); candado?.release?.().catch(() => {}); };
  }, [rastrear, idRastreo, enviar]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* SOS: se confirma en una hoja de la app (sin ventanas del navegador, que en el celular salen en blanco). */
  const [pidiendoSos, setPidiendoSos] = useState(false);
  const sos = async () => {
    setPidiendoSos(false);
    let pos = {};
    try { const p = await posicionAhora(8000); pos = { lat: p.coords.latitude, lng: p.coords.longitude }; } catch {}
    try { await llamar("choferSOS", { ...pos, servicioId: enRuta?.id || "" }); avisar("Aviso enviado. La oficina ya lo vio. Si es grave, llama al 911."); }
    catch(e){ avisar(mensaje(e), true); }
  };
  const [terminando, setTerminando] = useState(false);
  /* Entregas guardadas sin señal: se mandan solas al volver la señal (y cada 30 s). */
  const [cola, setCola] = useState(() => leerCola(almacenLocal()));
  const sincronizando = useRef(false);
  /* Automático (al abrir, cada 30 s, al volver la señal): solo las que no han fallado. Las que el sistema rechazó
     se reintentan únicamente si el chofer toca "Intentar mandar ahora" (así no se suben sus fotos una y otra vez). */
  const sincronizar = useCallback(async (manual = false) => {
    const a = almacenLocal();
    if(sincronizando.current || !chofer || !a) return;
    const items = leerCola(a);
    setCola(items);
    if(!items.length || !navigator.onLine) return;
    sincronizando.current = true;
    for(const it of items){
      if(it.error && manual !== true) continue;
      try {
        await enviar(it.servicioId).catch(() => {});   // primero las ubicaciones guardadas: con ellas se valida la entrega
        const base = `evidencias/${chofer.id}/${it.servicioId}/${it.paradaId}_${it.cerradaMs}_${Date.now()}_`, meta = { sinSenal: "1", cerradaMs: String(it.cerradaMs) };
        const fotos = [];
        for(const [i, d] of it.fotos.entries()) fotos.push(await subir(`${base}${i + 1}.jpg`, await deDataURL(d), meta));
        const firmaRuta = it.firma ? await subir(base + "firma.png", await deDataURL(it.firma), meta) : "";
        const r = await llamar("choferCerrarParada", { servicioId: it.servicioId, paradaId: it.paradaId, cerradaMs: it.cerradaMs, ubicacionPendiente: true, evidencia: { ...it.evidencia, fotos, firmaRuta } });
        if(r?.ubicacionPendiente) agregarPendiente(a, chofer.id, { tipo: "parada", servicioId: it.servicioId, paradaId: it.paradaId, etiqueta: it.paradaNombre || "Entrega" });
        quitarDeCola(a, it.id); avisar(`Se mandó la entrega de ${it.paradaNombre || "la parada"}.`);
      } catch(e){
        if(yaEstabaCerrada(e)){ quitarDeCola(a, it.id); continue; }
        if(esErrorDeRed(e, navigator.onLine)) break;
        marcarError(a, it.id, mensaje(e));
      }
    }
    setCola(leerCola(a));
    sincronizando.current = false;
  }, [chofer, llamar, subir, enviar]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if(!chofer) return;
    const auto = () => sincronizar(false);
    auto();
    const t = setInterval(auto, 30000);
    window.addEventListener("online", auto);
    return () => { clearInterval(t); window.removeEventListener("online", auto); };
  }, [chofer, sincronizar]);
  const terminar = () => setTerminando(true);
  const [gastando, setGastando] = useState(false);

  const Cargando = ({ texto }) => <div className="dm"><Estilos/><div className="dm-vacio" style={{ paddingTop: 120 }}><div><Truck size={40} strokeWidth={1.6}/></div><p className="dm-sub">{texto}</p></div></div>;
  if(usuario === undefined) return <Cargando texto="Cargando…"/>;
  const esCuentaChofer = /@choferes\.denmovimiento\.mx$/i.test(String(usuario?.email || ""));
  /* Enlace de activación: funciona aunque en este navegador haya otra sesión abierta (p. ej. la de oficina). */
  if(tokenActivar() && (!usuario || !esCuentaChofer)) return <Activar auth={auth} app={app} token={tokenActivar()}/>;
  if(!usuario) return <Entrar auth={auth}/>;
  /* En la app nativa, una sesión de oficina (Ilse) se va al sistema de oficina. */
  if(!esCuentaChofer && NATIVO){ window.location.replace("/"); return <Cargando texto="Abriendo el sistema…"/>; }
  if(!esCuentaChofer) return (
    <div className="dm"><Estilos/><div className="dm-cuerpo" style={{ paddingTop: 60 }}>
      <div className="dm-card"><h2 className="dm-titulo">Estás con la cuenta de oficina</h2>
        <p className="dm-sub" style={{ fontSize: 16 }}>En este navegador está abierta la sesión de <b>{usuario.email || "oficina"}</b>. La app de choferes se usa con el celular y la contraseña del chofer.</p>
        <p className="dm-sub" style={{ fontSize: 14 }}>Tip: para probar sin cerrar tu sesión de oficina, abre este link en una ventana de incógnito o en otro celular.</p>
        <button onClick={() => signOut(auth)} className="dm-btn dm-naranja" style={{ marginTop: 14 }}>Entrar como chofer</button></div></div></div>);
  if(errorCuenta) return (
    <div className="dm"><Estilos/><div className="dm-cuerpo" style={{ paddingTop: 60 }}>
      <div className="dm-card"><h2 className="dm-titulo" style={{ color: ROJO }}>No se pudo entrar</h2><p className="dm-sub" style={{ color: AZUL, fontSize: 17 }}>{errorCuenta}</p>
        <button onClick={() => { setErrorCuenta(""); setIntentoCuenta(x => x + 1); }} className="dm-btn dm-naranja" style={{ marginTop: 14 }}>Reintentar</button>
        <button onClick={() => signOut(auth)} className="dm-btn dm-linea" style={{ marginTop: 10 }}>Salir</button></div></div></div>);
  if(!chofer) return <Cargando texto="Revisando tu cuenta…"/>;
  /* Sin autorizar el aviso de privacidad no se avanza (el servidor también lo exige). */
  if(avisoOk === undefined) return <Cargando texto="Revisando tu cuenta…"/>;
  if(!avisoOk) return <AvisoPrivacidad app={app} tipo="chofer" nombre={chofer.nombre} onAutorizado={() => setAvisoOk(true)} onSalir={() => signOut(auth)}/>;

  /* Los 4 pasos del día */
  const a = Object.values(avance);
  /* Sal = ya salió hoy a una ruta · Entrega = ya no le quedan rutas pendientes (las terminó todas) · Termina = cerró su día. */
  const cerrado = jornada?.estado === "Cerrada";
  const salio = !!jornada && (!!enRuta || a.some(x => x.enRuta));
  const sinPendientes = !!jornada && (servicios || []).length === 0;
  const pasos = [["Empieza", !!jornada], ["Sal", salio || sinPendientes || cerrado], ["Entrega", sinPendientes || cerrado], ["Termina", cerrado]];
  const actual = pasos.findIndex(p => !p[1]);
  const hace = ultimoEnvio ? Math.round((Date.now() - ultimoEnvio) / 60000) : null;
  const nombre = String(chofer.nombre || "").split(" ")[0] || "chofer";
  const estadoDia = cerrado ? ["Día cerrado", "rgba(255,255,255,.16)", "#fff"] : jornadaAbierta ? (enRuta ? ["● En camino", "#10b981", "#fff"] : ["Día iniciado", "rgba(16,185,129,.25)", "#a7f3d0"]) : ["Sin iniciar", "rgba(242,123,19,.25)", "#ffd5ad"];
  return (
    <div className="dm"><Estilos/>
      <div className="dm-hdr">
        <div className="dm-top"><span className="dm-marca">D Movimiento</span>
          <button className="dm-sos" onClick={() => setPidiendoSos(true)} aria-label="Emergencia">SOS</button>
          <button className="dm-salir" onClick={() => signOut(auth)}>Salir</button></div>
        <div className="dm-hola">Hola, {nombre.charAt(0) + nombre.slice(1).toLowerCase()}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", position: "relative", zIndex: 1 }}>
          <span className="dm-fecha">{hoyTexto()}</span>
          <span className="dm-chip" style={{ background: estadoDia[1], color: estadoDia[2] }}>{estadoDia[0]}</span>
        </div>
      </div>
      <div className="dm-pasos">{pasos.map(([t, ok], i) => <div key={t} className={"dm-paso" + (ok ? " hecho" : i === actual ? " ahora" : "")}><b>{ok ? <Check size={13} strokeWidth={3}/> : i + 1}</b>{t}</div>)}</div>
      {terminando && <TerminarDia chofer={chofer} jornada={jornada} llamar={llamar} subir={subir} onCerrar={() => setTerminando(false)}
        onListo={() => { setTerminando(false); setVuelta(v => v + 1); avisar("Gracias. Tu día quedó cerrado."); }}/>}
      {gastando && <RegistrarGasto chofer={chofer} llamar={llamar} subir={subir} onCerrar={() => setGastando(false)}
        onListo={r => { setGastando(false); avisar("Gasto registrado" + (r?.precioLitro ? ` · $${r.precioLitro} por litro` : "") + (r?.rendimientoKmL ? ` · ${r.rendimientoKmL} km/L` : "") + ". La oficina lo revisa."); }}/>}
      {aviso && aviso.texto && <div className="dm-toast" style={{ background: aviso.error ? ROJO : VERDE }}>{aviso.texto}</div>}
      {pidiendoSos && <div className="dm-velo" role="alertdialog" aria-modal="true" aria-labelledby="sos-t" style={{ position: "fixed", inset: 0, background: "rgba(4,37,82,.55)", zIndex: 90, display: "flex", alignItems: "flex-end" }}>
        <div className="dm-card" style={{ width: "100%", borderRadius: "22px 22px 0 0", padding: "22px 18px calc(22px + env(safe-area-inset-bottom))", margin: 0 }}>
          <h2 id="sos-t" className="dm-titulo" style={{ color: ROJO, marginTop: 0 }}><Siren size={22}/> ¿Mandar aviso de emergencia?</h2>
          <p className="dm-sub" style={{ fontSize: 16 }}>La oficina recibe tu ubicación al momento. Si es grave, llama también al 911.</p>
          <button onClick={sos} className="dm-btn" style={{ background: ROJO, color: "#fff", marginTop: 12, fontSize: 19 }}>Sí, mandar SOS</button>
          <button onClick={() => setPidiendoSos(false)} className="dm-btn dm-azul" style={{ marginTop: 10, background: "#fff", color: AZUL, border: "2px solid " + AZUL }}>No, cancelar</button>
        </div></div>}
      <div className="dm-cuerpo">
        {enRuta && <div className="dm-vivo" style={{ background: errorGps ? "#fef2f2" : "#ecfdf5", color: errorGps ? ROJO : "#047857" }}>
          {errorGps ? <TriangleAlert size={18}/> : <span className="dm-pulso"/>}
          <div>{errorGps || "La oficina te ve en el mapa"}{!errorGps && <div style={{ fontWeight: 600, color: AZUL, fontSize: 13 }}>Deja esta pantalla abierta mientras manejas{hace !== null ? ` · enviado hace ${hace < 1 ? "un momento" : hace + " min"}` : ""}.</div>}</div>
        </div>}
        {jornada === undefined || servicios === null ? <div className="dm-card"><p className="dm-sub">Cargando tus rutas…</p></div> : <>
          {!jornada && <EmpezarDia chofer={chofer} placaSugerida={(servicios[0] || {}).unidadPlaca || ""} llamar={llamar} subir={subir} onListo={() => { setVuelta(v => v + 1); avisar("Listo. Ya puedes salir a tu ruta."); }}/>}
          {cerrado && <div className="dm-card dm-vacio"><div><Moon size={40} strokeWidth={1.6}/></div><h2 className="dm-titulo">Tu día está cerrado</h2><p className="dm-sub">¡Buen descanso! Nos vemos mañana.</p></div>}
          {errorRutas && <div className="dm-card"><Falla>{errorRutas}</Falla></div>}
          {servicios.length === 0 && !errorRutas && !cerrado && <div className="dm-card dm-vacio"><div><Mapa size={40} strokeWidth={1.6}/></div><h2 className="dm-titulo">Sin rutas por ahora</h2><p className="dm-sub">Cuando la oficina te asigne una, aparece aquí sola.</p></div>}
          {cola.some(x => !x.error) && <div className="dm-card" style={{ borderLeft: "5px solid #f59e0b" }}>
            <b><WifiOff size={16} style={{ verticalAlign: -3 }}/> {cola.filter(x => !x.error).length} {cola.filter(x => !x.error).length === 1 ? "entrega guardada" : "entregas guardadas"} sin señal</b>
            <p className="dm-sub" style={{ margin: "4px 0 0" }}>Se mandan solas cuando vuelva la señal. No cierres sesión.</p>
            <button onClick={() => sincronizar(true)} className="dm-btn dm-linea" style={{ marginTop: 10 }}>Intentar mandar ahora</button></div>}
          {cola.some(x => x.error) && <div className="dm-card" style={{ borderLeft: "5px solid " + ROJO }}>
            <b><TriangleAlert size={16} style={{ verticalAlign: -3 }}/> {cola.filter(x => x.error).length === 1 ? "Una entrega no se pudo registrar" : cola.filter(x => x.error).length + " entregas no se pudieron registrar"}</b>
            <p className="dm-sub" style={{ margin: "4px 0 0" }}>Avisa a la oficina. Si ya lo arreglaron, quita el aviso.</p>
            {cola.filter(x => x.error).map(x => <EntregaConError key={x.id} x={x} onQuitar={() => { quitarDeCola(almacenLocal(), x.id); setCola(leerCola(almacenLocal())); }}/>)}
            <button onClick={() => sincronizar(true)} className="dm-btn dm-linea" style={{ marginTop: 10 }}>Intentar mandar otra vez</button></div>}
          <UbicacionesPendientes chofer={chofer} llamar={llamar}/>
          {regresos.map(s => <RegresoForaneo key={"regreso-" + s.id} s={s} llamar={llamar} avisar={avisar}/>)}
          {servicios.map(s => <Servicio key={s.id} db={db} chofer={chofer} servicio={s} jornadaAbierta={jornadaAbierta} llamar={llamar} subir={subir} mandarAhora={mandarAhora} avisar={avisar}
            enCola={cola.map(x => x.id)} onEnCola={() => setCola(leerCola(almacenLocal()))}
            onPaso={(id, v) => setAvance(x => ({ ...x, [id]: v }))}/>)}
          {jornadaAbierta && <button onClick={() => setGastando(true)} className="dm-btn dm-linea" style={{ margin: "4px 0 12px" }}><Fuel size={19}/> Gasolina o gasto</button>}
          {/* Siempre puede registrar su salida (se miden retardo y tiempo extra). Con una ruta local sin terminar, la oficina recibe aviso. */}
          {jornadaAbierta && !enRuta?.foraneo && <div className="dm-pie"><div>
            {enRuta && <p className="dm-sub" style={{ margin: "0 0 8px", textAlign: "center" }}>Tu ruta {enRuta.folio} sigue en curso. Si cierras tu día ahora, la oficina recibe aviso.</p>}
            <button onClick={terminar} className={"dm-btn " + (enRuta ? "dm-linea" : "dm-azul")}><Flag size={19}/> Terminar mi día</button></div></div>}
          {jornadaAbierta && enRuta?.foraneo && <div className="dm-card" style={{ textAlign: "center" }}>
            <p className="dm-sub" style={{ marginTop: 0 }}>Ruta foránea{enRuta.regresoEstimado ? ` · regreso estimado ${enRuta.regresoEstimado}` : ""}. Al terminar de manejar hoy, cierra tu día; mañana haces check-in otra vez.</p>
            <button onClick={terminar} className="dm-btn dm-linea"><Moon size={19}/> Terminar mi día (sigo mañana)</button></div>}
        </>}
      </div>
    </div>
  );
}
