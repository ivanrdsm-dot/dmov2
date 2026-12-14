/* CORTE OPERATIVO, CHECKLIST E INDICADORES · solo con registros del sistema.
   Si algo no está registrado se dice "sin registro" y qué falta; nunca se supone que alguien trabajó.
   Los indicadores son neutrales: "tiempo fuera del rango esperado" con los registros que lo explican,
   nunca un calificativo sobre la persona. Lógica pura; probada en corteOperativo.test.ts. */

import { vigenteEn, terminoAntesDe, diaDelViaje, etiquetaViaje, diasDelServicio, finServicio } from "./functions/lib/fechasServicio.js";
export const ms = (v: unknown): number | null => {
  const x = v && typeof (v as any).toMillis === "function" ? (v as any).toMillis() : v && typeof (v as any).seconds === "number" ? (v as any).seconds * 1000 : Number(v);
  return Number.isFinite(x) && (x as number) > 0 ? (x as number) : null;
};
const normPlaca = (p: unknown) => String(p ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const FINALES = ["Entregada", "Completada", "Cerrada", "Facturada", "Cobrada"];
export const vivo = (c: any) => !c?.baja && c?.activo !== false && c?.status !== "Inactivo" && !c?.prueba;
const inicioDe = (s: any) => ms(s?.estadoTs?.["En ruta"]);
const finDe = (s: any) => s?.cierreManual ? null : FINALES.map(e => ms(s?.estadoTs?.[e])).find(Boolean) ?? null;   // cierre manual: sin hora real de fin
const delChofer = (s: any, id: string) => s?.choferId === id || s?.segundoChoferId === id;

export type EstadoChofer = "pendiente" | "en ruta" | "ruta completada" | "incidencia" | "sin actividad";
export interface RutaCorte { id: string; folio: string; cliente: string; placa: string; estado: string; fecha: string; viaje: string; deOtroDia: boolean; inicioMs: number | null; finMs: number | null; minutos: number | null; enCurso: boolean; incidencias: number; ubicacionPendiente: boolean; }
export interface FilaCorte {
  id: string; nombre: string; placas: string[]; estado: EstadoChofer;
  checkInMs: number | null; checkOutMs: number | null; tardeMin: number;
  asignadas: number; iniciadas: number; completadas: number; rutas: RutaCorte[];
  minutosEnRuta: number; pendientesCorregir: string[]; faltan: string[]; motivoSinRuta: string;
}

/** Corte del día por chofer. `paradasPorServicio` (opcional) = { servicioId: paradas[] } para contar incidencias y ubicaciones pendientes. */
export function corteDelDia({ dia, ahoraMs, choferes = [], jornadas = [], servicios = [], sinRuta = [], paradasPorServicio = {} }:
  { dia: string; ahoraMs: number; choferes: any[]; jornadas: any[]; servicios: any[]; sinRuta?: any[]; paradasPorServicio?: Record<string, any[]> }){
  const esHoy = new Date(ahoraMs - 6 * 3600000).toISOString().slice(0, 10) === dia;
  const delDia = servicios.filter(s => s.estado !== "Cancelada" && !s.historico && !s.eliminado && (vigenteEn(s, dia) || (esHoy && s.estado === "En ruta")))
    .filter((s, i, xs) => xs.findIndex(x => x.id === s.id) === i);
  const filas: FilaCorte[] = choferes.filter(vivo).map(c => {
    const j = jornadas.find(x => x.choferId === c.id && (x.fecha === dia || !x.fecha));
    const suyas = delDia.filter(s => delChofer(s, c.id));
    const rutas: RutaCorte[] = suyas.map(s => {
      const ini = inicioDe(s), fin = finDe(s), ps = paradasPorServicio[s.id] || [];
      const enCurso = s.estado === "En ruta", deOtroDia = terminoAntesDe(s, dia);   // ruta de un día anterior que sigue abierta
      const diaN = diaDelViaje(s, dia), posterior = !!diaN && diaN.n > 1;   // viaje de varios días: del 2º día en adelante no se mide el tiempo del día
      const incid = Number(s.paradasConProblema) || ps.filter(p => p.estado === "Incidencia").length;
      return { id: s.id, folio: String(s.folio || s.id), cliente: String(s.empresa || ""), placa: normPlaca(s.unidadPlaca), estado: String(s.estado || ""), fecha: String(s.fechaServicio || ""), viaje: etiquetaViaje(s, dia), deOtroDia,
        inicioMs: ini, finMs: fin, minutos: ini && !deOtroDia && !posterior ? Math.max(0, Math.round(((fin ?? (enCurso && esHoy ? ahoraMs : ini)) - ini) / 60000)) : null, enCurso, incidencias: incid,
        ubicacionPendiente: ps.some(p => p.ubicacionPendiente === true) };
    }).sort((a, b) => (a.inicioMs ?? 9e15) - (b.inicioMs ?? 9e15));
    const checkInMs = ms(j?.checkInEn), checkOutMs = ms(j?.checkOutEn);
    const placas = [...new Set([normPlaca(j?.unidadPlaca), ...rutas.map(r => r.placa)].filter(Boolean))];
    const iniciadas = rutas.filter(r => r.inicioMs).length, completadas = rutas.filter(r => FINALES.includes(r.estado)).length;
    const pendientesCorregir = [
      ...(j?.ubicacionPendiente ? ["Entrada con ubicación pendiente de validar"] : []),
      ...(j?.ubicacionSalidaPendiente ? ["Salida con ubicación pendiente de validar"] : []),
      ...rutas.filter(r => r.ubicacionPendiente).map(r => `${r.folio}: entrega con ubicación pendiente de validar`),
      ...(Array.isArray(j?.dudas) ? j.dudas.filter((d: string) => !/\b\d{1,3}(,\d{3}){2,}\s*km/.test(String(d))).map((d: string) => "Entrada: " + d) : []),
      ...(j?.salioConRutaPendiente ? ["Registró su salida con una ruta sin terminar"] : []),
      ...rutas.filter(r => r.deOtroDia).map(r => `${r.folio}: ruta del ${r.fecha} sigue abierta (sin registro de cierre)`),
    ];
    const sr = sinRuta.find(x => x.choferId === c.id && x.fecha === dia);
    /* Qué falta para completar el corte (sin suponer nada). */
    const faltan = [
      ...(!checkInMs && (rutas.length || !sr) ? ["check-in: sin registro"] : []),
      ...(checkInMs && !checkOutMs && !rutas.some(r => r.enCurso && !r.deOtroDia) && (!esHoy || ahoraMs >= Date.parse(`${dia}T17:30:00-06:00`)) ? ["check-out: sin registro"] : []),
      ...rutas.filter(r => !r.inicioMs).map(r => `${r.folio}: sin registro de inicio`),
      ...rutas.filter(r => r.inicioMs && !r.finMs && !r.enCurso).map(r => `${r.folio}: sin registro de cierre`),
      ...(!rutas.length && !sr ? ["ruta o motivo del día: sin registro"] : []),
    ];
    const estado: EstadoChofer = rutas.some(r => r.incidencias > 0) || pendientesCorregir.length ? "incidencia"
      : rutas.some(r => r.enCurso && !r.deOtroDia) ? "en ruta"
      : rutas.length && completadas === rutas.length ? "ruta completada"
      : !checkInMs && !rutas.length ? "sin actividad" : "pendiente";
    return { id: c.id, nombre: String(c.nombre || c.id), placas, estado, checkInMs, checkOutMs, tardeMin: Number(j?.tardeMin) || 0,
      asignadas: rutas.length, iniciadas, completadas, rutas, minutosEnRuta: rutas.reduce((t, r) => t + (r.minutos || 0), 0), pendientesCorregir, faltan,
      motivoSinRuta: sr ? String(sr.motivoTexto || sr.motivo || "") : "" };
  });
  const orden: Record<EstadoChofer, number> = { incidencia: 0, pendiente: 1, "en ruta": 2, "ruta completada": 3, "sin actividad": 4 };
  filas.sort((a, b) => orden[a.estado] - orden[b.estado] || a.nombre.localeCompare(b.nombre));
  return filas;
}

export interface PuntoChecklist { clave: string; titulo: string; hechos: number; total: number; urgente: boolean; detalle: string[]; }
/** Checklist del día: lo que hay que revisar, con lo urgente primero. `revisionAdmin` = alertas abiertas que debe ver el director. */
export function checklistDelDia(filas: FilaCorte[], { esHoy = true, revisionAdmin = [] as string[] } = {}): PuntoChecklist[] {
  const prog = filas.filter(f => f.asignadas > 0 || f.checkInMs);
  /* Una ruta con dos choferes cuenta una sola vez (se muestran los dos nombres). */
  const rutas = Object.values(filas.flatMap(f => f.rutas.map(r => ({ ...r, chofer: f.nombre })))
    .reduce((o: Record<string, any>, r) => { o[r.id] = o[r.id] ? { ...o[r.id], chofer: o[r.id].chofer + " y " + r.chofer } : r; return o; }, {})) as (RutaCorte & { chofer: string })[];
  const sinIniciar = rutas.filter(r => !r.inicioMs), enCurso = rutas.filter(r => r.enCurso), hechas = rutas.filter(r => FINALES.includes(r.estado));
  const sinCheckIn = prog.filter(f => !f.checkInMs), sinCheckOut = prog.filter(f => f.checkInMs && !f.checkOutMs && !f.rutas.some(r => r.enCurso));
  const captura = filas.flatMap(f => f.pendientesCorregir.map(p => `${f.nombre}: ${p}`));
  const puntos: PuntoChecklist[] = [
    { clave: "programados", titulo: "Choferes programados (con ruta o con entrada)", hechos: prog.length, total: filas.length, urgente: false, detalle: filas.filter(f => !prog.includes(f)).map(f => `${f.nombre}: ${f.motivoSinRuta || "sin ruta ni motivo registrado"}`) },
    { clave: "checkin", titulo: "Check-in registrado", hechos: prog.length - sinCheckIn.length, total: prog.length, urgente: sinCheckIn.length > 0, detalle: sinCheckIn.map(f => `${f.nombre}: sin registro de entrada`) },
    { clave: "rutas", titulo: "Rutas iniciadas", hechos: rutas.length - sinIniciar.length, total: rutas.length, urgente: sinIniciar.length > 0 && esHoy, detalle: sinIniciar.map(r => `${r.folio} (${r.chofer}): sin iniciar`) },
    { clave: "en_curso", titulo: "Rutas en curso", hechos: enCurso.length, total: rutas.length, urgente: false, detalle: enCurso.map(r => `${r.folio} (${r.chofer}): en ruta${r.minutos != null ? " desde hace " + r.minutos + " min" : ""}`) },
    { clave: "completadas", titulo: "Rutas completadas", hechos: hechas.length, total: rutas.length, urgente: false, detalle: [] },
    { clave: "checkout", titulo: "Check-out registrado", hechos: prog.filter(f => f.checkOutMs).length, total: prog.length, urgente: !esHoy && sinCheckOut.length > 0, detalle: sinCheckOut.map(f => `${f.nombre}: sin registro de salida`) },
    { clave: "captura", titulo: "Incidencias de ubicación o captura", hechos: captura.length ? 0 : 1, total: 1, urgente: captura.length > 0, detalle: captura },
    { clave: "admin", titulo: "Registros que requieren revisión del director", hechos: revisionAdmin.length ? 0 : 1, total: 1, urgente: revisionAdmin.length > 0, detalle: revisionAdmin },
  ];
  return puntos.sort((a, b) => Number(b.urgente) - Number(a.urgente));
}

/* ── Indicadores del periodo ───────────────────────────────────────────── */
export const mediana = (xs: number[]) => { const v = xs.filter(Number.isFinite).sort((a, b) => a - b); if(!v.length) return null; const m = Math.floor(v.length / 2); return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2); };
export const promedio = (xs: number[]) => { const v = xs.filter(Number.isFinite); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
const pct = (a: number, b: number) => b > 0 ? Math.round(a * 1000 / b) / 10 : null;
const cuartil = (v: number[], q: number) => { const s = [...v].sort((a, b) => a - b); if(!s.length) return null; const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const fechaMs = (t: number) => new Date(t - 6 * 3600000).toISOString().slice(0, 10);

export interface Indicador { clave: string; nombre: string; valor: number | null; unidad: string; definicion: string; base: string; }
/** Indicadores de un periodo [desde, hasta] (fechas YYYY-MM-DD). Cada uno dice cómo se calcula y sobre cuántos registros. */
export function indicadores({ desde, hasta, choferes = [], jornadas = [], servicios = [], hoy = fechaMs(Date.now()) }: { desde: string; hasta: string; choferes: any[]; jornadas: any[]; servicios: any[]; hoy?: string }){
  const ids = new Set(choferes.filter(vivo).map(c => c.id));
  const enPeriodo = (f: unknown) => typeof f === "string" && f >= desde && f <= hasta;
  const srv = servicios.filter(s => diasDelServicio(s).some(enPeriodo) && !s.historico && !s.eliminado && (ids.has(s.choferId) || ids.has(s.segundoChoferId)));
  /* Lo de hoy que sigue en curso todavía no cuenta como "no completado". */
  const vigentes = srv.filter(s => s.estado !== "Cancelada" && !(finServicio(s) >= hoy && !FINALES.includes(s.estado))), canceladas = srv.filter(s => s.estado === "Cancelada");
  const completas = vigentes.filter(s => FINALES.includes(s.estado));
  const jor = jornadas.filter(j => enPeriodo(j.fecha) && ids.has(j.choferId));
  const cerrables = jor.filter(j => ms(j.checkInEn) && (ms(j.checkOutEn) || j.fecha < hoy));   // la jornada de hoy abierta aún no debe check-out
  const conHora = jor.filter(j => ms(j.checkInEn) && typeof j.llegoTarde === "boolean");     // puntualidad: solo entradas con hora esperada registrada
  /* Días-chofer programados: un día en que el chofer tuvo al menos una ruta asignada. */
  const programados = new Set(vigentes.flatMap(s => [s.choferId, s.segundoChoferId].filter(x => ids.has(x)).flatMap(x => diasDelServicio(s).filter(enPeriodo).map(d => `${x}|${d}`))));
  const conCheckIn = [...programados].filter(k => jor.some(j => `${j.choferId}|${j.fecha}` === k && ms(j.checkInEn)));
  const conCheckOut = cerrables.filter(j => ms(j.checkOutEn));
  const dur = completas.map(s => { const a = inicioDe(s), b = finDe(s); return a && b && b > a ? Math.round((b - a) / 60000) : NaN; }).filter(Number.isFinite);
  /* Por chofer y día: check-in → primera ruta, tiempo entre rutas y última ruta → check-out. */
  const aInicio: number[] = [], entre: number[] = [], aCierre: number[] = [];
  for(const j of jor){
    const ini = ms(j.checkInEn), out = ms(j.checkOutEn);
    const rs = vigentes.filter(s => delChofer(s, j.choferId) && vigenteEn(s, j.fecha) && inicioDe(s)).sort((a, b) => inicioDe(a)! - inicioDe(b)!);
    if(ini && rs.length) aInicio.push(Math.round((inicioDe(rs[0])! - ini) / 60000));
    for(let i = 1; i < rs.length; i++){ const f = finDe(rs[i - 1]), n = inicioDe(rs[i]); if(f && n && n >= f) entre.push(Math.round((n - f) / 60000)); }
    const ult = [...rs].reverse().find(s => finDe(s));
    if(out && ult && out >= finDe(ult)!) aCierre.push(Math.round((out - finDe(ult)!) / 60000));
  }
  const conIncidencia = completas.filter(s => Number(s.paradasConProblema) > 0 || s.sinEntregas === true);
  const puntuales = jor.filter(j => ms(j.checkInEn) && j.llegoTarde === false);
  const incompletos = jor.filter(j => !ms(j.checkOutEn) && j.fecha < hasta).length + jor.filter(j => j.ubicacionPendiente || j.ubicacionSalidaPendiente).length;
  const corregidos = jor.filter(j => j.ubicacionReintentoEntrada || j.ubicacionReintentoSalida).length;
  const lista: Indicador[] = [
    { clave: "checkin", nombre: "Check-in completos", valor: pct(conCheckIn.length, programados.size), unidad: "%", definicion: "Días-chofer con ruta asignada que tienen check-in, entre todos los días-chofer con ruta asignada.", base: `${conCheckIn.length} de ${programados.size} días-chofer` },
    { clave: "checkout", nombre: "Check-out completos", valor: pct(conCheckOut.length, cerrables.length), unidad: "%", definicion: "Jornadas con check-out entre las jornadas con check-in (la de hoy cuenta hasta que se cierra).", base: `${conCheckOut.length} de ${cerrables.length} jornadas` },
    { clave: "completadas", nombre: "Rutas completadas", valor: pct(completas.length, vigentes.length), unidad: "%", definicion: "Rutas terminadas (entregadas o cerradas) entre las asignadas no canceladas; las de hoy en curso no cuentan todavía.", base: `${completas.length} de ${vigentes.length} rutas` },
    { clave: "promedio_ruta", nombre: "Tiempo promedio por ruta", valor: promedio(dur), unidad: "min", definicion: "De «En ruta» a «Entregada», en rutas completadas con las dos horas registradas.", base: `${dur.length} rutas` },
    { clave: "mediana_ruta", nombre: "Tiempo mediano por ruta", valor: mediana(dur), unidad: "min", definicion: "La mitad de las rutas tardó menos que esto (no lo mueven los casos extremos).", base: `${dur.length} rutas` },
    { clave: "total_ruta", nombre: "Tiempo total en ruta", valor: dur.reduce((a, b) => a + b, 0) || (dur.length ? 0 : null), unidad: "min", definicion: "Suma del tiempo de todas las rutas completadas del periodo.", base: `${dur.length} rutas` },
    { clave: "a_primera", nombre: "Check-in → primera ruta (mediana)", valor: mediana(aInicio), unidad: "min", definicion: "Del check-in al inicio de la primera ruta del día.", base: `${aInicio.length} días` },
    { clave: "entre_rutas", nombre: "Tiempo entre rutas (mediana)", valor: mediana(entre), unidad: "min", definicion: "Del cierre de una ruta al inicio de la siguiente, el mismo día.", base: `${entre.length} cambios de ruta` },
    { clave: "a_cierre", nombre: "Última ruta → check-out (mediana)", valor: mediana(aCierre), unidad: "min", definicion: "Del cierre de la última ruta al check-out.", base: `${aCierre.length} días` },
    { clave: "puntualidad", nombre: "Puntualidad de entrada", valor: pct(puntuales.length, conHora.length), unidad: "%", definicion: "Check-ins dentro de la hora de entrada más la tolerancia (solo los que tienen hora esperada registrada).", base: `${puntuales.length} de ${conHora.length} check-ins` },
    { clave: "cancelaciones", nombre: "Cancelaciones", valor: canceladas.length, unidad: "rutas", definicion: "Rutas canceladas del periodo.", base: `de ${srv.length} rutas` },
    { clave: "incidencias", nombre: "Rutas con incidencias", valor: pct(conIncidencia.length, completas.length), unidad: "%", definicion: "Rutas completadas con al menos una parada con problema o sin entregas.", base: `${conIncidencia.length} de ${completas.length} rutas` },
    { clave: "incompletos", nombre: "Registros incompletos", valor: incompletos, unidad: "registros", definicion: "Jornadas pasadas sin check-out + registros con ubicación pendiente de validar.", base: `${jor.length} jornadas` },
    { clave: "corregidos", nombre: "Registros corregidos", valor: corregidos, unidad: "registros", definicion: "Registros cuya ubicación se reintentó después.", base: `${jor.length} jornadas` },
  ];
  /* Por chofer y por tipo de ruta (local / foránea). */
  const porChofer = choferes.filter(vivo).map(c => {
    const rs = completas.filter(s => delChofer(s, c.id)), d = rs.map(s => { const a = inicioDe(s), b = finDe(s); return a && b && b > a ? Math.round((b - a) / 60000) : NaN; }).filter(Number.isFinite);
    return { id: c.id, nombre: String(c.nombre || c.id), asignadas: vigentes.filter(s => delChofer(s, c.id)).length, completadas: rs.length, minutosTotal: d.reduce((a, b) => a + b, 0), medianaMin: mediana(d),
      local: rs.filter(s => s.foraneo !== true).length, foranea: rs.filter(s => s.foraneo === true).length };
  }).filter(x => x.asignadas > 0);
  /* Tiempo fuera del rango esperado: por tipo de ruta, más allá del cuartil 3 + 1.5 veces el rango intercuartil (con al menos 6 rutas para comparar). */
  const fueraDeRango: { id: string; folio: string; chofer: string; minutos: number; limite: number; tipo: string; paradas: number | null; km: number | null; incidencias: number }[] = [];
  for(const tipo of ["local", "foránea"]){
    const rs = completas.filter(s => (s.foraneo === true) === (tipo === "foránea")).map(s => ({ s, m: (() => { const a = inicioDe(s), b = finDe(s); return a && b && b > a ? Math.round((b - a) / 60000) : NaN; })() })).filter(x => Number.isFinite(x.m));
    if(rs.length < 6) continue;
    const q1 = cuartil(rs.map(x => x.m), 0.25)!, q3 = cuartil(rs.map(x => x.m), 0.75)!, limite = Math.round(q3 + 1.5 * (q3 - q1));
    for(const x of rs) if(x.m > limite) fueraDeRango.push({ id: x.s.id, folio: String(x.s.folio || x.s.id), chofer: String(x.s.choferNombre || ""), minutos: x.m, limite, tipo,
      paradas: Number.isFinite(Number(x.s.paradasEntregadas)) ? Number(x.s.paradasEntregadas) + (Number(x.s.paradasConProblema) || 0) : null, km: Number(x.s.rutaKm) || null, incidencias: Number(x.s.paradasConProblema) || 0 });
  }
  return { lista, porChofer, fueraDeRango, rutas: vigentes.length };
}

/** Mismo número de días al inicio del mes anterior (periodos equivalentes): 1–N de este mes contra 1–N del anterior. */
export function periodoEquivalente(desde: string, hasta: string){
  const d = new Date(desde + "T12:00:00Z"), h = new Date(hasta + "T12:00:00Z");
  const a = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, d.getUTCDate(), 12));
  const dias = Math.round((h.getTime() - d.getTime()) / 86400000);
  const fin = new Date(a.getTime() + dias * 86400000);
  const ultimoMesAnterior = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0, 12));
  return { desde: a.toISOString().slice(0, 10), hasta: (fin > ultimoMesAnterior ? ultimoMesAnterior : fin).toISOString().slice(0, 10) };
}
/** Tendencia mensual: indicadores clave por mes (YYYY-MM). */
export function tendenciaMensual(meses: string[], datos: { choferes: any[]; jornadas: any[]; servicios: any[] }){
  return meses.map(m => {
    const desde = m + "-01", hasta = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const r = indicadores({ desde, hasta, ...datos });
    const v = (k: string) => r.lista.find(x => x.clave === k)?.valor ?? null;
    return { mes: m, rutas: r.rutas, completadas: v("completadas"), checkin: v("checkin"), checkout: v("checkout"), medianaRuta: v("mediana_ruta"), puntualidad: v("puntualidad"), incidencias: v("incidencias") };
  });
}
export { fechaMs };

/** Rutas de días anteriores que siguen abiertas (nunca salieron o no se cerraron), de la más vieja a la más nueva. */
export function rutasAtrasadas(servicios: any[], dia: string){
  return servicios.filter(s => ["Asignada", "En ruta"].includes(s.estado) && terminoAntesDe(s, dia) && !s.historico && !s.eliminado)
    .filter((s, i, xs) => xs.findIndex(x => x.id === s.id) === i)
    .sort((a, b) => String(a.fechaServicio).localeCompare(String(b.fechaServicio)) || String(a.folio).localeCompare(String(b.folio)));
}
