/* ═══════════════════════════════════════════════════════════════════════════
   INFORME MENSUAL A SOCIOS · todo sale de los datos del sistema, mes por mes.
   - Ventas del mes: facturas emitidas por mes de operación (sin IVA).
   - Gastos del mes: colección viaticos (balanza del despacho cargada + gastos capturados).
   - Gastos de oficina e intereses: del mes si el despacho ya los mandó (balanzasMensuales),
     si no, el promedio mensual del último cierre contable (y se dice que es promedio).
   - Punto de equilibrio: gasto fijo promedio de los últimos 3 meses ÷ (1 − % de gasto variable del año).
   - Recomendaciones y "lo que falta para cerrar el mes": reglas fijas sobre los mismos datos.
   Nada se inventa: si un dato no está, se dice que falta.
   Lógica pura: sin Firebase. Probada en informeSocios.test.js.
   ═══════════════════════════════════════════════════════════════════════════ */
import { MESES_CORTOS, periodoDe, cancelada, antiguedadPendientes, claveEmpresa, type Factura } from "./finanzas.ts";

export const MESES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** Gastos que se pagan aunque no haya servicios. Todo lo demás sube o baja con la operación. */
export const TIPOS_FIJOS = ["nomina", "subcontrato", "renta", "comunicacion", "herramienta", "seguros", "bancario", "fiscal", "balanza"];
export const NOMBRE_TIPO: Record<string, string> = {
  nomina: "Nómina y cuotas", subcontrato: "Renta de camionetas y subcontratos", flete: "Fletes de terceros", gasolina: "Gasolina",
  casetas: "Casetas", comida: "Viáticos y comidas", operacion: "Maniobras y material", mantenimiento: "Mantenimiento",
  herramienta: "Software y herramientas", comunicacion: "Teléfono", renta: "Renta", seguros: "Seguros", bancario: "Comisiones bancarias",
  fiscal: "Impuestos y derechos", balanza: "Otros costos contables", otro: "Otros",
};
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const t = (v: unknown) => String(v ?? "").trim();
const r2 = (x: number) => Math.round(x * 100) / 100;
const mesIdx = (v: unknown) => MESES_CORTOS.findIndex(m => t(v).slice(0, 3).toLowerCase() === m.toLowerCase());
export const claveMes = (anio: number, mes: number) => `${anio}-${String(mes + 1).padStart(2, "0")}`;
export const nombreMes = (mes: number, anio?: number) => (MESES_LARGOS[mes] || "") + (anio ? ` ${anio}` : "");

export interface Gasto { mes?: string; anio?: string | number; tipo?: string; monto?: number | string; concepto?: string; [k: string]: unknown }
export interface Servicio { fechaServicio?: string; estado?: string; choferNombre?: string; empresa?: string; [k: string]: unknown }
export interface Accion { id: string; que: string; quien?: string; cuando?: string; hecho?: boolean }

/** Venta sin IVA de cada mes del año (facturas emitidas, por mes de operación). */
export function ventasPorMes(facturas: Factura[], anio: number): number[] {
  const v = Array(12).fill(0);
  for(const f of facturas || []){ if(cancelada(f)) continue; const p = periodoDe(f); if(p && p.anio === anio) v[p.mes] += n(f.subtotal); }
  return v.map(r2);
}

/** Venta sin IVA del mes por cliente, de mayor a menor. */
export function clientesDelMes(facturas: Factura[], anio: number, mes: number) {
  const m: Record<string, { k: string; v: number }> = {};
  for(const f of facturas || []){
    if(cancelada(f)) continue; const p = periodoDe(f); if(!p || p.anio !== anio || p.mes !== mes) continue;
    const k = claveEmpresa(f.empresa) || "SIN CLIENTE";
    (m[k] ||= { k: t(f.empresa) || "Sin cliente", v: 0 }).v += n(f.subtotal);
  }
  return Object.values(m).map(c => ({ ...c, v: r2(c.v) })).sort((a, b) => b.v - a.v);
}

