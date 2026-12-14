/* ═══════════════════════════════════════════════════════════════════════════
   IA (Claude) EN LA OPERACIÓN
   - leerTicketGasto: cada gasto que registra un chofer → Claude lee la foto del ticket (total, litros,
     fecha, gasolinera) y se compara contra lo que escribió el chofer. Si no cuadra → alerta.
   - resumenDiarioIA (21:00 CDMX) y oficinaResumenIA (botón del director): con los números del día YA
     calculados por el sistema, Claude escribe un resumen corto y 3 acciones para mañana.
   Los números los calcula el sistema; la IA solo LEE fotos y REDACTA. Nunca inventa datos.
   La llave vive en Secret Manager (ANTHROPIC_API_KEY). Sin llave (p. ej. en pruebas) no hace nada.
   ═══════════════════════════════════════════════════════════════════════════ */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onDocumentCreated, onDocumentWritten } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineSecret } from "firebase-functions/params";
import { logger } from "firebase-functions";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { compararTicket } from "./lib/gasolina.js";
import { compararFotosJornada } from "./lib/jornadaReglas.js";
import { catalogosParaIA, limpiarInterpretacion, MAX_TEXTO } from "./lib/interpretarRuta.js";
import { vigenteEn, rangoServicio, etiquetaViaje } from "./lib/fechasServicio.js";

const CLAUDE = defineSecret("ANTHROPIC_API_KEY");
const MODELO = "claude-opus-5-5";
const BASE = { region: "us-central1", memory: "512MiB", timeoutSeconds: 120, secrets: [CLAUDE] };
const db = () => getFirestore();
const fechaCDMX = (ms = Date.now()) => new Date(ms - 6 * 3600000).toISOString().slice(0, 10);
const llave = () => { try { return String(CLAUDE.value() || "").trim(); } catch { return ""; } };
/* Si Claude declina, el servidor de Anthropic reintenta solo con el modelo adecuado (fallbacks "default"). */
const RESPALDO = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };

/* ── 0) Fotos de entrada y salida del chofer ─────────────────────────────
   Claude lee las placas y el kilómetraje en las fotos y se comparan contra lo que escribió el chofer.
   (Desde nov-2026 muchas entradas traían otra placa o un dígito de más o de menos.) Si no cuadra → alerta al director. */
