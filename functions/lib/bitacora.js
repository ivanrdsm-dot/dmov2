/* BITÁCORA DE CAMBIOS · lógica pura (sin Firebase). Probada en bitacora.test.js.
   Cada vez que alguien crea, edita o borra algo importante, el servidor guarda quién fue, cuándo,
   qué documento y qué campos cambiaron (antes → después). Nadie la puede editar ni borrar. */

/** Colecciones que se registran (las de mucho movimiento automático, como ubicaciones, no). */
export const COLECCIONES = {
  servicios: "servicio", cotizaciones_logistica: "cotización", solicitudes: "pedido", puntos_entrega: "lugar",
  facturas: "factura", choferes: "chofer", unidades: "unidad", cuentas: "cliente", pagosProveedores: "pago a proveedor",
  viaticos: "gasto", dmov_usuarios: "usuario", gastosChofer: "gasto de chofer", presupuestos: "presupuesto",
  proveedores: "proveedor", tarifario: "precio", cotizaciones: "cotización (cotizador)", rutas: "ruta",
};

/* Campos que cambian solos o que solo acompañan un cambio real: no cuentan como cambio. */
const IGNORAR = new Set(["actualizadoEn", "updatedAt", "actualizadoPor", "actualizadoPorNombre", "actualizadoPorUid", "rutaLinea", "rutaLineaEn",
  "rutaLineaFuente", "rutaDuracionSeg", "estadoTs", "ultimaUbicacion", "puntosGps", "maxDistEntradaM", "lastSeen", "version", "_v",
  "pin", "pinSaltED", "pinCreadoEn", "ticketURL", "texto", "adjuntos", "resultado", "entrada"]);
/* Campos que nunca se copian a la bitácora (datos sensibles). */
const SENSIBLES = /^(pin|pinSaltED|pinCreadoEn)$|password|token|secret|clabe|tarjeta|numeroCuenta|cuentaBancaria/i;

const esTs = v => v && typeof v === "object" && (typeof v.toMillis === "function" || (typeof v.seconds === "number" && typeof v.nanoseconds === "number"));
const t = v => (v === null || v === undefined ? "" : String(v)).trim();

/** Texto corto y legible de un valor, para mostrar "antes → después". */
export function corto(v){
  if(v === null || v === undefined || v === "") return "—";
  if(esTs(v)){ const ms = typeof v.toMillis === "function" ? v.toMillis() : v.seconds * 1000; return new Date(ms - 6 * 3600000).toISOString().slice(0, 16).replace("T", " "); }
  if(typeof v === "boolean") return v ? "sí" : "no";
  if(Array.isArray(v)) return v.length ? `lista de ${v.length}` : "lista vacía";
  if(typeof v === "object"){ const k = Object.keys(v); return k.length ? `{${k.slice(0, 4).join(", ")}${k.length > 4 ? "…" : ""}}` : "—"; }
  const s = String(v); return s.length > 80 ? s.slice(0, 79) + "…" : s;
}

function igual(a, b){
  if(esTs(a) && esTs(b)) return true;   // los sellos de tiempo no son el cambio
  if(a === b) return true;
  if(a === null || b === null || typeof a !== "object" || typeof b !== "object") return (a ?? "") === (b ?? "");
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
}

/** Campos que cambiaron de verdad, con su valor antes y después (máximo 12). */
export function cambiosEntre(antes, despues){
  const a = antes || {}, d = despues || {}, out = [];
  for(const k of new Set([...Object.keys(a), ...Object.keys(d)])){
    if(IGNORAR.has(k) || SENSIBLES.test(k)) continue;
    if(igual(a[k], d[k])) continue;
    if(esTs(d[k]) && (a[k] === undefined || a[k] === null)) continue;   // solo se selló una hora
    out.push({ campo: k, antes: corto(a[k]), despues: corto(d[k]) });
  }
  return out.slice(0, 12);
}

const pareceUid = s => /^[A-Za-z0-9_-]{20,}$/.test(s);
/** Quién hizo el cambio: la sesión que escribió (si fue desde la app) o lo que dice el documento. */
export function quienFue({ authType, authId, antes, despues, nombres = {} }){
  if(authType === "app_user" && authId) return { quien: nombres[authId] || "Usuario sin nombre", uid: authId, via: "app" };
  const d = despues || antes || {};
  for(const k of ["actualizadoPorNombre", "actualizadoPor", "editadoPor", "creadoPorNombre", "aprobadoPor", "bajaPor"]){
    const v = t(d[k]); if(v && !pareceUid(v) && !/^sistema/i.test(v)) return { quien: v, uid: t(d.actualizadoPorUid || d.creadoPor) || null, via: "servidor" };
  }
  return { quien: "Sistema", uid: null, via: "servidor" };
}

/** La entrada de bitácora para un cambio, o null si no cambió nada que importe. */
export function entradaBitacora({ coleccion, id, antes, despues, authType, authId, nombres }){
  const tipo = COLECCIONES[coleccion]; if(!tipo) return null;
  const accion = !antes ? "crear" : !despues ? "borrar" : "editar";
  const campos = accion === "editar" ? cambiosEntre(antes, despues) : [];
  if(accion === "editar" && campos.length === 0) return null;
  const d = despues || antes || {};
  const folio = t(d.folio) || t(d.cfdiFolio) || t(d.nombre) || t(d.empresa) || id;
  const q = quienFue({ authType, authId, antes, despues, nombres });
  const verbo = { crear: "Creó", editar: "Editó", borrar: "Borró" }[accion];
  const estado = campos.find(c => c.campo === "estado" || c.campo === "status");
  const resumen = `${verbo} ${tipo} ${folio}` + (estado ? `: ${estado.antes} → ${estado.despues}` : campos.length ? ` (${campos.map(c => c.campo).slice(0, 4).join(", ")}${campos.length > 4 ? "…" : ""})` : "");
  return { coleccion, docId: id, tipo, folio, accion, resumen, campos, quien: q.quien, quienUid: q.uid, via: q.via, authType: authType || "" };
}

/** Entrada para un evento que el servidor ya anotó en un servicio (servicios/{id}/eventos). */
const EVENTOS = { ruta_editada: "Editó la ruta", cambio_notificado: "Avisó un cambio al chofer", dias_fuera: "Cambió los días fuera", parada_detenida: "Detuvo una parada",
  parada_reanudada: "Reanudó una parada", factura_estado: "Cambió la factura", chofer_enterado: "El chofer confirmó el cambio" };
export function entradaDeEvento({ servicioId, folio, ev }){
  const quien = t(ev.actorNombre) || "Sistema";
  if(ev.actorRol === "chofer" || ev.tipo === "factura_estado") return null;   // eso ya se ve en otras partes
  const que = EVENTOS[ev.tipo] || t(ev.tipo).replace(/_/g, " ");
  const det = ev.tipo === "ruta_editada" ? [ev.agregadas?.length ? "agregó " + ev.agregadas.join(", ") : "", ev.quitadas?.length ? "quitó " + ev.quitadas.join(", ") : ""].filter(Boolean).join("; ")
    : ev.tipo === "dias_fuera" ? `${ev.de ?? "—"} → ${ev.a ?? "—"}` : t(ev.paradaNombre || ev.motivo);
  return { coleccion: "servicios", docId: servicioId, tipo: "servicio", folio: folio || servicioId, accion: "editar",
    resumen: `${que} de ${folio || "un servicio"}${det ? ": " + det : ""}`.slice(0, 220), campos: [], quien, quienUid: t(ev.actorUid) || null, via: "servidor", authType: "" };
}
