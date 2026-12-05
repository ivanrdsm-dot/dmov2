import { describe, it, expect } from "vitest";
import { revisarUbicacion, evaluarCierreParada, UBICACION_PENDIENTE_OK } from "./functions/lib/paradas.js";
import { leerPendientes, agregarPendiente, quitarPendiente } from "./ubicacionPendiente.js";

const ahora = Date.parse("2026-11-30T15:00:00Z");
describe("ubicación pendiente de validar (nunca bloquea el registro)", () => {
  it("sin GPS, impreciso o viejo: se registra marcado; bueno: sin marca", () => {
    expect(revisarUbicacion({}, ahora)).toMatchObject({ hay: false, pendiente: true, motivos: ["sin ubicación del GPS"], ll: {} });
    expect(revisarUbicacion({ lat: 19.4, lng: -99.1, precisionM: 400, posTMs: ahora }, ahora).motivos).toEqual(["GPS impreciso (±400 m)"]);
    expect(revisarUbicacion({ lat: 19.4, lng: -99.1, precisionM: 10, posTMs: ahora - 10 * 60000 }, ahora).motivos).toEqual(["la ubicación no era del momento"]);
    expect(revisarUbicacion({ lat: 19.4, lng: -99.1, precisionM: 12, posTMs: ahora - 30000 }, ahora)).toMatchObject({ hay: true, pendiente: false, ll: { lat: 19.4, lng: -99.1 } });
    expect(revisarUbicacion({ lat: 0, lng: 0 }, ahora).hay).toBe(false);
  });
  it("al cerrar parada dice si el problema es del GPS (se puede guardar pendiente) o si está lejos (no)", () => {
    const parada = { id: "p1", estado: "Pendiente", lat: 19.4326, lng: -99.1332, radioM: 150 };
    const ev = { fotos: ["evidencias/x/1.jpg"], receptor: "Ana" };
    expect(evaluarCierreParada({ parada, posicion: null, ahoraMs: ahora, evidencia: ev }).ubicacion).toBe("sin_posicion");
    expect(evaluarCierreParada({ parada, posicion: { lat: 19.4326, lng: -99.1332, tMs: ahora - 20 * 60000, precisionM: 10 }, ahoraMs: ahora, evidencia: ev }).ubicacion).toBe("vieja");
    const lejos = evaluarCierreParada({ parada, posicion: { lat: 19.55, lng: -99.2, tMs: ahora, precisionM: 8 }, ahoraMs: ahora, evidencia: ev });
    expect(lejos.ubicacion).toBe("lejos");
    expect(UBICACION_PENDIENTE_OK.includes(lejos.ubicacion)).toBe(false);
    expect(evaluarCierreParada({ parada, posicion: { lat: 19.4326, lng: -99.1332, tMs: ahora, precisionM: 8 }, ahoraMs: ahora, evidencia: ev }).permitido).toBe(true);
  });
});

const almacen = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
describe("lista de registros con ubicación pendiente en el celular", () => {
  it("agrega sin duplicar, quita y olvida lo de más de 2 días", () => {
    const a = almacen();
    agregarPendiente(a, "ch1", { tipo: "entrada", fecha: "2026-11-30", etiqueta: "Entrada de hoy" }, ahora);
    agregarPendiente(a, "ch1", { tipo: "entrada", fecha: "2026-11-30", etiqueta: "Entrada de hoy" }, ahora);
    agregarPendiente(a, "ch1", { tipo: "parada", servicioId: "s1", paradaId: "p1", etiqueta: "Bodega" }, ahora);
    expect(leerPendientes(a, "ch1", ahora)).toHaveLength(2);
    quitarPendiente(a, "ch1", { tipo: "entrada", fecha: "2026-11-30" }, ahora);
    expect(leerPendientes(a, "ch1", ahora).map(x => x.tipo)).toEqual(["parada"]);
    expect(leerPendientes(a, "ch1", ahora + 3 * 86400000)).toHaveLength(0);
    expect(leerPendientes(a, "otro", ahora)).toHaveLength(0);
  });
});
