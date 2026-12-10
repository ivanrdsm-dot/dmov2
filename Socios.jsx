/* INFORME MENSUAL A SOCIOS · D en Movimiento.
   Se arma solo con los datos del sistema para el mes que se elija: facturas (ventas), viaticos (gastos,
   incluida la balanza del despacho), balanzasMensuales (lo que manda el despacho cada mes),
   cierresContables (balance y deuda) y servicios (operación). Cada número dice de dónde sale.
   El plan de acción y las notas del director se guardan por mes en informesSocios/{AAAA-MM}.
   "Descargar PDF" imprime todas las hojas, una por página. La lógica vive en informeSocios.ts. */
import { useEffect, useMemo, useState } from "react";
import { getAuth } from "firebase/auth";
import { collection, getDocs, query, limit, doc, onSnapshot, setDoc, serverTimestamp } from "firebase/firestore";
import { resumenFacturacion, estadoResultados, MESES_CORTOS } from "./finanzas.ts";
import { informeDelMes, recomendaciones, faltaParaCerrar, nombreMes, claveMes } from "./informeSocios.ts";
import { C, CSS, num, pct, dinero, Barras, BarrasH, Apiladas, Cascada, Linea, Dato } from "./graficasApple.jsx";

const ORDEN_CRESKI = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const hoyISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const cambio = (a, b) => b == null || !b ? "" : `${a >= b ? "+" : "−"}${Math.abs(Math.round((a - b) / b * 100))}% contra el mes anterior`;
const Mayus = s => s ? s[0].toUpperCase() + s.slice(1) : s;

