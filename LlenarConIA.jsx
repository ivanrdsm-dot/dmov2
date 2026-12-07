/* "DESCRÍBELO Y YO LO LLENO" (Asignar ruta). Ilse escribe o dicta el servicio como se lo dirían por teléfono;
   la IA (servidor: oficinaInterpretarRuta) propone chofer, camioneta, día, cliente, lugares e indicaciones,
   eligiendo solo de las listas reales. Aquí se llena la hoja y cada lugar nuevo queda por confirmar en su mapa.
   Nada se manda hasta que Ilse toca "Mandar al chofer". */
import { useEffect, useRef, useState } from "react";
import { Sparkles, Mic, Square, CircleAlert, CircleCheck } from "lucide-react";
import { A, AMBER, GREEN, MUTED, TEXT, BORDER, DISP, boton, caja } from "./uiBasico.jsx";

const Reconocedor = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
const EJEMPLO = "Ej.: Mañana a las 8, Enrique en la KV1043A para Canon. Recoger en Spakio Tultitlán y entregar en Walmart Toreo y Soriana Satélite. Pedir firma y sello…";

/** Dictado con el micrófono (Chrome en Android y Safari nuevo). Si el celular no lo tiene, no aparece el botón: el micrófono del teclado sirve igual. */
function useDictado(onTexto){
  const [oyendo, setOyendo] = useState(false), [error, setError] = useState("");
  const rec = useRef(null), cb = useRef(onTexto);
  cb.current = onTexto;
  useEffect(() => () => { try { rec.current?.abort(); } catch {} }, []);
  const empezar = () => {
    if(!Reconocedor) return;
    setError("");
    try {
      const r = new Reconocedor();
      r.lang = "es-MX"; r.continuous = true; r.interimResults = false;
      r.onresult = e => { let t = ""; for(let i = e.resultIndex; i < e.results.length; i++) if(e.results[i].isFinal) t += e.results[i][0].transcript; if(t.trim()) cb.current(t.trim()); };
      r.onerror = e => setError(e.error === "not-allowed" || e.error === "service-not-allowed" ? "Permite el micrófono para dictar, o usa el micrófono del teclado." : e.error === "no-speech" ? "No te escuché. Toca Dictar y habla cerca del celular." : "");
      r.onend = () => setOyendo(false);
      rec.current = r; r.start(); setOyendo(true);
    } catch { setOyendo(false); setError("No se pudo usar el micrófono. Usa el micrófono del teclado."); }
  };
  const parar = () => { try { rec.current?.stop(); } catch {} setOyendo(false); };
  return { disponible: !!Reconocedor, oyendo, error, empezar, parar };
}

export default function LlenarConIA({ llamar, aplicar, mensajeError = null }){
  const [texto, setTexto] = useState(""), [paso, setPaso] = useState(""), [resultado, setResultado] = useState(null), [error, setError] = useState("");
  const dictado = useDictado(t => setTexto(x => (x.trim() ? x.trim() + " " : "") + t));
  const ocupado = !!paso;
  const llenar = async () => {
    if(texto.trim().length < 8){ setError("Escribe quién maneja, a dónde va y qué hay que hacer."); return; }
    if(!navigator.onLine){ setError("No hay internet. Llena la hoja a mano o intenta cuando vuelva la señal."); return; }
    dictado.parar(); setError(""); setResultado(null); setPaso("Leyendo lo que escribiste…");
    try {
      const r = await llamar("oficinaInterpretarRuta", { texto: texto.trim() });
      const hecho = await aplicar(r, setPaso);
      setResultado({ ...hecho, dudas: r.dudas || [] });
    } catch(e){ setError((mensajeError ? mensajeError(e) : String(e?.message || "")) || "No se pudo. Intenta otra vez o llena la hoja a mano."); }
    setPaso("");
  };
  return (
    <section aria-labelledby="ia-titulo" style={{ background: "#fff", border: "1.5px solid " + A + "55", borderRadius: 16, padding: "16px 18px", marginBottom: 14 }}>
      <h2 id="ia-titulo" style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: DISP, fontWeight: 700, fontSize: 18, color: TEXT, margin: 0 }}>
        <Sparkles size={20} color={A} aria-hidden="true"/> Descríbelo y yo lo lleno</h2>
      <p style={{ color: MUTED, fontSize: 14, margin: "4px 0 10px" }}>Escribe o dicta el servicio como te lo pidieron. Yo lleno los pasos de abajo; tú revisas y mandas.</p>
      <textarea aria-label="Descripción del servicio" name="descripcion-servicio" autoComplete="off" value={texto} onChange={e => setTexto(e.target.value)} disabled={ocupado}
        placeholder={EJEMPLO} style={{ ...caja, minHeight: 96, fontSize: 15, lineHeight: 1.4, resize: "vertical" }}/>
      <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        {dictado.disponible && <button type="button" onClick={dictado.oyendo ? dictado.parar : dictado.empezar} disabled={ocupado} aria-pressed={dictado.oyendo}
          style={{ ...boton(dictado.oyendo ? "#dc2626" : MUTED, dictado.oyendo), display: "inline-flex", alignItems: "center", gap: 6, minHeight: 46, fontSize: 15 }}>
          {dictado.oyendo ? <><Square size={16} aria-hidden="true"/> Dejar de dictar</> : <><Mic size={17} aria-hidden="true"/> Dictar</>}</button>}
        <button type="button" onClick={llenar} disabled={ocupado} style={{ ...boton(A), flex: 1, minWidth: 180, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 46, fontSize: 15, opacity: ocupado ? .7 : 1 }}>
          <Sparkles size={17} aria-hidden="true"/> {paso || "Llenar la hoja"}</button>
      </div>
      <div aria-live="polite">
        {dictado.oyendo && <p style={{ color: MUTED, fontSize: 13, margin: "8px 0 0" }}>Te escucho… habla normal. Toca <b>Dejar de dictar</b> al terminar.</p>}
        {dictado.error && <p style={{ color: AMBER, fontSize: 13, fontWeight: 600, margin: "8px 0 0" }}>{dictado.error}</p>}
        {error && <p style={{ color: "#dc2626", fontSize: 14, fontWeight: 700, margin: "10px 0 0" }}>{error}</p>}
        {resultado && <div style={{ marginTop: 12, borderTop: "1px solid " + BORDER, paddingTop: 10, fontSize: 14 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "flex-start", color: GREEN, fontWeight: 700 }}><CircleCheck size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }}/>
            <span>{resultado.llene.length ? "Llené: " + resultado.llene.join(", ") + "." : "No encontré datos para llenar. Escríbelo con más detalle."}</span></div>
          {resultado.porConfirmar > 0 && <p style={{ margin: "6px 0 0", color: TEXT }}>Confirma en el mapa {resultado.porConfirmar === 1 ? "el lugar nuevo" : `los ${resultado.porConfirmar} lugares nuevos`} (paso 3): toca <b>Sí, es aquí</b> en cada uno.</p>}
          {[...resultado.dudas, ...resultado.noHallados.map(n => `No encontré «${n}» en el mapa: búscalo en el paso 3.`)].map(d =>
            <div key={d} style={{ display: "flex", gap: 6, alignItems: "flex-start", color: AMBER, fontWeight: 600, marginTop: 6 }}><CircleAlert size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }}/><span>{d}</span></div>)}
          <p style={{ margin: "8px 0 0", color: MUTED, fontSize: 13 }}>Revisa los pasos de abajo y toca <b>Mandar al chofer</b>. Nada se ha mandado todavía.</p>
        </div>}
      </div>
    </section>);
}
