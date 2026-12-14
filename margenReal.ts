/* MARGEN REAL POR SERVICIO · lógica pura (solo el director lo ve).
   Ingreso: lo facturado (subtotal sin IVA de la factura ligada); si aún no hay factura, el precio cotizado.
   Costo real, de lo que ya registra el sistema:
   - Costos capturados en el servicio (flete externo, combustible, casetas, viáticos, maniobras, otro).
   - Gastos del chofer aprobados (gasolina, casetas, comida, hotel…) del día del servicio.
   - Horas del chofer (su jornada del día) × costo por hora que fija el director.
   Si un chofer tuvo varios servicios el mismo día, sus horas y gastos de ese día se reparten entre ellos.
   Nada se inventa: lo que falta se dice ("sin jornada", "sin costo por hora", "sin precio"). */
import { diasDelServicio } from "./functions/lib/fechasServicio.js";
import { ESTADOS_TERMINADOS } from "./functions/lib/porFacturar.js";

type Doc = Record<string, any>;
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r2 = (x: number) => Math.round(x * 100) / 100;
const t = (v: unknown) => String(v ?? "").trim();
const msDe = (v: any): number => v == null ? 0 : typeof v === "number" ? v : typeof v.toMillis === "function" ? v.toMillis() : v._seconds != null ? v._seconds * 1000 : v.seconds != null ? v.seconds * 1000 : Date.parse(String(v)) || 0;
/** Fecha AAAA-MM-DD en Ciudad de México. */
export const fechaCdmx = (ms: number) => ms ? new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" }) : "";

export const RUBROS = ["flete", "gasolina", "casetas", "viaticos", "maniobras", "chofer", "otros"] as const;
export type Rubro = typeof RUBROS[number];
export const NOMBRE_RUBRO: Record<Rubro, string> = { flete: "Flete subcontratado", gasolina: "Gasolina", casetas: "Casetas", viaticos: "Viáticos", maniobras: "Maniobras", chofer: "Chofer (horas)", otros: "Otros" };

/** Concepto capturado en el servicio → rubro. */
const RUBRO_CONCEPTO: Record<string, Rubro> = { "Proveedor / flete externo": "flete", "Combustible": "gasolina", "Casetas": "casetas", "Viáticos": "viaticos", "Ayudantes / maniobra": "maniobras", "Chofer": "chofer", "Otro": "otros" };
/** Tipo de gasto del chofer → rubro. */
const RUBRO_GASTO: Record<string, Rubro> = { gasolina: "gasolina", caseta: "casetas", comida: "viaticos", hotel: "viaticos", refaccion: "otros", otro: "otros" };
const GASTO_CUENTA = new Set(["aprobado", "reembolsado"]);

export interface MargenServicio {
  id: string; folio: string; empresa: string; fecha: string; mes: string;
  ingreso: number | null; fuenteIngreso: "facturado" | "cotizado" | null;
  rubros: Record<Rubro, number>; horasChofer: number; costo: number;
  margen: number | null; margenPct: number | null; faltan: string[]; gastosPendientes: number;
}

/**
 * @param costoHora  costo por hora del chofer (sueldo + cargas). null = aún no lo fija el director.
 */
