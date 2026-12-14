/* ═══════════════════════════════════════════════════════════════════════════
   CENTRO DE MANDO (tipo C5) · todo D en Movimiento en una sola pantalla, solo el director.
   - Choferes en vivo: señal del GPS, turno de hoy y rutas del día.
   - Oficina en vivo: lo que Ilse (y quien esté en oficina) hizo hoy, con hora.
   - Dinero del mes: facturado contra el punto de equilibrio, cobrado, por cobrar y vencido.
   - Gastos: el último mes con balanza real, por tipo.
   - Cosas raras: reglas fijas sobre los mismos datos. Marca para revisar; no acusa.
   Nada se inventa: si un dato no está, no se muestra como si estuviera.
   Lógica pura: sin Firebase. Probada en centroMando.test.js.
   ═══════════════════════════════════════════════════════════════════════════ */
import { vigenteEn, terminoAntesDe, etiquetaViaje } from "./functions/lib/fechasServicio.js";
import { porFacturar, avisoPorFacturar } from "./functions/lib/porFacturar.js";
import { estadoSenal, type Senal } from "./despacho.ts";
import { antiguedadPendientes, cancelada, vencidasPorFecha, type Factura } from "./finanzas.ts";
import { ventasPorMes, gastosPorMes, puntoEquilibrio, oficinaYFinanciero, cierreParaMes, NOMBRE_TIPO, type Gasto } from "./informeSocios.ts";

type Doc = { id?: string; [k: string]: any };
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const t = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Milisegundos de cualquier fecha que guarda el sistema (Timestamp, {seconds}, número o texto ISO). */
export function ms(v: any): number | null {
  if(v === null || v === undefined || v === "") return null;
  if(typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  if(typeof v?.toMillis === "function") return v.toMillis();
  if(typeof v?.seconds === "number") return v.seconds * 1000;
  if(typeof v === "string"){ const p = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(v) || v.length <= 10 ? v : v + "-06:00"); return Number.isFinite(p) ? p : null; }
  return null;
}
/** Fecha YYYY-MM-DD en Ciudad de México. */
export const diaCDMX = (m: number) => new Date(m - 6 * 3600000).toISOString().slice(0, 10);
const horaCDMX = (m: number) => Number(new Date(m - 6 * 3600000).toISOString().slice(11, 13));
const esPrueba = (c: Doc) => /prueba|🧪/i.test(t(c.nombre));
const activo = (c: Doc) => c.activo !== false && c.status !== "Inactivo" && !esPrueba(c);
const viva = (s: Doc) => t(s.estado) !== "Cancelada";

/* ─── CHOFERES EN VIVO ─────────────────────────────────────────────────────── */
export interface ChoferVivo {
  id: string; nombre: string; senal: Senal; minutos: number | null; lat: number | null; lng: number | null;
  turno: "Sin entrada" | "En turno" | "Salió"; entradaMs: number | null; tarde: number;
  rutasHoy: { id: string; folio: string; empresa: string; estado: string; viaje: string }[]; enRuta: string;
}
export function choferesEnVivo({ choferes, ubicaciones, servicios, jornadas, hoy, ahoraMs }:
  { choferes: Doc[]; ubicaciones: Record<string, Doc>; servicios: Doc[]; jornadas: Doc[]; hoy: string; ahoraMs: number }): ChoferVivo[] {
  return (choferes || []).filter(activo).map(c => {
    const id = t(c.id), u = ubicaciones?.[id], s = estadoSenal(u as any, ahoraMs);
    const j = (jornadas || []).find(x => t(x.choferId) === id && t(x.fecha) === hoy);
    const rutas = (servicios || []).filter(x => viva(x) && vigenteEn(x, hoy) && (t(x.choferId) === id || t(x.segundoChoferId) === id))
      .map(x => ({ id: t(x.id), folio: t(x.folio), empresa: t(x.empresa), estado: t(x.estado), viaje: etiquetaViaje(x, hoy) }));
    const turno = !j ? "Sin entrada" : t(j.estado) === "Cerrada" ? "Salió" : "En turno";
    return { id, nombre: t(c.nombre) || "Chofer", senal: s.senal, minutos: s.minutos,
      lat: Number.isFinite(Number(u?.lat)) && u?.lat !== null ? Number(u?.lat) : null, lng: Number.isFinite(Number(u?.lng)) && u?.lng !== null ? Number(u?.lng) : null,
      turno, entradaMs: ms(j?.checkInEn), tarde: j?.llegoTarde ? n(j.tardeMin) : 0,
      rutasHoy: rutas, enRuta: t(u?.servicioFolio) } as ChoferVivo;
  }).sort((a, b) => (b.rutasHoy.length > 0 ? 1 : 0) - (a.rutasHoy.length > 0 ? 1 : 0) || a.nombre.localeCompare(b.nombre));
}

