import { describe, it, expect } from "vitest";
import { leerBalanza, periodoDeTitulo, clasificarCuenta, estadoDelMes, costosParaViaticos, diferenciasContraAnterior, cierreParaGuardar, resumenParaGuardar, mesAnterior } from "./balanzaDfg.js";

/* Formato real de DFG (10-D en Mov-Balanza-Oct-2026.xlsx), recortado. */
const encabezado = [["D EN MOVIMIENTO  S.A DE C.V.", "", "", "", "", ""], ["Octubre- 2026"], ["Insurgentes Sur 1814 Int 702", "", "", "", "", "DMS-151026-88A"], [], ["Balanza de Comprobacion al 31/Octubre/2026"], [], ["Cuenta", "Descripción de la cuenta", "Saldo inicial", "Total de cargos", "Total de abonos", "Saldo final"]];
const ingresos = [...encabezado,
  ["4100-000-000-000-000-000", "INGRESOS POR SERVICIOS", 1818006.75, 15500, 114000, 1916506.75],
  ["4100-001-000-000-000-000", "INGRESOS POR SERVICIOS AL 16% CREDITO", 1818006.75, 15500, 114000, 1916506.75],
  ["4100-001-001-000-000-000", "INGRESOS POR SERVICIOS", 1818006.75, 15500, 114000, 1916506.75],
  ["4100-001-001-008-000-000", "COMPRAS CENTRALES Y ADMON SA DE CV", 5000, 2500, 0, 2500],
  ["4100-001-001-008-004-000", "P-142804 Servicios de Logistica", 5000, 2500, 0, 2500],
  ["4100-001-001-010-000-000", "EL ABC DEL TURISMO INTERNACIONAL SA DE C", 0, 0, 101000, 101000],
  ["4100-001-001-010-004-000", "P-142804 Servicios de Logística", 0, 0, 101000, 101000],
];
const costo = [...encabezado,
  ["5200-000-000-000-000-000", "COSTO DEL SERVICIO (CUENTA ORDEN)", 0, 633678.56, 633678.56, 0],
  ["5200-001-000-000-000-000", "COSTO DEL SERVICIO", 3700402.66, 594978.56, 38700, 4256681.22],
  ["5200-001-028-000-000-000", "VARIOS", 3700402.66, 594978.56, 38700, 4256681.22],
  ["5200-001-028-004-000-000", "P-142804 SERVICIOS DE LOGÍSTICA", 2659279.28, 481130.73, 38700, 3101710.01],
  ["5200-001-028-004-001-000", "PERCEPCIONES", 521828.65, 90790, 0, 612618.65],
  ["5200-001-028-004-001-001", "Sueldo", 477294.96, 82590, 0, 559884.96],
  ["5200-001-028-004-001-006", "Incentivos", 41000, 8200, 0, 49200],
  ["5200-001-028-004-007-000", "HONORARIOS PERSONAS MORALES", 70000, 10060.01, 0, 80060.01],
  ["5200-001-028-004-007-002", "Shlujim ", 30000, 10000, 0, 40000],
  ["5200-001-028-004-010-000", "OTROS GASTOS", 1879304.01, 347352.47, 38700, 2187956.48],
  ["5200-001-028-004-010-006", "Fletes", 252621.71, 139662, 0, 392283.71],
  ["5200-001-028-004-010-041", "Gasolina", 110729.8, 40200.35, 0, 150930.15],
  ["5200-001-028-004-010-084", "Maniobras", 85200, 15000, 38700, 61500],
  ["5200-001-028-004-010-099", "Cosa rara", 0, 100, 0, 100],
  ["5200-002-000-000-000-000", "Contracuenta Costo de Servicio", 0, 0, 556263.8, -556263.8],
];

