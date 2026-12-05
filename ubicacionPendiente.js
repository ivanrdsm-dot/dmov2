/* REGISTROS CON UBICACIÓN PENDIENTE (en el celular del chofer): entrada, salida o cierre de parada que se guardaron
   sin buena señal de GPS. La app los muestra con un botón "Reintentar ubicación" hasta que se actualizan.
   Lógica pura (almacén como parámetro); probada en ubicacionPendiente.test.js. */
const clave = choferId => `dm_ubic_pend_${choferId}`;
const VIGENCIA_MS = 2 * 86400000;
const id = x => [x.tipo, x.fecha || "", x.servicioId || "", x.paradaId || ""].join("|");
export function leerPendientes(a, choferId, ahoraMs = Date.now()){
  try { const v = JSON.parse(a?.getItem(clave(choferId)) || "[]"); return Array.isArray(v) ? v.filter(x => x?.tipo && ahoraMs - Number(x.ts || 0) < VIGENCIA_MS) : []; }
  catch { return []; }
}
const escribir = (a, choferId, l) => { try { a.setItem(clave(choferId), JSON.stringify(l)); } catch {} };
export function agregarPendiente(a, choferId, x, ahoraMs = Date.now()){
  escribir(a, choferId, [...leerPendientes(a, choferId, ahoraMs).filter(y => id(y) !== id(x)), { ...x, ts: ahoraMs }].slice(-20));
  try { window.dispatchEvent(new Event("dm-ubic-pend")); } catch {}
}
export function quitarPendiente(a, choferId, x, ahoraMs = Date.now()){
  escribir(a, choferId, leerPendientes(a, choferId, ahoraMs).filter(y => id(y) !== id(x)));
  try { window.dispatchEvent(new Event("dm-ubic-pend")); } catch {}
}