const FotosJornada = z.object({
  placasLegibles: z.boolean().describe("true si en la foto de placas se alcanza a leer la placa"),
  placa: z.string().nullable().describe("la placa tal como se lee (letras y números); null si no se ve"),
  tableroLegible: z.boolean().describe("true si en la foto del tablero se alcanza a leer el odómetro TOTAL"),
  km: z.number().nullable().describe("kilómetros del odómetro TOTAL (no el parcial o 'trip'); null si no se ve"),
  nota: z.string().describe("una frase corta: algo raro (foto de pantalla, borrosa, no es una camioneta) o 'sin observaciones'"),
});
async function imagen(ruta){
  const archivo = getStorage().bucket().file(ruta);
  const [[meta], [buf]] = await Promise.all([archivo.getMetadata(), archivo.download()]);
  return { type: "image", source: { type: "base64", media_type: /^image\/(jpeg|png|webp|gif)$/.test(meta.contentType || "") ? meta.contentType : "image/jpeg", data: buf.toString("base64") } };
}
async function leerFotos(k, { placasRuta, tableroRuta }){
  const contenido = [];
  if(placasRuta){ contenido.push({ type: "text", text: "Foto 1: placas de la camioneta." }, await imagen(placasRuta)); }
  if(tableroRuta){ contenido.push({ type: "text", text: `Foto ${placasRuta ? 2 : 1}: tablero (odómetro).` }, await imagen(tableroRuta)); }
  contenido.push({ type: "text", text: placasRuta ? "Lee la placa y los kilómetros del odómetro total." : "No hay foto de placas (placasLegibles=false, placa=null). Lee los kilómetros del odómetro total." });
  const r = await new Anthropic({ apiKey: k }).beta.messages.parse({
    model: MODELO, max_tokens: 1500, ...RESPALDO,
    output_config: { effort: "low", format: betaZodOutputFormat(FotosJornada) },
    system: "Lees fotos que toman choferes de una empresa de logística en México: placas de camionetas y tableros. Copia exactamente lo que se ve. Si un dato no se ve con claridad, ponlo en null: nunca lo adivines.",
    messages: [{ role: "user", content: contenido }],
  });
  return r.stop_reason === "refusal" || !r.parsed_output ? null : { ...r.parsed_output, modelo: r.model };
}
export const leerFotosJornada = onDocumentWritten({ ...BASE, document: "jornadas/{id}", retry: false }, async ev => {
  const j = ev.data?.after?.exists ? ev.data.after.data() : null;
  if(!j) return;
  const k = llave(); if(!k) return;
  const ref = ev.data.after.ref;
  const alertar = (dudas, que) => db().collection("alertas_director").add({ type: "checkin_dudoso", titulo: "Fotos que no cuadran con lo que escribió", atendida: false, ts: FieldValue.serverTimestamp(),
    choferId: j.choferId || "", choferNombre: j.choferNombre || "", ref: { coleccion: "jornadas", id: ev.params.id },
    msg: `${j.choferNombre || "Chofer"} · ${que} ${j.fecha || ""}: ${dudas.join("; ")}` });
  try {
    const antes = ev.data?.before?.exists ? ev.data.before.data() : null;
    /* Solo al crearse la entrada y al cerrarse el día: otras escrituras (p. ej. la verificación de cara) no repiten la lectura. */
    if(!antes && !j.lecturaIA && (j.fotoPlacasRuta || j.fotoOdometroRuta)){
      const l = await leerFotos(k, { placasRuta: j.fotoPlacasRuta, tableroRuta: j.fotoOdometroRuta });
      const dudasIA = l ? compararFotosJornada({ placa: j.unidadPlaca, km: j.odometroKm }, l) : [];
      await ref.update({ lecturaIA: l ? { ok: true, ...l, leidoEn: FieldValue.serverTimestamp() } : { ok: false, motivo: "no se pudo leer", leidoEn: FieldValue.serverTimestamp() }, dudasIA });
      if(dudasIA.length) await alertar(dudasIA, "entrada");
      return;
    }
    const salida = j.fotosSalida?.odometroSalida?.ruta;
    if(j.estado === "Cerrada" && antes?.estado !== "Cerrada" && salida && !j.lecturaSalidaIA){
      const l = await leerFotos(k, { tableroRuta: salida });
      const dudasSalidaIA = l ? compararFotosJornada({ km: j.odometroFinalKm }, l) : [];
      await ref.update({ lecturaSalidaIA: l ? { ok: true, ...l, leidoEn: FieldValue.serverTimestamp() } : { ok: false, motivo: "no se pudo leer", leidoEn: FieldValue.serverTimestamp() }, dudasSalidaIA });
      if(dudasSalidaIA.length) await alertar(dudasSalidaIA, "salida");
    }
  } catch(e){
    logger.warn("leer fotos jornada", { jornada: ev.params.id, error: e?.message });
    await ref.update(j.lecturaIA ? { lecturaSalidaIA: { ok: false, motivo: "error al leer" } } : { lecturaIA: { ok: false, motivo: "error al leer" } }).catch(() => {});
  }
});

/* ── 1) Lectura del ticket ──────────────────────────────────────────────── */
const Ticket = z.object({
  esTicket: z.boolean().describe("true si la foto es un ticket o comprobante de pago"),
  legible: z.boolean().describe("true si se alcanzan a leer los montos"),
  total: z.number().nullable().describe("total pagado en pesos, sin signos; null si no se ve"),
  litros: z.number().nullable().describe("litros de combustible; null si no aplica o no se ve"),
  precioLitro: z.number().nullable().describe("precio por litro; null si no se ve"),
  fecha: z.string().nullable().describe("fecha del ticket en formato AAAA-MM-DD; null si no se ve"),
  hora: z.string().nullable().describe("hora del ticket HH:MM (24 h); null si no se ve"),
  establecimiento: z.string().nullable().describe("nombre de la gasolinera o negocio; null si no se ve"),
  nota: z.string().describe("una frase corta: algo raro en el ticket (tachones, editado, borroso) o 'sin observaciones'"),
});