export default function Socios({ db }){
  const [datos, setDatos] = useState(null), [error, setError] = useState("");
  const [sel, setSel] = useState(null); // { anio, mes }
  const [plan, setPlan] = useState({ acciones: [], nota: "" }), [guardado, setGuardado] = useState(""), [cambiado, setCambiado] = useState(false);
  const [i, setI] = useState(0), [modo, setModo] = useState("leer");

  useEffect(() => { (async () => {
    try {
      const leer = async (c, lim) => (await getDocs(lim ? query(collection(db, c), limit(lim)) : collection(db, c))).docs.map(d => ({ id: d.id, ...d.data() }));
      const [facturas, gastos, servicios, cierres, balanzas] = await Promise.all([leer("facturas"), leer("viaticos", 5000), leer("servicios", 5000), leer("cierresContables"), leer("balanzasMensuales")]);
      setDatos({ facturas, gastos, servicios, cierres, balanzas });
    } catch(e){ setError(e.message); setDatos({ facturas: [], gastos: [], servicios: [], cierres: [], balanzas: [] }); }
  })(); }, [db]);

  /* Meses que se pueden elegir: los que tienen ventas o gastos. Por defecto, el último con gastos cargados. */
  const meses = useMemo(() => {
    if(!datos) return [];
    const s = new Set();
    datos.gastos.forEach(g => { const m = MESES_CORTOS.findIndex(x => String(g.mes || "").startsWith(x)); if(m >= 0 && num(g.anio)) s.add(`${num(g.anio)}-${m}-g`); });
    datos.facturas.forEach(f => { const m = MESES_CORTOS.findIndex(x => String(f.mesOp || "").startsWith(x)); if(m >= 0 && num(f.anio)) s.add(`${num(f.anio)}-${m}-v`); });
    const lista = {}; [...s].forEach(k => { const [a, m, tipo] = k.split("-"); const key = a + "-" + m; lista[key] ||= { anio: +a, mes: +m, gastos: false }; if(tipo === "g") lista[key].gastos = true; });
    return Object.values(lista).sort((a, b) => b.anio - a.anio || b.mes - a.mes);
  }, [datos]);
  useEffect(() => { if(!sel && meses.length) setSel(meses.find(m => m.gastos) || meses[0]); }, [meses, sel]);
  const clave = sel ? claveMes(sel.anio, sel.mes) : "";

  /* Plan de acción y notas del mes (se guardan en el sistema). */
  useEffect(() => {
    if(!clave) return;
    setCambiado(false);
    return onSnapshot(doc(db, "informesSocios", clave), s => { const d = s.data() || {}; setPlan({ acciones: d.acciones || [], nota: d.nota || "" }); setGuardado(d.actualizadoPor ? `Guardado por ${d.actualizadoPor}` : ""); }, e => setError(e.message));
  }, [db, clave]);
  const guardar = async () => {
    try { await setDoc(doc(db, "informesSocios", clave), { mes: clave, acciones: plan.acciones.filter(a => a.que.trim()), nota: plan.nota, actualizadoEn: serverTimestamp(), actualizadoPor: getAuth().currentUser?.displayName || getAuth().currentUser?.email || "Director" }, { merge: true }); setCambiado(false); }
    catch(e){ setError("No se pudo guardar el plan: " + e.message); }
  };
  const editar = (k, campo, v) => { setCambiado(true); setPlan(p => ({ ...p, acciones: p.acciones.map((a, j) => j === k ? { ...a, [campo]: v } : a) })); };

  const inf = useMemo(() => datos && sel ? informeDelMes({ ...datos, balanza: datos.balanzas.find(b => b.id === claveMes(sel.anio, sel.mes)), anio: sel.anio, mes: sel.mes, hoyISO: hoyISO() }) : null, [datos, sel]);

  const hojas = useMemo(() => {
    if(!inf) return [];
    const M = Mayus(nombreMes(inf.mes, inf.anio)), mesAnt = inf.mes > 0 ? nombreMes(inf.mes - 1) : "";
    const { pe, oficina: of, cierre } = inf, er = cierre?.estadoResultados, bal = cierre?.balance || {};
    const recs = recomendaciones(inf), falta = faltaParaCerrar(inf), listos = falta.filter(f => f.listo).length;
    const fuenteVentas = "Sistema DMOV: facturas emitidas (sin canceladas), por mes de operación, sin IVA.";
    const fuenteGastos = inf.balanza ? `Gastos: ${inf.balanza.fuente || "balanza del despacho"} cargada en el sistema (Viáticos y gastos).` : "Gastos: Viáticos y gastos del sistema (el despacho todavía no manda la balanza de este mes).";
    const H = [];
    H.push({ seccion: "Inicio", portada: true, titulo: `Informe a socios · ${M}`, mensaje: inf.resultado == null
        ? `Se vendieron ${dinero(inf.venta, false)}. Todavía no están cargados los gastos del mes, así que el resultado sale cuando llegue la balanza del despacho.`
        : `Se vendieron ${dinero(inf.venta, false)} y se gastaron ${dinero(inf.gasto.total + of.admin + of.financiero, false)}. El mes cierra en ${dinero(inf.resultado, false)}. Para no perder hay que vender ${dinero(pe.equilibrio, false)} al mes.`,
      contenido: <div className="rej">
        <Dato valor={dinero(inf.venta)} etiqueta="Venta del mes (sin IVA)" nota={cambio(inf.venta, inf.ventaAnterior)}/>
        <Dato valor={inf.gasto.n ? dinero(inf.gasto.total + of.admin + of.financiero) : "Falta"} etiqueta="Gasto total del mes" nota={inf.gasto.n ? cambio(inf.gasto.total, inf.gastoAnterior) : "Sin gastos cargados"}/>
        <Dato valor={inf.resultado == null ? "Falta" : dinero(inf.resultado)} etiqueta="Resultado del mes" color={inf.resultado == null ? C.gris : inf.resultado < 0 ? C.rojo : C.verde}/>
        <Dato valor={dinero(pe.equilibrio)} etiqueta="Venta necesaria al mes para no perder" color={C.naranja}/></div>,
      fuente: `${fuenteVentas} ${fuenteGastos} Informe generado el ${new Date().toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" })}.` });

    const barras = inf.ventas.slice(0, inf.mes + 1).map((v, k) => ({ k: MESES_CORTOS[k], v, color: k === inf.mes ? C.azul : C.barraSuave }));
    H.push({ seccion: "Ventas", titulo: "¿Cuánto vendimos?", mensaje: `${M}: ${dinero(inf.venta, false)}${inf.ventaAnterior != null ? ` (${mesAnt}: ${dinero(inf.ventaAnterior, false)})` : ""}. El promedio del año es ${dinero(inf.promedioAnio, false)} al mes. La línea naranja es lo que hay que vender para no perder.`,
      contenido: <Barras datos={barras} referencia={{ v: pe.equilibrio, nombre: "Punto de equilibrio" }} descripcion="Venta sin IVA de cada mes, por mes de operación."/>, fuente: fuenteVentas,
      calculo: "Venta del mes = suma del subtotal de las facturas emitidas con ese mes de operación. Las facturas se timbran a veces al mes siguiente; aquí cuentan en el mes en que se hizo el servicio." });

    if(inf.clientes.length){ const tot = inf.clientes.reduce((s, c) => s + c.v, 0);
      H.push({ seccion: "Clientes", titulo: "¿Quién nos compró este mes?", mensaje: `${inf.clientes.length} ${inf.clientes.length === 1 ? "cliente" : "clientes"}. ${inf.clientes[0].k} fue el ${pct(inf.clientes[0].v, tot)}% de la venta.`,
        contenido: <BarrasH datos={inf.clientes.map(c => ({ ...c, extra: pct(c.v, tot) + "%" }))} descripcion="Venta sin IVA del mes por cliente."/>, fuente: fuenteVentas }); }

    if(inf.gasto.n) H.push({ seccion: "Gastos", titulo: "¿En qué se fue el dinero?", mensaje: `Gastos de la operación: ${dinero(inf.gasto.total, false)}. Fijos (se pagan aunque no haya servicios): ${dinero(inf.gasto.fijo, false)}. Por servicio (suben y bajan con el trabajo): ${dinero(inf.gasto.variable, false)}.`,
      contenido: <><BarrasH datos={inf.tipos.filter(x => x.v > 0).map(x => ({ k: x.nombre, v: x.v, extra: x.fijo ? "fijo" : "por servicio", color: x.fijo ? C.azul : "#f0a33a" }))} descripcion="Gastos del mes por tipo."/>
        <table style={{ marginTop: 16 }}><thead><tr><th>Gasto</th><th>{Mayus(nombreMes(inf.mes))}</th><th>{Mayus(mesAnt) || "Mes anterior"}</th><th>Cambio</th></tr></thead>
          <tbody>{inf.tipos.map(x => <tr key={x.k}><td>{x.nombre}</td><td>{dinero(x.v, false)}</td><td style={{ color: C.gris }}>{dinero(x.antes, false)}</td>
            <td style={{ color: x.v > x.antes ? C.rojo : C.verde }}>{x.v === x.antes ? "igual" : (x.v > x.antes ? "+" : "−") + dinero(Math.abs(x.v - x.antes), false)}</td></tr>)}</tbody></table></>,
      fuente: fuenteGastos, calculo: "Fijos: nómina, renta de camionetas y subcontratos, renta, teléfono, software, seguros, comisiones e impuestos. Por servicio: fletes, gasolina, casetas, viáticos, maniobras, material y mantenimiento." });

    if(inf.resultado != null){ const e = estadoResultados({ ventas: inf.venta, costoServicios: inf.gasto.total, gastosAdministracion: of.admin, otrosProductos: 0, costoFinanciero: of.financiero });
      H.push({ seccion: "Resultado", titulo: "¿Ganamos o perdimos?", mensaje: `Venta ${dinero(inf.venta, false)} − gastos de la operación ${dinero(inf.gasto.total, false)} − oficina ${dinero(of.admin, false)} − intereses ${dinero(of.financiero, false)} = ${dinero(inf.resultado, false)}.`,
        contenido: <Cascada renglones={e.renglones} descripcion="Cómo se llega de la venta del mes al resultado."/>, fuente: `${fuenteVentas} ${fuenteGastos} Oficina e intereses: ${of.fuente}`,
        calculo: "Resultado del mes = venta (por mes de operación) − gastos del mes − gastos de oficina − intereses. Es un resultado de gestión; el oficial es el del despacho." }); }

    if(pe.equilibrio) H.push({ seccion: "Equilibrio", titulo: "¿Cuánto hay que vender?", mensaje: `Gastos fijos: ${dinero(pe.fijos, false)} al mes, se venda o no. Hoy, de cada peso vendido se van ${Math.round(pe.pctVariable * 100)} centavos en gastos por servicio (fletes de terceros, gasolina, casetas, viáticos). Así, para no perder hay que vender ${dinero(pe.equilibrio, false)} al mes.${pe.equilibrioSinFletes ? ` Si los fletes se hicieran con unidades propias, bastaría con ${dinero(pe.equilibrioSinFletes, false)}.` : ""}`,
      contenido: <><Barras datos={[{ k: "Venta del mes", v: inf.venta }, { k: "Promedio del año", v: inf.promedioAnio, color: C.barraSuave }, { k: "No perder", v: pe.equilibrio, color: C.naranja }, { k: "Ganar $100 mil", v: pe.meta100, color: C.verde }, ...(pe.equilibrioSinFletes ? [{ k: "Sin fletes: no perder", v: pe.equilibrioSinFletes, color: "#f0a33a" }, { k: "Sin fletes: ganar $100 mil", v: pe.meta100SinFletes, color: "#5fb878" }] : [])]} descripcion="Venta del mes contra la venta necesaria, como operamos hoy y sin subcontratar fletes."/>
        <table style={{ marginTop: 16 }}><thead><tr><th>Meta al mes</th><th>Como operamos hoy</th><th>Sin subcontratar fletes</th></tr></thead><tbody>
          <tr><td>No perder</td><td>{dinero(pe.equilibrio, false)}</td><td>{dinero(pe.equilibrioSinFletes, false)}</td></tr>
          <tr><td>Ganar $50,000</td><td>{dinero(pe.meta50, false)}</td><td>{pe.pctSinFletes != null ? dinero(Math.round((pe.fijos + 50000) / (1 - pe.pctSinFletes)), false) : "—"}</td></tr>
          <tr><td>Ganar $100,000</td><td>{dinero(pe.meta100, false)}</td><td>{dinero(pe.meta100SinFletes, false)}</td></tr>
          <tr><td>Gasto por servicio</td><td>{Math.round(pe.pctVariable * 100)}¢ por peso</td><td>{pe.pctSinFletes != null ? Math.round(pe.pctSinFletes * 100) + "¢ por peso" : "—"}</td></tr></tbody></table></>,
      fuente: `Gastos fijos: promedio de ${pe.mesesPromedio.join(", ")} (${dinero(pe.fijos5200, false)}) + oficina e intereses (${dinero(of.admin + of.financiero, false)}). Gastos por servicio y venta: ${pe.mesesVariable.join(", ")} (solo meses con balanza real; julio y agosto son estimados del despacho y no se usan).`,
      calculo: "Punto de equilibrio = gastos fijos ÷ (1 − centavos de cada peso que se van en gastos por servicio). A ese nivel de venta, todo lo que entra se va en gastos; arriba de él empieza la ganancia. Se recalcula solo cada mes." });

    if(inf.balanza) H.push({ seccion: "Contabilidad", titulo: "Lo que dice el despacho", mensaje: `La contabilidad registró ${dinero(inf.balanza.ingresosMes, false)} de ingresos y ${dinero(inf.balanza.costoMes, false)} de costos en ${nombreMes(inf.mes)}. ${inf.balanza.nota || ""}`,
      contenido: <><div className="rej"><Dato valor={dinero(inf.balanza.ingresosMes)} etiqueta="Ingresos contables del mes"/><Dato valor={dinero(inf.venta)} etiqueta="Venta del mes en el sistema"/><Dato valor={dinero(inf.balanza.costoMes)} etiqueta="Costos contables del mes"/></div>
        {(inf.balanza.faltaEnLaBalanza || []).length > 0 && <div className="card" style={{ marginTop: 14 }}><div className="et" style={{ marginTop: 0 }}>Falta que el despacho mande</div><ul style={{ margin: "8px 0 0", paddingLeft: 20, fontSize: 16, lineHeight: 1.6 }}>{inf.balanza.faltaEnLaBalanza.map(x => <li key={x}>{x}</li>)}</ul></div>}</>,
      fuente: inf.balanza.fuente || "Balanza del despacho." });

    const fac = resumenFacturacion(inf ? datos.facturas : [], { anio: inf.anio });
    H.push({ seccion: "Cobranza", titulo: "Lo que nos deben", mensaje: `Por cobrar hoy: ${dinero(inf.cobranza.tramos.reduce((s, x) => s + x.total, 0), false)} (con IVA). Con más de 60 días: ${dinero(inf.vencido60, false)}.`,
      contenido: <><BarrasH datos={inf.cobranza.tramos.map(x => ({ k: x.nombre, v: x.total, extra: `${x.n} facturas`, color: x.nombre.startsWith("0") ? C.azul : x.nombre.startsWith("31") ? "#f0a33a" : C.rojo }))} descripcion="Facturas pendientes de cobro por antigüedad."/>
        <div style={{ marginTop: 18 }}><Apiladas datos={fac.meses.slice(0, inf.mes + 1).filter(m => m.facturado > 0).map(m => ({ k: m.mes, cobrado: m.cobrado, pendiente: m.pendiente }))} series={[{ k: "cobrado", nombre: "Cobrado", color: C.verde }, { k: "pendiente", nombre: "Por cobrar", color: "#f0a33a" }]} descripcion="Facturado por mes de operación, separado en cobrado y por cobrar."/></div></>,
      fuente: "Sistema DMOV: estatus de cada factura (Pagada o pendiente), al día de hoy. Montos con IVA." });

    if(cierre){ const creski = Object.entries(cierre.creskiHistorico || {}).map(([k, v]) => ({ k: Mayus(k.slice(0, 3)), v: num(v), o: ORDEN_CRESKI.indexOf(k.slice(0, 3)) })).sort((a, b) => a.o - b.o);
      H.push({ seccion: "Balance", titulo: "¿Cómo está la empresa?", mensaje: `Al ${cierre.corte}: tiene ${dinero(cierre.activoTotal ?? er?.activoTotal, false)} y debe ${dinero(cierre.pasivoTotal ?? er?.pasivoTotal, false)}. Capital contable: ${dinero(cierre.capitalContable ?? er?.capitalContable, false)}.${creski.length ? ` Deuda con Creski: ${dinero(creski.at(-1).v, false)}.` : ""}${inf.cierrePosterior ? " (Este balance es posterior al mes elegido.)" : ""}`,
        contenido: <><div className="rej"><Dato valor={dinero(er?.cajaYBancos ?? num(bal.caja) + num(bal.bancos))} etiqueta="Caja y bancos"/><Dato valor={dinero(cierre.activoTotal ?? er?.activoTotal)} etiqueta="Activo total"/><Dato valor={dinero(cierre.pasivoTotal ?? er?.pasivoTotal)} etiqueta="Pasivo total" color={C.rojo}/><Dato valor={dinero(cierre.capitalContable ?? er?.capitalContable)} etiqueta="Capital contable" color={num(cierre.capitalContable) < 0 ? C.rojo : C.verde}/></div>
          {creski.length > 1 && <div className="card" style={{ marginTop: 14 }}><div className="et" style={{ marginTop: 0, marginBottom: 6 }}>Deuda con Creski (meses con dato)</div><Linea puntos={creski}/></div>}</>,
        fuente: `Estados financieros del despacho al ${cierre.corte}. ${cierre.fuente || ""}` }); }

    H.push({ seccion: "Operación", titulo: "La operación del mes", mensaje: inf.servicios.n ? `${inf.servicios.n} servicios, ${inf.servicios.choferes} choferes, ${inf.servicios.clientes} clientes.` : `No hay servicios de ${nombreMes(inf.mes)} registrados en el sistema (los servicios se registran en el sistema desde noviembre de 2026).`,
      contenido: <div className="rej"><Dato valor={inf.servicios.n} etiqueta="Servicios"/><Dato valor={inf.servicios.choferes} etiqueta="Choferes"/><Dato valor={inf.servicios.clientes} etiqueta="Clientes atendidos"/></div>,
      fuente: "Sistema DMOV: servicios con fecha del mes, sin cancelados." });

    H.push({ seccion: "Recomendaciones", titulo: "Lo que recomendamos", mensaje: "Salen solas de los números del mes.",
      contenido: <ol style={{ margin: 0, paddingLeft: 22, fontSize: 17, lineHeight: 1.5 }}>{recs.map(r => <li key={r.titulo} style={{ marginBottom: 12 }}><b>{r.titulo}.</b> <span style={{ color: C.gris }}>{r.detalle}</span></li>)}</ol>,
      fuente: "Reglas fijas del sistema sobre ventas, gastos, cobranza y deuda del mes." });

    H.push({ seccion: "Plan de acción", plan: true, titulo: "Plan de acción", mensaje: "Qué se va a hacer, quién y para cuándo. Se guarda en el sistema para el mes.", fuente: guardado || "Plan del director para este mes." });

    H.push({ seccion: "Cierre del mes", titulo: "Lo que falta para cerrar el mes", mensaje: `${listos} de ${falta.length} listos.`,
      contenido: <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>{falta.map(f => <div key={f.que} style={{ display: "flex", gap: 12, alignItems: "baseline", fontSize: 16 }}>
        <b style={{ minWidth: 84, color: f.listo ? C.verde : C.naranja }}>{f.listo ? "Listo" : "Falta"}</b><span><b>{f.que}.</b> <span style={{ color: C.gris }}>{f.detalle}</span></span></div>)}</div>,
      fuente: "Revisión automática de los datos del mes en el sistema." });
    return H;
  }, [inf, datos, guardado]);

  useEffect(() => { setI(0); }, [clave]);
  useEffect(() => {
    const k = e => { if(modo !== "presentar") return; if(e.key === "ArrowRight") setI(x => Math.min(x + 1, hojas.length - 1)); if(e.key === "ArrowLeft") setI(x => Math.max(x - 1, 0)); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [modo, hojas.length]);

  const descargar = () => {
    const antes = document.title; document.title = `Informe socios D en Movimiento - ${Mayus(nombreMes(sel.mes, sel.anio))}`;
    setModo("leer"); setTimeout(() => { window.print(); document.title = antes; }, 300);
  };

  if(!datos || !inf) return <div className="so" style={{ flex: 1, display: "grid", placeItems: "center" }}><style>{CSS}</style><div className="et">{error || "Cargando los números…"}</div></div>;

  const inp = { border: "1px solid " + C.linea, borderRadius: 10, padding: "8px 10px", font: "inherit", fontSize: 15, background: "#fff", minWidth: 0 };
  const Plan = () => <div className="card">
    <div className="solo-pantalla" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {plan.acciones.map((a, k) => <div key={a.id || k} style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr) 150px 150px auto", gap: 8, alignItems: "center" }}>
        <input type="checkbox" checked={!!a.hecho} onChange={e => editar(k, "hecho", e.target.checked)} aria-label="Hecho" style={{ width: 20, height: 20 }}/>
        <input style={{ ...inp, textDecoration: a.hecho ? "line-through" : "none" }} value={a.que} onChange={e => editar(k, "que", e.target.value)} placeholder="Qué se va a hacer" aria-label="Acción"/>
        <input style={inp} value={a.quien || ""} onChange={e => editar(k, "quien", e.target.value)} placeholder="Quién" aria-label="Responsable"/>
        <input style={inp} type="date" value={a.cuando || ""} onChange={e => editar(k, "cuando", e.target.value)} aria-label="Para cuándo"/>
        <button className="boton" style={{ color: C.rojo, padding: "8px 12px" }} onClick={() => { setCambiado(true); setPlan(p => ({ ...p, acciones: p.acciones.filter((_, j) => j !== k) })); }} aria-label="Quitar">Quitar</button></div>)}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="boton" onClick={() => { setCambiado(true); setPlan(p => ({ ...p, acciones: [...p.acciones, { id: Date.now().toString(36), que: "", quien: "", cuando: "", hecho: false }] })); }}>Agregar acción</button></div>
      <textarea style={{ ...inp, minHeight: 80 }} value={plan.nota} onChange={e => { setCambiado(true); setPlan(p => ({ ...p, nota: e.target.value })); }} placeholder="Notas del director para los socios (opcional)" aria-label="Notas del director"/>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}><button className="boton" style={{ background: C.azul, color: "#fff" }} disabled={!cambiado} onClick={guardar}>Guardar plan</button>
        <span className="et" style={{ marginTop: 0 }}>{cambiado ? "Hay cambios sin guardar." : "Todo guardado."}</span></div>
    </div>
    <div className="solo-impresion">
      {plan.acciones.length ? <table><thead><tr><th>Acción</th><th>Quién</th><th>Para cuándo</th><th>Estado</th></tr></thead><tbody>{plan.acciones.map((a, k) => <tr key={k}><td>{a.que}</td><td>{a.quien || "—"}</td><td>{a.cuando || "—"}</td><td>{a.hecho ? "Hecho" : "Pendiente"}</td></tr>)}</tbody></table> : <p>Sin acciones registradas.</p>}
      {plan.nota && <p style={{ fontSize: 16, lineHeight: 1.5, marginTop: 16 }}>{plan.nota}</p>}
    </div></div>;

  const Hoja = ({ h, n }) => <section className="hoja" style={{ maxWidth: 980, margin: "0 auto", padding: "34px 20px 20px", minHeight: modo === "presentar" ? "calc(100% - 70px)" : "auto", paddingBottom: modo === "presentar" ? 90 : 20 }}>
    <div className="kick">{n + 1} de {hojas.length} · {h.seccion}</div>
    {h.portada ? <h1 style={{ marginTop: 10 }}>{h.titulo}</h1> : <h2>{h.titulo}</h2>}
    <p className="lead">{h.mensaje}</p>
    {h.plan ? Plan() : <div className={h.portada ? "" : "card"}>{h.contenido}</div>}
    <div className="fuente">Fuente: {h.fuente}</div>
    {h.calculo && <details><summary>¿De dónde sale este número?</summary><div className="fuente">{h.calculo}</div></details>}
  </section>;

  return (
    <div className="so" style={{ flex: 1, overflowY: "auto", minWidth: 0 }}>
      <style>{CSS}</style>
      {error && <div className="fuente solo-pantalla" style={{ color: C.rojo, padding: 16 }}>{error}</div>}
      <div className="nav" style={{ position: "sticky", top: 0, zIndex: 2, background: "rgba(245,245,247,.85)", backdropFilter: "saturate(180%) blur(20px)", WebkitBackdropFilter: "saturate(180%) blur(20px)", borderBottom: "1px solid " + C.linea, padding: "10px 16px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ fontSize: 17 }}>Informe a socios</b>
        <select value={clave} onChange={e => { const [a, m] = e.target.value.split("-").map(Number); setSel({ anio: a, mes: m - 1 }); }} aria-label="Mes del informe"
          style={{ border: 0, borderRadius: 999, padding: "9px 14px", font: "600 15px inherit", background: "#fff", color: C.texto, boxShadow: "0 1px 2px rgba(0,0,0,.06)" }}>
          {meses.map(m => <option key={claveMes(m.anio, m.mes)} value={claveMes(m.anio, m.mes)}>{Mayus(nombreMes(m.mes, m.anio))}{m.gastos ? "" : " (sin gastos)"}</option>)}
        </select>
        <span style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="boton" onClick={() => setModo(modo === "presentar" ? "leer" : "presentar")}>{modo === "presentar" ? "Ver todo seguido" : "Presentar"}</button>
          <button className="boton" style={{ background: C.azul, color: "#fff" }} onClick={descargar}>Descargar PDF</button></span>
      </div>
      {modo === "presentar" ? <>
        {hojas[i] && Hoja({ h: hojas[i], n: i })}
        <div className="nav" style={{ position: "sticky", bottom: 0, display: "flex", justifyContent: "center", alignItems: "center", gap: 14, padding: "12px 0 18px", background: "linear-gradient(transparent, " + C.fondo + " 40%)" }}>
          <button className="boton" disabled={i === 0} onClick={() => setI(i - 1)} aria-label="Anterior">‹ Anterior</button>
          <span style={{ display: "flex", gap: 6 }}>{hojas.map((_, k) => <button key={k} onClick={() => setI(k)} aria-label={`Ir a ${k + 1}`} style={{ width: k === i ? 22 : 8, height: 8, borderRadius: 999, border: 0, background: k === i ? C.azul : "#c7c7cc", cursor: "pointer", transition: "width .2s" }}/>)}</span>
          <button className="boton" disabled={i === hojas.length - 1} onClick={() => setI(i + 1)} aria-label="Siguiente">Siguiente ›</button>
        </div></>
        : hojas.map((h, k) => <div key={k}>{Hoja({ h, n: k })}</div>)}
    </div>);
}
