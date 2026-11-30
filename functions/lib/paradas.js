/* PARADAS · reglas para cerrar una entrega. Las decide el servidor.
   Lógica pura; probada en geo.test.js. */
import { evaluarGeocerca } from "./geo.js";

export const ESTADOS_PARADA = ["Pendiente", "En sitio", "Entregada", "Incidencia", "Quitada"];   // Quitada = la oficina la quitó de la ruta
export const TIPOS_INCIDENCIA = ["Cliente ausente", "Entrega rechazada", "Entrega parcial", "Faltantes", "Daños", "Devolución al origen"];
export const POSICION_MAX_EDAD_MS = 5 * 60000;   // la presencia se valida con una lectura reciente

/** "Detener entrega": la oficina frena una parada (p. ej. "no entregar hoy"). Mientras esté activa, NO se puede cerrar. */
export const estaDetenida = p => p?.detenida?.activa === true;

/** Texto del aviso de cambio que el chofer debe confirmar con "Enterado". */
export function resumenCambio({ agregadas = [], quitadas = [], detenidas = [], reanudadas = [] } = {}){
  const l = [];
  for(const n of detenidas) l.push(`⛔ NO ENTREGAR en ${n.nombre}${n.motivo ? " — " + n.motivo : ""}`);
  for(const n of reanudadas) l.push(`✅ Ya puedes entregar en ${n}`);
  for(const n of quitadas) l.push(`➖ Se quitó: ${n}`);
  for(const n of agregadas) l.push(`➕ Nueva parada: ${n}`);
  return l;
}

/** ¿Se puede cerrar la parada? Devuelve el veredicto y por qué, para mostrárselo al chofer y dejarlo en bitácora. */
export function evaluarCierreParada({ parada, posicion, ahoraMs, evidencia = {}, excepcion = null, incidencia = "" }){
  const no = (motivo, extra = {}) => ({ permitido: false, motivo, ...extra });
  if(!parada) return no("Parada no encontrada");
  if(parada.estado === "Entregada") return no("Esta parada ya está cerrada");
  if(parada.estado === "Quitada") return no("La oficina quitó esta parada de tu ruta");
  if(estaDetenida(parada)) return no(`La oficina detuvo esta entrega${parada.detenida.motivo ? ": " + parada.detenida.motivo : ""}. No descargues; llama a la oficina.`, { detenida: true });
  const fotos = Array.isArray(evidencia.fotos) ? evidencia.fotos.filter(Boolean) : [];
  if(fotos.length === 0) return no("Falta la foto de evidencia");
  /* Con un problema (cliente ausente, rechazo…) puede no haber nadie que reciba: no se obliga a inventar un nombre. */
  if(!incidencia && !String(evidencia.receptor ?? "").trim()) return no("Falta el nombre de quien recibe");
  const cant = Number(evidencia.cantidadEntregada);
  if(evidencia.cantidadEntregada !== undefined && evidencia.cantidadEntregada !== "" && !(cant >= 0)) return no("La cantidad entregada no es válida");

  /* Excepción: solo cuenta si la autorizó la oficina para ESTA parada y trae motivo */
  if(excepcion){
    if(excepcion.paradaId === parada.id && String(excepcion.motivo ?? "").trim() && String(excepcion.autorizadaPor ?? "").trim())
      return { permitido: true, motivo: "", porExcepcion: true, distanciaM: null };
    return no("La excepción no es válida para esta parada");
  }
  /* `ubicacion` dice si el problema es del GPS (sin_posicion, vieja, imprecisa: se puede guardar "pendiente de validar")
     o si el chofer está lejos con buena señal (lejos: no se cierra; se pide excepción a la oficina). */
  if(!posicion || posicion.confiable === false) return no("No hay una ubicación confiable reciente. Sal a cielo abierto y vuelve a intentar.", { ubicacion: "sin_posicion" });
  if(!(ahoraMs - Number(posicion.tMs) <= POSICION_MAX_EDAD_MS)) return no("La última ubicación tiene más de 5 minutos. Espera a que se actualice.", { ubicacion: "vieja" });
  const g = evaluarGeocerca(posicion, parada);
  if(!g.dentro) return no(g.motivo, { distanciaM: g.distanciaM, radioM: g.radioM, fueraDeGeocerca: g.distanciaM !== null && !g.precisionBaja, ubicacion: g.precisionBaja || g.distanciaM === null ? "imprecisa" : "lejos" });
  return { permitido: true, motivo: "", porExcepcion: false, distanciaM: g.distanciaM, radioM: g.radioM };
}

/** Validación del check-in de jornada (sin biometría: selfie de cámara + inspección de unidad). */
export function validarCheckIn(d){
  const errores = [];
  if(!String(d?.selfieRuta ?? "").trim()) errores.push("Selfie");
  if(!String(d?.unidadPlaca ?? "").trim()) errores.push("Placas de la unidad");
  if(!String(d?.fotoPlacasRuta ?? "").trim()) errores.push("Foto de las placas");
  if(!String(d?.fotoOdometroRuta ?? "").trim()) errores.push("Foto del odómetro");
  const km = Number(d?.odometroKm);
  if(!(km > 0 && km < 1000000)) errores.push("Kilómetros que marca el tablero (no puede ser 0)");
  const comb = Number(d?.combustiblePct);
  if(!(comb >= 0 && comb <= 100)) errores.push("Nivel de combustible");
  return { ok: errores.length === 0, errores };
}

/** Problemas del GPS que NO impiden registrar: el registro se guarda "pendiente de validar" y el director lo revisa. */
export const UBICACION_PENDIENTE_OK = ["sin_posicion", "vieja", "imprecisa"];
export const PRECISION_MAX_M = 150, POS_MAX_EDAD_MS = 3 * 60000;
/** Revisa la ubicación que manda el celular: si falta, es imprecisa o vieja, el registro sigue y queda marcado. */
export function revisarUbicacion(d, ahoraMs = Date.now(), valida = p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0)){
  const pos = { lat: Number(d?.lat), lng: Number(d?.lng) }, precisionM = Number(d?.precisionM), posTMs = Number(d?.posTMs);
  const hay = valida(pos);
  const motivos = [...(!hay ? ["sin ubicación del GPS"] : []),
    ...(hay && Number.isFinite(precisionM) && precisionM > PRECISION_MAX_M ? [`GPS impreciso (±${Math.round(precisionM)} m)`] : []),
    ...(hay && Number.isFinite(posTMs) && Math.abs(ahoraMs - posTMs) > POS_MAX_EDAD_MS ? ["la ubicación no era del momento"] : [])];
  return { pos, hay, precisionM, posTMs, pendiente: motivos.length > 0, motivos, ll: hay ? { lat: pos.lat, lng: pos.lng } : {} };
}