export const leerTicketGasto = onDocumentCreated({ ...BASE, document: "gastosChofer/{id}", retry: false }, async ev => {
  const g = ev.data?.data();
  if(!g || g.origen !== "app chofer" || !g.ticketRuta || g.lecturaIA) return;
  const k = llave();
  if(!k) return;   // sin llave: no se lee (pruebas)
  const ref = ev.data.ref;
  try {
    const archivo = getStorage().bucket().file(g.ticketRuta);
    const [meta] = await archivo.getMetadata();
    const [buf] = await archivo.download();
    const tipo = /^image\/(jpeg|png|webp|gif)$/.test(meta.contentType || "") ? meta.contentType : "image/jpeg";
    const r = await new Anthropic({ apiKey: k }).beta.messages.parse({
      model: MODELO, max_tokens: 2000, ...RESPALDO,
      output_config: { effort: "low", format: betaZodOutputFormat(Ticket) },
      system: "Lees fotos de tickets de una empresa de logística en México. Copia exactamente lo que dice el ticket. Si un dato no se ve, ponlo en null: nunca lo adivines.",
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: tipo, data: buf.toString("base64") } },
        { type: "text", text: `El chofer dice que es un gasto de tipo "${g.tipo}". Extrae los datos del ticket.` },
      ] }],
    });
    if(r.stop_reason === "refusal" || !r.parsed_output){
      await ref.update({ lecturaIA: { ok: false, motivo: r.stop_reason === "refusal" ? "la IA no quiso leerlo" : "no se pudo leer", modelo: r.model, leidoEn: FieldValue.serverTimestamp() } });
      return;
    }
    const leido = r.parsed_output;
    const dudasIA = compararTicket({ monto: g.monto, litros: g.litros }, leido, fechaCDMX(g.fechaTs?.toMillis?.() || Date.now()));
    await ref.update({ lecturaIA: { ok: true, ...leido, modelo: r.model, leidoEn: FieldValue.serverTimestamp() }, dudasIA });
    if(dudasIA.length) await db().collection("alertas_director").add({ type: "gasto_dudoso", titulo: "Gasto o gasolina que no cuadra", atendida: false, ts: FieldValue.serverTimestamp(),
      choferId: g.choferId || "", choferNombre: g.choferNombre || "", gastoId: ev.params.id, ...(Number.isFinite(g.lat) ? { lat: g.lat, lng: g.lng } : {}),
      msg: `${g.choferNombre || "Chofer"} · ${g.tipo} $${g.monto}: según la foto, ${dudasIA.join("; ")}` });
  } catch(e){
    logger.warn("leer ticket", { gasto: ev.params.id, error: e?.message });
    await ref.update({ lecturaIA: { ok: false, motivo: "error al leer", leidoEn: FieldValue.serverTimestamp() } }).catch(() => {});
  }
});

/* ── 2) Resumen del día ─────────────────────────────────────────────────── */
const ms = v => v?.toMillis ? v.toMillis() : typeof v === "number" ? v : 0;
const hora = v => ms(v) ? new Date(ms(v)).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City", hour: "numeric", minute: "2-digit" }) : "";

