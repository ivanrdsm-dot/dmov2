import { describe, it, expect } from "vitest";
import { ms, diaCDMX, choferesEnVivo, oficinaEnVivo, dineroDelMes, cosasRaras } from "./centroMando.ts";

const AHORA = Date.parse("2026-12-11T18:00:00Z"); // 12:00 en CDMX, viernes
const HOY = diaCDMX(AHORA);

describe("centro de mando", () => {
  it("lee fechas del sistema y el día en CDMX", () => {
    expect(ms({ seconds: 10 })).toBe(10000);
    expect(ms("2026-12-11T07:45")).toBe(Date.parse("2026-12-11T13:45:00Z"));
    expect(ms(null)).toBeNull();
    expect(HOY).toBe("2026-12-11");
    expect(diaCDMX(Date.parse("2026-12-12T03:00:00Z"))).toBe("2026-12-11");
  });

  it("choferes en vivo: señal, turno y rutas de hoy; deja fuera inactivos y pruebas", () => {
    const v = choferesEnVivo({ hoy: HOY, ahoraMs: AHORA,
      choferes: [{ id: "a", nombre: "Ana" }, { id: "b", nombre: "Beto" }, { id: "x", nombre: "🧪 PRUEBA" }, { id: "z", nombre: "Zoe", activo: false }],
      ubicaciones: { a: { tMs: AHORA - 60000, lat: 19.4, lng: -99.1 }, b: { tMs: AHORA - 3 * 3600000 } },
      servicios: [{ id: "s1", folio: "SRV-1", choferId: "a", fechaServicio: HOY, estado: "En ruta" }, { id: "s2", folio: "SRV-2", choferId: "a", fechaServicio: HOY, estado: "Cancelada" }],
      jornadas: [{ choferId: "a", fecha: HOY, estado: "Abierta", llegoTarde: true, tardeMin: 12 }] });
    expect(v.map(c => c.nombre)).toEqual(["Ana", "Beto"]);
    expect(v[0]).toMatchObject({ senal: "en vivo", turno: "En turno", tarde: 12, lat: 19.4 });
    expect(v[0].rutasHoy.map(r => r.folio)).toEqual(["SRV-1"]);
    expect(v[1]).toMatchObject({ senal: "sin señal", turno: "Sin entrada", lat: null });
  });

  it("oficina en vivo: arma la línea de tiempo de hoy y no cuenta lo que hizo el sistema", () => {
    const of = oficinaEnVivo({ hoy: HOY,
      oficina: [{ nombre: "Ilse", fecha: HOY, checkInEn: Date.parse("2026-12-11T13:11:00Z"), llegoTarde: true, tardeMin: 11 }],
      servicios: [{ folio: "SRV-9", empresa: "POD", creadoPorNombre: "Ilse", creadoEn: Date.parse("2026-12-11T13:45:00Z"), fechaServicio: HOY },
        { folio: "SRV-8", creadoPorNombre: "Ilse", creadoEn: Date.parse("2026-12-10T13:45:00Z") }],
      puntos: [{ nombre: "Bodega", actualizadoPor: "Sistema", creadoEn: AHORA }],
      cotizaciones: [] });
    expect(of).toHaveLength(1);
    expect(of[0].nombre).toBe("Ilse");
    expect(of[0].tarde).toBe(11);
    expect(of[0].eventos.map(e => e.que)).toEqual(["Dio de alta SRV-9", "Registró su entrada"]);
  });

  it("oficina en vivo usa la bitácora y no repite lo que ya está ahí", () => {
    const of = oficinaEnVivo({ hoy: HOY, oficina: [], puntos: [], cotizaciones: [],
      servicios: [{ id: "s9", folio: "SRV-9", creadoPorNombre: "Ilse", creadoEn: AHORA - 60000, fechaServicio: HOY }],
      bitacora: [{ ts: AHORA - 60000, quien: "Ilse", accion: "crear", coleccion: "servicios", docId: "s9", resumen: "Creó servicio SRV-9" },
        { ts: AHORA - 30000, quien: "Ilse", accion: "editar", coleccion: "servicios", docId: "s9", resumen: "Editó servicio SRV-9: Asignada → Entregada" },
        { ts: AHORA, quien: "Sistema", accion: "editar", resumen: "no cuenta" }] });
    expect(of[0].eventos.map(e => e.que)).toEqual(["Editó servicio SRV-9: Asignada → Entregada", "Creó servicio SRV-9"]);
  });

  it("dinero del mes: vendido en servicios, cobrado y por cobrar", () => {
    const d = dineroDelMes({ hoy: HOY, cierres: [], balanzas: [], gastos: [],
      facturas: [{ id: "f1", status: "Pagada", total: 1160, subtotal: 1000, mesOp: "Dic", anio: 2026, fechaPago: "2026-12-11" },
        { id: "f2", status: "Pendiente", total: 5800, subtotal: 5000, mesOp: "Ago", anio: 2026, fechaEmision: "2026-08-01" }],
      servicios: [{ id: "s1", fechaServicio: "2026-12-03", estado: "Entregada" }, { id: "s2", fechaServicio: "2026-12-04", estado: "Entregada" }],
      cotizaciones: [{ servicioId: "s1", precioAprobado: 3000, estado: "Enviada" }, { servicioId: "s2", estado: "Propuesta" }] });
    expect(d.ventaMes).toBe(1000);
    expect(d.vendidoServicios).toBe(3000);
    expect(d.sinPrecio).toBe(1);
    expect(d.cobradoHoy).toBe(1160);
    expect(d.porCobrar).toBe(5800);
    expect(d.vencido60).toBe(5800);
    expect(d.equilibrio).toBeNull(); // sin gastos reales no se inventa
  });

  it("cosas raras: chofer con ruta sin señal, rutas atoradas, alertas abiertas y cobranza vencida", () => {
    const vivos = [{ id: "b", nombre: "Beto", senal: "sin señal", minutos: 90, turno: "En turno", rutasHoy: [{ folio: "SRV-1", estado: "En ruta" }] }];
    const r = cosasRaras({ vivos, oficina: [], hoy: HOY, ahoraMs: AHORA,
      dinero: { vencido60: 5800, vencidas: [{ folio: "A1", empresa: "X" }], equilibrio: null, gastosMeses: [], mesGasto: -1, porTipo: [] },
      servicios: [{ folio: "SRV-0", estado: "Asignada", fechaServicio: "2026-12-09" }],
      cotizaciones: [], solicitudes: [],
      alertasDirector: [{ type: "km_sin_explicar", msg: "79 km sin explicar", choferNombre: "Beto", ts: AHORA }, { type: "checkin_registrado", informativa: true }, { type: "km_sin_explicar", atendida: true }],
      alertas: [], oficinaHoy: [{ fecha: HOY, checkInEn: AHORA - 3600000 }] });
    const titulos = r.map(x => x.titulo);
    expect(titulos).toContain("Beto tiene ruta y no manda ubicación");
    expect(titulos).toContain("Kilómetros sin explicar");
    expect(titulos).toContain("1 ruta de días pasados sin cerrar");
    expect(titulos.some(t => t.includes("más de 60 días"))).toBe(true);
    expect(r[0].nivel).toBe("rojo");
    expect(r.find(x => x.titulo === "Kilómetros sin explicar").detalle).toBe("Beto: 79 km sin explicar");
  });
});
