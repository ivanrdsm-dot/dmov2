import { describe, it, expect } from "vitest";
import { ventasPorMes, gastosPorMes, clientesDelMes, cierreParaMes, oficinaYFinanciero, puntoEquilibrio, informeDelMes, recomendaciones, faltaParaCerrar } from "./informeSocios.ts";

const F = [
  { id: "1", empresa: "ACME SA DE CV", status: "Pagada", subtotal: 100000, total: 116000, mesOp: "Sep", anio: 2026, fechaEmision: "2026-10-01" },
  { id: "2", empresa: "ACME", status: "Pendiente", subtotal: 200000, total: 232000, mesOp: "Oct", anio: 2026, fechaEmision: "2026-11-04" },
  { id: "3", empresa: "Beta", status: "Pendiente", subtotal: 50000, total: 58000, mesOp: "Oct", anio: 2026, fechaEmision: "2026-11-04" },
  { id: "4", empresa: "Beta", status: "Cancelada", subtotal: 999999, total: 999999, mesOp: "Oct", anio: 2026 },
];
const G = [
  { mes: "Sep", anio: "2026", tipo: "nomina", monto: 100000 },
  { mes: "Sep", anio: "2026", tipo: "flete", monto: 30000 },
  { mes: "Oct", anio: "2026", tipo: "nomina", monto: 120000 },
  { mes: "Oct", anio: "2026", tipo: "subcontrato", monto: 80000 },
  { mes: "Oct", anio: "2026", tipo: "flete", monto: 90000 },
  { mes: "Oct", anio: "2025", tipo: "flete", monto: 5 },
];
const CIERRE = { corte: "2026-09-30", estadoResultados: { gastosAdministracion: 90000, costoFinanciero: 18000, periodo: "Ene–Sep 2026" }, creskiHistorico: { mar: 1, sep: 5 } };

describe("informe mensual a socios", () => {
  it("venta por mes sin IVA y sin canceladas", () => {
    const v = ventasPorMes(F, 2026);
    expect(v[8]).toBe(100000); expect(v[9]).toBe(250000);
  });
  it("gastos por mes separados en fijos y variables", () => {
    const g = gastosPorMes(G, 2026);
    expect(g[9]).toMatchObject({ total: 290000, fijo: 200000, variable: 90000, n: 3 });
    expect(g[8].fijo).toBe(100000);
  });
  it("clientes del mes agrupados por empresa", () => {
    expect(clientesDelMes(F, 2026, 9)).toEqual([{ k: "ACME", v: 200000 }, { k: "Beta", v: 50000 }]);
  });
  it("usa el cierre con corte hasta el fin del mes", () => {
    expect(cierreParaMes([CIERRE, { corte: "2026-12-31" }], 2026, 9).cierre).toBe(CIERRE);
    expect(cierreParaMes([CIERRE], 2026, 5)).toMatchObject({ cierre: CIERRE, posterior: true });
    expect(cierreParaMes([CIERRE, { corte: "2026-10-31", origen: "balanza_mensual" }], 2026, 9).cierre).toBe(CIERRE);
  });
  it("oficina e intereses: real si viene en la balanza, si no promedio del cierre", () => {
    expect(oficinaYFinanciero({ gastosAdministracion: 7, gastosFinancieros: 3 }, CIERRE)).toMatchObject({ admin: 7, financiero: 3, real: true });
    expect(oficinaYFinanciero(null, CIERRE)).toMatchObject({ admin: 10000, financiero: 2000, real: false });
    expect(oficinaYFinanciero(null, null).admin).toBe(0);
  });
  it("punto de equilibrio = fijos promedio ÷ (1 − % variable del año)", () => {
    const pe = puntoEquilibrio(ventasPorMes(F, 2026), gastosPorMes(G, 2026), 9, { admin: 10000, financiero: 2000 });
    // fijos: (100000 + 200000)/2 + 12000 = 162000; variable: 120000/350000
    expect(pe.fijos).toBe(162000);
    expect(pe.equilibrio).toBe(Math.round(162000 / (1 - 120000 / 350000)));
    expect(pe.mesesPromedio).toEqual(["Sep", "Oct"]);
  });
  it("sin gastos cargados el resultado es null", () => {
    expect(informeDelMes({ facturas: F, gastos: [], servicios: [], cierres: [], anio: 2026, mes: 9, hoyISO: "2026-12-10" }).resultado).toBeNull();
  });
  it("no usa meses estimados y calcula el escenario sin fletes", () => {
    const g = gastosPorMes([...G, { mes: "Ago", anio: "2026", tipo: "nomina", monto: 999999, estimado: true }], 2026);
    expect(g[7].real).toBe(false);
    const pe = puntoEquilibrio(ventasPorMes(F, 2026), g, 9, { admin: 10000, financiero: 2000 });
    expect(pe.mesesPromedio).toEqual(["Sep", "Oct"]);
    expect(pe.equilibrioSinFletes).toBe(162000);
  });
  it("sin ventas no inventa equilibrio", () => {
    expect(puntoEquilibrio(Array(12).fill(0), gastosPorMes(G, 2026), 9, { admin: 0, financiero: 0 }).equilibrio).toBeNull();
  });
  it("arma el informe, las recomendaciones y lo que falta", () => {
    const inf = informeDelMes({ facturas: F, gastos: G, servicios: [{ fechaServicio: "2026-10-03", choferNombre: "Ana", empresa: "ACME" }, { fechaServicio: "2026-10-04", estado: "Cancelado" }], cierres: [CIERRE], anio: 2026, mes: 9, hoyISO: "2026-12-10" });
    expect(inf.resultado).toBe(250000 - 290000 - 12000);
    expect(inf.servicios.n).toBe(1);
    expect(inf.ventaAnterior).toBe(100000);
    const rec = recomendaciones(inf).map(r => r.titulo).join(" | ");
    expect(rec).toMatch(/punto de equilibrio/); expect(rec).toMatch(/ACME/); expect(rec).toMatch(/camionetas/);
    const falta = faltaParaCerrar(inf);
    expect(falta.find(f => f.que.startsWith("Balanza")).listo).toBe(false);
    expect(falta.find(f => f.que.startsWith("Facturas")).listo).toBe(true);
  });
});
