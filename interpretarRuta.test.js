import { describe, it, expect } from "vitest";
import { catalogosParaIA, limpiarInterpretacion, horaValida, telefonoValido } from "./functions/lib/interpretarRuta.js";

const datos = {
  choferes: [
    { id: "c1", nombre: "ENRIQUE VITE VALLE" },
    { id: "c2", nombre: "VICTOR HUGO CORTE DE LA CONCHA" },
    { id: "c3", nombre: "CHOFER DADO DE BAJA", status: "Inactivo" },
    { id: "c4", nombre: "PRUEBA DIRECTOR", prueba: true },
  ],
  unidades: [{ placa: "kv1043a", autorizada: true }, { placa: "LH23826", autorizada: true }, { placa: "NKV1043A", autorizada: false }, { placa: "77AA7Z", autorizada: true, status: "Baja" }],
  cuentas: [{ nombre: "Canon" }, { nombre: "SCJ" }, { nombre: "Canon" }],
  lugares: [
    { id: "l1", nombre: "Spakio Tultitlán", direccion: "Av. Estado de México", lat: 19.6, lng: -99.1, pinConfirmado: true },
    { id: "l2", nombre: "Sin coordenadas", direccion: "x" },
    { id: "l3", nombre: "Inactivo", lat: 19, lng: -99, activo: false },
  ],
};
const cat = catalogosParaIA(datos);
const HOY = "2026-12-07";

describe("catalogosParaIA", () => {
  it("solo da a la IA lo que la oficina puede elegir", () => {
    expect(cat.choferes.map(c => c.id)).toEqual(["c1", "c2"]);   // sin bajas ni choferes de prueba
    expect(cat.placas).toEqual(["KV1043A", "LH23826"]);           // solo autorizadas y sin baja
    expect(cat.clientes).toEqual(["Canon", "SCJ"]);               // sin repetidos
    expect(cat.lugares.map(l => l.id)).toEqual(["l1"]);           // con ubicación y activos
  });
  it("el director sí ve a los choferes de prueba", () => {
    expect(catalogosParaIA(datos, { esAdmin: true }).choferes.map(c => c.id)).toContain("c4");
  });
});

describe("limpiarInterpretacion", () => {
  it("acepta lo que está en las listas y normaliza", () => {
    const r = limpiarInterpretacion({ choferId: "c1", segundoChoferId: "c2", placa: "kv-1043a", cliente: "canon", fecha: "2026-12-08", hora: "8:00",
      telCliente: "+52 55 1234 5678", paradas: [{ tipo: "carga", lugarId: "l1", busqueda: "", nombre: null }, { tipo: "entrega", lugarId: null, busqueda: "Walmart Toreo, Naucalpan", telefono: "55-9911-2326", horaPactada: "15:30" }],
      indicaciones: "Pedir firma y sello", dudas: [] }, cat, HOY);
    expect(r.choferId).toBe("c1"); expect(r.choferNombre).toBe("ENRIQUE VITE VALLE");
    expect(r.segundoChoferId).toBe("c2");
    expect(r.placa).toBe("KV1043A");
    expect(r.cliente).toBe("Canon");                 // como está escrito en la lista
    expect(r.fecha).toBe("2026-12-08"); expect(r.hora).toBe("08:00");
    expect(r.telCliente).toBe("5512345678");
    expect(r.paradas).toEqual([
      { tipo: "carga", lugarId: "l1", busqueda: "Spakio Tultitlán", nombre: "Spakio Tultitlán", contacto: "", telefono: "", horaPactada: "" },
      { tipo: "entrega", lugarId: "", busqueda: "Walmart Toreo, Naucalpan", nombre: "", contacto: "", telefono: "5599112326", horaPactada: "15:30" }]);
    expect(r.dudas).toEqual([]);
  });

  it("descarta lo que no está en las listas y avisa (nunca inventa)", () => {
    const r = limpiarInterpretacion({ choferId: "inventado", choferMencionado: "Pedro", placa: "NKV1043A", fecha: "2026-12-01", paradas: [{ tipo: "entrega", lugarId: "zzz", busqueda: "" }] }, cat, HOY);
    expect(r.choferId).toBe("");
    expect(r.placa).toBe("");
    expect(r.fecha).toBe("");
    expect(r.paradas).toEqual([]);   // sin lugar válido ni texto para buscar
    expect(r.dudas.join(" ")).toMatch(/Pedro/);
    expect(r.dudas.join(" ")).toMatch(/NKV1043A/);
    expect(r.dudas.join(" ")).toMatch(/ya pasó/);
  });

  it("el segundo chofer no puede ser el mismo que el principal", () => {
    expect(limpiarInterpretacion({ choferId: "c1", segundoChoferId: "c1" }, cat, HOY).segundoChoferId).toBe("");
  });

  it("un cliente nuevo se queda como lo escribieron", () => {
    expect(limpiarInterpretacion({ cliente: "  Farmacias  del Ahorro " }, cat, HOY).cliente).toBe("Farmacias del Ahorro");
  });

  it("aguanta una respuesta vacía o rota", () => {
    const r = limpiarInterpretacion(null, cat, HOY);
    expect(r).toMatchObject({ choferId: "", placa: "", fecha: "", hora: "", cliente: "", paradas: [], dudas: [] });
  });

  it("máximo 30 lugares, y lo dice", () => {
    const r = limpiarInterpretacion({ paradas: Array.from({ length: 35 }, (_, i) => ({ tipo: "entrega", busqueda: "Lugar " + i })) }, cat, HOY);
    expect(r.paradas).toHaveLength(30);
    expect(r.dudas.join(" ")).toMatch(/30/);
  });
});

describe("horaValida y telefonoValido", () => {
  it("horas", () => {
    expect(horaValida("9")).toBe("09:00"); expect(horaValida("9.30")).toBe("09:30"); expect(horaValida("15:05")).toBe("15:05");
    expect(horaValida("25:00")).toBe(""); expect(horaValida("mañana")).toBe(""); expect(horaValida(null)).toBe("");
  });
  it("no repite una duda que la IA ya hizo sobre el mismo nombre", () => {
    const r = limpiarInterpretacion({ choferMencionado: "Juan", dudas: ["No hay ningún chofer llamado Juan en la lista. ¿Quién es?"] }, cat, HOY);
    expect(r.dudas).toEqual(["No hay ningún chofer llamado Juan en la lista. ¿Quién es?"]);
    const r2 = limpiarInterpretacion({ choferMencionado: "Pedro", dudas: ["Falta la hora."] }, cat, HOY);
    expect(r2.dudas).toHaveLength(2);
  });
  it("teléfonos", () => {
    expect(telefonoValido("+52 1 55 1234 5678")).toBe("5512345678"); expect(telefonoValido("12345")).toBe(""); expect(telefonoValido(undefined)).toBe("");
  });
});
