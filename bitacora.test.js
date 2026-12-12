import { describe, it, expect } from "vitest";
import { cambiosEntre, corto, quienFue, entradaBitacora, entradaDeEvento } from "./functions/lib/bitacora.js";

const ts = s => ({ seconds: s, nanoseconds: 0 });

describe("bitácora de cambios", () => {
  it("solo cuenta los campos que cambiaron de verdad", () => {
    const c = cambiosEntre({ estado: "Asignada", actualizadoEn: ts(1), notas: "a", pin: "1234", rutaLinea: "x" },
                           { estado: "Entregada", actualizadoEn: ts(2), notas: "a", pin: "9999", rutaLinea: "y" });
    expect(c).toEqual([{ campo: "estado", antes: "Asignada", despues: "Entregada" }]);
    expect(cambiosEntre({ a: [1, 2] }, { a: [1, 2] })).toEqual([]);
    expect(cambiosEntre({}, { entregadoEn: ts(5) })).toEqual([]);   // solo se selló una hora
  });

  it("valores cortos y legibles", () => {
    expect(corto(true)).toBe("sí");
    expect(corto([1, 2, 3])).toBe("lista de 3");
    expect(corto(null)).toBe("—");
    expect(corto(ts(Date.parse("2026-12-11T13:45:00Z") / 1000))).toBe("2026-12-11 07:45");
    expect(corto("x".repeat(100)).length).toBe(80);
  });

  it("quién fue: la sesión de la app manda; si fue el servidor, lo que dice el documento", () => {
    expect(quienFue({ authType: "app_user", authId: "u1", nombres: { u1: "Ilse" } })).toEqual({ quien: "Ilse", uid: "u1", via: "app" });
    expect(quienFue({ authType: "service_account", despues: { creadoPor: "ZUa0hF1axGN8UbjjETb0k5Kwz482", creadoPorNombre: "Ilse" } }).quien).toBe("Ilse");
    expect(quienFue({ authType: "service_account", despues: { creadoPorNombre: "Sistema · al asignar" } }).quien).toBe("Sistema");
  });

  it("arma la entrada: crear, editar con estado y nada si no cambió", () => {
    const e = entradaBitacora({ coleccion: "servicios", id: "s1", antes: { folio: "SRV-1", estado: "Asignada" }, despues: { folio: "SRV-1", estado: "Entregada" },
      authType: "app_user", authId: "u1", nombres: { u1: "Ilse" } });
    expect(e).toMatchObject({ accion: "editar", quien: "Ilse", via: "app", resumen: "Editó servicio SRV-1: Asignada → Entregada" });
    expect(entradaBitacora({ coleccion: "puntos_entrega", id: "p", antes: null, despues: { nombre: "Bodega", actualizadoPor: "Ilse" } }).resumen).toBe("Creó lugar Bodega");
    expect(entradaBitacora({ coleccion: "servicios", id: "s1", antes: { estado: "A", actualizadoEn: ts(1) }, despues: { estado: "A", actualizadoEn: ts(2) } })).toBeNull();
    expect(entradaBitacora({ coleccion: "ubicaciones", id: "x", antes: null, despues: { lat: 1 } })).toBeNull();
  });

  it("eventos de servicio que anota el servidor", () => {
    const e = entradaDeEvento({ servicioId: "s1", folio: "SRV-9", ev: { tipo: "ruta_editada", agregadas: ["Bodega"], quitadas: [], actorNombre: "Ilse", actorUid: "u1" } });
    expect(e.resumen).toBe("Editó la ruta de SRV-9: agregó Bodega");
    expect(e.quien).toBe("Ilse");
    expect(entradaDeEvento({ servicioId: "s1", folio: "SRV-9", ev: { tipo: "chofer_enterado", actorRol: "chofer" } })).toBeNull();
  });
});
