import { describe, it, expect } from "vitest";
import { corteDelDia, checklistDelDia, indicadores, mediana, periodoEquivalente, tendenciaMensual } from "./corteOperativo.ts";

const dia = "2026-11-30", t = (h: string, d = dia) => Date.parse(`${d}T${h}:00-06:00`);
const choferes = [{ id: "eli", nombre: "Elías" }, { id: "isr", nombre: "Israel" }, { id: "enr", nombre: "Enrique" }, { id: "vic", nombre: "Víctor" },
  { id: "p", nombre: "PRUEBA", prueba: true }, { id: "b", nombre: "Baja", baja: true }];

describe("corte del día (solo registros reales)", () => {
  const jornadas = [
    { choferId: "eli", fecha: dia, checkInEn: t("07:26"), unidadPlaca: "LH23826", tardeMin: 16, dudas: ["odómetro menor"] },
    { choferId: "isr", fecha: dia, checkInEn: t("07:27"), checkOutEn: t("17:40"), unidadPlaca: "LH02836" },
    { choferId: "enr", fecha: dia, checkInEn: t("07:05"), unidadPlaca: "KV1043A", ubicacionSalidaPendiente: true },
  ];
  const servicios = [
    { id: "s1", folio: "SRV-1", fechaServicio: dia, estado: "Asignada", choferId: "eli", unidadPlaca: "LH23826", empresa: "TACRE" },
    { id: "s2", folio: "SRV-2", fechaServicio: dia, estado: "Entregada", choferId: "isr", unidadPlaca: "LH02836", estadoTs: { "En ruta": t("08:00"), Entregada: t("10:30") } },
    { id: "s3", folio: "SRV-3", fechaServicio: dia, estado: "En ruta", choferId: "enr", segundoChoferId: "vic", estadoTs: { "En ruta": t("09:00") } },
    { id: "s4", folio: "SRV-4", fechaServicio: dia, estado: "Cancelada", choferId: "isr" },
  ];
  const filas = corteDelDia({ dia, ahoraMs: t("12:00"), choferes, jornadas, servicios });
  const de = (id: string) => filas.find(f => f.id === id)!;
  it("no cuenta a choferes de prueba ni de baja", () => expect(filas.map(f => f.id).sort()).toEqual(["eli", "enr", "isr", "vic"]));
  it("estado, horas, placas y rutas de cada chofer", () => {
    expect(de("isr")).toMatchObject({ estado: "ruta completada", asignadas: 1, iniciadas: 1, completadas: 1, minutosEnRuta: 150, placas: ["LH02836"] });
    expect(de("enr").estado).toBe("incidencia");                               // salida con ubicación pendiente
    expect(de("enr").rutas[0]).toMatchObject({ enCurso: true, minutos: 180 });
    expect(de("eli")).toMatchObject({ estado: "incidencia", asignadas: 1, iniciadas: 0 });
    expect(de("eli").faltan).toContain("SRV-1: sin registro de inicio");
  });
  it("una ruta de días anteriores que sigue abierta no suma tiempo de hoy y se marca para corregir", () => {
    const vieja = { id: "s0", folio: "SRV-0", fechaServicio: "2026-11-27", estado: "En ruta", choferId: "isr", estadoTs: { "En ruta": t("08:49", "2026-11-27") } };
    const f = corteDelDia({ dia, ahoraMs: t("17:45"), choferes, jornadas, servicios: [...servicios, vieja] }).find(x => x.id === "isr")!;
    expect(f.minutosEnRuta).toBe(150);
    expect(f.pendientesCorregir).toContain("SRV-0: ruta del 2026-11-27 sigue abierta (sin registro de cierre)");
  });
  it("sin registro se dice tal cual: Víctor va de segundo chofer pero no tiene check-in", () => {
    expect(de("vic").checkInMs).toBeNull();
    expect(de("vic").faltan).toContain("check-in: sin registro");
    expect(de("vic").estado).toBe("en ruta");
  });
  it("checklist: urgentes primero (check-in faltante, rutas sin iniciar, captura)", () => {
    const c = checklistDelDia(filas, { esHoy: true, revisionAdmin: ["Ubicación pendiente de validar · Enrique"] });
    expect(c[0].urgente).toBe(true);
    const ci = c.find(x => x.clave === "checkin")!;
    expect(ci).toMatchObject({ hechos: 3, total: 4, urgente: true });
    expect(c.find(x => x.clave === "rutas")!.detalle).toEqual(["SRV-1 (Elías): sin iniciar"]);
    expect(c.find(x => x.clave === "en_curso")).toMatchObject({ hechos: 1, total: 3 });   // SRV-3 lleva dos choferes: cuenta una vez
    expect(c.find(x => x.clave === "en_curso")!.detalle[0]).toContain("Enrique y Víctor");
    expect(c.find(x => x.clave === "admin")!.urgente).toBe(true);
  });
});

