/* Viaje foráneo sin día de regreso confirmado: la oficina lo elige aquí (sugiere el estimado del sistema).
   El servidor lo guarda como fin del viaje (oficinaEditarRuta · fechaRegreso) y queda en la bitácora. */
import { useState } from "react";
import { ROSE, GREEN, boton, caja } from "./uiBasico.jsx";

export default function ConfirmarRegreso({ s, llamar, onListo, compacto = false }){
  const [fecha, setFecha] = useState(s.regresoEstimado && s.regresoEstimado >= (s.fechaServicio || "") ? s.regresoEstimado : s.fechaServicio || "");
  const [estado, setEstado] = useState(""), [ocupado, setOcupado] = useState(false);
  const guardar = async () => {
    if(!fecha){ setEstado("Elige el día que regresa"); return; }
    setOcupado(true); setEstado("");
    try { await llamar("oficinaEditarRuta", { servicioId: s.id, fechaRegreso: fecha }); setEstado("listo"); onListo?.(fecha); }
    catch(e){ setEstado(String(e?.message || e).replace(/^FirebaseError:\s*/, "")); }
    finally { setOcupado(false); }
  };
  if(estado === "listo") return <span style={{ fontSize: 13, color: GREEN, fontWeight: 700 }}>Regresa el {fecha}</span>;
  return <div role="group" aria-label="Día de regreso del viaje foráneo" style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap",
    ...(compacto ? {} : { background: ROSE + "0d", border: "1.5px solid " + ROSE, borderRadius: 12, padding: "10px 12px" }) }}>
    <b style={{ color: ROSE, fontSize: compacto ? 12 : 14 }}>Viaje foráneo: ¿qué día regresa?</b>
    <input type="date" aria-label="Día que regresa" value={fecha} min={s.fechaServicio || undefined} onChange={e => setFecha(e.target.value)}
      style={{ ...caja, width: "auto", padding: compacto ? "3px 6px" : "8px 10px", fontSize: compacto ? 12 : 14 }}/>
    <button onClick={guardar} disabled={ocupado} style={{ ...boton(ROSE), padding: compacto ? "4px 10px" : undefined, minHeight: compacto ? 30 : undefined, fontSize: compacto ? 12 : undefined }}>
      {ocupado ? "Guardando…" : "Confirmar regreso"}</button>
    {estado && <span style={{ fontSize: 12, color: ROSE }}>{estado}</span>}
  </div>;
}
