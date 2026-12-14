/* FECHAS DE UN SERVICIO · un viaje foráneo dura varios días (ejemplo: Los Cabos, del 12 al 17).
   - fechaServicio es el día de salida (inicio).
   - fechaFin es el último día (lo captura la oficina: "Del … al …"). En un servicio local es igual a la salida.
   - Si un foráneo no tiene fechaFin, vale el regreso estimado que calculó el servidor al armar la ruta.
   - diasServicio = cada día del rango ["2026-12-12", …, "2026-12-17"]: sirve para buscar en Firestore
     los servicios vigentes en un día con array-contains (un solo campo, sin índices compuestos).
   Lógica pura: la usan la app web, la del chofer y el servidor. Probada en fechasServicio.test.js. */

const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;
export const esFecha = x => ES_FECHA.test(String(x ?? "")) && Number.isFinite(Date.parse(String(x) + "T12:00:00Z"));
/** Un viaje no puede durar más de esto (evita errores de captura como 2026 → 2027). */
export const MAX_DIAS_SERVICIO = 31;
const DIA_MS = 86400000;
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export function sumarDias(fecha, n){
  const t = Date.parse(String(fecha) + "T12:00:00Z");
  return Number.isFinite(t) ? new Date(t + n * DIA_MS).toISOString().slice(0, 10) : "";
}
/** Días de `a` a `b` (b − a). */
export const diasEntre = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / DIA_MS);

export const inicioServicio = s => esFecha(s?.fechaServicio) ? String(s.fechaServicio) : "";

/** Último día del servicio. Sin fecha de salida: "". */
export function finServicio(s){
  const ini = inicioServicio(s);
  if(!ini) return "";
  let fin = ini;
  if(esFecha(s?.fechaFin) && s.fechaFin > fin) fin = String(s.fechaFin);
  /* Foráneo sin fecha de regreso capturada: el regreso estimado al armar la ruta. */
  if(s?.foraneo === true && !esFecha(s?.fechaFin) && esFecha(s?.regresoEstimado) && s.regresoEstimado > fin) fin = String(s.regresoEstimado);
  /* Un rango absurdo (error de captura) no se extiende: se queda en el máximo permitido. */
  if(diasEntre(ini, fin) >= MAX_DIAS_SERVICIO) fin = sumarDias(ini, MAX_DIAS_SERVICIO - 1);
  return fin;
}

/** ¿La oficina capturó la fecha de regreso, o es solo el estimado? */
export const finConfirmado = s => !!inicioServicio(s) && esFecha(s?.fechaFin);

/** Cada día del rango, de la salida al último día. */
export function listaDias(ini, fin){
  if(!esFecha(ini)) return [];
  const n = esFecha(fin) && fin >= ini ? Math.min(diasEntre(ini, fin) + 1, MAX_DIAS_SERVICIO) : 1;
  return Array.from({ length: n }, (_, i) => sumarDias(ini, i));
}
export const diasDelServicio = s => listaDias(inicioServicio(s), finServicio(s));

/** ¿El servicio toca este día? (de la salida al último día, inclusive) */
export function vigenteEn(s, dia){
  const ini = inicioServicio(s);
  return !!ini && esFecha(dia) && ini <= dia && dia <= finServicio(s);
}
/** ¿Su último día ya pasó? (para "atrasadas": una ruta abierta de días anteriores) */
export const terminoAntesDe = (s, dia) => { const fin = finServicio(s); return !!fin && fin < dia; };

/** Qué día del viaje es: { n: 3, total: 6 }. null si no es de varios días o no toca ese día. */
export function diaDelViaje(s, dia){
  const ini = inicioServicio(s), fin = finServicio(s);
  if(!ini || fin === ini || !vigenteEn(s, dia)) return null;
  return { n: diasEntre(ini, dia) + 1, total: diasEntre(ini, fin) + 1 };
}

const corta = f => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1]}`;
/** "12 al 17 dic", "30 nov al 2 dic", "12 dic" (un solo día). */
export function rangoCorto(ini, fin){
  if(!esFecha(ini)) return "";
  if(!esFecha(fin) || fin <= ini) return corta(ini);
  return ini.slice(0, 7) === fin.slice(0, 7) ? `${Number(ini.slice(8, 10))} al ${corta(fin)}` : `${corta(ini)} al ${corta(fin)}`;
}
export const rangoServicio = s => rangoCorto(inicioServicio(s), finServicio(s));

/** Texto para las listas: "12 al 17 dic · día 3 de 6". Un servicio de un solo día: "". */
export function etiquetaViaje(s, dia){
  const ini = inicioServicio(s), fin = finServicio(s);
  if(!ini || fin === ini) return "";
  const d = diaDelViaje(s, dia);
  return rangoCorto(ini, fin) + (d ? ` · día ${d.n} de ${d.total}` : "") + (finConfirmado(s) ? "" : " (regreso estimado)");
}

/** Error de captura del rango, o "". */
export function errorRangoFechas(ini, fin){
  if(!esFecha(ini) || !String(fin ?? "")) return "";
  if(!esFecha(fin)) return "La fecha de regreso no es válida";
  if(fin < ini) return "La fecha de regreso no puede ser antes de la salida";
  if(diasEntre(ini, fin) >= MAX_DIAS_SERVICIO) return `Un viaje no puede durar más de ${MAX_DIAS_SERVICIO} días: revisa las fechas`;
  return "";
}

/** Campos de fecha que se guardan junto con el servicio (alta, edición y al armar la ruta).
 *  - Local: fechaFin = salida.
 *  - Foráneo con regreso capturado: fechaFin y el regreso del servidor (regresoEstimado, diasFuera) quedan iguales.
 *  - Foráneo sin regreso capturado: se respeta el estimado del servidor.
 *  Siempre recalcula diasServicio. */
export function camposFechas(s){
  const ini = inicioServicio(s);
  if(!ini) return { fechaFin: "", diasServicio: [] };
  if(s?.foraneo !== true) return { fechaFin: ini, diasServicio: [ini] };
  if(!esFecha(s?.fechaFin)) return { diasServicio: diasDelServicio(s) };
  const fin = finServicio(s);
  return { fechaFin: fin, diasServicio: listaDias(ini, fin), regresoEstimado: fin, diasFuera: diasEntre(ini, fin) + 1, diasFueraManual: true };
}

/** Viaje foráneo al que la oficina todavía no le confirma el día de regreso.
 *  (Un servicio que nació local trae fechaFin = salida; si luego resulta foráneo, ese fin no cuenta.) */
export function faltaRegreso(s){
  if(s?.foraneo !== true) return false;
  if(!esFecha(s?.fechaFin)) return true;
  return s.fechaFin <= String(s.fechaServicio || "") && s.diasFueraManual !== true;
}

/** Hasta cuántos días después del regreso previsto se le sigue preguntando (después lo ve la oficina). */
export const DIAS_PREGUNTA_REGRESO = 7;
/** ¿La app del chofer le pregunta hoy si ya regresó? Foráneo con las entregas hechas, sin regreso confirmado,
 *  y ya es (o pasó, hasta DIAS_PREGUNTA_REGRESO) su día de regreso. */
export function preguntarRegreso(s, hoy){
  if(s?.foraneo !== true || s?.estado !== "Entregada" || s?.regresoConfirmadoEn) return false;
  const fin = finServicio(s);
  return !!fin && esFecha(hoy) && hoy >= fin && diasEntre(fin, hoy) <= DIAS_PREGUNTA_REGRESO;
}
