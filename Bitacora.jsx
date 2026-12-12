/* BITÁCORA DE CAMBIOS (solo el director): quién creó, editó o borró qué, cuándo y qué cambió.
   La escribe el servidor (functions/bitacora.js); nadie la puede editar ni borrar. */
import { useEffect, useMemo, useState } from "react";
import { collection, query, where, orderBy, limit, onSnapshot, Timestamp } from "firebase/firestore";
import { A, BLUE, GREEN, ROSE, MUTED, TEXT, BORDER, caja, boton, Chip } from "./uiBasico.jsx";

const diaCDMX = m => new Date(m - 6 * 3600000).toISOString().slice(0, 10);
const hora = v => { const m = v?.toMillis ? v.toMillis() : null; return m ? new Date(m).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Mexico_City" }) : "…"; };
const COLOR = { crear: GREEN, editar: BLUE, borrar: ROSE };
const VERBO = { crear: "Creó", editar: "Editó", borrar: "Borró" };

export default function Bitacora({ db }){
  const [dia, setDia] = useState(diaCDMX(Date.now()));
  const [filas, setFilas] = useState(null), [error, setError] = useState("");
  const [persona, setPersona] = useState(""), [tipo, setTipo] = useState(""), [buscar, setBuscar] = useState(""), [abierta, setAbierta] = useState(null);
  useEffect(() => {
    setFilas(null); setError("");
    const ini = Date.parse(dia + "T06:00:00Z");
    return onSnapshot(query(collection(db, "bitacora"), where("ts", ">=", Timestamp.fromMillis(ini)), where("ts", "<", Timestamp.fromMillis(ini + 86400000)), orderBy("ts", "desc"), limit(1500)),
      s => setFilas(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => setError(String(e?.message || e)));
  }, [db, dia]);
  const personas = useMemo(() => [...new Set((filas || []).map(f => f.quien).filter(Boolean))].sort(), [filas]);
  const tipos = useMemo(() => [...new Set((filas || []).map(f => f.tipo).filter(Boolean))].sort(), [filas]);
  const vista = useMemo(() => (filas || []).filter(f => (!persona || f.quien === persona) && (!tipo || f.tipo === tipo)
    && (!buscar || `${f.resumen} ${f.folio} ${f.quien}`.toLowerCase().includes(buscar.toLowerCase()))), [filas, persona, tipo, buscar]);
  const mover = n => setDia(d => diaCDMX(Date.parse(d + "T18:00:00Z") + n * 86400000));

  return <div style={{ maxWidth: 1100 }}>
    <h1 style={{ margin: "0 0 4px", fontSize: 24, color: TEXT }}>Bitácora de cambios</h1>
    <p style={{ margin: "0 0 14px", color: MUTED, fontSize: 14 }}>Todo lo que alguien crea, edita o borra en el sistema: quién, a qué hora y qué cambió. Nadie la puede modificar.</p>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
      <button style={boton(A, false)} onClick={() => mover(-1)} aria-label="Día anterior">‹</button>
      <input type="date" value={dia} onChange={e => e.target.value && setDia(e.target.value)} style={{ ...caja, width: 170 }} aria-label="Día"/>
      <button style={boton(A, false)} onClick={() => mover(1)} aria-label="Día siguiente">›</button>
      <select value={persona} onChange={e => setPersona(e.target.value)} style={{ ...caja, width: 180 }} aria-label="Persona">
        <option value="">Todas las personas</option>{personas.map(p => <option key={p}>{p}</option>)}</select>
      <select value={tipo} onChange={e => setTipo(e.target.value)} style={{ ...caja, width: 180 }} aria-label="Qué">
        <option value="">Todo</option>{tipos.map(p => <option key={p}>{p}</option>)}</select>
      <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar folio, cliente…" style={{ ...caja, flex: 1, minWidth: 180 }} aria-label="Buscar"/>
    </div>
    {error && <div role="alert" style={{ color: ROSE, marginBottom: 10 }}>No se pudo leer la bitácora: {error}</div>}
    {filas === null ? <div style={{ color: MUTED }}>Cargando…</div>
      : vista.length === 0 ? <div style={{ color: MUTED, padding: 20, border: "1px dashed " + BORDER, borderRadius: 12 }}>
          {filas.length ? "Nada coincide con el filtro." : "No hay cambios registrados este día. La bitácora empezó a registrar el 11 de diciembre de 2026."}</div>
      : <div style={{ border: "1px solid " + BORDER, borderRadius: 12, overflow: "hidden", background: "#fff" }}>
          <div style={{ padding: "8px 14px", fontSize: 12, color: MUTED, borderBottom: "1px solid " + BORDER }}>{vista.length} cambio{vista.length === 1 ? "" : "s"}</div>
          {vista.map(f => <div key={f.id} style={{ borderBottom: "1px solid " + BORDER }}>
            <button onClick={() => setAbierta(abierta === f.id ? null : f.id)} disabled={!f.campos?.length} aria-expanded={abierta === f.id}
              style={{ display: "grid", gridTemplateColumns: "54px 130px 1fr auto", gap: 10, alignItems: "center", width: "100%", textAlign: "left", background: "none", border: 0, padding: "10px 14px", cursor: f.campos?.length ? "pointer" : "default", font: "inherit", color: TEXT }}>
              <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums", color: MUTED }}>{hora(f.ts)}</span>
              <span style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.quien}</span>
              <span style={{ minWidth: 0 }}>{f.resumen}</span>
              <span style={{ display: "flex", gap: 6 }}><Chip color={COLOR[f.accion] || MUTED}>{VERBO[f.accion] || f.accion}</Chip>{f.via === "app" ? <Chip color={MUTED}>desde la app</Chip> : null}</span>
            </button>
            {abierta === f.id && f.campos?.length > 0 && <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, background: "#F7F9FC" }}>
              <thead><tr style={{ color: MUTED, textAlign: "left" }}><th style={{ padding: "6px 14px" }}>Campo</th><th>Antes</th><th>Después</th></tr></thead>
              <tbody>{f.campos.map(c => <tr key={c.campo} style={{ borderTop: "1px solid " + BORDER }}>
                <td style={{ padding: "6px 14px", fontWeight: 600 }}>{c.campo}</td><td style={{ color: ROSE }}>{c.antes}</td><td style={{ color: GREEN }}>{c.despues}</td></tr>)}</tbody>
            </table>}
          </div>)}
        </div>}
  </div>;
}