/** Junta los números del día (calculados aquí, no por la IA). */
export async function datosDelDia(fecha){
  const ini = Date.parse(fecha + "T00:00:00-06:00"), fin = ini + 86400000;
  const [jor, srvDia, srvEnRuta, srvRango, gas, ale1, ale2] = await Promise.all([
    db().collection("jornadas").where("fecha", "==", fecha).get(),
    db().collection("servicios").where("fechaServicio", "==", fecha).limit(200).get(),
    db().collection("servicios").where("estado", "==", "En ruta").limit(200).get(),
    db().collection("servicios").where("diasServicio", "array-contains", fecha).limit(200).get(),
    db().collection("gastosChofer").where("fechaTs", ">=", Timestamp.fromMillis(ini)).where("fechaTs", "<", Timestamp.fromMillis(fin)).limit(500).get(),
    db().collection("alertas").where("ts", ">=", Timestamp.fromMillis(ini)).where("ts", "<", Timestamp.fromMillis(fin)).limit(500).get(),
    db().collection("alertas_director").where("ts", ">=", Timestamp.fromMillis(ini)).where("ts", "<", Timestamp.fromMillis(fin)).limit(500).get()]);
  const choferes = jor.docs.map(d => { const j = d.data(); return { chofer: j.choferNombre, entrada: hora(j.checkInEn), llegoTarde: j.llegoTarde === true, minutosTarde: j.tardeMin || 0,
    lugarEntrada: j.lugarEntrada || "", salida: hora(j.checkOutEn) || "no ha cerrado", kmTablero: j.kmRecorridos ?? null, kmGps: j.kmGps ?? null, camioneta: j.unidadPlaca || "",
    dudasCheckIn: j.dudas || [], fueraDeCdmx: j.fueraDeCdmxEntrada === true }; });
  /* Rutas del día y las que se iniciaron ese día aunque su fecha sea otra (una ruta adelantada también cuenta). */
  const salioHoy = s => { const t = s.estadoTs?.["En ruta"]?.toMillis?.(); return t >= ini && t < fin; };
  const srv = [...new Map([...srvDia.docs, ...srvRango.docs, ...srvEnRuta.docs.filter(d => salioHoy(d.data()))].map(d => [d.id, d])).values()];
  const rutas = srv.map(d => d.data()).filter(s => s.choferId && !s.historico).map(s => ({ folio: s.folio, chofer: s.choferNombre, cliente: s.empresa, estado: s.estado,
    ...(!vigenteEn(s, fecha) ? { programadaPara: rangoServicio(s), iniciadaFueraDeFecha: true } : {}), ...(etiquetaViaje(s, fecha) ? { viajeVariosDias: etiquetaViaje(s, fecha) } : {}),
    paradasEntregadas: s.paradasEntregadas ?? null, paradasConProblema: s.paradasConProblema ?? null, foranea: s.foraneo === true,
    ...(s.estado === "Cancelada" ? { motivoCancelacion: s.motivoCancelacion || "sin motivo registrado" } : {}) }));
  const gastos = gas.docs.map(d => d.data()).map(g => ({ chofer: g.choferNombre, tipo: g.tipo, monto: g.monto, litros: g.litros ?? null, precioLitro: g.precioLitro ?? null,
    rendimientoKmL: g.rendimientoKmL ?? null, dudas: [...(g.dudas || []), ...(g.dudasIA || [])] }));
  /* Las que se cerraron solas (la situación ya no aplica) no se reportan como problema. */
  const alertas = [...ale1.docs, ...ale2.docs].map(d => d.data()).filter(a => !a.informativa && a.resueltaSola !== true).map(a => ({ tipo: a.titulo || a.type, chofer: a.choferNombre || "", detalle: String(a.message || a.msg || "").slice(0, 200), atendida: a.atendida === true }));
  return { fecha, choferes, rutas, gastos, alertas,
    totales: { choferesTrabajaron: choferes.length, retardos: choferes.filter(c => c.llegoTarde).length, rutas: rutas.length,
      gastoTotal: Math.round(gastos.reduce((s, g) => s + (Number(g.monto) || 0), 0) * 100) / 100, gastosQueNoCuadran: gastos.filter(g => g.dudas.length).length, alertasAbiertas: alertas.filter(a => !a.atendida).length } };
}

const SISTEMA_RESUMEN = `Eres el analista de operaciones de D Movimiento, una empresa de logística en la Ciudad de México. Escribes para el director de operaciones, que lo lee en su celular.
Reglas:
- Usa SOLO los datos que te doy. Si algo no está en los datos, no lo menciones. No inventes cifras, nombres ni causas.
- Español de México, directo, sin rodeos. Máximo 12 renglones en total. Texto simple: sin asteriscos, sin negritas ni formato markdown.
- Primero lo más importante: posibles engaños (gastos que no cuadran, ubicación o kilómetros dudosos), retardos y alertas sin atender.
- Si el día salió bien, dilo en una línea.
- Termina con "Para mañana:" y 3 acciones concretas (quién y qué).`;

async function generarResumen(fecha){
  const k = llave();
  if(!k) throw new HttpsError("failed-precondition", "Falta la llave de Claude en el sistema");
  const datos = await datosDelDia(fecha);
  if(!datos.choferes.length && !datos.rutas.length && !datos.gastos.length) return { fecha, vacio: true };
  const r = await new Anthropic({ apiKey: k }).beta.messages.create({
    model: MODELO, max_tokens: 4000, ...RESPALDO, output_config: { effort: "medium" },
    system: SISTEMA_RESUMEN,
    messages: [{ role: "user", content: `Datos del ${fecha} (ya calculados por el sistema):\n${JSON.stringify(datos)}` }],
  });
  if(r.stop_reason === "refusal") throw new HttpsError("internal", "La IA no generó el resumen");
  const texto = r.content.filter(b => b.type === "text").map(b => b.text).join("\n").trim();
  await db().doc("resumenes_ia/" + fecha).set({ fecha, texto, totales: datos.totales, modelo: r.model, creadoEn: FieldValue.serverTimestamp() });
  return { fecha, texto, totales: datos.totales };
}

