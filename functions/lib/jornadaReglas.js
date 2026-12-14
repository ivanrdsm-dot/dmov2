/* Reglas del check-in / check-out (lógica pura, probada en jornadaReglas.test.js).
   El servidor las usa para registrar llegadas tarde, detectar a un chofer fuera de la Ciudad de México
   sin una ruta que lo explique y comparar los kilómetros del tablero contra el GPS. */
import { distanciaM, coordenadaValida } from "./geo.js";
import { finServicio } from "./fechasServicio.js";

/* Zona metropolitana del Valle de México: círculo desde el Zócalo. 45 km cubre CDMX y municipios conurbados
   (Ecatepec, Naucalpan, Tlalnepantla, Nezahualcóyotl, Chalco, Cuautitlán); Toluca, Pachuca y Cuernavaca quedan fuera. */
export const ZONA_CDMX = { lat: 19.4326, lng: -99.1332, radioKm: 45 };
/* Una ruta "explica" dónde está el chofer si alguna de sus paradas recientes queda a esta distancia o menos. */
export const RADIO_RUTA_COHERENTE_KM = 40;
/* Kilómetros: tablero vs GPS. Se avisa si difieren más de esto (lo que sea mayor). */
export const KM_DIFERENCIA_MIN = 15, KM_DIFERENCIA_PCT = 0.35;

export const kmDesdeZocalo = pos => Math.round(distanciaM(pos, ZONA_CDMX) / 100) / 10;
export const fueraDeCdmx = (pos, zona = ZONA_CDMX) => coordenadaValida(pos) && distanciaM(pos, zona) > zona.radioKm * 1000;

/** ¿Alguna parada de sus rutas recientes queda cerca de donde está? */
export function rutaCoherente(pos, paradas = [], radioKm = RADIO_RUTA_COHERENTE_KM){
  return paradas.some(p => coordenadaValida(p) && distanciaM(pos, p) <= radioKm * 1000);
}

