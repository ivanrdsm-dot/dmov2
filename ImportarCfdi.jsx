/* IMPORTAR CFDI · se suben los XML (o el zip con PDF y XML) que manda Katia; se ve qué
   va a pasar con cada uno y se guarda con un botón. Los archivos todavía no se suben a
   Storage (está apagado): se guardan los datos del XML. */
import { useMemo, useRef, useState } from "react";
import { doc, writeBatch, serverTimestamp } from "firebase/firestore";
import { BLUE, GREEN, ROSE, AMBER, MUTED, TEXT, BORDER, DISP, boton, dinero, caja, Chip } from "./uiBasico.jsx";
import { parseCfdi } from "./cfdi.js";
import { agruparArchivos, planearImportacion, camposDesdeCfdi, facturaNuevaDesdeCfdi, folioCfdi } from "./importarCfdi.js";
import { archiveEnabled } from "./cfdiArchiveStore.js";

const tarjeta = { background: "#fff", border: "1px solid " + BORDER, borderRadius: 14, padding: "14px 16px", marginBottom: 14 };
const ACCION = {
  ligar: ["Se liga a la solicitud", GREEN], completar: ["Completa el registro que ya existe", GREEN], nueva: ["Se crea en Pendiente, sin servicio", AMBER],
  sin_cambios: ["Ya estaba importada", MUTED], repetido: ["Repetido, no se guarda", ROSE], omitir: ["No se importa", MUTED], error: ["No se pudo leer", ROSE],
};
const folioInterno = () => "FAC-" + Array.from(crypto.getRandomValues(new Uint8Array(4))).map(b => b.toString(36).padStart(2, "0")).join("").slice(0, 6).toUpperCase();