/* ─── OFICINA EN VIVO ──────────────────────────────────────────────────────── */
export interface Evento { ms: number; persona: string; que: string; detalle: string }
export interface PersonaOficina { nombre: string; entradaMs: number | null; salidaMs: number | null; tarde: number; ultimaMs: number | null; eventos: Evento[] }
const esSistema = (s: string) => !s || /sistema|conector|vigilante/i.test(s);
export function oficinaEnVivo({ oficina, servicios, puntos, cotizaciones, bitacora = [], hoy }:
  { oficina: Doc[]; servicios: Doc[]; puntos: Doc[]; cotizaciones: Doc[]; bitacora?: Doc[]; hoy: string }): PersonaOficina[] {
  const ev: Evento[] = [], hoyDe = (v: any) => { const m = ms(v); return m && diaCDMX(m) === hoy ? m : null; };
  /* La bitácora (lo que el servidor registró: quién creó, editó o borró qué) es la fuente principal.
     Lo que ya está en la bitácora no se vuelve a contar desde los documentos. */
  const yaEnBitacora = new Set<string>();
  for(const b of bitacora || []){
    const m = hoyDe(b.ts), quien = t(b.quien); if(!m || esSistema(quien)) continue;
    if(b.accion === "crear") yaEnBitacora.add(`${t(b.coleccion)}:${t(b.docId)}`);
    ev.push({ ms: m, persona: quien, que: t(b.resumen) || `${t(b.accion)} ${t(b.tipo)} ${t(b.folio)}`, detalle: "" });
  }
  const contado = (col: string, id: unknown) => yaEnBitacora.has(`${col}:${t(id)}`);
  for(const a of oficina || []){
    if(t(a.fecha) !== hoy) continue;
    const e = ms(a.checkInEn); if(e) ev.push({ ms: e, persona: t(a.nombre), que: "Registró su entrada", detalle: a.llegoTarde ? `${n(a.tardeMin)} min tarde` : "a tiempo" });
    const s = ms(a.checkOutEn); if(s) ev.push({ ms: s, persona: t(a.nombre), que: "Registró su salida", detalle: "" });
  }
  for(const s of servicios || []){
    const quien = t(s.creadoPorNombre); if(esSistema(quien)) continue;
    const c = hoyDe(s.creadoEn); if(c && !contado("servicios", s.id)) ev.push({ ms: c, persona: quien, que: `Dio de alta ${t(s.folio)}`, detalle: [t(s.empresa), t(s.fechaServicio) !== hoy ? "para el " + t(s.fechaServicio) : ""].filter(Boolean).join(" · ") });
    const r = hoyDe(s.rutaArmadaEn); if(r) ev.push({ ms: r, persona: quien, que: `Armó la ruta de ${t(s.folio)}`, detalle: [t(s.choferNombre), t(s.unidadPlaca)].filter(Boolean).join(" · ") });
  }
  for(const p of puntos || []){
    const quien = t(p.actualizadoPor) || t(p.creadoPorNombre); if(esSistema(quien)) continue;
    const c = hoyDe(p.creadoEn); if(c && !contado("puntos_entrega", p.id)) ev.push({ ms: c, persona: quien, que: "Agregó un lugar", detalle: t(p.nombre) });
  }
  for(const q of cotizaciones || []){
    const quien = t(q.solicitante); const c = hoyDe(q.creadoEn);
    if(c && t(q.origen) === "ruta_asignada" && !esSistema(quien) && !contado("cotizaciones_logistica", q.id)) ev.push({ ms: c, persona: quien, que: `Generó la cotización ${t(q.folio)}`, detalle: t(q.empresa) });
  }
  const personas: Record<string, PersonaOficina> = {};
  for(const e of ev){
    const k = e.persona.split(" ")[0].toLowerCase(); if(!k) continue;
    const p = personas[k] ||= { nombre: e.persona.split(" ")[0], entradaMs: null, salidaMs: null, tarde: 0, ultimaMs: null, eventos: [] };
    p.eventos.push(e); p.ultimaMs = Math.max(p.ultimaMs || 0, e.ms);
  }
  for(const a of oficina || []){
    if(t(a.fecha) !== hoy) continue; const p = personas[t(a.nombre).split(" ")[0].toLowerCase()]; if(!p) continue;
    p.entradaMs = ms(a.checkInEn); p.salidaMs = ms(a.checkOutEn); p.tarde = a.llegoTarde ? n(a.tardeMin) : 0;
  }
  return Object.values(personas).map(p => ({ ...p, eventos: p.eventos.sort((a, b) => b.ms - a.ms) })).sort((a, b) => (b.ultimaMs || 0) - (a.ultimaMs || 0));
}