describe("indicadores con definición y base", () => {
  const d1 = "2026-11-03", d2 = "2026-11-04";
  const servicios = [
    ...[1, 2, 3, 4, 5, 6].map(i => ({ id: "a" + i, folio: "A" + i, fechaServicio: d1, estado: "Entregada", choferId: "eli", estadoTs: { "En ruta": t("08:00", d1) + (i - 1) * 3 * 3600000, Entregada: t("08:00", d1) + (i - 1) * 3 * 3600000 + 60 * 60000 } })),
    { id: "lenta", folio: "LENTA", fechaServicio: d2, estado: "Entregada", choferId: "isr", paradasConProblema: 1, paradasEntregadas: 3, rutaKm: 40, estadoTs: { "En ruta": t("08:00", d2), Entregada: t("14:00", d2) } },
    { id: "c", fechaServicio: d2, estado: "Cancelada", choferId: "isr" },
    { id: "x", fechaServicio: d2, estado: "Asignada", choferId: "enr" },
  ];
  const jornadas = [
    { choferId: "eli", fecha: d1, checkInEn: t("07:00", d1), checkOutEn: t("17:30", d1), llegoTarde: false },
    { choferId: "isr", fecha: d2, checkInEn: t("07:20", d2), llegoTarde: true },
  ];
  const r = indicadores({ desde: "2026-11-01", hasta: "2026-11-30", choferes, jornadas, servicios });
  const v = (k: string) => r.lista.find(x => x.clave === k)!;
  it("cada indicador trae valor, definición y sobre cuántos registros", () => {
    expect(v("checkin")).toMatchObject({ valor: 66.7, base: "2 de 3 días-chofer" });   // eli d1, isr d2 sí; enr d2 sin check-in
    expect(v("checkout")).toMatchObject({ valor: 50 });
    expect(v("completadas")).toMatchObject({ valor: 87.5, base: "7 de 8 rutas" });
    expect(v("mediana_ruta").valor).toBe(60);
    expect(v("a_primera").valor).toBe(Math.round((60 + 40) / 2));
    expect(v("cancelaciones").valor).toBe(1);
    expect(v("puntualidad").valor).toBe(50);
    for(const x of r.lista) expect(x.definicion.length).toBeGreaterThan(10);
  });
  it("tiempo fuera del rango esperado: neutral, con los registros que lo explican", () => {
    expect(r.fueraDeRango).toEqual([{ id: "lenta", folio: "LENTA", chofer: "", minutos: 360, limite: 60, tipo: "local", paradas: 4, km: 40, incidencias: 1 }]);
  });
  it("por chofer y tipo de ruta", () => {
    expect(r.porChofer.find(x => x.id === "eli")).toMatchObject({ completadas: 6, minutosTotal: 360, medianaMin: 60, local: 6, foranea: 0 });
  });
  it("mediana, periodo equivalente y tendencia mensual", () => {
    expect(mediana([5, 1, 3])).toBe(3); expect(mediana([])).toBeNull();
    expect(periodoEquivalente("2026-11-01", "2026-11-30")).toEqual({ desde: "2026-10-01", hasta: "2026-10-30" });
    expect(periodoEquivalente("2026-03-01", "2026-03-31")).toEqual({ desde: "2026-02-01", hasta: "2026-02-28" });
    expect(tendenciaMensual(["2026-10", "2026-11"], { choferes, jornadas, servicios }).map(m => m.rutas)).toEqual([0, 8]);
  });
});