export default function ImportarCfdi({ db, facturas, rfcDe, avisar }){
  const [plan, setPlan] = useState(null), [eleccion, setEleccion] = useState({}), [ocupado, setOcupado] = useState(false);
  const input = useRef(null);
  const leer = async lista => {
    try {
      const entradas = await Promise.all([...lista].map(async f => ({ nombre: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
      const grupos = agruparArchivos(entradas).filter(g => g.xml);
      if(!grupos.length){ avisar("No encontré archivos XML", "err"); return; }
      const cfdis = grupos.map(g => { try { return { nombre: g.nombre, cfdi: parseCfdi(g.xml), pdf: g.pdf }; } catch(e){ return { nombre: g.nombre, error: e.message }; } });
      setPlan(planearImportacion(cfdis, facturas, rfcDe)); setEleccion({});
    } catch(e){ avisar("No se pudieron leer los archivos: " + e.message, "err"); }
  };
  /* Destino final de cada fila: lo que eligió Iván o lo propuesto. "" = crear nueva. */
  const destino = (f, i) => i in eleccion ? eleccion[i] : (["ligar", "completar", "sin_cambios"].includes(f.accion) ? f.facturaId : "");
  const porGuardar = useMemo(() => plan ? plan.filas.map((f, i) => ({ f, i, id: destino(f, i) })).filter(x => x.f.cfdi && !["error", "omitir", "repetido", "sin_cambios"].includes(x.f.accion)) : [], [plan, eleccion]);
  const guardar = async () => {
    setOcupado(true);
    try {
      const lote = writeBatch(db), bloqueadas = [];
      let n = 0;
      for(const { f, id } of porGuardar){
        if(id){
          const actual = facturas.find(x => x.id === id);
          if(actual?.cfdiArchiveLocked){ bloqueadas.push(folioCfdi(f.cfdi)); continue; }
          const cambios = { ...camposDesdeCfdi(f.cfdi), cfdiImportadoEn: serverTimestamp() };
          if(["Solicitada a Katia", "Solicitud interna", ""].includes(String(actual?.status || ""))) cambios.status = "Pendiente";
          lote.update(doc(db, "facturas", id), cambios);
        } else lote.set(doc(db, "facturas", "cfdi_" + f.cfdi.uuid.toUpperCase()), { ...facturaNuevaDesdeCfdi(f.cfdi, folioInterno()), cfdiImportadoEn: serverTimestamp(), createdAt: serverTimestamp() });
        n++;
      }
      if(n) await lote.commit();
      avisar(`${n} factura${n === 1 ? "" : "s"} guardada${n === 1 ? "" : "s"}` + (bloqueadas.length ? ` · ${bloqueadas.join(", ")} ya tienen su archivo CFDI y no se tocaron` : ""));
      setPlan(null);
    } catch(e){ avisar(e.message, "err"); } finally { setOcupado(false); }
  };

  return <div>
    <div style={tarjeta}>
      <h2 style={{ fontFamily: DISP, fontWeight: 800, fontSize: 18, color: TEXT, margin: "0 0 4px" }}>Importar CFDI de Katia</h2>
      <p style={{ fontSize: 13, color: MUTED, margin: "0 0 12px" }}>Sube uno o varios XML, o el zip que manda con PDF y XML. Primero ves qué pasará con cada factura; nada se guarda hasta que lo confirmes.</p>
      <input ref={input} type="file" multiple accept=".xml,.zip,.pdf,application/xml,text/xml,application/zip" style={{ display: "none" }} onChange={e => { leer(e.target.files); e.target.value = ""; }} />
      <div
        onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); leer(e.dataTransfer.files); }}
        onClick={() => input.current?.click()} role="button" tabIndex={0} onKeyDown={e => { if(e.key === "Enter" || e.key === " ") input.current?.click(); }}
        style={{ border: "2px dashed " + BORDER, borderRadius: 14, padding: "26px 16px", textAlign: "center", cursor: "pointer", color: BLUE, fontWeight: 700, fontSize: 14 }}>
        Elegir archivos o soltarlos aquí
      </div>
      {!archiveEnabled() && <p style={{ fontSize: 12, color: MUTED, margin: "10px 0 0" }}>Los PDF y XML todavía no se guardan como archivo (falta un permiso de Google Cloud que activa el director). Se guardan todos los datos del XML.</p>}
    </div>
    {plan && <div style={tarjeta}>
      {plan.avisos.length > 0 && <div role="alert" style={{ background: "#FFF7ED", border: "1px solid " + AMBER + "55", borderRadius: 12, padding: "10px 14px", marginBottom: 12 }}>
        <b style={{ color: AMBER, fontSize: 13 }}>Revisa antes de guardar</b>
        <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13, color: TEXT }}>{plan.avisos.map((a, i) => <li key={i}>{a}</li>)}</ul>
      </div>}
      {plan.filas.map((f, i) => { const [txt, color] = ACCION[f.accion] || ["", MUTED], c = f.cfdi;
        return <div key={i} style={{ borderTop: i ? "1px solid " + BORDER : "none", padding: "10px 0", display: "grid", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
            <b style={{ fontSize: 14 }}>{c ? folioCfdi(c) || f.nombre : f.nombre}{c ? " · " + (c.receptorNombre || c.receptorRfc) : ""}</b>
            <span style={{ display: "flex", gap: 8, alignItems: "center" }}>{c && <b>{dinero(c.total)}</b>}<Chip color={color}>{txt}</Chip></span>
          </div>
          {c && <div style={{ fontSize: 12, color: MUTED, overflowWrap: "anywhere" }}>{c.fecha.slice(0, 10)} · {c.receptorRfc} · {c.metodoPago || "—"} / {c.formaPago || "—"} · {c.descripcion.slice(0, 160)}{f.pdf ? " · con PDF" : ""}</div>}
          {f.avisos.map((a, k) => <div key={k} style={{ fontSize: 12, color: f.accion === "error" || f.accion === "repetido" ? ROSE : AMBER, fontWeight: 600 }}>{a}</div>)}
          {c && ["ligar", "nueva"].includes(f.accion) && f.candidatos.length > 0 && <select value={destino(f, i)} onChange={e => setEleccion(x => ({ ...x, [i]: e.target.value }))} style={{ ...caja, maxWidth: 560 }} aria-label={"Solicitud para " + folioCfdi(c)}>
            <option value="">Crear como factura nueva (sin servicio ligado)</option>
            {f.candidatos.map(x => <option key={x.id} value={x.id}>{x.exacta ? "" : "(otro total) "}{x.folio} · {dinero(x.total)} · {x.servicio}</option>)}
          </select>}
        </div>; })}
      <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        <button className="btn" onClick={guardar} disabled={ocupado || !porGuardar.length} style={boton(GREEN)}>{ocupado ? "Guardando…" : `Guardar ${porGuardar.length} factura${porGuardar.length === 1 ? "" : "s"}`}</button>
        <button className="btn" onClick={() => setPlan(null)} style={boton(MUTED, false)}>Cancelar</button>
      </div>
    </div>}
  </div>;
}
