/* "Descríbelo y lo lleno": la IA lee lo que Ilse escribe o dicta y propone cómo llenar "Asignar ruta".
   Aquí está la parte que NO es IA (lógica pura, probada en interpretarRuta.test.js):
   - catalogosParaIA: qué listas ve la IA (solo choferes activos, placas autorizadas, clientes y lugares guardados).
   - limpiarInterpretacion: revisa lo que propuso la IA contra esas listas. Un chofer, placa o lugar que no
     esté en la lista se descarta y se avisa en "dudas". Nada se inventa y nada se manda: Ilse revisa y toca "Mandar". */

const txt = (v, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const sinAcentos = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const FECHA = /^\d{4}-\d{2}-\d{2}$/, HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MAX_TEXTO = 2000, MAX_PARADAS = 30, MAX_LUGARES = 400;

/** "9", "9:5", "09:30", "9.30" → "09:30"; lo demás → "". */
export function horaValida(v){
  const m = /^(\d{1,2})(?:[:.](\d{1,2}))?$/.exec(String(v ?? "").trim());
  if(!m) return "";
  const h = String(Number(m[1])).padStart(2, "0"), mi = String(Number(m[2] || 0)).padStart(2, "0");
  return HORA.test(`${h}:${mi}`) ? `${h}:${mi}` : "";
}
/** Teléfono de México: los últimos 10 dígitos (quita +52, espacios y guiones). */
export function telefonoValido(v){
  const d = String(v ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
}

/** Listas que se le dan a la IA. Solo lo que Ilse puede elegir en la pantalla. */
export function catalogosParaIA({ choferes = [], unidades = [], cuentas = [], lugares = [] }, { esAdmin = false } = {}){
  return {
    choferes: choferes.filter(c => c.status !== "Inactivo" && c.activo !== false && !c.baja && (!c.prueba || esAdmin))
      .map(c => ({ id: c.id, nombre: txt(c.nombre, 80) })).filter(c => c.id && c.nombre),
    placas: [...new Set(unidades.filter(u => u.status !== "Baja" && u.autorizada === true)
      .map(u => String(u.placa || u.placas || u.id || "").toUpperCase().trim()).filter(Boolean))].sort(),
    clientes: [...new Set(cuentas.map(c => txt(c.nombre, 80)).filter(Boolean))].sort(),
    lugares: lugares.filter(l => l.activo !== false && Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lng)))
      .sort((a, b) => Number(b.pinConfirmado === true) - Number(a.pinConfirmado === true))
      .slice(0, MAX_LUGARES).map(l => ({ id: l.id, nombre: txt(l.nombre, 80), direccion: txt(l.direccion, 90) })).filter(l => l.id && l.nombre),
  };
}

/** Revisa la propuesta de la IA contra las listas. Devuelve solo datos válidos + las dudas para Ilse. */
export function limpiarInterpretacion(salida, cat, hoy){
  const s = salida && typeof salida === "object" ? salida : {};
  const dudas = (Array.isArray(s.dudas) ? s.dudas : []).map(d => txt(d, 200)).filter(Boolean).slice(0, 6);
  const duda = d => { if(dudas.length < 8 && !dudas.includes(d)) dudas.push(d); };
  /* Si la IA ya preguntó por ese nombre (p. ej. «No hay chofer Juan»), no se repite la misma duda con otras palabras. */
  const dudaSobre = (dato, d) => { const k = sinAcentos(txt(dato, 60)); if(k && dudas.some(x => sinAcentos(x).includes(k))) return; duda(d); };
  const idsChofer = new Set((cat.choferes || []).map(c => c.id));
  const nombreChofer = id => (cat.choferes || []).find(c => c.id === id)?.nombre || "";

  let choferId = idsChofer.has(s.choferId) ? s.choferId : "";
  if(!choferId && txt(s.choferMencionado)) dudaSobre(s.choferMencionado, `No encontré a «${txt(s.choferMencionado, 60)}» en la lista de choferes: elígelo tú.`);
  let segundoChoferId = idsChofer.has(s.segundoChoferId) && s.segundoChoferId !== choferId ? s.segundoChoferId : "";
  if(!segundoChoferId && txt(s.segundoChoferMencionado)) dudaSobre(s.segundoChoferMencionado, `No encontré a «${txt(s.segundoChoferMencionado, 60)}» como segundo chofer: elígelo tú.`);

  const placaPedida = String(s.placa ?? "").toUpperCase().replace(/[\s-]/g, "");
  const placa = (cat.placas || []).find(p => p.replace(/[\s-]/g, "") === placaPedida) || "";
  if(placaPedida && !placa) dudaSobre(s.placa, `La placa «${txt(s.placa, 20)}» no está en la lista autorizada: elige la camioneta tú.`);

  let fecha = FECHA.test(String(s.fecha || "")) ? s.fecha : "";
  if(fecha && fecha < hoy){ duda(`La fecha ${fecha} ya pasó: revisa el día.`); fecha = ""; }
  const hora = horaValida(s.hora);

  const clienteTxt = txt(s.cliente, 120);
  const cliente = (cat.clientes || []).find(c => sinAcentos(c) === sinAcentos(clienteTxt)) || clienteTxt;

  const idsLugar = new Map((cat.lugares || []).map(l => [l.id, l]));
  const paradas = (Array.isArray(s.paradas) ? s.paradas : []).slice(0, MAX_PARADAS).map(p => {
    const lugarId = idsLugar.has(p?.lugarId) ? p.lugarId : "";
    const busqueda = txt(p?.busqueda, 200) || (lugarId ? idsLugar.get(lugarId).nombre : "");
    return { tipo: p?.tipo === "carga" ? "carga" : "entrega", lugarId, busqueda, nombre: txt(p?.nombre, 120) || (lugarId ? idsLugar.get(lugarId).nombre : ""),
      contacto: txt(p?.contacto, 80), telefono: telefonoValido(p?.telefono), horaPactada: horaValida(p?.horaPactada) };
  }).filter(p => p.lugarId || p.busqueda);
  if(Array.isArray(s.paradas) && s.paradas.length > MAX_PARADAS) duda(`Solo tomé los primeros ${MAX_PARADAS} lugares.`);

  return {
    choferId, choferNombre: nombreChofer(choferId), segundoChoferId, segundoChoferNombre: nombreChofer(segundoChoferId),
    placa, fecha, hora, cliente, telCliente: telefonoValido(s.telCliente), indicaciones: String(s.indicaciones ?? "").trim().slice(0, 1000),
    paradas, dudas,
  };
}