/* ─── DINERO DEL MES ───────────────────────────────────────────────────────── */
export function dineroDelMes({ facturas, gastos, cierres, balanzas, cotizaciones, servicios, hoy }:
  { facturas: Factura[]; gastos: Gasto[]; cierres: Doc[]; balanzas: Doc[]; cotizaciones: Doc[]; servicios: Doc[]; hoy: string }) {
  const anio = Number(hoy.slice(0, 4)), mes = Number(hoy.slice(5, 7)) - 1, claveMes = hoy.slice(0, 7);
  const ventas = ventasPorMes(facturas, anio), g = gastosPorMes(gastos, anio);
  /* Último mes con gasto real (balanza del despacho): de ahí sale el punto de equilibrio y el desglose,
     igual que en el informe a socios de ese mes, para que los números siempre coincidan. */
  let mesGasto = -1; for(let i = mes; i >= 0; i--) if(g[i]?.real){ mesGasto = i; break; }
  const mesPE = mesGasto >= 0 ? mesGasto : mes;
  const balanza = (balanzas || []).find(b => t(b.id) === `${anio}-${String(mesPE + 1).padStart(2, "0")}`) || null;
  const oficina = oficinaYFinanciero(balanza, cierreParaMes(cierres as any, anio, mesPE).cierre);
  const pe = puntoEquilibrio(ventas, g, mesPE, oficina);
  const cob = antiguedadPendientes(facturas, hoy);
  const porCobrar = r2(cob.tramos.reduce((s, x) => s + x.total, 0)), vencido60 = r2(cob.tramos.slice(2).reduce((s, x) => s + x.total, 0));
  const vivas = (facturas || []).filter(f => !cancelada(f));
  const cobradoMes = r2(vivas.filter(f => t(f.fechaPago).slice(0, 7) === claveMes).reduce((s, f) => s + n(f.total), 0));
  const cobradoHoy = r2(vivas.filter(f => t(f.fechaPago).slice(0, 10) === hoy).reduce((s, f) => s + n(f.total), 0));
  /* Lo vendido en servicios del mes (precio aprobado de su cotización), aunque todavía no se facture. */
  const delMes = new Set((servicios || []).filter(s => viva(s) && t(s.fechaServicio).slice(0, 7) === claveMes).map(s => t(s.id)));
  const cotMes = (cotizaciones || []).filter(q => delMes.has(t(q.servicioId)) && t(q.estado) !== "Cancelada" && t(q.estado) !== "Rechazada");
  const vendidoServicios = r2(cotMes.reduce((s, q) => s + n(q.precioAprobado), 0));
  const sinPrecio = cotMes.filter(q => !n(q.precioAprobado)).length;
  const porTipo = mesGasto >= 0 ? Object.entries(g[mesGasto].porTipo).map(([k, v]) => ({ tipo: k, nombre: NOMBRE_TIPO[k] || k, total: r2(n(v)) })).filter(x => x.total > 0).sort((a, b) => b.total - a.total) : [];
  const diasMes = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate(), dia = Number(hoy.slice(8, 10));
  return { anio, mes, ventas, ventaMes: ventas[mes], vendidoServicios, sinPrecio, serviciosMes: delMes.size,
    equilibrio: pe.equilibrio, meta100: pe.meta100, equilibrioSinFletes: pe.equilibrioSinFletes, fijos: pe.fijos, mesPE, avance: pe.equilibrio ? ventas[mes] / pe.equilibrio : null,
    avanceServicios: pe.equilibrio ? vendidoServicios / pe.equilibrio : null, diaDelMes: dia, diasMes,
    porCobrar, vencido60, cobradoMes, cobradoHoy, tramos: cob.tramos, vencidas: cob.lista.filter(x => (x.dias ?? 0) > 60),
    mesGasto, gastoMesReal: mesGasto >= 0 ? g[mesGasto].total : 0, porTipo, gastosMeses: g };
}
export type Dinero = ReturnType<typeof dineroDelMes>;

