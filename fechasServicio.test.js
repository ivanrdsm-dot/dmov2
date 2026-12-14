import { describe, it, expect } from "vitest";
import { finServicio, vigenteEn, diaDelViaje, rangoCorto, etiquetaViaje, errorRangoFechas, camposFechas, diasDelServicio, terminoAntesDe, MAX_DIAS_SERVICIO } from "./functions/lib/fechasServicio.js";

const cabos = { fechaServicio: "2026-12-10", fechaFin: "2026-12-15", foraneo: true };

describe("vigencia de un servicio por rango de fechas", () => {
  it("un viaje de varios días está vigente cada día del rango, inclusive", () => {
    expect(["2026-12-09", "2026-12-10", "2026-12-12", "2026-12-15", "2026-12-16"].map(d => vigenteEn(cabos, d))).toEqual([false, true, true, true, false]);
    expect(diasDelServicio(cabos)).toHaveLength(6);
    expect(terminoAntesDe(cabos, "2026-12-15")).toBe(false);
    expect(terminoAntesDe(cabos, "2026-12-16")).toBe(true);
  });
  it("sin fecha de fin vale solo el día de salida; un foráneo usa su regreso estimado", () => {
    expect(finServicio({ fechaServicio: "2026-12-10" })).toBe("2026-12-10");
    expect(vigenteEn({ fechaServicio: "2026-12-10" }, "2026-12-11")).toBe(false);
    const est = { fechaServicio: "2026-12-12", foraneo: true, regresoEstimado: "2026-12-17" };
    expect(finServicio(est)).toBe("2026-12-17");
    expect(etiquetaViaje(est, "2026-12-14")).toBe("12 al 17 dic · día 3 de 6 (regreso estimado)");
    /* Un local no se alarga por un regreso estimado viejo. */
    expect(finServicio({ ...est, foraneo: false })).toBe("2026-12-12");
    /* La fecha capturada por la oficina manda sobre el estimado. */
    expect(finServicio({ ...est, fechaFin: "2026-12-15" })).toBe("2026-12-15");
  });
  it("sin fecha de salida no es vigente nunca", () => {
    expect(vigenteEn({ fechaFin: "2026-12-15" }, "2026-12-12")).toBe(false);
    expect(diasDelServicio({})).toEqual([]);
  });
  it("cuenta el día del viaje y arma el texto corto", () => {
    expect(diaDelViaje(cabos, "2026-12-12")).toEqual({ n: 3, total: 6 });
    expect(diaDelViaje({ fechaServicio: "2026-12-10" }, "2026-12-10")).toBeNull();
    expect(etiquetaViaje(cabos, "2026-12-12")).toBe("10 al 15 dic · día 3 de 6");
    expect(etiquetaViaje(cabos, "2026-12-20")).toBe("10 al 15 dic");
    expect(rangoCorto("2026-11-30", "2026-12-02")).toBe("30 nov al 2 dic");
    expect(rangoCorto("2026-12-10", "2026-12-10")).toBe("10 dic");
  });
  it("valida el rango", () => {
    expect(errorRangoFechas("2026-12-10", "2026-12-15")).toBe("");
    expect(errorRangoFechas("2026-12-10", "")).toBe("");
    expect(errorRangoFechas("2026-12-10", "2026-12-09")).toMatch(/antes de la salida/);
    expect(errorRangoFechas("2026-12-10", "2027-12-15")).toMatch(/más de 31 días/);
    expect(diasDelServicio({ fechaServicio: "2026-12-10", fechaFin: "2027-12-10" })).toHaveLength(MAX_DIAS_SERVICIO);
  });
  it("arma los campos que se guardan", () => {
    expect(camposFechas({ fechaServicio: "2026-12-10", fechaFin: "2026-12-15" })).toEqual({ fechaFin: "2026-12-10", diasServicio: ["2026-12-10"] });
    expect(camposFechas(cabos)).toMatchObject({ fechaFin: "2026-12-15", regresoEstimado: "2026-12-15", diasFuera: 6, diasFueraManual: true });
    expect(camposFechas(cabos).diasServicio).toEqual(["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"]);
    expect(camposFechas({ fechaServicio: "2026-12-12", foraneo: true, regresoEstimado: "2026-12-13" })).toEqual({ diasServicio: ["2026-12-12", "2026-12-13"] });
    expect(camposFechas({ fechaServicio: "" })).toEqual({ fechaFin: "", diasServicio: [] });
  });
});

/* Las vistas del día con un viaje de varios días. */
import { rutaVigente } from "./functions/lib/jornadaReglas.js";
import { planDelDia } from "./planDia.ts";
import { corteDelDia, rutasAtrasadas } from "./corteOperativo.ts";
import { kpisServicios } from "./servicios.ts";
import { armarCronograma } from "./cronograma.ts";
import { resumenOperacion } from "./operacion.ts";

