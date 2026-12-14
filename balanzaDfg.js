/* BALANZA DE DFG · la contadora manda cada mes la "Balanza de comprobación" en Excel
   (columnas Cuenta, Descripción, Saldo inicial, Cargos, Abonos, Saldo final; una hoja de
   ingresos 4100 y otra de costo 5200, a veces también gastos 6000). Aquí se lee, se
   clasifica cada cuenta de detalle igual que los costos que ya están cargados y se arma:
   - el resumen del mes (balanzasMensuales/AAAA-MM), y
   - los costos del mes (viaticos con balanzaImport: true).
   El monto de un mes es el movimiento del mes: cargos − abonos (costos) o abonos − cargos (ingresos).
   Lógica pura: se prueba sin Firebase. */

const t = v => String(v ?? "").trim();
const n = v => { const x = typeof v === "number" ? v : Number(String(v ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(x) ? x : 0; };
const r2 = x => Math.round(x * 100) / 100;
const sinAcentos = s => t(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const MESES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const CUENTA = /^\d{4}(-\d{3})+$/;
const ES_DMOV = /D\.?\s*EN\s+MOVIMIENTO|DMS-?151026/i;

/* Cuenta de detalle → tipo y concepto (los mismos que ya usan los costos cargados). */
const REGLAS = [
  [/^sueldo|^percepciones|aguinaldo|^vacaciones|prima vacacional|incentivo/, "nomina", "Nómina"],
  [/^imss|^retiro|cesantia|infonavit|impuesto sobre n/, "nomina", "Nómina"],
  [/viatico/, "comida", "Viáticos"],
  [/flete/, "flete", "Transporte"],
  [/gasolina|combustible/, "gasolina", "Transporte"],
  [/casetas|peaje/, "casetas", "Casetas"],
  [/papeleria|material de trabajo|maniobras|responsabilidad social|uniformes|estacionamiento/, "operacion", "Operación"],
  [/mantenimiento/, "mantenimiento", "Operación"],
  [/herramientas|programas digitales|software/, "herramienta", "Operación"],
  [/telefono|internet/, "comunicacion", "Comunicación"],
  [/seguro/, "seguros", "Seguros"],
  [/impuestos y derechos|derechos/, "fiscal", "Fiscal"],
  [/no deducible/, "otro", "No deducible"],
  [/resico|ret iva honorarios|honorarios/, "subcontrato", "Subcontrato"],
  [/arrendamiento|renta/, "renta", "Administración"],
  [/comision|interes/, "bancario", "Bancario"],
];
export function clasificarCuenta(descripcion){
  const d = sinAcentos(descripcion);
  for(const [re, tipo, grupo] of REGLAS) if(re.test(d)) return { tipo, grupo };
  return null;
}

/** "Balanza de Comprobacion al 31/Octubre/2026" → { periodo: "2026-10", corte: "2026-10-31" } */
export function periodoDeTitulo(texto){
  const m = /al\s+(\d{1,2})\s*[/ -]\s*([a-zA-Záéíóú]+)\s*[/ -]\s*(\d{4})/i.exec(t(texto));
  if(!m) return null;
  const i = MESES_LARGOS.indexOf(sinAcentos(m[2]));
  if(i < 0) return null;
  const mm = String(i + 1).padStart(2, "0");
  return { periodo: `${m[3]}-${mm}`, corte: `${m[3]}-${mm}-${m[1].padStart(2, "0")}` };
}

/** Filas de una o varias hojas → cuentas {cuenta, descripcion, inicial, cargos, abonos, final}. */
export function leerFilas(hojas){
  const cuentas = [], vistas = new Set();
  let periodo = null, empresa = "", esDmov = false;
  for(const filas of hojas){
    for(const f of filas){
      if(!periodo) for(const c of f) { const p = periodoDeTitulo(c); if(p){ periodo = p; break; } }
      const cuenta = t(f[0]);
      if(!cuentas.length && !CUENTA.test(cuenta)) for(const c of f){
        const x = t(c);
        if(ES_DMOV.test(x)) esDmov = true;
        if(!empresa && /\b(S\.?\s?A\.?|S\.? DE R\.?L\.?|SAPI)\b/i.test(x)) empresa = x;
      }
      if(!CUENTA.test(cuenta) || vistas.has(cuenta)) continue;
      vistas.add(cuenta);
      cuentas.push({ cuenta, descripcion: t(f[1]), inicial: n(f[2]), cargos: n(f[3]), abonos: n(f[4]), final: n(f[5]) });
    }
  }
  return { cuentas, periodo, empresa, esDmov };
}

const prefijo = c => c.replace(/(-000)+$/, "");
/* Cuentas de orden y contracuentas: solo cuadran la balanza, no son gasto. */
const esContracuenta = c => /contracuenta|cuenta orden/i.test(c.descripcion) || /^5\d{3}$/.test(prefijo(c.cuenta));
const nivel = c => prefijo(c).split("-").length;

/** Cuentas de detalle: las que no tienen hijas en la balanza. */
export function cuentasDeDetalle(cuentas){
  const pref = cuentas.map(c => prefijo(c.cuenta));
  return cuentas.filter((c, i) => !pref.some((p, j) => j !== i && p.startsWith(pref[i] + "-")));
}

/**
 * Lee la balanza completa del mes.
 * @param hojas  arreglo de hojas, cada una arreglo de filas (sheet_to_json con header:1)
 */
export function leerBalanza(hojas, { periodo: periodoForzado = "" } = {}){
  const { cuentas, periodo: delTitulo, empresa, esDmov } = leerFilas(hojas);
  if(!esDmov) throw new Error(empresa ? `Esta balanza es de "${empresa}", no de D en Movimiento. No se carga.`
    : "El archivo no dice que sea de D en Movimiento (nombre o RFC DMS-151026-88A en el encabezado). No se carga para no mezclar empresas.");
  if(!cuentas.length) throw new Error("No encontré cuentas: el archivo debe tener las columnas Cuenta, Descripción, Saldo inicial, Cargos, Abonos y Saldo final.");
  /* El mes del título manda; el elegido a mano solo se usa si el título no lo trae. */
  const per = delTitulo || (/^\d{4}-\d{2}$/.test(periodoForzado) ? { periodo: periodoForzado, corte: "" } : null);
  if(!per) throw new Error("No encontré el mes de la balanza en el título (\"Balanza de Comprobación al 31/Octubre/2026\"). Elige el mes a mano.");
  const detalle = cuentasDeDetalle(cuentas);
  /* Ingresos (4xxx): por cliente = cuenta de nivel 4 dentro de 4100-001-001 o la más cercana con nombre de empresa. */
  const ing = cuentas.filter(c => c.cuenta.startsWith("4"));
  const raizIng = ing.find(c => nivel(c.cuenta) === 1);
  const ingresosMes = r2(raizIng ? raizIng.abonos - raizIng.cargos : detalle.filter(c => c.cuenta.startsWith("4")).reduce((s, c) => s + c.abonos - c.cargos, 0));
  const ingresosAcumulados = r2(raizIng ? raizIng.final : 0);
  const clientes = ing.filter(c => nivel(c.cuenta) === 4 && !/^p-\d/i.test(c.descripcion));
  const ingresosPorCliente = Object.fromEntries(clientes.map(c => [c.descripcion, r2(c.abonos - c.cargos)]).filter(([, v]) => v !== 0));
  /* Costos y gastos (5xxx y 6xxx): una línea por cuenta de detalle con movimiento. */
  const costos = [], sinClasificar = [];
  const padreDe = c => cuentas.filter(x => prefijo(c.cuenta).startsWith(prefijo(x.cuenta) + "-")).sort((a, b) => prefijo(b.cuenta).length - prefijo(a.cuenta).length)[0];
  for(const c of detalle.filter(c => /^[56]/.test(c.cuenta) && !esContracuenta(c))){
    const monto = r2(c.cargos - c.abonos);
    if(!monto) continue;
    const padre = padreDe(c);
    const cl = clasificarCuenta(c.descripcion) || (padre && clasificarCuenta(padre.descripcion));
    const admin = c.cuenta.startsWith("6");
    const linea = { cuenta: c.cuenta, descripcion: c.descripcion, monto, acumulado: r2(c.final), tipo: cl?.tipo || "otro",
      concepto: `${admin ? "Administración" : cl?.grupo || "Otro"} — ${c.descripcion}${admin && cl ? ` (${cl.grupo.toLowerCase()})` : ""}` };
    costos.push(linea);
    if(!cl) sinClasificar.push(linea);
  }
  const raizCosto = cuentas.filter(c => c.cuenta.startsWith("5") && nivel(c.cuenta) === 2 && !esContracuenta(c));
  const costoMes = r2(costos.reduce((s, c) => s + c.monto, 0));
  const nominaMes = r2(costos.filter(c => c.tipo === "nomina").reduce((s, c) => s + c.monto, 0));
  const tieneAdmon = cuentas.some(c => c.cuenta.startsWith("6"));
  return {
    periodo: per.periodo, corte: per.corte, empresa, ingresosMes, ingresosAcumulados, ingresosPorCliente,
    costoMes, costoAcumulado: r2(raizCosto.reduce((s, c) => s + c.final, 0)), nominaMes,
    resultadoMes: r2(ingresosMes - costoMes), costos, sinClasificar,
    faltaEnLaBalanza: tieneAdmon ? [] : ["Gastos de administración (6000)"],
  };
}

export const NOMBRE_TIPO = { nomina: "Nómina", comida: "Viáticos", flete: "Fletes", gasolina: "Gasolina", casetas: "Casetas", operacion: "Operación", mantenimiento: "Mantenimiento",
  herramienta: "Herramientas digitales", comunicacion: "Teléfono", seguros: "Seguros", fiscal: "Impuestos y derechos", otro: "No deducible y otros", subcontrato: "Subcontrato y honorarios",
  renta: "Rentas", bancario: "Bancario", balanza: "Administración" };

/** Por tipo de gasto: este mes contra el anterior (lo que más cambió primero). */
export function diferenciasContraAnterior(actual, anteriores){
  const suma = xs => { const m = {}; for(const x of xs || []) m[x.tipo || "otro"] = r2((m[x.tipo || "otro"] || 0) + n(x.monto)); return m; };
  const a = suma(actual), b = suma(anteriores);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].map(tipo => ({ tipo, nombre: NOMBRE_TIPO[tipo] || tipo, actual: a[tipo] || 0, anterior: b[tipo] || 0, diferencia: r2((a[tipo] || 0) - (b[tipo] || 0)) }))
    .sort((x, y) => Math.abs(y.diferencia) - Math.abs(x.diferencia));
}

/** El mes anterior a "AAAA-MM". */
export const mesAnterior = periodo => { const [y, m] = periodo.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };

/** Costos ya cargados (viaticos de balanza) de un mes "AAAA-MM". */
export function costosCargadosDe(viaticos, periodo){
  const [anio, mm] = periodo.split("-"), mes = MESES[Number(mm) - 1];
  return (viaticos || []).filter(v => v.balanzaImport && v.mes === mes && String(v.anio) === anio);
}

/** Resumen del mes para balanzasMensuales/AAAA-MM (mismos campos que el que ya existe). */
export function resumenParaGuardar(b, { fuente = "", cargadoPor = "", hoy = "" } = {}){
  return { mes: b.periodo, corte: b.corte, fuente, ingresosMes: b.ingresosMes, ingresosAcumulados: b.ingresosAcumulados, ingresosPorCliente: b.ingresosPorCliente,
    costoMes: b.costoMes, costoAcumulado: b.costoAcumulado, nominaMes: b.nominaMes, resultadoMesAntesDeAdmonYFinancieros: b.resultadoMes,
    faltaEnLaBalanza: b.faltaEnLaBalanza, cargadoEl: hoy, cargadoPor, balanzaImport: true, estimado: false };
}

/** Cierre del mes para cierresContables/AAAA-MM, con la forma que ya lee la pantalla de Cierre contable:
    costos por tipo con la columna del mes y el acumulado del año (saldo final de la balanza). */
export function cierreParaGuardar(b, { fuente = "", hoy = "" } = {}){
  const [anio, mm] = b.periodo.split("-"), mes = MESES[Number(mm) - 1], col = mes.toLowerCase();
  const porTipo = {};
  for(const c of b.costos){
    const k = NOMBRE_TIPO[c.tipo] || c.tipo;
    if(!porTipo[k]) porTipo[k] = { [col]: 0, ytd: 0 };
    porTipo[k][col] = r2(porTipo[k][col] + c.monto);
    porTipo[k].ytd = r2(porTipo[k].ytd + c.acumulado);
  }
  const largo = MESES_LARGOS[Number(mm) - 1];
  const fmt = x => (x < 0 ? "−" : "") + "$" + Math.abs(x).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return {
    periodo: `${largo[0].toUpperCase()}${largo.slice(1)} ${anio}`, corte: b.corte, fuente, cargadoEl: hoy, origen: "balanza_mensual",
    resultados: { ingresos: b.ingresosAcumulados, ingresosPorPeriodo: { [mes]: b.ingresosMes }, costosYGastos: b.costoAcumulado, costosPorCategoria: porTipo },
    hallazgos: [`Balanza mensual de DFG: resultado del mes antes de administración y financieros ${fmt(b.resultadoMes)}.`,
      ...b.faltaEnLaBalanza.map(x => `No viene en esta balanza: ${x}.`)],
  };
}

/** Docs de viaticos para el mes (igual que los BAL-… que ya existen). */
export function costosParaViaticos(b, { fuente = "" } = {}){
  const [anio, mm] = b.periodo.split("-"), mes = MESES[Number(mm) - 1];
  return b.costos.map((c, i) => ({
    folio: `BAL-${mes.toUpperCase()}${anio.slice(2)}-${String(i + 1).padStart(2, "0")}`,
    mes, anio, tipo: c.tipo, concepto: `${c.concepto} ${mes}-${anio}`, monto: c.monto,
    notas: `Balanza DFG ${mes}-${anio}, movimiento del mes${fuente ? " (" + fuente + ")" : ""}. Dato contable real.`,
    ruta: "", operador: "", balanzaImport: true, estimado: false, cuentaContable: c.cuenta,
  }));
}

/** ¿Se puede cargar este mes? Si ya tiene costos reales no se pisa; si solo tiene estimados, se reemplazan. */
export function estadoDelMes(viaticos, periodo){
  const [anio, mm] = periodo.split("-"), mes = MESES[Number(mm) - 1];
  const delMes = costosCargadosDe(viaticos, periodo);
  const estimados = delMes.filter(v => v.estimado === true), reales = delMes.filter(v => v.estimado !== true);
  return { mes, anio, estimados, reales, accion: reales.length ? "ya_cargado" : estimados.length ? "reemplazar" : "nuevo" };
}