/* ─── COSAS RARAS ──────────────────────────────────────────────────────────── */
export interface Rara { nivel: "rojo" | "ambar"; grupo: "Choferes" | "Oficina" | "Dinero" | "Operación"; titulo: string; detalle: string; ir?: string; cuandoMs?: number | null }
const ALERTAS_CHOFER: Record<string, { titulo: string; nivel: "rojo" | "ambar" }> = {
  movimiento_sin_ruta: { titulo: "Unidad en movimiento sin ruta", nivel: "rojo" },
  velocidad_imposible: { titulo: "Velocidad imposible (posible GPS falso)", nivel: "rojo" },
  km_sin_explicar: { titulo: "Kilómetros sin explicar", nivel: "rojo" },
  km_no_coinciden: { titulo: "Los km del tablero no coinciden", nivel: "ambar" },
  unidad_no_coincide: { titulo: "La unidad no coincide con la asignada", nivel: "ambar" },
  checkin_dudoso: { titulo: "Entradas con dudas (foto, odómetro o lugar)", nivel: "ambar" },
  sos: { titulo: "SOS de un chofer", nivel: "rojo" },
  fuera_de_ruta: { titulo: "Chofer fuera de ruta", nivel: "rojo" },
  salida_con_ruta_pendiente: { titulo: "Salió con paradas pendientes", nivel: "ambar" },
  cierre_fuera_de_punto: { titulo: "Cerró una entrega lejos del punto", nivel: "ambar" },
  detenido: { titulo: "Chofer detenido mucho tiempo", nivel: "ambar" },
  sin_checkout: { titulo: "Choferes sin registrar salida", nivel: "ambar" },
  cara_no_coincide: { titulo: "La selfie no coincide con el chofer", nivel: "rojo" },
};
const conNombre = (a: Doc) => { const m = t(a.msg || a.message), q = t(a.choferNombre); return q && !m.toLowerCase().includes(q.toLowerCase().split(" ")[0]) ? (m ? `${q}: ${m}` : q) : m; };
const RUTA_ABIERTA = new Set(["Asignada", "En ruta", "En curso", "Programada", "Solicitud"]);