/** Gastos de cada mes del año: total, fijo, variable y por tipo. */
export function gastosPorMes(gastos: Gasto[], anio: number) {
  const meses = MESES_CORTOS.map(() => ({ total: 0, fijo: 0, variable: 0, n: 0, estimados: 0, porTipo: {} as Record<string, number> }));
  for(const g of gastos || []){
    if(Math.round(n(g.anio)) !== anio) continue; const i = mesIdx(g.mes); if(i < 0) continue;
    const tipo = t(g.tipo) || "otro", monto = n(g.monto), m = meses[i];
    m.total += monto; m.n++; if(g.estimado === true) m.estimados++; m.porTipo[tipo] = (m.porTipo[tipo] || 0) + monto;
    if(TIPOS_FIJOS.includes(tipo)) m.fijo += monto; else m.variable += monto;
  }
  return meses.map(m => ({ total: r2(m.total), fijo: r2(m.fijo), variable: r2(m.variable), n: m.n, real: m.n > 0 && m.estimados < m.n / 2,
    porTipo: Object.fromEntries(Object.entries(m.porTipo).map(([k, v]) => [k, r2(v)])) }));
}

/** El cierre contable más reciente con corte hasta el fin del mes (si no hay, el más viejo que exista, marcado). */
export function cierreParaMes(cierres: { corte?: string; [k: string]: any }[], anio: number, mes: number) {
  const fin = new Date(Date.UTC(anio, mes + 1, 0)).toISOString().slice(0, 10);
  /* Los cierres que vienen solo de una balanza mensual (sin balance ni gastos de oficina) no cuentan aquí. */
  const orden = [...(cierres || [])].filter(c => t(c.corte) && c.origen !== "balanza_mensual").sort((a, b) => t(b.corte).localeCompare(t(a.corte)));
  const antes = orden.find(c => t(c.corte) <= fin);
  return antes ? { cierre: antes, posterior: false } : orden.length ? { cierre: orden.at(-1)!, posterior: true } : { cierre: null, posterior: false };
}

/** Gastos de oficina e intereses del mes: reales si el despacho ya los mandó; si no, promedio mensual del cierre. */
export function oficinaYFinanciero(balanza: any, cierre: any) {
  if(balanza && balanza.gastosAdministracion != null) return { admin: n(balanza.gastosAdministracion), financiero: n(balanza.gastosFinancieros), real: true, fuente: "Balanza del despacho del mes." };
  const er = cierre?.estadoResultados, meses = Number(t(cierre?.corte).slice(5, 7)) || 0;
  if(!er || !meses) return { admin: 0, financiero: 0, real: false, fuente: "Sin dato: falta el cierre contable con gastos de oficina e intereses." };
  return { admin: r2(n(er.gastosAdministracion) / meses), financiero: r2(Math.abs(n(er.costoFinanciero)) / meses), real: false,
    fuente: `Promedio mensual del cierre al ${t(cierre.corte)} (${er.periodo || meses + " meses"}); se cambia por el dato real cuando el despacho mande el mes.` };
}

/**
 * Punto de equilibrio del mes. Solo usa meses con balanza real (no los repartidos como estimación).
 * fijos = promedio de gasto fijo de los últimos 3 meses reales (hasta el mes) + oficina + intereses.
 * variable = gasto por servicio ÷ venta, de enero al mes, en meses reales. Equilibrio = fijos ÷ (1 − variable).
 * sinFletes = el mismo cálculo si los fletes de terceros se hicieran con unidades propias.
 */
export function puntoEquilibrio(ventas: number[], gastos: ReturnType<typeof gastosPorMes>, mes: number, oficina: { admin: number; financiero: number }) {
  const conDato = [] as number[];
  for(let i = mes; i >= 0 && conDato.length < 3; i--) if(gastos[i]?.real) conDato.push(i);
  const fijos5200 = conDato.length ? conDato.reduce((s, i) => s + gastos[i].fijo, 0) / conDato.length : 0;
  const fijos = r2(fijos5200 + n(oficina.admin) + n(oficina.financiero));
  const reales = gastos.slice(0, mes + 1).map((g, i) => g.real ? i : -1).filter(i => i >= 0);
  const ventaAnio = reales.reduce((s, i) => s + ventas[i], 0), varAnio = reales.reduce((s, i) => s + gastos[i].variable, 0);
  const fletes = reales.reduce((s, i) => s + n(gastos[i].porTipo.flete), 0);
  const pctVariable = ventaAnio > 0 ? varAnio / ventaAnio : null;
  const pctSinFletes = ventaAnio > 0 ? (varAnio - fletes) / ventaAnio : null;
  const pe = (pct: number | null, extra = 0) => pct != null && pct < 1 ? Math.round((fijos + extra) / (1 - pct)) : null;
  const red = (x: number | null) => x == null ? null : Math.round(x * 1000) / 1000;
  return { fijos, fijos5200: r2(fijos5200), mesesPromedio: conDato.map(i => MESES_CORTOS[i]).reverse(), mesesVariable: reales.map(i => MESES_CORTOS[i]),
    pctVariable: red(pctVariable), pctSinFletes: red(pctSinFletes), fletesAnio: r2(fletes),
    equilibrio: pe(pctVariable), meta50: pe(pctVariable, 50000), meta100: pe(pctVariable, 100000),
    equilibrioSinFletes: pe(pctSinFletes), meta100SinFletes: pe(pctSinFletes, 100000) };
}