import { alertasRutasSinIniciar, jornadasPorCerrar } from "./functions/lib/vigilancia.js";
import { coleccionDeAlerta as colRuta, AVISOS_PARA_OPERACIONES as OPS } from "./functions/lib/avisosOficina.js";
describe("ruta sin iniciar y jornadas olvidadas", () => {
  const hoy = "2026-12-01", h = (x: string, d = hoy) => Date.parse(`${d}T${x}:00-06:00`);
  const s = [{ id: "a", folio: "SRV-1", fechaServicio: hoy, estado: "Asignada", choferId: "eli", choferNombre: "Elías", horaServicio: "08:00", unidadPlaca: "LH23826", empresa: "TACRE" },
    { id: "b", folio: "SRV-2", fechaServicio: hoy, estado: "Asignada", choferId: "isr", choferNombre: "Israel" },
    { id: "c", folio: "SRV-3", fechaServicio: hoy, estado: "En ruta", choferId: "enr" },
    { id: "p", folio: "SRV-P", fechaServicio: hoy, estado: "Asignada", choferId: "prueba-director" }];
  it("avisa 60 min después de su hora, o a las 10:00 si no tiene hora; nunca de rutas iniciadas ni de prueba", () => {
    expect(alertasRutasSinIniciar({ servicios: s, pruebas: ["prueba-director"] }, h("08:59"))).toHaveLength(0);
    const a = alertasRutasSinIniciar({ servicios: s, pruebas: ["prueba-director"] }, h("09:01"));
    expect(a.map(x => x.id)).toEqual(["chf-sininicio-a-2026-12-01"]);
    expect(a[0].message).toBe("SRV-1 (TACRE) de Elías · placas LH23826 no se ha iniciado; su salida era a las 08:00. Confirma con el chofer.");
    expect(alertasRutasSinIniciar({ servicios: s, pruebas: ["prueba-director"] }, h("10:00")).map(x => x.folio)).toEqual(["SRV-1", "SRV-2"]);
    expect(alertasRutasSinIniciar({ servicios: s }, h("19:30"))).toHaveLength(0);
    expect(colRuta("ruta_sin_iniciar")).toBe("alertas"); expect(OPS.includes("ruta_sin_iniciar")).toBe(true);
  });
  it("cierra jornadas de días anteriores con más de 16 h; no la de hoy ni la de anoche reciente", () => {
    const j = [{ id: 1, estado: "Abierta", fecha: "2026-11-30", checkInMs: h("07:00", "2026-11-30") }, { id: 2, estado: "Abierta", fecha: hoy, checkInMs: h("07:00") },
      { id: 3, estado: "Abierta", fecha: "2026-11-30", checkInMs: h("20:00", "2026-11-30") }, { id: 4, estado: "Cerrada", fecha: "2026-11-29" }];
    expect(jornadasPorCerrar(j, h("09:00")).map(x => x.id)).toEqual([1]);
    expect(jornadasPorCerrar(j, h("12:30")).map(x => x.id)).toEqual([1, 3]);
  });
});

import { rutasAtrasadas } from "./corteOperativo.ts";
describe("rutas viejas y cierres manuales", () => {
  it("lista las abiertas de días anteriores, de la más vieja a la más nueva", () => {
    const xs = [{ id: "1", folio: "SRV-7", fechaServicio: "2026-11-27", estado: "Asignada" }, { id: "2", folio: "SRV-4", fechaServicio: "2026-11-27", estado: "En ruta" },
      { id: "3", folio: "SRV-6", fechaServicio: "2026-11-25", estado: "Asignada" }, { id: "4", folio: "SRV-14", fechaServicio: "2026-12-01", estado: "Asignada" }, { id: "5", fechaServicio: "2026-11-20", estado: "Entregada" }];
    expect(rutasAtrasadas(xs, "2026-12-01").map(s => s.folio)).toEqual(["SRV-6", "SRV-4", "SRV-7"]);
  });
  it("una ruta cerrada a mano cuenta como completada pero no entra a los tiempos", () => {
    const t0 = Date.parse("2026-11-03T08:00:00-06:00");
    const r = indicadores({ desde: "2026-11-01", hasta: "2026-11-30", hoy: "2026-12-01", choferes: [{ id: "a", nombre: "A" }], jornadas: [],
      servicios: [{ id: "x", fechaServicio: "2026-11-03", estado: "Entregada", choferId: "a", cierreManual: { accion: "terminar" }, estadoTs: { "En ruta": t0, Entregada: t0 + 5 * 86400000 } }] });
    expect(r.lista.find(x => x.clave === "completadas")!.valor).toBe(100);
    expect(r.lista.find(x => x.clave === "mediana_ruta")!.valor).toBeNull();
  });
  it("las dudas de odómetro contra lecturas imposibles no se cuentan como pendientes", () => {
    const f = corteDelDia({ dia: "2026-11-30", ahoraMs: Date.parse("2026-11-30T12:00:00-06:00"), choferes: [{ id: "a", nombre: "A" }], servicios: [],
      jornadas: [{ choferId: "a", fecha: "2026-11-30", checkInEn: Date.parse("2026-11-30T07:00:00-06:00"), dudas: ["odómetro 22,126 km, menor al último de LH23826 (1,234,567 km, VICTOR HUGO 2026-11-26)", "foto del tablero borrosa"] }] });
    expect(f[0].pendientesCorregir).toEqual(["Entrada: foto del tablero borrosa"]);
  });
});
