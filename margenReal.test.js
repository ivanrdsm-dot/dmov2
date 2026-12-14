import { describe, it, expect } from "vitest";
import { margenesReales, margenPorClienteMes, claveCliente, fechaCdmx } from "./margenReal.ts";

const srv = (id, o = {}) => ({ id, folio: "SRV-" + id, empresa: "SCJ", fechaServicio: "2026-12-02", estado: "Entregada", choferId: "ch1", ...o });
const base = { precios: {}, facturas: [], jornadas: [], gastos: [], costoHora: null };

describe("margen real por servicio", () => {
  it("usa lo facturado (subtotal) antes que lo cotizado", () => {
    const [a, b] = margenesReales({ ...base,
      servicios: [srv("1", { facturaId: "f1" }), srv("2", { fechaServicio: "2026-12-01" })],
      precios: { "1": { precio: 5000, costosPorConcepto: { "Proveedor / flete externo": 1000 } }, "2": { precio: 4000, costosPorConcepto: { Casetas: 500 } } },
      facturas: [{ id: "f1", subtotal: 5200, status: "Pendiente" }] });
    expect(a).toMatchObject({ ingreso: 5200, fuenteIngreso: "facturado", costo: 1000, margen: 4200, margenPct: 80.8 });
    expect(a.rubros.flete).toBe(1000);
    expect(b).toMatchObject({ ingreso: 4000, fuenteIngreso: "cotizado", costo: 500 });
  });

  it("una factura cancelada no cuenta como ingreso", () => {
    const [a] = margenesReales({ ...base, servicios: [srv("1", { facturaId: "f1" })], precios: { "1": { precio: 3000, costosPorConcepto: { Otro: 100 } } }, facturas: [{ id: "f1", subtotal: 9000, status: "Cancelada" }] });
    expect(a.ingreso).toBe(3000);
  });

  it("reparte las horas y gastos del chofer entre sus servicios del día", () => {
    const filas = margenesReales({ ...base, costoHora: 100,
      servicios: [srv("1"), srv("2"), srv("3", { estado: "Asignada" })],
      precios: { "1": { precio: 3000 }, "2": { precio: 3000 } },
      jornadas: [{ id: "j1", choferId: "ch1", fecha: "2026-12-02", horasTrabajadas: 9 }],
      gastos: [
        { choferId: "ch1", jornadaId: "j1", tipo: "gasolina", monto: 900, estado: "aprobado" },
        { choferId: "ch1", jornadaId: "j1", tipo: "caseta", monto: 300, estado: "reembolsado" },
        { choferId: "ch1", jornadaId: "j1", tipo: "comida", monto: 150, estado: "pendiente" },
        { choferId: "ch1", jornadaId: "j1", tipo: "hotel", monto: 800, estado: "rechazado" },
      ] });
    expect(filas).toHaveLength(2); // solo terminados; el asignado sí cuenta para repartir
    expect(filas[0]).toMatchObject({ horasChofer: 3, gastosPendientes: 50 });
    expect(filas[0].rubros).toMatchObject({ chofer: 300, gasolina: 300, casetas: 100, viaticos: 0 });
    expect(filas[0].costo).toBe(700);
  });

  it("sin costo por hora las horas se ven pero no suman, y lo dice", () => {
    const [a] = margenesReales({ ...base, servicios: [srv("1")], precios: { "1": { precio: 3000, costosPorConcepto: { Casetas: 200 } } },
      jornadas: [{ choferId: "ch1", fecha: "2026-12-02", horasTrabajadas: 8 }] });
    expect(a.horasChofer).toBe(8);
    expect(a.rubros.chofer).toBe(0);
    expect(a.faltan).toContain("sin costo por hora");
  });

  it("sin costos registrados no hay margen del 100 %", () => {
    const [a] = margenesReales({ ...base, servicios: [srv("1")], precios: { "1": { precio: 3000 } } });
    expect(a.margen).toBeNull();
    expect(a.faltan).toEqual(expect.arrayContaining(["un día sin jornada del chofer", "sin costos registrados"]));
  });

  it("un foráneo de varios días suma cada día y su segundo chofer", () => {
    const [a] = margenesReales({ ...base, costoHora: 50,
      servicios: [srv("1", { foraneo: true, fechaFin: "2026-12-03", segundoChoferId: "ch2" })], precios: { "1": { precio: 20000 } },
      jornadas: [{ choferId: "ch1", fecha: "2026-12-02", horasTrabajadas: 10 }, { choferId: "ch1", fecha: "2026-12-03", horasTrabajadas: 6 }, { choferId: "ch2", fecha: "2026-12-02", horasTrabajadas: 10 }] });
    expect(a.horasChofer).toBe(26);
    expect(a.rubros.chofer).toBe(1300);
    expect(a.faltan).toContain("un día sin jornada del chofer");
  });

  it("históricos y cancelados no entran", () => {
    expect(margenesReales({ ...base, servicios: [srv("1", { historico: true }), srv("2", { estado: "Cancelada" })] })).toHaveLength(0);
  });

  it("agrupa por cliente y mes sin duplicar por mayúsculas", () => {
    const filas = margenesReales({ ...base,
      servicios: [srv("1"), srv("2", { empresa: "Scj " }), srv("3", { empresa: "Tacre" })],
      precios: { "1": { precio: 1000, costosPorConcepto: { Otro: 400 } }, "2": { precio: 3000, costosPorConcepto: { Otro: 600 } }, "3": { precio: 2000 } } });
    const g = margenPorClienteMes(filas);
    const scj = g.find(x => claveCliente(x.cliente) === "SCJ");
    expect(scj).toMatchObject({ cliente: "SCJ", n: 2, conMargen: 2, ingreso: 4000, costo: 1000, margen: 3000, margenPct: 75 });
    expect(g.find(x => x.cliente === "Tacre")).toMatchObject({ n: 1, conMargen: 0, incompletos: 1, margenPct: null });
  });

  it("fecha en Ciudad de México", () => {
    expect(fechaCdmx(Date.parse("2026-12-03T03:00:00Z"))).toBe("2026-12-02");
  });
});
