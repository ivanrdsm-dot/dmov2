/* Qué alertas llegan al celular de la oficina y con qué texto. Lógica pura (avisosOficina.test en vigilancia.test.js). */
export const ALERTAS_AL_CELULAR = {
  regreso_reprogramado: "Cambió su día de regreso", sos: "El chofer pidió ayuda", detenido: "Chofer detenido", fuera_de_ruta: "Fuera de ruta", sin_ubicacion: "Sin ubicación",
  sin_checkin: "Falta check-in", sin_checkout: "Jornada sin cerrar", checkin_dudoso: "Check-in con dudas",
  ubicacion_simulada: "Ubicación falsa", velocidad_imposible: "Salto imposible de ubicación", reloj_adelantado: "Reloj manipulado",
  dispositivo_no_autorizado: "Celular no autorizado", incidencia: "Incidencia en entrega", cierre_fuera_de_punto: "Cierre fuera del punto", ruta_excedida: "Ruta foránea pasada de días", cambio_sin_enterado: "Chofer sin confirmar cambio de ruta",
  fuera_de_cdmx: "Fuera de CDMX sin ruta", km_no_coinciden: "Kilómetros no coinciden", unidad_no_coincide: "Otra camioneta", gasto_dudoso: "Gasto que no cuadra", movimiento_sin_ruta: "Se movió sin ruta asignada", oficina_lejos: "Oficina lejos de su lugar de entrada", km_sin_explicar: "Kilómetros sin explicar", chofer_sin_ruta: "Chofer sin ruta: regístrala", salida_con_ruta_pendiente: "Salió con ruta sin terminar", oficina_sin_salida: "Registra tu salida", plan_pendiente: "Plan del día: faltan choferes", ruta_sin_iniciar: "Ruta sin iniciar",
};
/* Avisos que solo informan (no hay que atenderlos): llegan al celular aunque la alerta nazca cerrada. */
export const AVISOS_INFORMATIVOS = {
  regreso_confirmado: "Regresó de viaje foráneo", checkin_registrado: "Check-in", checkin_tarde: "Check-in TARDE", checkout_registrado: "Check-out", checkin_oficina: "Entrada (oficina)", checkin_oficina_tarde: "Entrada TARDE (oficina)", checkout_oficina: "Salida (oficina)", resumen_diario: "Resumen del día", cambio_a_app: "Ya usa la app", ruta_asignada: "Ruta asignada", cotizacion_por_aprobar: "Cotización por aprobar", ruta_iniciada: "Ruta iniciada", ruta_terminada: "Ruta terminada", siguen_en_ruta: "Siguen en ruta", ubicacion_pendiente: "Ubicación pendiente de validar",
};
/* Avisos que puede recibir operaciones (Ilse): solo lo necesario para atender la operación, sin direcciones.
   TODO lo demás (check-in/out con dirección y mapa, posibles trampas, gastos, resumen) llega SOLO al director. */
export const AVISOS_PARA_OPERACIONES = ["regreso_reprogramado", "sos", "detenido", "fuera_de_ruta", "sin_ubicacion", "sin_checkin", "sin_checkout", "incidencia", "cierre_fuera_de_punto", "ruta_excedida", "cambio_sin_enterado", "chofer_sin_ruta", "salida_con_ruta_pendiente", "oficina_sin_salida", "plan_pendiente", "ruta_sin_iniciar"];
/* Alertas de auditoría (check-ins con dirección, posibles engaños, dinero): se guardan en alertas_director,
   que solo el director puede leer (ni operaciones ni nadie más, ni desde fuera de la app). */
export const ALERTAS_DEL_DIRECTOR = ["ruta_iniciada", "ruta_terminada", "siguen_en_ruta", "ubicacion_pendiente", "checkin_registrado", "checkin_tarde", "checkout_registrado", "checkin_oficina", "checkin_oficina_tarde", "checkout_oficina", "resumen_diario", "ruta_asignada", "cambio_a_app", "oficina_lejos", "cotizacion_por_aprobar", "gasto_dudoso",
  "km_no_coinciden", "km_sin_explicar", "unidad_no_coincide", "fuera_de_cdmx", "movimiento_sin_ruta", "ubicacion_simulada",
  "velocidad_imposible", "reloj_adelantado", "dispositivo_no_autorizado", "checkin_dudoso"];
export const coleccionDeAlerta = type => ALERTAS_DEL_DIRECTOR.includes(type) ? "alertas_director" : "alertas";
export const soloDirector = a => a?.informativa === true || !AVISOS_PARA_OPERACIONES.includes(a?.type);

export function avisoDeAlerta(a){
  const info = a?.informativa === true ? AVISOS_INFORMATIVOS[a?.type] : null;
  const titulo = info || ALERTAS_AL_CELULAR[a?.type];
  if(!titulo || (a.atendida === true && !info)) return null;
  const quien = String(a.choferNombre || "").trim();
  const texto = String(a.message || a.msg || "").trim() || (quien ? quien : "Revisa el sistema");
  const mapa = Number.isFinite(a.lat) && Number.isFinite(a.lng) ? `https://www.google.com/maps?q=${a.lat},${a.lng}` : "";
  return { title: titulo + (quien && !texto.includes(quien) ? " · " + quien : ""), body: texto.slice(0, 220), tag: "alerta-" + a.id, url: /^\/\?v=[a-zA-Z]+(&t=[a-z]+)?$/.test(String(a.url || "")) ? a.url : info && mapa ? mapa : "/?v=operacion",
    soloDirector: soloDirector(a) };
}

/* REPORTES AL TELÉFONO DEL DIRECTOR (WhatsApp/SMS): qué eventos se mandan y con qué texto.
   Solo eventos registrados o condiciones verificables; nunca errores técnicos. Mientras no haya un canal
   conectado, quedan en "mensajes_salientes" con estado "sin_canal" (no se dice que se mandaron). */
export const REPORTES_AL_TELEFONO = ["checkin_registrado", "checkin_tarde", "ruta_iniciada", "ruta_terminada", "checkout_registrado", "siguen_en_ruta",
  "sin_checkin", "sin_checkout", "salida_con_ruta_pendiente", "plan_pendiente", "ubicacion_pendiente", "incidencia", "ruta_sin_iniciar"];
const sinEmoji = t => String(t || "").replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu, "").trim();
/** Texto del reporte: fecha y hora del evento (CDMX), qué pasó y el detalle (chofer, placas, estado vienen en el mensaje). */
export function textoReporte(a, ms = Date.now()){
  if(!REPORTES_AL_TELEFONO.includes(a?.type)) return "";
  const titulo = sinEmoji(AVISOS_INFORMATIVOS[a.type] || ALERTAS_AL_CELULAR[a.type] || a.titulo || "Aviso");
  const cuando = new Date(ms).toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const quien = String(a.choferNombre || "").trim(), detalle = sinEmoji(a.message || a.msg || "");
  return `D Movimiento · ${titulo}\n${cuando}${quien && !detalle.includes(quien) ? " · " + quien : ""}\n${detalle}`.slice(0, 900);
}