/** Todo el informe de un mes. hoyISO = fecha de hoy (AAAA-MM-DD) para la antigüedad de la cobranza. */
export function informeDelMes({ facturas, gastos, servicios, cierres, balanza, anio, mes, hoyISO }:
  { facturas: Factura[]; gastos: Gasto[]; servicios: Servicio[]; cierres: any[]; balanza?: any; anio: number; mes: number; hoyISO: string }) {
  const ventas = ventasPorMes(facturas, anio), gm = gastosPorMes(gastos, anio);
  const { cierre, posterior } = cierreParaMes(cierres, anio, mes);
  const of = oficinaYFinanciero(balanza, cierre);
  const pe = puntoEquilibrio(ventas, gm, mes, of);
  const venta = ventas[mes], gasto = gm[mes], ant = mes > 0 ? mes - 1 : null;
  const resultado = gasto.n ? r2(venta - gasto.total - of.admin - of.financiero) : null; // sin gastos cargados no hay resultado
  const mesesConVenta = ventas.slice(0, mes + 1).filter(v => v > 0).length;
  const promedioAnio = mesesConVenta ? r2(ventas.slice(0, mes + 1).reduce((s, v) => s + v, 0) / mesesConVenta) : 0;
  const clientes = clientesDelMes(facturas, anio, mes);
  const clave = claveMes(anio, mes);
  const delMes = (servicios || []).filter(s => t(s.fechaServicio).startsWith(clave) && !/cancel/i.test(t(s.estado)));
  const choferes = new Set(delMes.map(s => t(s.choferNombre)).filter(Boolean));
  const cobranza = antiguedadPendientes(facturas, hoyISO);
  const vencido60 = cobranza.tramos.slice(2).reduce((s, x) => s + x.total, 0);
  const tipos = Object.entries(gasto.porTipo).map(([k, v]) => ({ k, nombre: NOMBRE_TIPO[k] || k, v, antes: ant != null ? n(gm[ant].porTipo[k]) : 0, fijo: TIPOS_FIJOS.includes(k) })).sort((a, b) => b.v - a.v);
  return { anio, mes, clave, ventas, gastos: gm, venta, gasto, oficina: of, resultado, promedioAnio, pe, clientes, cierre, cierrePosterior: posterior,
    ventaAnterior: ant != null ? ventas[ant] : null, gastoAnterior: ant != null ? gm[ant].total : null, tipos,
    servicios: { n: delMes.length, choferes: choferes.size, clientes: new Set(delMes.map(s => claveEmpresa(s.empresa)).filter(Boolean)).size },
    cobranza, vencido60: r2(vencido60), balanza: balanza || null };
}
export type Informe = ReturnType<typeof informeDelMes>;

const $ = (x: number) => "$" + Math.round(x).toLocaleString("es-MX");