/** Todos los días a las 21:00: resumen y aviso al celular del director. */
export const resumenDiarioIA = onSchedule({ ...BASE, schedule: "0 21 * * *", timeZone: "America/Mexico_City", retryCount: 0 }, async () => {
  if(!llave()) return;
  const r = await generarResumen(fechaCDMX());
  if(r.vacio || !r.texto) return;
  await db().collection("alertas_director").add({ type: "resumen_diario", titulo: "Resumen del día", informativa: true, atendida: true, ts: FieldValue.serverTimestamp(),
    msg: r.texto.replace(/\s+/g, " ").slice(0, 220), url: "/?v=operacion&t=reporte" });   // al tocarlo abre el Reporte del día
});

/** Botón del director: genera el resumen de un día cuando quiera. */
export const oficinaResumenIA = onCall(BASE, async req => {
  if(!req.auth) throw new HttpsError("unauthenticated", "Inicia sesión");
  const p = await db().doc("dmov_usuarios/" + req.auth.uid).get();
  if(!p.exists || p.data().activo !== true || p.data().rol !== "admin") throw new HttpsError("permission-denied", "Solo el director");
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(req.data?.fecha || "")) ? req.data.fecha : fechaCDMX();
  return generarResumen(fecha);
});

/* ── 3) "Descríbelo y lo lleno" (Asignar ruta) ──────────────────────────────
   Ilse escribe o dicta el servicio ("mañana a las 8, Enrique en la KV1043A, recoger en Spakio y entregar en…").
   Claude solo propone cómo llenar la hoja, eligiendo de las listas reales; el servidor revisa cada dato
   (limpiarInterpretacion) y Ilse confirma en el mapa y toca "Mandar". Nada se crea ni se manda aquí. */
const Interpretacion = z.object({
  choferId: z.string().nullable().describe("id del chofer principal, tomado de la lista; null si no se menciona o no está"),
  choferMencionado: z.string().nullable().describe("nombre del chofer tal como lo escribió la oficina; null si no se menciona"),
  segundoChoferId: z.string().nullable().describe("id del segundo chofer (si van dos), de la lista; null si no hay"),
  segundoChoferMencionado: z.string().nullable().describe("nombre del segundo chofer tal como se escribió; null si no hay"),
  placa: z.string().nullable().describe("placa de la camioneta tal como está en la lista; null si no se menciona"),
  cliente: z.string().nullable().describe("cliente: si coincide con uno de la lista, escríbelo igual que en la lista; null si no se menciona"),
  telCliente: z.string().nullable().describe("WhatsApp o teléfono del contacto del cliente; null si no se menciona"),
  fecha: z.string().nullable().describe("día del servicio AAAA-MM-DD (resuelve hoy, mañana, el lunes, etc.); null si no se menciona"),
  hora: z.string().nullable().describe("hora de salida HH:MM en 24 h; null si no se menciona"),
  paradas: z.array(z.object({
    tipo: z.enum(["carga", "entrega"]).describe("carga = recoger mercancía; entrega = dejarla"),
    lugarId: z.string().nullable().describe("id del lugar guardado si es claramente ese lugar; null si es otro o hay duda"),
    busqueda: z.string().describe("texto para buscar el lugar en el mapa: nombre y dirección tal como se dijeron (calle, número, colonia, alcaldía o municipio)"),
    nombre: z.string().nullable().describe("nombre corto del lugar (tienda, bodega, empresa); null si no se dice"),
    contacto: z.string().nullable().describe("quién recibe o entrega en ese lugar; null si no se dice"),
    telefono: z.string().nullable().describe("teléfono de ese contacto; null si no se dice"),
    horaPactada: z.string().nullable().describe("hora pactada con el cliente en ese lugar HH:MM; null si no se dice"),
  })).describe("lugares en el orden en que se mencionan"),
  indicaciones: z.string().nullable().describe("instrucciones para el chofer que no caben en otro campo (qué carga, cuántas cajas, firma, sello, andén); null si no hay"),
  dudas: z.array(z.string()).describe("cosas que no quedaron claras o que faltan, en frases cortas para la oficina; vacío si todo está claro"),
});