/** Minutos de la hora local de CDMX (UTC-6, sin horario de verano). */
export function minutosDelDiaCDMX(ms){
  const d = new Date(Number(ms) - 6 * 3600000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
const aMin = hhmm => { const [h, m] = String(hhmm).split(":").map(Number); return h * 60 + (m || 0); };

/** Llegada: minutos después de la hora de entrada. tarde = pasó de la tolerancia. */
export function llegada(checkInMs, horaEntrada = "07:00", toleranciaMin = 10){
  const despues = minutosDelDiaCDMX(checkInMs) - aMin(horaEntrada);
  return { minutosDespues: despues, tarde: despues > toleranciaMin, tardeMin: despues > toleranciaMin ? despues : 0 };
}

/** Kilómetros de un día: ninguna camioneta recorre más que esto en una jornada (CDMX–Monterrey son ~900 km). */
/** ¿La ruta le toca al chofer hoy? Solo se le muestran las de hoy, las próximas y la que va manejando.
 *  Una ruta de un día que ya pasó y quedó abierta no aparece en su app: la oficina la cierra o le cambia la fecha.
 *  "En ruta" sigue vigente hasta el día siguiente (pasa la medianoche); una foránea, hasta un día después de su regreso. */
const masDias = (fecha, n) => { const t = Date.parse(fecha + "T12:00:00Z"); return Number.isFinite(t) ? new Date(t + n * 86400000).toISOString().slice(0, 10) : ""; };
export const DIAS_FORANEA_SIN_REGRESO = 7;
export function rutaVigente(s, hoy){
  const fecha = String(s?.fechaServicio || "");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return s?.estado === "Asignada" || s?.estado === "En ruta";   // sin fecha: la oficina no la ha fechado, se muestra
  /* Viaje de varios días (Del … al …): vigente hasta su último día, no solo el de salida. */
  const fin = finServicio(s);
  if(fin >= hoy) return s?.estado === "Asignada" || s?.estado === "En ruta";
  if(s?.estado !== "En ruta") return false;
  if(s?.foraneo === true){
    const regreso = fin > fecha ? fin : /^\d{4}-\d{2}-\d{2}$/.test(String(s?.regresoEstimado || "")) ? s.regresoEstimado : masDias(fecha, DIAS_FORANEA_SIN_REGRESO);
    return masDias(regreso, 1) >= hoy;
  }
  return masDias(fin, 1) >= hoy;
}

export const KM_MAX_DIA = 1500;
/** Un odómetro real de camioneta no llega a 1,000,000 km: lecturas mayores son errores de captura o pruebas. */
export const KM_ODOMETRO_MAX = 1000000;
/** Revisa los km de salida contra los de la mañana. Regresa el texto del error para el chofer o "". */
export function errorKmSalida(kmIni, kmFin){
  const i = Number(kmIni), f = Number(kmFin);
  if(!(f > 0 && f < KM_ODOMETRO_MAX)) return "Escribe los kilómetros que marca el tablero.";
  if(!Number.isFinite(i) || i <= 0) return "";
  const fmt = n => Math.round(n).toLocaleString("es-MX");
  if(f < i) return `Los kilómetros (${fmt(f)}) son menos que los de la mañana (${fmt(i)}). Revisa el tablero.`;
  if(f - i > KM_MAX_DIA) return `Serían ${fmt(f - i)} km en un día: no es posible. En la mañana marcaste ${fmt(i)}. Revisa el tablero.`;
  return "";
}

/** Última lectura confiable del tablero de una camioneta, a partir de sus jornadas anteriores.
 *  Antes se tomaba la MAYOR de todas: un solo error de captura (p. ej. 190,942 en vez de 19,942) envenenaba todo.
 *  Ahora se toma la más reciente que coincide (±KM_MAX_DIA) con al menos otra de las últimas 6; si ninguna coincide, la más reciente. */
export function ultimaLecturaUnidad(jornadas = []){
  const ok = k => Number.isFinite(k) && k > 0 && k < KM_ODOMETRO_MAX;
  const ls = jornadas.map(j => { const f = Number(j.odometroFinalKm), i = Number(j.odometroKm);
    const km = ok(f) && (!ok(i) || (f >= i && f - i <= KM_MAX_DIA)) ? f : ok(i) ? i : null;
    return km ? { km, fecha: String(j.fecha || ""), quien: j.choferNombre || "" } : null; })
    .filter(Boolean).sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 6);
  if(!ls.length) return null;
  return ls.find((l, i) => ls.some((o, k) => k !== i && Math.abs(o.km - l.km) <= KM_MAX_DIA)) || ls[0];
}

/** Revisa los km de la mañana contra la última lectura de esa camioneta. Regresa el texto para el chofer o "". */
export function errorKmEntrada(km, ultima, placa = ""){
  const k = Number(km), u = Number(ultima?.km);
  if(!(k > 0 && k < KM_ODOMETRO_MAX)) return "Escribe los kilómetros que marca el tablero.";
  if(!(u > 0)) return "";
  const fmt = n => Math.round(n).toLocaleString("es-MX");
  const cam = placa ? `la ${placa}` : "esta camioneta";
  if(k < u - 5) return `La última vez ${cam} marcaba ${fmt(u)} km y escribiste ${fmt(k)}. Revisa el tablero y que sea la camioneta correcta.`;
  if(k - u > KM_MAX_DIA * 3) return `La última vez ${cam} marcaba ${fmt(u)} km y escribiste ${fmt(k)} (${fmt(k - u)} km más). Revisa el tablero y que sea la camioneta correcta.`;
  return "";
}

/** Tiempo de una jornada contra su horario: retardo, llegada antes, salida antes y tiempo extra (todo en minutos).
 *  Siempre se puede registrar entrada y salida; esto solo MIDE. `extraMin` = llegó antes + se quedó después. */
export function tiempoJornada({ checkInMs, checkOutMs, entrada = "07:00", salida = "17:00", toleranciaMin = 10 }){
  const ent = minutosDelDiaCDMX(checkInMs), e = aMin(entrada), s = aMin(salida);
  const out = Number.isFinite(checkOutMs) && checkOutMs > checkInMs ? ent + Math.round((checkOutMs - checkInMs) / 60000) : null;   // minutos desde la medianoche del día de entrada
  const despues = ent - e;
  return {
    tardeMin: despues > toleranciaMin ? despues : 0,
    antesDeEntradaMin: despues < 0 ? -despues : 0,
    salioAntesMin: out !== null && out < s ? s - out : 0,
    despuesDeSalidaMin: out !== null && out > s ? out - Math.max(s, ent) : 0,
    extraMin: (despues < 0 ? -despues : 0) + (out !== null && out > s ? out - Math.max(s, ent) : 0),
    horasTrabajadas: out !== null ? Math.round((out - ent) / 6) / 10 : null,
  };
}

/** Kilómetros del tablero vs los que marcó el GPS en el día. Regresa el texto de la duda o "". */
export function dudaKilometros(kmTablero, kmGps){
  const t = Number(kmTablero), g = Number(kmGps);
  if(!(t >= 0) || !(g > 0)) return "";
  const dif = Math.abs(t - g), tope = Math.max(KM_DIFERENCIA_MIN, KM_DIFERENCIA_PCT * Math.max(t, g));
  return dif > tope ? `el tablero dice ${Math.round(t)} km y el GPS registró ${Math.round(g)} km` : "";
}

/** Distancia recorrida (km) sumando puntos GPS confiables en orden de tiempo. Ignora saltos de señal (>2 km entre puntos seguidos sin tiempo para recorrerlos). */
export function kmDePuntos(puntos = []){
  const ps = puntos.filter(p => coordenadaValida(p) && p.confiable !== false && !(Number(p.precisionM) > 200)).sort((a, b) => a.tMs - b.tMs);
  let m = 0, prev = ps[0];
  for(let i = 1; i < ps.length; i++){
    const d = distanciaM(prev, ps[i]), seg = Math.max(1, (ps[i].tMs - prev.tMs) / 1000);
    if(d / seg <= 45){ m += d; prev = ps[i]; }   // ≤ 162 km/h: movimiento real; un salto falso se descarta completo
  }
  return Math.round(m / 100) / 10;
}

/** Hora local "7:04 a.m." para avisos. */
export function horaCDMX(ms){
  return new Date(ms).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City", hour: "numeric", minute: "2-digit" });
}

/** Hora de llegada a una parada según el GPS: inicio de la ÚLTIMA estancia continua dentro del radio
    antes de cerrar (si pasó antes por ahí y se fue, esa visita no cuenta). null si nunca entró. */
export function llegadaPorGps(puntos = [], parada, { desdeMs = 0, hastaMs = Infinity, radioM = 150 } = {}){
  if(!coordenadaValida(parada)) return null;
  const ps = puntos.filter(p => coordenadaValida(p) && p.confiable !== false && !(Number(p.precisionM) > 200) && p.tMs >= desdeMs && p.tMs <= hastaMs).sort((a, b) => a.tMs - b.tMs);
  const dentro = p => distanciaM(p, parada) <= radioM;
  let i = ps.length - 1;
  while(i >= 0 && !dentro(ps[i])) i--;
  if(i < 0) return null;
  while(i > 0 && dentro(ps[i - 1])) i--;
  return ps[i].tMs;
}

/** Lo que leyó la IA en las fotos (placas y tablero) contra lo que escribió el chofer. Regresa la lista de dudas (vacía si cuadra). */
export function compararFotosJornada({ placa = "", km = null }, leido = {}){
  const n = v => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const dudas = [], p = n(placa), lp = n(leido.placa);
  if(p && leido.placasLegibles && lp && !lp.includes(p) && !p.includes(lp)){
    let dif = Math.abs(p.length - lp.length); for(let i = 0; i < Math.min(p.length, lp.length); i++) if(p[i] !== lp[i]) dif++;
    if(dif > 1) dudas.push(`en la foto las placas dicen ${lp}, pero eligió ${p}`);
  }
  const k = Number(km), lk = Number(leido.km);
  if(k > 0 && leido.tableroLegible && lk > 0 && Math.abs(lk - k) > 20)
    dudas.push(`en la foto el tablero marca ${Math.round(lk).toLocaleString("es-MX")} km, pero escribió ${Math.round(k).toLocaleString("es-MX")}`);
  return dudas;
}