/** Recomendaciones automáticas: cada una dice qué pasó, cuánto y qué hacer. */
export function recomendaciones(inf: Informe) {
  const out: { titulo: string; detalle: string }[] = [];
  const { pe, venta, promedioAnio } = inf;
  if(pe.equilibrio && venta < pe.equilibrio) out.push({ titulo: `Vender ${$(pe.equilibrio - venta)} más al mes`,
    detalle: `Este mes se vendieron ${$(venta)} y para no perder hacen falta ${$(pe.equilibrio)}. El promedio del año es ${$(promedioAnio)}. Cada $100,000 de venta extra deja ${$(100000 * (1 - (pe.pctVariable || 0)))} para cubrir gastos fijos.${pe.equilibrioSinFletes ? ` Sin subcontratar fletes, el punto de equilibrio baja a ${$(pe.equilibrioSinFletes)}.` : ""}` });
  else if(pe.equilibrio) out.push({ titulo: "El mes pasó el punto de equilibrio", detalle: `Se vendieron ${$(venta)} contra ${$(pe.equilibrio)} necesarios. Mantener ese nivel y cuidar los gastos variables.` });
  const total = inf.clientes.reduce((s, c) => s + c.v, 0);
  if(total > 0 && inf.clientes[0] && inf.clientes[0].v / total >= 0.5) out.push({ titulo: `Depender menos de ${inf.clientes[0].k}`,
    detalle: `${Math.round(inf.clientes[0].v / total * 100)}% de la venta del mes vino de un solo cliente. Buscar al menos dos clientes nuevos con servicios recurrentes.` });
  const pctMes = venta > 0 ? inf.gasto.variable / venta : null;
  if(pctMes != null && pe.pctVariable != null && pctMes > pe.pctVariable + 0.05) {
    const top = inf.tipos.filter(x => !x.fijo)[0];
    out.push({ titulo: "Los gastos por servicio subieron", detalle: `Este mes se fueron ${Math.round(pctMes * 100)} centavos de cada peso vendido en gastos por servicio (en el año van ${Math.round(pe.pctVariable * 100)}).${top ? ` El más grande fue ${top.nombre.toLowerCase()}: ${$(top.v)}.` : ""} Cotizar con ese costo real y usar unidades propias antes que subcontratar.` });
  }
  const renta = n(inf.gasto.porTipo.subcontrato);
  if(pe.fijos > 0 && renta / pe.fijos >= 0.2) out.push({ titulo: "Revisar la renta de camionetas", detalle: `${$(renta)} este mes, ${Math.round(renta / pe.fijos * 100)}% del gasto fijo. Ver si se puede pagar por viaje o usar menos unidades en los meses bajos.` });
  if(inf.vencido60 > 0) out.push({ titulo: `Cobrar ${$(inf.vencido60)} con más de 60 días`, detalle: "Son facturas pendientes con más de dos meses. Darles seguimiento semanal hasta cobrarlas o aclararlas." });
  const cre = inf.cierre?.creskiHistorico ? Object.values(inf.cierre.creskiHistorico as Record<string, number>).map(n) : [];
  if(cre.length > 1 && Math.max(...cre) > Math.min(...cre)) out.push({ titulo: "Frenar el crecimiento de la deuda", detalle: `La deuda con Creski va en ${$(Math.max(...cre))}. Cubrir la operación con la venta y no con más préstamo.` });
  for(const x of inf.tipos) if(x.antes > 0 && x.v > x.antes * 1.3 && x.v - x.antes > 10000) out.push({ titulo: `Revisar ${x.nombre.toLowerCase()}`, detalle: `Pasó de ${$(x.antes)} a ${$(x.v)} contra el mes anterior.` });
  return out.slice(0, 7);
}

/** Lo que falta para cerrar el mes (y poder mandar el informe completo). */
export function faltaParaCerrar(inf: Informe) {
  const b = inf.balanza;
  return [
    { que: "Facturas del mes registradas", listo: inf.venta > 0, detalle: inf.venta > 0 ? `${$(inf.venta)} sin IVA.` : "No hay facturas con este mes de operación." },
    { que: "Gastos del mes cargados", listo: inf.gasto.n > 0, detalle: inf.gasto.n ? `${inf.gasto.n} registros, ${$(inf.gasto.total)}.` : "Cargar la balanza del despacho o capturar los gastos." },
    { que: "Balanza del despacho recibida", listo: !!b, detalle: b ? `Recibida (${t(b.fuente).slice(0, 80) || "despacho"}).` : "Pedirla al despacho (DFG)." },
    { que: "Gastos de oficina e intereses del mes", listo: inf.oficina.real, detalle: inf.oficina.real ? "Dato real del despacho." : "Se usa el promedio del último cierre. Pedir los estados financieros completos." },
    { que: "Balance general del mes", listo: !!inf.cierre && !inf.cierrePosterior && t(inf.cierre.corte) >= claveMes(inf.anio, inf.mes) + "-01",
      detalle: inf.cierre ? `Último balance: corte al ${t(inf.cierre.corte)}.` : "No hay balance cargado." },
    { que: "Servicios del mes en el sistema", listo: inf.servicios.n > 0, detalle: `${inf.servicios.n} servicios registrados.` },
  ];
}
