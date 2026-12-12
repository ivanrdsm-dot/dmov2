/* VERIFICACIÓN DE CARA · lógica pura (sin modelos ni Firebase). Probada en caras.test.js.
   Cada selfie de entrada se convierte en una plantilla numérica (1024 números) con un modelo abierto que corre en
   el servidor de la empresa (Human / FaceRes). Se compara contra las últimas 5 selfies verificadas del mismo chofer.
   Calibrado con 50 selfies reales (25-nov a 11-dic-2026): con 5 referencias, 40/41 de la misma persona pasan 0.55 y
   solo 1 de 121 comparaciones contra otro chofer llegó a 0.56. Nunca bloquea la entrada: si hay duda, la revisa el director. */

export const UMBRAL_CARA = 0.55;   // parecido mínimo con sus propias fotos
export const MARGEN_CARA = 0.05;   // y debe parecerse más a él que a cualquier otro chofer
export const MAX_REFERENCIAS = 5;
export const MIN_REFERENCIAS = 2;

/** Decide con los parecidos (0 a 1) contra sus referencias y contra las de los demás choferes. */
export function decidirCara({ hayCara = true, propias = [], otras = [] }){
  if(!hayCara) return { resultado: "sin_cara", parecido: null, parecidoOtro: null };
  if(propias.length < MIN_REFERENCIAS) return { resultado: "sin_referencia", parecido: propias.length ? r2(Math.max(...propias)) : null, parecidoOtro: null };
  const p = Math.max(...propias), o = otras.length ? Math.max(...otras) : 0;
  const ok = p >= UMBRAL_CARA && p >= o + MARGEN_CARA;
  return { resultado: ok ? "coincide" : "dudosa", parecido: r2(p), parecidoOtro: r2(o) };
}
const r2 = n => Math.round(n * 100) / 100;

/** Referencias del chofer después de una selfie: solo se agregan las que coinciden (las últimas MAX_REFERENCIAS). */
export function nuevasReferencias(refs = [], nueva, resultado){
  if(!(resultado === "coincide" || resultado === "aprobada_director") || !nueva) return refs;
  return [...refs, nueva].slice(-MAX_REFERENCIAS);
}

/** Texto de la alerta para el director, o "" si no hay que avisar. */
export function textoAlertaCara({ nombre = "Chofer", fecha = "", resultado, parecido, parecidoOtro, otroNombre = "" }){
  const pct = n => Math.round(n * 100) + "%";
  if(resultado === "sin_cara") return `${nombre} · entrada ${fecha}: en la selfie no se ve una cara. Revisa la foto.`;
  if(resultado !== "dudosa") return "";
  return `${nombre} · entrada ${fecha}: la selfie se parece ${pct(parecido)} a sus fotos anteriores` +
    (otroNombre && parecidoOtro >= parecido - MARGEN_CARA ? ` y ${pct(parecidoOtro)} a las de ${otroNombre}` : "") + ". Revisa que sea él.";
}
