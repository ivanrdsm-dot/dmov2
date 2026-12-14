import { describe, expect, it } from "vitest";
import { antiguedadPorCliente, vencidasPorFecha, dso, saldoDe } from "./finanzas.ts";
import { cosasRaras } from "./centroMando.ts";

const HOY = "2026-12-14";
const fac = (id, o = {}) => ({ id, folio: id, status: "Pendiente", total: 1000, empresa: "MARKETING & PROMOTION SAPI DE CV", ...o });

describe("saldos por cliente con antigüedad", () => {
  const facturas = [
    fac("pal-may", { empresa: "PROMOCIONES AMERICA LATINA SAPI DE CV", total: 57420, mesOp: "May", anio: 2026 }),   // sin emisión: fin de mayo → más de 90
    fac("scj-1", { fechaEmision: "2026-12-10", total: 4988 }),
    fac("scj-2", { fechaEmision: "2026-10-30", total: 2000, fechaVenc: "2026-11-29" }),                          // 45 días, vencida
    fac("scj-3", { fechaEmision: "2026-09-20", total: 3000 }),                                                    // 85 días
    fac("pagada", { fechaEmision: "2026-12-01", status: "Pagada" }),
    fac("solicitada", { status: "Solicitada a Katia" }),
    fac("abonada", { fechaEmision: "2026-12-01", total: 1000 }),
  ];
  const pagos = [{ facturaId: "abonada", monto: 400 }, { facturaId: "scj-1", monto: 4988 }];
  const r = antiguedadPorCliente(facturas, pagos, HOY);
  it("reparte el saldo (después de abonos) en 0-30, 31-60, 61-90 y más de 90", () => {
    const pal = r.filas.find(c => c.empresa.startsWith("PROMOCIONES"));
    expect(pal.tramos).toEqual([0, 0, 0, 57420]);
    const scj = r.filas.find(c => c.empresa.startsWith("MARKETING"));
    expect(scj.tramos).toEqual([600, 2000, 3000, 0]);
    expect(scj.total).toBe(5600);
    expect(scj.facturas.map(f => f.id)).toEqual(["scj-3", "scj-2", "abonada"]);     // la pagada con abonos sale
    expect(r.total).toBe(63020);
  });
  it("vencido sale de la fecha de vencimiento de cada factura", () => {
    const scj = r.filas.find(c => c.empresa.startsWith("MARKETING"));
    expect([scj.vencido, scj.nVencidas, scj.nSinVenc]).toEqual([2000, 1, 2]);
    expect(vencidasPorFecha(facturas, pagos, HOY)).toEqual([{ id: "scj-2", folio: "scj-2", empresa: "MARKETING & PROMOTION SAPI DE CV", vence: "2026-11-29", atraso: 15, saldo: 2000 }]);
    expect(vencidasPorFecha([fac("x", { fechaVenc: HOY })], [], HOY)).toEqual([]);   // vence hoy: aún no
  });
  it("saldo = total menos abonos, nunca negativo", () => {
    expect(saldoDe(fac("a", { total: 500 }), [{ facturaId: "a", monto: 700 }])).toBe(0);
  });
});

describe("DSO", () => {
  it("por cobrar ÷ facturado en 90 días × 90, y los días reales de cobro", () => {
    const facturas = [
      fac("a", { fechaEmision: "2026-11-01", total: 30000 }),
      fac("b", { fechaEmision: "2026-10-01", total: 60000, status: "Pagada", fechaPago: "2026-10-31" }),
      fac("c", { fechaEmision: "2026-12-01", total: 10000, status: "Pagada", fechaPago: "2026-12-11" }),
      fac("vieja", { fechaEmision: "2026-01-10", total: 99999, status: "Pagada", fechaPago: "2026-02-10" }),   // fuera de 90 días, pero dentro de 12 meses
    ];
    expect(dso(facturas, [], HOY)).toEqual({ dias: 90, porCobrar: 30000, ventas: 100000, dso: 27, diasRealesCobro: 24, nCobradas: 3 });
  });
  it("sin ventas en el periodo no inventa el DSO", () => {
    expect(dso([], [], HOY)).toMatchObject({ dso: null, diasRealesCobro: null });
  });
});

describe("alerta de factura vencida en el centro de mando", () => {
  it("rojo con cuántas, cuánto y las más atrasadas", () => {
    const raras = cosasRaras({ vivos: [], oficina: [], dinero: null, servicios: [], cotizaciones: [], solicitudes: [], alertasDirector: [], alertas: [], oficinaHoy: [],
      facturas: [fac("A2045", { empresa: "EL ABC DEL TURISMO", fechaVenc: "2026-11-20", total: 113680 })], hoy: HOY, ahoraMs: Date.parse(HOY + "T09:00:00-06:00") });
    expect(raras.find(x => /vencida/.test(x.titulo))).toMatchObject({ nivel: "rojo", titulo: "1 factura vencida sin cobrar · $113,680", detalle: "A2045 EL ABC DEL TURISMO (24 d)", ir: "cobranza" });
  });
});