const SISTEMA_RUTA = `Eres el asistente de la oficina de D Movimiento, una empresa de logística en la Ciudad de México. La oficina te describe un servicio (a veces dictado por voz, con errores de dedo o de dictado) y tú propones cómo llenar la hoja para asignarlo a un chofer.
Reglas:
- Usa SOLO lo que dice la descripción. Si un dato no se menciona, pon null. Nunca inventes direcciones, teléfonos, horas, nombres ni clientes.
- Chofer, segundo chofer y placa: elígelos SOLO de las listas que te doy, por su id o placa exacta. Acepta apodos o nombres incompletos si no hay confusión (por ejemplo "Quique" o "Enrique" para ENRIQUE VITE VALLE). Si hay dos posibles o ninguno, deja el id en null, escribe lo que se dijo en el campo "Mencionado" y explica la duda.
- Lugares: si es claramente un lugar guardado de la lista, pon su id en lugarId. Si no, deja lugarId en null y escribe en "busqueda" todo lo que se dijo para encontrarlo en el mapa.
- "Recoger", "pasar por", "cargar en" = carga. "Entregar", "dejar", "llevar a" = entrega.
- Fechas: resuelve "hoy", "mañana", "pasado mañana" y días de la semana con la fecha de hoy que te doy. Horas en 24 h ("8 de la mañana" = 08:00, "3 de la tarde" = 15:00).
- Dudas: escribe en español sencillo lo que falta o no quedó claro, para que la oficina lo corrija.`;

/** La lectura en sí (también se usa en pruebas locales). null si la IA no pudo leerla. */
export async function interpretarTexto({ texto, cat, hoy, apiKey }){
  const diaSemana = new Date(hoy + "T12:00:00Z").toLocaleDateString("es-MX", { weekday: "long", timeZone: "UTC" });
  const r = await new Anthropic({ apiKey }).beta.messages.parse({
    model: MODELO, max_tokens: 4000, ...RESPALDO,
    output_config: { effort: "low", format: betaZodOutputFormat(Interpretacion) },
    system: SISTEMA_RUTA,
    messages: [{ role: "user", content: `Hoy es ${diaSemana} ${hoy} (Ciudad de México).\n\nListas del sistema:\n${JSON.stringify(cat)}\n\nDescripción de la oficina:\n"""${texto}"""` }],
  });
  if(r.stop_reason === "refusal" || !r.parsed_output) return null;
  return { propuesta: r.parsed_output, resultado: limpiarInterpretacion(r.parsed_output, cat, hoy), modelo: r.model };
}

export const oficinaInterpretarRuta = onCall({ ...BASE, timeoutSeconds: 90, maxInstances: 5 }, async req => {
  const a = req.auth;
  if(!a || a.token?.firebase?.sign_in_provider === "anonymous") throw new HttpsError("unauthenticated", "Inicia sesión");
  const perfil = await db().doc("dmov_usuarios/" + a.uid).get();
  if(!perfil.exists || perfil.data().activo !== true || !["admin", "operaciones"].includes(perfil.data().rol))
    throw new HttpsError("permission-denied", "Solo la oficina puede usar esta función");
  const texto = String(req.data?.texto ?? "").trim().slice(0, MAX_TEXTO);
  if(texto.length < 8) throw new HttpsError("invalid-argument", "Escribe un poco más: quién maneja, a dónde va y qué hay que hacer.");
  const k = llave();
  if(!k) throw new HttpsError("failed-precondition", "La IA no está disponible ahora. Llena la hoja a mano.");

  const [ch, un, cu, lu] = await Promise.all(["choferes", "unidades", "cuentas", "puntos_entrega"].map(c => db().collection(c).limit(1000).get()));
  const lista = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
  const cat = catalogosParaIA({ choferes: lista(ch), unidades: lista(un), cuentas: lista(cu), lugares: lista(lu) }, { esAdmin: perfil.data().rol === "admin" });
  const hoy = fechaCDMX();
  let x;
  try { x = await interpretarTexto({ texto, cat, hoy, apiKey: k }); }
  catch(e){
    logger.warn("interpretar ruta", { uid: a.uid, error: e?.message });
    throw new HttpsError("failed-precondition", "La IA no respondió. Intenta otra vez o llena la hoja a mano.");
  }
  if(!x) throw new HttpsError("failed-precondition", "La IA no pudo leer la descripción. Escríbela de otra forma o llena la hoja a mano.");
  const { propuesta, resultado, modelo } = x;
  /* Rastro: qué se escribió y qué propuso la IA (solo lo lee el director). */
  await db().collection("ia_interpretaciones").add({ uid: a.uid, nombre: perfil.data().nombre || "", texto, propuesta, resultado, modelo, ts: FieldValue.serverTimestamp() })
    .catch(e => logger.warn("rastro interpretar ruta", { error: e?.message }));
  return resultado;
});
