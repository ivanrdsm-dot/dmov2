/* IMPORTAR BALANZA · Iván sube el Excel que manda la contadora (DFG) cada mes. Se ve el
   resumen, los costos que se van a cargar y qué cambió contra el mes anterior; nada se
   guarda hasta confirmarlo. Un mes con costos reales no se pisa; uno estimado se reemplaza
   (los estimados se van a la papelera, no se pierden). */
import { useEffect, useMemo, useRef, useState } from "react";
import { collection, doc, onSnapshot, query, where, writeBatch, serverTimestamp, setDoc } from "firebase/firestore";
import { BLUE, GREEN, ROSE, AMBER, MUTED, TEXT, BORDER, DISP, boton, dinero, caja, Chip } from "./uiBasico.jsx";
import { leerBalanza, estadoDelMes, costosParaViaticos, diferenciasContraAnterior, costosCargadosDe, mesAnterior, resumenParaGuardar, cierreParaGuardar, MESES } from "./balanzaDfg.js";
import { borrarConRastro } from "./papelera.js";

const tarjeta = { background: "#fff", border: "1px solid " + BORDER, borderRadius: 14, padding: "14px 16px", marginBottom: 14 };
const h = { fontFamily: DISP, fontWeight: 800, fontSize: 16, color: TEXT, margin: "0 0 6px" };
const nota = { fontSize: 12, color: MUTED, margin: "0 0 10px" };
const celda = { padding: "7px 8px", borderTop: "1px solid " + BORDER, fontSize: 13, textAlign: "right", fontVariantNumeric: "tabular-nums" };
const hoyLocal = () => { const d = new Date(), p = x => String(x).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const pesos = v => v < 0 ? "−" + dinero(-v) : v ? dinero(v) : "$0";
const nombreMes = periodo => { const [y, m] = periodo.split("-"); return `${MESES[Number(m) - 1]} ${y}`; };

export default function ImportarBalanza({ db, usuario }){
  const [viaticos, setViaticos] = useState(null), [archivo, setArchivo] = useState(null), [hojas, setHojas] = useState(null);
  const [periodo, setPeriodo] = useState(""), [error, setError] = useState(""), [ocupado, setOcupado] = useState(false);
  const input = useRef(null);
  const [msg, setMsg] = useState(null), avisar = (texto, tipo = "ok") => setMsg({ texto, tipo });
  useEffect(() => onSnapshot(query(collection(db, "viaticos"), where("balanzaImport", "==", true)), s => setViaticos(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => setViaticos([])), [db]);

  const leer = async f => {
    setError(""); setHojas(null); setPeriodo(""); setMsg(null);
    try {
      const X = await import("xlsx-js-style");
      const wb = X.read(new Uint8Array(await f.arrayBuffer()), { type: "array" });
      setHojas(wb.SheetNames.map(n => X.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: "" }))); setArchivo(f.name);
    } catch(e){ setError("No pude abrir el Excel: " + e.message); }
  };
  const balanza = useMemo(() => { if(!hojas) return null; try { return leerBalanza(hojas, { periodo }); } catch(e){ return { error: e.message }; } }, [hojas, periodo]);
  const listo = balanza && !balanza.error;
  const estado = listo && viaticos ? estadoDelMes(viaticos, balanza.periodo) : null;
  const difs = listo && viaticos ? diferenciasContraAnterior(balanza.costos, costosCargadosDe(viaticos, mesAnterior(balanza.periodo))) : [];
  const anteriorCargado = listo && viaticos ? costosCargadosDe(viaticos, mesAnterior(balanza.periodo)).length > 0 : false;

  const guardar = async () => {
    if(!listo || !estado || estado.accion === "ya_cargado") return;
    if(estado.accion === "reemplazar" && !window.confirm(`${nombreMes(balanza.periodo)} tiene ${estado.estimados.length} costos ESTIMADOS. Se mandan a la papelera y se cargan los ${balanza.costos.length} reales de la balanza. ¿Seguimos?`)) return;
    setOcupado(true);
    try {
      const quien = usuario?.displayName || usuario?.email || "";
      await setDoc(doc(db, "balanzasMensuales", balanza.periodo), resumenParaGuardar(balanza, { fuente: archivo || "", cargadoPor: quien, hoy: hoyLocal() }), { merge: true });
      await setDoc(doc(db, "cierresContables", balanza.periodo), cierreParaGuardar(balanza, { fuente: archivo || "", hoy: hoyLocal() }), { merge: true });
      const lote = writeBatch(db);
      for(const v of costosParaViaticos(balanza, { fuente: archivo || "" })) lote.set(doc(collection(db, "viaticos")), { ...v, cargadoPor: quien, createdAt: serverTimestamp() });
      await lote.commit();
      for(const v of estado.estimados) await borrarConRastro(db, { uid: usuario?.uid, nombre: quien }, "viaticos", v.id, `Estimado reemplazado por la balanza real de ${nombreMes(balanza.periodo)}`);
      avisar(`Balanza de ${nombreMes(balanza.periodo)} cargada: ${balanza.costos.length} costos${estado.estimados.length ? ` (reemplazó ${estado.estimados.length} estimados)` : ""}`);
      setHojas(null); setArchivo(null);
    } catch(e){ avisar("No se pudo guardar: " + e.message, "err"); } finally { setOcupado(false); }
  };

  return <div>
    <div style={tarjeta}>
      <h2 style={{ ...h, fontSize: 18 }}>Importar la balanza del mes</h2>
      <p style={nota}>Sube el Excel de DFG ("Balanza de comprobación": Cuenta, Descripción, Saldo inicial, Cargos, Abonos, Saldo final). Primero ves el resumen y lo que cambia; nada se guarda hasta que confirmes.</p>
      <input ref={input} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={e => { if(e.target.files[0]) leer(e.target.files[0]); e.target.value = ""; }} />
      <button className="btn" onClick={() => input.current?.click()} style={boton(BLUE)}>Elegir el Excel de la balanza</button>
      {archivo && <span style={{ marginLeft: 10, fontSize: 13, color: MUTED }}>{archivo}</span>}
      {error && <p style={{ color: ROSE, fontSize: 13, fontWeight: 600 }}>{error}</p>}
      {msg && <p role="status" style={{ color: msg.tipo === "err" ? ROSE : GREEN, fontSize: 13, fontWeight: 600, margin: "10px 0 0" }}>{msg.texto}</p>}
    </div>
    {balanza?.error && <div style={tarjeta}>
      <p style={{ color: ROSE, fontSize: 13, fontWeight: 600, margin: "0 0 8px" }}>{balanza.error}</p>
      <label style={{ fontSize: 13 }}>Mes de la balanza: <input type="month" value={periodo} onChange={e => setPeriodo(e.target.value)} style={{ ...caja, width: 180, display: "inline-block" }} /></label>
    </div>}
    {listo && <>
      <div style={tarjeta}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
          <h3 style={h}>{nombreMes(balanza.periodo)}{balanza.corte ? ` · corte ${balanza.corte}` : ""}</h3>
          {estado && <Chip color={estado.accion === "ya_cargado" ? ROSE : estado.accion === "reemplazar" ? AMBER : GREEN}>
            {estado.accion === "ya_cargado" ? "Este mes ya tiene costos reales" : estado.accion === "reemplazar" ? `Reemplaza ${estado.estimados.length} costos estimados` : "Mes nuevo"}</Chip>}
        </div>
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", margin: "8px 0" }}>
          {[["Ingresos del mes", balanza.ingresosMes], ["Costo del mes", balanza.costoMes], ["Nómina", balanza.nominaMes], ["Resultado antes de administración", balanza.resultadoMes]].map(([k, v]) =>
            <div key={k}><div style={{ fontFamily: DISP, fontWeight: 800, fontSize: 20, color: v < 0 ? ROSE : TEXT }}>{pesos(v)}</div><div style={{ fontSize: 12, color: MUTED }}>{k}</div></div>)}
        </div>
        {Object.keys(balanza.ingresosPorCliente).length > 0 && <p style={nota}>Ingresos por cliente: {Object.entries(balanza.ingresosPorCliente).map(([c, v]) => `${c} ${pesos(v)}`).join(" · ")}</p>}
        {balanza.faltaEnLaBalanza.length > 0 && <p style={nota}>No viene en esta balanza: {balanza.faltaEnLaBalanza.join(", ")}.</p>}
        {estado?.accion === "ya_cargado" && <p style={{ color: ROSE, fontSize: 13, fontWeight: 600 }}>{nombreMes(balanza.periodo)} ya tiene {estado.reales.length} costos reales de balanza. No se pisan: si la contadora corrigió algo, avísame para revisarlo.</p>}
        {balanza.sinClasificar.length > 0 && <p style={{ color: AMBER, fontSize: 13, fontWeight: 600 }}>Sin clasificar (entran como "otro"): {balanza.sinClasificar.map(c => c.descripcion).join(", ")}</p>}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          <button className="btn" onClick={guardar} disabled={ocupado || !estado || estado.accion === "ya_cargado"} style={boton(GREEN)}>{ocupado ? "Guardando…" : estado?.accion === "reemplazar" ? "Reemplazar los estimados y guardar" : "Guardar la balanza"}</button>
          <button className="btn" onClick={() => { setHojas(null); setArchivo(null); }} style={boton(MUTED, false)}>Cancelar</button>
        </div>
      </div>
      <div style={tarjeta}>
        <h3 style={h}>Contra {nombreMes(mesAnterior(balanza.periodo))}</h3>
        {!anteriorCargado && <p style={nota}>El mes anterior no tiene costos de balanza cargados: todo aparece como nuevo.</p>}
        <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr>{["Tipo de gasto", nombreMes(mesAnterior(balanza.periodo)), nombreMes(balanza.periodo), "Diferencia"].map((x, i) => <th key={x} style={{ ...celda, borderTop: "none", textAlign: i ? "right" : "left", color: MUTED, fontSize: 11, textTransform: "uppercase" }}>{x}</th>)}</tr></thead>
          <tbody>{difs.map(d => <tr key={d.tipo}><td style={{ ...celda, textAlign: "left" }}>{d.nombre}</td><td style={celda}>{pesos(d.anterior)}</td><td style={celda}>{pesos(d.actual)}</td>
            <td style={{ ...celda, color: d.diferencia > 0 ? ROSE : d.diferencia < 0 ? GREEN : MUTED, fontWeight: 700 }}>{d.diferencia > 0 ? "+" : ""}{pesos(d.diferencia)}</td></tr>)}</tbody>
        </table></div>
      </div>
      <div style={tarjeta}>
        <h3 style={h}>{balanza.costos.length} costos que se cargan</h3>
        <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse" }}><tbody>
          {balanza.costos.map(c => <tr key={c.cuenta}><td style={{ ...celda, textAlign: "left", color: MUTED, fontSize: 12 }}>{c.cuenta}</td><td style={{ ...celda, textAlign: "left" }}>{c.concepto}</td>
            <td style={{ ...celda, color: c.monto < 0 ? GREEN : TEXT }}>{pesos(c.monto)}</td></tr>)}
        </tbody></table></div>
      </div>
    </>}
  </div>;
}
