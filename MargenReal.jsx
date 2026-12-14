/* MARGEN REAL · solo el director. Lo cobrado (o cotizado) contra lo que de verdad costó cada
   servicio: costos capturados, gastos del chofer aprobados y sus horas × costo por hora.
   La lógica vive en margenReal.ts. */
import { useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, query, limit, setDoc, serverTimestamp } from "firebase/firestore";
import { C, dinero } from "./graficasApple.jsx";
import { margenesReales, margenPorClienteMes, RUBROS, NOMBRE_RUBRO } from "./margenReal.ts";
import { MESES_CORTOS } from "./finanzas.ts";

const caja = { width: 140, padding: "10px 12px", borderRadius: 12, border: "1px solid " + C.linea, font: "inherit", fontSize: 16, background: "#fff" };
const fechaCorta = f => f ? new Date(f + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short" }) : "—";
const nombreMes = m => m ? MESES_CORTOS[Number(m.slice(5, 7)) - 1] + " " + m.slice(0, 4) : "—";
const num = { fontVariantNumeric: "tabular-nums" };
const colorPct = p => p == null ? C.gris : p < 0 ? C.rojo : p < 20 ? C.naranja : C.verde;

function useColeccion(db, nombre, max = 3000){
  const [d, setD] = useState(null);
  useEffect(() => onSnapshot(query(collection(db, nombre), limit(max)), s => setD(s.docs.map(x => ({ id: x.id, ...x.data() }))), () => setD([])), [db, nombre, max]);
  return d;
}

export default function MargenReal({ db, usuario }){
  const servicios = useColeccion(db, "servicios", 3000), precios = useColeccion(db, "servicios_precios", 3000), facturas = useColeccion(db, "facturas", 3000);
  const jornadas = useColeccion(db, "jornadas", 5000), gastos = useColeccion(db, "gastosChofer", 5000);
  const [ajuste, setAjuste] = useState(undefined), [hora, setHora] = useState(""), [ver, setVer] = useState("servicio"), [aviso, setAviso] = useState("");
  useEffect(() => onSnapshot(doc(db, "ajustesDirector", "margen"), s => { const v = s.exists() ? s.data() : {}; setAjuste(v); setHora(v.costoHoraChofer ? String(v.costoHoraChofer) : ""); }, () => setAjuste({})), [db]);
  const costoHora = Number(ajuste?.costoHoraChofer) > 0 ? Number(ajuste.costoHoraChofer) : null;
  const filas = useMemo(() => servicios && precios && facturas && jornadas && gastos
    ? margenesReales({ servicios, precios: Object.fromEntries(precios.map(p => [p.id, p])), facturas, jornadas, gastos, costoHora }) : null,
  [servicios, precios, facturas, jornadas, gastos, costoHora]);
  const grupos = useMemo(() => filas ? margenPorClienteMes(filas) : [], [filas]);
  if(!filas || ajuste === undefined) return <div className="et">Cargando…</div>;

  const medibles = filas.filter(f => f.margen != null);
  const ing = medibles.reduce((a, f) => a + f.ingreso, 0), cos = medibles.reduce((a, f) => a + f.costo, 0);
  const guardarHora = async () => {
    const v = Math.round(Number(String(hora).replace(/[$,\s]/g, "")) * 100) / 100;
    if(!(v > 0 && v < 10000)){ setAviso("Escribe el costo por hora en pesos (por ejemplo 95.50)."); return; }
    try {
      await setDoc(doc(db, "ajustesDirector", "margen"), { costoHoraChofer: v, actualizadoEn: serverTimestamp(), actualizadoPor: usuario?.nombre || usuario?.email || "" }, { merge: true });
      setAviso("Costo por hora guardado.");
    } catch(e){ setAviso("No se pudo guardar: " + e.message); }
  };

  return <>
    <div style={{ margin: "4px 0 18px" }}><h2>Margen real por servicio</h2>
      <p className="lead" style={{ margin: "6px 0 0" }}>Lo facturado (o cotizado, si aún no hay factura) contra lo que de verdad costó: costos capturados en el servicio, gastos del chofer aprobados y sus horas.</p></div>
    <div className="rej">
      <div className="card"><div className="grande" style={{ color: medibles.length ? colorPct(ing ? (ing - cos) / ing * 100 : null) : C.gris }}>{medibles.length && ing ? Math.round((ing - cos) / ing * 100) + " %" : "sin datos"}</div>
        <div className="et">Margen de los servicios medibles</div><div className="fuente" style={{ marginTop: 8 }}>{medibles.length} de {filas.length} servicios terminados tienen ingreso y costos. {dinero(ing, false)} contra {dinero(cos, false)} de costo.</div></div>
      <div className="card"><div className="et" style={{ marginTop: 0 }}>Costo por hora del chofer</div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6, flexWrap: "wrap" }}>
          <span>$</span><input aria-label="Costo por hora del chofer" inputMode="decimal" value={hora} onChange={e => setHora(e.target.value)} style={caja} placeholder="por hora"/>
          <button className="boton" onClick={guardarHora}>Guardar</button></div>
        <div className="fuente" style={{ marginTop: 8 }}>{costoHora ? `Hoy: $${costoHora.toLocaleString("es-MX")} por hora trabajada (sueldo + cargas sociales).` : "Aún no está fijado: las horas del chofer se ven, pero no suman al costo."}</div>
        {aviso && <div className="fuente" style={{ marginTop: 6, color: aviso.startsWith("No") || aviso.startsWith("Escribe") ? C.rojo : C.verde, fontWeight: 600 }} role="status">{aviso}</div>}</div>
    </div>
    <div style={{ display: "flex", gap: 6, margin: "18px 0 10px", flexWrap: "wrap" }}>
      {[["servicio", `Por servicio (${filas.length})`], ["cliente", "Por cliente y mes"]].map(([k, l]) =>
        <button key={k} className="boton" style={ver === k ? { background: C.texto, color: "#fff" } : {}} onClick={() => setVer(k)}>{l}</button>)}
    </div>
    {ver === "servicio" && <div className="card" style={{ overflowX: "auto" }}>
      {filas.length ? <table><thead><tr><th>Folio</th><th style={{ textAlign: "left" }}>Cliente</th><th>Fecha</th><th>Ingreso</th><th>Costo</th><th>Margen</th><th style={{ textAlign: "left" }}>De dónde sale el costo</th></tr></thead>
        <tbody>{filas.map(f => <tr key={f.id}>
          <td>{f.folio}</td><td style={{ textAlign: "left" }}>{f.empresa}</td><td>{fechaCorta(f.fecha)}</td>
          <td style={num}>{f.ingreso == null ? "—" : dinero(f.ingreso, false)}<div className="et" style={{ margin: "2px 0 0", fontSize: 11 }}>{f.fuenteIngreso === "facturado" ? "facturado" : f.fuenteIngreso === "cotizado" ? "cotizado" : ""}</div></td>
          <td style={num}>{f.costo ? dinero(f.costo, false) : "—"}</td>
          <td style={{ ...num, color: colorPct(f.margenPct), fontWeight: 700 }}>{f.margen == null ? "—" : dinero(f.margen, false)}{f.margenPct != null && <div style={{ fontSize: 12 }}>{f.margenPct} %</div>}</td>
          <td style={{ textAlign: "left", fontSize: 13 }}>
            {RUBROS.filter(r => f.rubros[r]).map(r => `${NOMBRE_RUBRO[r]} ${dinero(f.rubros[r], false)}`).join(" · ") || ""}
            {f.horasChofer > 0 && <div className="fuente">{f.horasChofer} h de chofer{costoHora ? "" : " (sin costo por hora)"}</div>}
            {f.gastosPendientes > 0 && <div className="fuente" style={{ color: C.naranja }}>{dinero(f.gastosPendientes, false)} en gastos del chofer por aprobar</div>}
            {f.faltan.length > 0 && <div className="fuente" style={{ color: C.naranja }}>Falta: {f.faltan.join(", ")}</div>}
          </td></tr>)}</tbody></table>
        : <p className="fuente">Todavía no hay servicios terminados.</p>}
    </div>}
    {ver === "cliente" && <div className="card" style={{ overflowX: "auto" }}>
      <p className="fuente" style={{ marginTop: 0 }}>Solo suman los servicios con ingreso y costos; los demás aparecen como incompletos.</p>
      <table><thead><tr><th>Mes</th><th style={{ textAlign: "left" }}>Cliente</th><th>Servicios</th><th>Ingreso</th><th>Costo</th><th>Margen</th><th>%</th></tr></thead>
        <tbody>{grupos.map(g => <tr key={g.mes + g.cliente}>
          <td>{nombreMes(g.mes)}</td><td style={{ textAlign: "left" }}>{g.cliente}</td>
          <td>{g.conMargen} de {g.n}{g.incompletos ? <div className="et" style={{ margin: "2px 0 0", fontSize: 11, color: C.naranja }}>{g.incompletos} incompletos</div> : null}</td>
          <td style={num}>{g.conMargen ? dinero(g.ingreso, false) : "—"}</td><td style={num}>{g.conMargen ? dinero(g.costo, false) : "—"}</td>
          <td style={{ ...num, fontWeight: 700, color: colorPct(g.margenPct) }}>{g.conMargen ? dinero(g.margen, false) : "—"}</td>
          <td style={{ color: colorPct(g.margenPct), fontWeight: 700 }}>{g.margenPct == null ? "—" : g.margenPct + " %"}</td></tr>)}</tbody></table>
    </div>}
  </>;
}