describe("vistas del día con un viaje de varios días", () => {
  const viaje = { id: "s1", folio: "SRV-2026-0030", empresa: "Drac", choferId: "c1", choferNombre: "Elías", estado: "Asignada", ...cabos };
  const dia3 = "2026-12-12", ahora = Date.parse("2026-12-12T11:00:00-06:00");

  it("app del chofer: la ve todo el viaje y deja de verla después (si no la inició)", () => {
    expect(rutaVigente(viaje, dia3)).toBe(true);
    expect(rutaVigente(viaje, "2026-12-15")).toBe(true);
    expect(rutaVigente(viaje, "2026-12-16")).toBe(false);
    expect(rutaVigente({ ...viaje, estado: "En ruta" }, "2026-12-16")).toBe(true);   // sigue manejando: un día más
  });
  it("plan del día y KPIs: el chofer tiene ruta el día 3", () => {
    const p = planDelDia({ choferes: [{ id: "c1", nombre: "Elías" }], servicios: [viaje], sinRuta: [], dia: dia3, ahoraMs: ahora });
    expect(p.filas[0].estado).toBe("con_ruta");
    expect(kpisServicios([viaje], ahora, dia3).paraHoy).toBe(1);
    expect(kpisServicios([viaje], ahora, "2026-12-16").paraHoy).toBe(0);
  });
  it("corte: aparece con su rango, no como ruta atrasada hasta que pasa su último día", () => {
    const c = corteDelDia({ dia: dia3, ahoraMs: ahora, choferes: [{ id: "c1", nombre: "Elías" }], jornadas: [], servicios: [viaje] });
    expect(c[0].rutas[0]).toMatchObject({ folio: "SRV-2026-0030", viaje: "10 al 15 dic · día 3 de 6", deOtroDia: false });
    expect(rutasAtrasadas([viaje], dia3)).toHaveLength(0);
    expect(rutasAtrasadas([viaje], "2026-12-16")).toHaveLength(1);
  });
  it("operación: el chofer tiene su ruta el día 3", () => {
    const r = resumenOperacion({ choferes: [{ id: "c1", nombre: "Elías" }], jornadas: [], servicios: [viaje], ubicaciones: {}, dia: dia3, ahoraMs: ahora });
    expect(r.filas[0].ruta?.folio).toBe("SRV-2026-0030");
  });
  it("cronograma: la línea del día 3 empieza ese día, no el día que salió", () => {
    const enRuta = { ...viaje, estado: "En ruta", estadoTs: { "En ruta": Date.parse("2026-12-10T07:00:00-06:00") } };
    const c = armarCronograma({ servicios: [enRuta], paradas: {}, jornadas: [], dia: dia3, ahoraMs: ahora });
    expect(c.filas[0].inicioMs).toBe(Date.parse("2026-12-12T00:00:00-06:00"));
    expect(c.filas[0].viaje).toBe("10 al 15 dic · día 3 de 6");
  });
});

describe("regreso de viajes foráneos", () => {
  it("falta el regreso si es foráneo y no hay fin capturado (o el fin es el mismo día porque nació local)", async () => {
    const { faltaRegreso } = await import("./functions/lib/fechasServicio.js");
    expect(faltaRegreso({ foraneo: false, fechaServicio: "2026-12-14" })).toBe(false);
    expect(faltaRegreso({ foraneo: true, fechaServicio: "2026-12-14", regresoEstimado: "2026-12-19" })).toBe(true);
    expect(faltaRegreso({ foraneo: true, fechaServicio: "2026-12-14", fechaFin: "2026-12-14" })).toBe(true);
    expect(faltaRegreso({ foraneo: true, fechaServicio: "2026-12-14", fechaFin: "2026-12-14", diasFueraManual: true })).toBe(false);
    expect(faltaRegreso({ foraneo: true, fechaServicio: "2026-12-14", fechaFin: "2026-12-19" })).toBe(false);
  });

  it("la app pregunta '¿ya regresaste?' desde el día de regreso, ya entregado y sin confirmar", async () => {
    const { preguntarRegreso } = await import("./functions/lib/fechasServicio.js");
    const s = { foraneo: true, estado: "Entregada", fechaServicio: "2026-12-14", fechaFin: "2026-12-17" };
    expect(preguntarRegreso(s, "2026-12-16")).toBe(false);
    expect(preguntarRegreso(s, "2026-12-17")).toBe(true);
    expect(preguntarRegreso(s, "2026-12-20")).toBe(true);
    expect(preguntarRegreso(s, "2026-12-24")).toBe(true);
    expect(preguntarRegreso(s, "2026-12-25")).toBe(false);   // más de 7 días: ya lo ve la oficina
    expect(preguntarRegreso({ ...s, estado: "En ruta" }, "2026-12-17")).toBe(false);
    expect(preguntarRegreso({ ...s, regresoConfirmadoEn: 1 }, "2026-12-17")).toBe(false);
    expect(preguntarRegreso({ ...s, foraneo: false }, "2026-12-17")).toBe(false);
    /* Sin fin capturado usa el regreso estimado. */
    expect(preguntarRegreso({ foraneo: true, estado: "Entregada", fechaServicio: "2026-12-14", regresoEstimado: "2026-12-18" }, "2026-12-18")).toBe(true);
  });

  it("al reclasificar un servicio que nació local como foráneo, el fin del mismo día no se toma como regreso", async () => {
    const { camposFechas, diasDelServicio } = await import("./functions/lib/fechasServicio.js");
    const nacioLocal = { fechaServicio: "2026-12-14", fechaFin: "2026-12-14" };
    const f = camposFechas({ ...nacioLocal, foraneo: true, regresoEstimado: "2026-12-19", fechaFin: "" });
    expect(f.fechaFin).toBeUndefined();
    expect(f.diasServicio).toEqual(diasDelServicio({ foraneo: true, fechaServicio: "2026-12-14", regresoEstimado: "2026-12-19" }));
    expect(f.diasServicio).toHaveLength(6);
  });
});