export function margenesReales({ servicios, precios, facturas, jornadas, gastos, costoHora }:
  { servicios: Doc[]; precios: Record<string, Doc>; facturas: Doc[]; jornadas: Doc[]; gastos: Doc[]; costoHora: number | null }): MargenServicio[] {
  const vivos = (servicios || []).filter(s => !s.historico && s.estado !== "Cancelada");
  const terminados = vivos.filter(s => ESTADOS_TERMINADOS.includes(s.estado));
  /* Servicios de cada chofer por día (todos los no cancelados: también cuentan para repartir). */
  const choferesDe = (s: Doc) => [t(s.choferId), t(s.segundoChoferId)].filter(Boolean);
  const porChoferDia = new Map<string, number>();
  for(const s of vivos) for(const d of diasDelServicio(s)) for(const c of choferesDe(s)) porChoferDia.set(c + "|" + d, (porChoferDia.get(c + "|" + d) || 0) + 1);
  /* Horas trabajadas por chofer y día (jornadas cerradas). */
  const horas = new Map<string, number>(), jornadaPorId = new Map<string, Doc>();
  for(const j of jornadas || []){
    if(j.id) jornadaPorId.set(j.id, j);
    const k = t(j.choferId) + "|" + t(j.fecha), h = num(j.horasTrabajadas);
    if(h > 0) horas.set(k, (horas.get(k) || 0) + h);
  }
  /* Gastos del chofer aprobados por chofer y día (el día de su jornada; si no, el del ticket). */
  const gastosDia = new Map<string, Partial<Record<Rubro, number>>>(), pendientesDia = new Map<string, number>();
  for(const g of gastos || []){
    const j = g.jornadaId ? jornadaPorId.get(g.jornadaId) : null;
    const k = t(g.choferId) + "|" + (t(j?.fecha) || fechaCdmx(msDe(g.fechaTs || g.createdAt)));
    const m = num(g.monto);
    if(!(m > 0)) continue;
    if(GASTO_CUENTA.has(t(g.estado))){
      const x = gastosDia.get(k) || {}, rb = RUBRO_GASTO[t(g.tipo)] || "otros";
      x[rb] = r2((x[rb] || 0) + m); gastosDia.set(k, x);
    } else if(t(g.estado) === "pendiente") pendientesDia.set(k, r2((pendientesDia.get(k) || 0) + m));
  }
  const facturaPorId = new Map((facturas || []).map(f => [f.id, f]));
  return terminados.map(s => {
    const p = precios?.[s.id] || {};
    const rubros = Object.fromEntries(RUBROS.map(r => [r, 0])) as Record<Rubro, number>;
    const faltan: string[] = [];
    for(const [concepto, monto] of Object.entries(p.costosPorConcepto || {})) rubros[RUBRO_CONCEPTO[concepto] || "otros"] += num(monto);
    let horasChofer = 0, sinJornada = 0, gastosPendientes = 0;
    for(const d of diasDelServicio(s)) for(const c of choferesDe(s)){
      const k = c + "|" + d, entre = porChoferDia.get(k) || 1;
      const h = horas.get(k);
      if(h) horasChofer += h / entre; else sinJornada++;
      for(const [rb, m] of Object.entries(gastosDia.get(k) || {})) rubros[rb as Rubro] += (m as number) / entre;
      gastosPendientes += (pendientesDia.get(k) || 0) / entre;
    }
    horasChofer = Math.round(horasChofer * 10) / 10;
    if(horasChofer > 0){ if(costoHora != null && costoHora > 0) rubros.chofer += horasChofer * costoHora; else faltan.push("sin costo por hora"); }
    if(sinJornada) faltan.push(sinJornada === 1 ? "un día sin jornada del chofer" : `${sinJornada} días sin jornada del chofer`);
    for(const r of RUBROS) rubros[r] = r2(rubros[r]);
    const f = s.facturaId ? facturaPorId.get(s.facturaId) : null;
    const facturado = f && f.status !== "Cancelada" && num(f.subtotal) > 0 ? num(f.subtotal) : null;
    const cotizado = num(p.precio) > 0 ? num(p.precio) : null;
    const ingreso = facturado ?? cotizado;
    if(ingreso == null) faltan.push("sin precio");
    const costo = r2(RUBROS.reduce((a, r) => a + rubros[r], 0));
    /* Sin ningún costo registrado no hay "100 % de margen": hay costos pendientes. */
    if(!(costo > 0)) faltan.push("sin costos registrados");
    const margen = ingreso != null && costo > 0 ? r2(ingreso - costo) : null;
    return { id: s.id, folio: t(s.folio), empresa: t(s.empresa) || "Sin cliente", fecha: t(s.fechaServicio), mes: t(s.fechaServicio).slice(0, 7),
      ingreso, fuenteIngreso: facturado != null ? "facturado" : cotizado != null ? "cotizado" : null,
      rubros, horasChofer, costo, margen, margenPct: margen != null && ingreso ? Math.round(margen / ingreso * 1000) / 10 : null,
      faltan, gastosPendientes: r2(gastosPendientes) };
  }).sort((a, b) => b.fecha.localeCompare(a.fecha) || a.folio.localeCompare(b.folio));
}

export interface GrupoMargen { cliente: string; mes: string; n: number; conMargen: number; ingreso: number; costo: number; margen: number; margenPct: number | null; incompletos: number; rubros: Record<Rubro, number>; }
/** "Scj", "SCJ " y "scj" son el mismo cliente. */
export const claveCliente = (s: string) => t(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").toUpperCase();
/** Por cliente y mes. Solo suma servicios con margen medible (ingreso y costos); los demás se cuentan como incompletos. */
export function margenPorClienteMes(filas: MargenServicio[]): GrupoMargen[] {
  const m = new Map<string, GrupoMargen>(), nombres = new Map<string, Map<string, number>>();
  for(const f of filas){
    const c = claveCliente(f.empresa), k = c + "|" + f.mes;
    const vs = nombres.get(c) || new Map(); vs.set(f.empresa, (vs.get(f.empresa) || 0) + 1); nombres.set(c, vs);
    const g = m.get(k) || { cliente: c, mes: f.mes, n: 0, conMargen: 0, ingreso: 0, costo: 0, margen: 0, margenPct: null, incompletos: 0, rubros: Object.fromEntries(RUBROS.map(r => [r, 0])) as Record<Rubro, number> };
    g.n++;
    if(f.faltan.length) g.incompletos++;
    if(f.margen != null && f.ingreso != null){ g.conMargen++; g.ingreso += f.ingreso; g.costo += f.costo; for(const r of RUBROS) g.rubros[r] += f.rubros[r]; }
    m.set(k, g);
  }
  /* El nombre que más se usa (empate: el que tiene más mayúsculas). */
  const nombre = (c: string) => [...(nombres.get(c) || new Map()).entries()].sort((a, b) => b[1] - a[1] || (b[0].replace(/[^A-Z]/g, "").length - a[0].replace(/[^A-Z]/g, "").length))[0]?.[0] || c;
  for(const g of m.values()) g.cliente = nombre(g.cliente);
  return [...m.values()].map(g => {
    const ingreso = r2(g.ingreso), costo = r2(g.costo), margen = r2(ingreso - costo);
    return { ...g, ingreso, costo, margen, margenPct: ingreso ? Math.round(margen / ingreso * 1000) / 10 : null, rubros: Object.fromEntries(RUBROS.map(r => [r, r2(g.rubros[r])])) as Record<Rubro, number> };
  }).sort((a, b) => b.mes.localeCompare(a.mes) || b.ingreso - a.ingreso);
}
