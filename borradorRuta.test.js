import { describe, it, expect } from "vitest";
import { guardarBorrador, leerBorrador, quitarBorrador, guardarPendiente, leerPendiente, tieneContenido, VIGENCIA_BORRADOR_MS } from "./borradorRuta.js";

const almacen = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, removeItem: k => { delete m[k]; } }; };
const parada = { tipo: "entrega", nombre: "Bodega", lat: 19.4, lng: -99.1, clave: 1 };

describe("borrador de Asignar ruta", () => {
  it("guarda y recupera por chofer; sin chofer da el más reciente", () => {
    const a = almacen();
    guardarBorrador(a, "ilse", { choferId: "elias", cliente: "Somos Uno", paradas: [parada] }, 1000);
    guardarBorrador(a, "ilse", { choferId: "israel", cliente: "Otro", paradas: [] }, 2000);
    expect(leerBorrador(a, "ilse", "elias", 3000).cliente).toBe("Somos Uno");
    expect(leerBorrador(a, "ilse", "", 3000).choferId).toBe("israel");
    expect(leerBorrador(a, "otra", "elias", 3000)).toBeNull();
  });
  it("vacío no se guarda; viejo no se recupera; al mandar se quita", () => {
    const a = almacen();
    expect(tieneContenido({ choferId: "x", cliente: " ", paradas: [] })).toBe(false);
    guardarBorrador(a, "ilse", { choferId: "x", cliente: "", paradas: [] }, 1000);
    expect(leerBorrador(a, "ilse", "x", 1000)).toBeNull();
    guardarBorrador(a, "ilse", { choferId: "x", indicaciones: "andén 3", paradas: [] }, 1000);
    expect(leerBorrador(a, "ilse", "x", 1000 + VIGENCIA_BORRADOR_MS + 1)).toBeNull();
    guardarBorrador(a, "ilse", { choferId: "y", indicaciones: "ok", paradas: [] }, 5000);
    quitarBorrador(a, "ilse", "y");
    expect(leerBorrador(a, "ilse", "y", 5000)).toBeNull();
  });
  it("la ruta a medias sobrevive a recargar y se limpia", () => {
    const a = almacen();
    guardarPendiente(a, "ilse", { id: "s1", folio: "SRV-2026-0100", choferId: "elias" });
    expect(leerPendiente(a, "ilse")).toMatchObject({ id: "s1", folio: "SRV-2026-0100" });
    guardarPendiente(a, "ilse", null);
    expect(leerPendiente(a, "ilse")).toBeNull();
  });
  it("si el celular no deja guardar, no truena", () => {
    const roto = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("lleno"); }, removeItem: () => {} };
    expect(guardarBorrador(roto, "ilse", { choferId: "a", cliente: "c", paradas: [] })).toBe(false);
    expect(leerBorrador(roto, "ilse", "a")).toBeNull();
  });
});
