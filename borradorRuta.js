/* BORRADOR DE "ASIGNAR RUTA": lo que Ilse va llenando se guarda en su equipo, por chofer.
   Si toca "Volver", se recarga la página o se va la señal, al regresar está todo como lo dejó.
   También guarda la ruta "a medias" (servicio ya creado al que faltó mandarse) para terminarla
   sin crear otro folio. Lógica pura: el almacén se pasa como parámetro (probado en borradorRuta.test.js). */
export const VIGENCIA_BORRADOR_MS = 18 * 3600000;   // un borrador de más de 18 h ya no se recupera
const MAX_BORRADORES = 10;
const claveB = uid => `dmov_borrador_ruta_${uid}`, claveP = uid => `dmov_ruta_pendiente_${uid}`;
const leerJSON = (a, k) => { try { const v = JSON.parse(a?.getItem(k) || "null"); return v && typeof v === "object" ? v : null; } catch { return null; } };
const escribir = (a, k, v) => { try { v === null ? a?.removeItem?.(k) : a?.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

/** ¿Tiene algo que valga la pena guardar? */
export const tieneContenido = b => !!b && (Boolean(b.paradas?.length) || Boolean(String(b.cliente || "").trim()) || Boolean(String(b.indicaciones || "").trim()));

/** Guarda el borrador del chofer `b.choferId` ("" = todavía sin chofer). */
export function guardarBorrador(a, uid, b, ahoraMs = Date.now()){
  const todos = leerJSON(a, claveB(uid)) || {}, k = b.choferId || "_";
  if(!tieneContenido(b)) delete todos[k]; else todos[k] = { ...b, ts: ahoraMs };
  const vivos = Object.entries(todos).filter(([, v]) => ahoraMs - Number(v?.ts || 0) < VIGENCIA_BORRADOR_MS)
    .sort((x, y) => y[1].ts - x[1].ts).slice(0, MAX_BORRADORES);
  return escribir(a, claveB(uid), Object.fromEntries(vivos));
}
/** Borrador vigente de ese chofer; sin chofer, el más reciente de todos. */
export function leerBorrador(a, uid, choferId = "", ahoraMs = Date.now()){
  const todos = Object.entries(leerJSON(a, claveB(uid)) || {}).filter(([, v]) => ahoraMs - Number(v?.ts || 0) < VIGENCIA_BORRADOR_MS && tieneContenido(v));
  if(choferId) return todos.find(([k]) => k === choferId)?.[1] || null;
  return todos.sort((x, y) => y[1].ts - x[1].ts)[0]?.[1] || null;
}
export function quitarBorrador(a, uid, choferId = ""){
  const todos = leerJSON(a, claveB(uid)) || {};
  delete todos[choferId || "_"];
  return escribir(a, claveB(uid), todos);
}
/** Ruta a medias (servicio creado, falta mandarla): se guarda para "Reintentar" aunque se recargue la página. */
export const guardarPendiente = (a, uid, p) => escribir(a, claveP(uid), p ? { ...p, ts: Date.now() } : null);
export const leerPendiente = (a, uid) => { const p = leerJSON(a, claveP(uid)); return p?.id && p?.folio ? p : null; };