export function cosasRaras({ vivos, oficina, dinero, servicios, cotizaciones, solicitudes, alertasDirector, alertas, oficinaHoy, facturas, hoy, ahoraMs }:
  { vivos: ChoferVivo[]; oficina: PersonaOficina[]; dinero: Dinero | null; servicios: Doc[]; cotizaciones: Doc[]; solicitudes: Doc[];
    alertasDirector: Doc[]; alertas: Doc[]; oficinaHoy: Doc[]; facturas?: Doc[]; hoy: string; ahoraMs: number }): Rara[] {
  const r: Rara[] = [], hora = horaCDMX(ahoraMs), habil = new Date(hoy + "T12:00:00Z").getUTCDay() % 6 !== 0;
  /* Choferes */
  for(const c of vivos){
    const conRuta = c.rutasHoy.some(x => x.estado !== "Entregada");
    if(conRuta && c.turno !== "Salió" && hora >= 6 && hora < 22 && (c.senal === "sin señal" || c.senal === "nunca"))
      r.push({ nivel: "rojo", grupo: "Choferes", titulo: `${c.nombre} tiene ruta y no manda ubicación`, detalle: c.minutos === null ? "Nunca ha mandado ubicación" : `Última señal hace ${dur(c.minutos)}`, ir: "operacion" });
    if(c.turno === "En turno" && c.rutasHoy.length === 0)
      r.push({ nivel: "ambar", grupo: "Choferes", titulo: `${c.nombre} está en turno sin ruta asignada`, detalle: "Registró entrada pero no tiene servicio hoy", ir: "operacion" });
    if(conRuta && c.turno === "Sin entrada" && hora >= 9 && hora < 20)
      r.push({ nivel: "ambar", grupo: "Choferes", titulo: `${c.nombre} tiene ruta y no registró su entrada`, detalle: c.rutasHoy.map(x => x.folio).join(", "), ir: "operacion" });
  }
  for(const [col, lista] of [["director", alertasDirector], ["operacion", alertas]] as const){
    const porTipo: Record<string, Doc[]> = {};
    for(const a of lista || []){ if(a.atendida || a.informativa) continue; const k = t(a.type); if(ALERTAS_CHOFER[k]) (porTipo[k] ||= []).push(a); }
    for(const [k, xs] of Object.entries(porTipo)){
      const ult = xs.map(x => ({ x, m: ms(x.ts) || ms(x.createdAt) || 0 })).sort((a, b) => b.m - a.m)[0];
      r.push({ nivel: ALERTAS_CHOFER[k].nivel, grupo: "Choferes", titulo: `${ALERTAS_CHOFER[k].titulo}${xs.length > 1 ? ` (${xs.length})` : ""}`,
        detalle: conNombre(ult.x).slice(0, 160), cuandoMs: ult.m || null, ir: col === "director" ? "operacion" : "operacion" });
    }
  }
  /* Operación */
  const atoradas = (servicios || []).filter(s => RUTA_ABIERTA.has(t(s.estado)) && terminoAntesDe(s, hoy));
  if(atoradas.length) r.push({ nivel: "ambar", grupo: "Operación", titulo: `${atoradas.length} ruta${atoradas.length > 1 ? "s" : ""} de días pasados sin cerrar`,
    detalle: atoradas.slice(0, 6).map(s => `${t(s.folio)} (${t(s.fechaServicio).slice(5)})`).join(", "), ir: "servicios" });
  const sinCotizar = (servicios || []).filter(s => t(s.estado) === "Entregada" && !t(s.cotizacionId) && t(s.fechaServicio).slice(0, 7) === hoy.slice(0, 7));
  if(sinCotizar.length) r.push({ nivel: "ambar", grupo: "Dinero", titulo: `${sinCotizar.length} servicio${sinCotizar.length > 1 ? "s" : ""} entregado${sinCotizar.length > 1 ? "s" : ""} sin cotización`,
    detalle: "Sin cotización no se cobra: " + sinCotizar.slice(0, 6).map(s => t(s.folio)).join(", "), ir: "servicios" });
  const vencidas = vencidasPorFecha((facturas || []) as Factura[], [], hoy);
  if(vencidas.length) r.push({ nivel: "rojo", grupo: "Dinero", titulo: `${vencidas.length} factura${vencidas.length > 1 ? "s" : ""} vencida${vencidas.length > 1 ? "s" : ""} sin cobrar · ${fmt(vencidas.reduce((s2, v) => s2 + v.saldo, 0))}`,
    detalle: vencidas.slice(0, 5).map(v => `${v.folio} ${v.empresa} (${v.atraso} d)`).join(" · "), ir: "cobranza" });
  const sinFactura = avisoPorFacturar(porFacturar(servicios || [], facturas || [], hoy));
  if(sinFactura) r.push({ nivel: "rojo", grupo: "Dinero", titulo: sinFactura.titulo, detalle: sinFactura.detalle, ir: "facturas" });
  const porAprobar = (cotizaciones || []).filter(q => t(q.estado) === "Propuesta" && (ahoraMs - (ms(q.creadoEn) || ahoraMs)) > 12 * 3600000);
  if(porAprobar.length) r.push({ nivel: "ambar", grupo: "Dinero", titulo: `${porAprobar.length} cotizaci${porAprobar.length > 1 ? "ones" : "ón"} esperando tu precio`,
    detalle: porAprobar.slice(0, 6).map(q => `${t(q.folio)} ${t(q.empresa)}`).join(" · "), ir: "cotizaciones" });
  const sinResp = (solicitudes || []).filter(s => !s.primeraRespuestaEn && !["Descartada", "Respondida", "Convertida"].includes(t(s.estado)) && (ahoraMs - (ms(s.recibidaEn) || ahoraMs)) > 2 * 3600000);
  if(sinResp.length) r.push({ nivel: "ambar", grupo: "Oficina", titulo: `${sinResp.length} pedido${sinResp.length > 1 ? "s" : ""} sin respuesta de más de 2 horas`,
    detalle: sinResp.slice(0, 4).map(s => `${t(s.folio)} ${t(s.remitenteNombre)}`).join(" · "), ir: "solicitudes" });
  /* Oficina */
  const vinoHoy = (oficinaHoy || []).some(a => t(a.fecha) === hoy && ms(a.checkInEn));
  if(habil && hora >= 9 && hora < 19 && !vinoHoy) r.push({ nivel: "ambar", grupo: "Oficina", titulo: "Nadie de oficina ha registrado entrada hoy", detalle: "Ilse no ha hecho su check-in", ir: "operacion" });
  for(const p of oficina){
    if(p.entradaMs && !p.salidaMs && habil && hora >= 11 && hora < 19 && p.ultimaMs && ahoraMs - p.ultimaMs > 3 * 3600000)
      r.push({ nivel: "ambar", grupo: "Oficina", titulo: `${p.nombre} sin movimiento en el sistema desde hace ${dur(Math.round((ahoraMs - p.ultimaMs) / 60000))}`, detalle: "Está en turno pero no ha registrado nada nuevo", ir: "operacion" });
  }
  /* Dinero */
  if(dinero){
    if(dinero.vencido60 > 0) r.push({ nivel: "rojo", grupo: "Dinero", titulo: `${fmt(dinero.vencido60)} por cobrar con más de 60 días`,
      detalle: dinero.vencidas.slice(0, 5).map(v => `${v.folio} ${v.empresa}`).join(" · "), ir: "cobranza" });
    if(dinero.equilibrio && dinero.diaDelMes >= 20 && (dinero.avanceServicios ?? 0) < 0.6)
      r.push({ nivel: "ambar", grupo: "Dinero", titulo: `Vamos al ${Math.round((dinero.avanceServicios ?? 0) * 100)}% del punto de equilibrio`,
        detalle: `Día ${dinero.diaDelMes} de ${dinero.diasMes}: vendido en servicios ${fmt(dinero.vendidoServicios)} de ${fmt(dinero.equilibrio)}`, ir: "socios" });
    /* Gasto de un tipo que subió mucho contra su promedio. */
    const g = dinero.gastosMeses, m = dinero.mesGasto;
    if(m > 0){
      const prev = g.slice(0, m).filter(x => x.real);
      if(prev.length) for(const x of dinero.porTipo){
        const prom = prev.reduce((s, y) => s + n(y.porTipo[x.tipo]), 0) / prev.length;
        if(prom > 5000 && x.total > prom * 1.4) r.push({ nivel: "ambar", grupo: "Dinero", titulo: `${x.nombre} subió ${Math.round((x.total / prom - 1) * 100)}% contra su promedio`,
          detalle: `${fmt(x.total)} en el último mes con balanza contra ${fmt(prom)} de promedio`, ir: "viaticos" });
      }
    }
  }
  const orden = { rojo: 0, ambar: 1 };
  return r.sort((a, b) => orden[a.nivel] - orden[b.nivel] || (b.cuandoMs || 0) - (a.cuandoMs || 0));
}

export const fmt = (v: number) => "$" + Math.round(n(v)).toLocaleString("es-MX");
export const dur = (min: number) => min >= 1440 ? `${Math.round(min / 1440)} d` : min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? " " + (min % 60) + " min" : ""}` : `${min} min`;