describe("balanza de DFG", () => {
  it("lee el mes del título", () => {
    expect(periodoDeTitulo("Balanza de Comprobacion al 31/Octubre/2026")).toEqual({ periodo: "2026-10", corte: "2026-10-31" });
    expect(periodoDeTitulo("Balanza de Comprobación al 28/Febrero/2026")?.periodo).toBe("2026-02");
    expect(periodoDeTitulo("Octubre- 2026")).toBeNull();
  });

  it("saca ingresos del mes, por cliente y los costos de detalle sin contracuentas", () => {
    const b = leerBalanza([ingresos, costo]);
    expect(b.periodo).toBe("2026-10");
    expect(b.ingresosMes).toBe(98500);
    expect(b.ingresosAcumulados).toBe(1916506.75);
    expect(b.ingresosPorCliente).toEqual({ "COMPRAS CENTRALES Y ADMON SA DE CV": -2500, "EL ABC DEL TURISMO INTERNACIONAL SA DE C": 101000 });
    expect(b.costos.map(c => c.descripcion)).toEqual(["Sueldo", "Incentivos", "Shlujim", "Fletes", "Gasolina", "Maniobras", "Cosa rara"]);
    expect(b.costos.find(c => c.descripcion === "Maniobras").monto).toBe(-23700);
    expect(b.costoAcumulado).toBe(4256681.22);
    expect(b.nominaMes).toBe(90790);
    expect(b.costoMes).toBe(257052.35);
  });

  it("clasifica por la cuenta, o por la cuenta madre si el nombre no dice nada", () => {
    const b = leerBalanza([ingresos, costo]);
    const tipo = d => b.costos.find(c => c.descripcion === d).tipo;
    expect(tipo("Sueldo")).toBe("nomina");
    expect(tipo("Shlujim")).toBe("subcontrato"); // HONORARIOS PERSONAS MORALES
    expect(tipo("Gasolina")).toBe("gasolina");
    expect(tipo("Fletes")).toBe("flete");
    expect(b.sinClasificar.map(c => c.descripcion)).toEqual(["Cosa rara"]);
    expect(clasificarCuenta("Impuesto sobre nómina").tipo).toBe("nomina");
    expect(clasificarCuenta("Pagos RESICO").tipo).toBe("subcontrato");
  });

  it("no carga balanzas de otra empresa ni sin encabezado", () => {
    const pod = [["Cuenta", "Descripción de la cuenta", "Saldo inicial", "Total de cargos", "Total de abonos", "Saldo final"], ["4100-000-000-000-000-000", "INGRESOS", 0, 0, 10, 10]];
    expect(() => leerBalanza([pod], { periodo: "2026-08" })).toThrow(/no dice que sea de D en Movimiento/);
    const otra = [["PROMOTOR ON DEMAND SA DE CV"], ["Balanza de Comprobacion al 31/Agosto/2026"], ...pod];
    expect(() => leerBalanza([otra])).toThrow(/PROMOTOR ON DEMAND/);
  });

  it("si el título no trae el mes, usa el elegido a mano (y si trae, manda el título)", () => {
    const sinMes = [encabezado[0], ...costo.slice(6)];
    expect(() => leerBalanza([sinMes])).toThrow(/Elige el mes/);
    expect(leerBalanza([sinMes], { periodo: "2026-07" }).periodo).toBe("2026-07");
    expect(leerBalanza([ingresos, costo], { periodo: "2026-07" }).periodo).toBe("2026-10");
  });

  it("arma los costos como los BAL-… que ya existen", () => {
    const v = costosParaViaticos(leerBalanza([ingresos, costo]), { fuente: "10-D en Mov.xlsx" });
    expect(v[0]).toMatchObject({ folio: "BAL-OCT26-01", mes: "Oct", anio: "2026", tipo: "nomina", concepto: "Nómina — Sueldo Oct-2026", monto: 82590, balanzaImport: true, estimado: false, cuentaContable: "5200-001-028-004-001-001" });
    expect(v).toHaveLength(7);
  });

  it("solo reemplaza meses estimados; los reales no se pisan", () => {
    const vs = [
      { id: "a", balanzaImport: true, mes: "Jul", anio: "2026", estimado: true, monto: 1 },
      { id: "b", balanzaImport: true, mes: "Sep", anio: "2026", estimado: false, monto: 1 },
      { id: "c", mes: "Ago", anio: "2026", monto: 1 },
    ];
    expect(estadoDelMes(vs, "2026-07")).toMatchObject({ accion: "reemplazar" });
    expect(estadoDelMes(vs, "2026-07").estimados.map(x => x.id)).toEqual(["a"]);
    expect(estadoDelMes(vs, "2026-09").accion).toBe("ya_cargado");
    expect(estadoDelMes(vs, "2026-08").accion).toBe("nuevo");
  });

  it("compara contra el mes anterior por tipo de gasto", () => {
    const d = diferenciasContraAnterior([{ tipo: "nomina", monto: 100 }, { tipo: "flete", monto: 50 }], [{ tipo: "nomina", monto: 80 }, { tipo: "gasolina", monto: 40 }]);
    expect(d.map(x => [x.nombre, x.diferencia])).toEqual([["Fletes", 50], ["Gasolina", -40], ["Nómina", 20]]);
    expect(mesAnterior("2026-01")).toBe("2025-12");
    expect(mesAnterior("2026-10")).toBe("2026-09");
  });

  it("arma el resumen y el cierre del mes con la forma que ya leen las pantallas", () => {
    const b = leerBalanza([ingresos, costo]);
    const r = resumenParaGuardar(b, { fuente: "x.xlsx", cargadoPor: "Ivan", hoy: "2026-12-14" });
    expect(r).toMatchObject({ mes: "2026-10", corte: "2026-10-31", ingresosMes: 98500, costoAcumulado: 4256681.22, cargadoEl: "2026-12-14" });
    const c = cierreParaGuardar(b, { hoy: "2026-12-14" });
    expect(c.periodo).toBe("Octubre 2026");
    expect(c.resultados.ingresosPorPeriodo).toEqual({ Oct: 98500 });
    expect(c.resultados.costosPorCategoria["Nómina"]).toEqual({ oct: 90790, ytd: 609084.96 });
    expect(c.hallazgos.join(" ")).toMatch(/administración/);
  });
});
