const db = require('../db');
const { CODIGO_SERVICIO, CODIGO_URGENCIA } = require('./rendiciones.service');

// Parte de la venta "v" pagada con Canje (mercadería/trabajo, no plata).
const SQL_CANJE_DE_VENTA = "COALESCE((SELECT SUM(vpc.monto) FROM venta_pagos vpc WHERE vpc.venta_id = v.id AND vpc.forma_pago = 'Canje'), 0)";

function condicionFecha(columna, { anio, mes }) {
  const cond = [];
  const params = {};
  if (anio) {
    cond.push(`strftime('%Y', ${columna}) = @anio`);
    params.anio = String(anio);
  }
  if (mes) {
    cond.push(`strftime('%m', ${columna}) = @mes`);
    params.mes = String(mes).padStart(2, '0');
  }
  return { sql: cond.length ? 'AND ' + cond.join(' AND ') : '', params };
}

// Igual que condicionFecha, pero admite además un rango de fechas libre
// (desde/hasta) para los resúmenes con selector de fecha a fecha; si viene
// desde u hasta, el rango libre tiene prioridad sobre año/mes.
function condicionRango(columna, { anio, mes, desde, hasta }) {
  if (desde || hasta) {
    const cond = [];
    const params = {};
    if (desde) {
      cond.push(`date(${columna}) >= date(@desde)`);
      params.desde = desde;
    }
    if (hasta) {
      cond.push(`date(${columna}) <= date(@hasta)`);
      params.hasta = hasta;
    }
    return { sql: cond.length ? 'AND ' + cond.join(' AND ') : '', params };
  }
  return condicionFecha(columna, { anio, mes });
}

// Resuelve año/mes/rango a un desde/hasta concreto (día calendario), para
// poder buscar directamente en caja_turnos (no es una consulta SQL como
// condicionRango, necesita fechas ya calculadas).
function limitesFecha({ anio, mes, desde, hasta }) {
  if (desde || hasta) return { desde: desde || null, hasta: hasta || null };
  if (!anio) return { desde: null, hasta: null };
  if (mes) {
    const ultimoDia = new Date(Number(anio), Number(mes), 0).getDate();
    const mm = String(mes).padStart(2, '0');
    return { desde: `${anio}-${mm}-01`, hasta: `${anio}-${mm}-${String(ultimoDia).padStart(2, '0')}` };
  }
  return { desde: `${anio}-01-01`, hasta: `${anio}-12-31` };
}

// Cuánto CRECIÓ (o bajó) el fondo de caja que se lleva de un turno al
// siguiente durante el período — plata que sigue físicamente en el cajón,
// sin mandarse a caja fuerte ni gastarse, porque se decidió dejarla como
// fondo para el turno que sigue. Sin este término la Diferencia del
// Dashboard muestra ese crecimiento como si fuera un sobrante sin explicar,
// aunque cada turno haya cerrado perfecto.
function cambioFondo({ anio, mes, desde, hasta }) {
  const rango = limitesFecha({ anio, mes, desde, hasta });
  if (!rango.desde && !rango.hasta) return 0;

  let fondoFinal = 0;
  if (rango.hasta) {
    const row = db
      .prepare("SELECT fondo_inicial FROM caja_turnos WHERE date(abierto_en) <= date(@hasta) ORDER BY abierto_en DESC LIMIT 1")
      .get({ hasta: rango.hasta });
    fondoFinal = row ? row.fondo_inicial : 0;
  } else {
    const row = db.prepare('SELECT fondo_inicial FROM caja_turnos ORDER BY abierto_en DESC LIMIT 1').get();
    fondoFinal = row ? row.fondo_inicial : 0;
  }

  let fondoInicial = 0;
  if (rango.desde) {
    const row = db
      .prepare("SELECT fondo_inicial FROM caja_turnos WHERE date(abierto_en) < date(@desde) ORDER BY abierto_en DESC LIMIT 1")
      .get({ desde: rango.desde });
    if (row) {
      fondoInicial = row.fondo_inicial;
    } else {
      const primero = db.prepare('SELECT fondo_inicial FROM caja_turnos ORDER BY abierto_en ASC LIMIT 1').get();
      fondoInicial = primero ? primero.fondo_inicial : 0;
    }
  }

  return fondoFinal - fondoInicial;
}

// Total facturado (ventas cobradas), sin importar la forma de pago —
// incluye lo vendido a Cuenta Corriente, que todavía no se cobró. Lo pagado
// con Canje no cuenta: no es plata que entró (solo sirve para rendirle el
// trabajo al cerrajero).
function facturacion({ anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { anio, mes, desde, hasta });
  return db
    .prepare(
      `SELECT COALESCE(SUM(v.total - ${SQL_CANJE_DE_VENTA}), 0) AS total
       FROM ventas v WHERE v.estado = 'cobrada' ${sql}`
    )
    .get(params).total;
}

// Lo vendido en el período separado por comprobante: Factura A, Factura B y
// Eventual (todo lo no fiscal). Mismo criterio que facturacion(): ventas
// cobradas, sin la parte pagada con Canje.
function facturacionPorComprobante({ anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { anio, mes, desde, hasta });
  const filas = db
    .prepare(
      `SELECT CASE WHEN v.tipo_comprobante IN ('Factura A', 'Factura B') THEN v.tipo_comprobante ELSE 'Eventual' END AS tipo,
              COUNT(*) AS cantidad, SUM(v.total - ${SQL_CANJE_DE_VENTA}) AS total
       FROM ventas v
       WHERE v.estado = 'cobrada' AND v.total - ${SQL_CANJE_DE_VENTA} > 0 ${sql}
       GROUP BY tipo`
    )
    .all(params);
  return ['Factura A', 'Factura B', 'Eventual'].map(
    (tipo) => filas.find((f) => f.tipo === tipo) || { tipo, cantidad: 0, total: 0 }
  );
}

// Lo vendido de cada familia elegida en el período. Cada línea se lleva su
// parte proporcional del descuento general y de lo pagado con Canje
// ((total − canje) / subtotal de su venta), así la suma de todas las
// familias da exactamente lo mismo que facturacion().
function ventasPorFamilia({ desde, hasta, familia_ids = [] }) {
  const ids = familia_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return { familias: [], total: 0, totalPeriodo: facturacion({ desde, hasta }) };
  const { sql, params } = condicionRango('v.cobrado_en', { desde, hasta });
  ids.forEach((id, i) => {
    params[`fam${i}`] = id;
  });
  const enLista = ids.map((_, i) => `@fam${i}`).join(',');
  const vendidas = db
    .prepare(
      `SELECT p.familia_id,
              SUM(vi.cantidad) AS cantidad,
              COUNT(DISTINCT v.id) AS ventas,
              SUM((vi.cantidad * vi.precio_unitario - COALESCE(vi.descuento, 0))
                  * CASE WHEN v.subtotal > 0 THEN (v.total - ${SQL_CANJE_DE_VENTA}) / v.subtotal ELSE 0 END) AS importe
       FROM venta_items vi
       JOIN ventas v ON v.id = vi.venta_id
       JOIN productos p ON p.id = vi.producto_id
       WHERE v.estado = 'cobrada' AND p.familia_id IN (${enLista}) ${sql}
       GROUP BY p.familia_id`
    )
    .all(params);
  const familias = db
    .prepare(`SELECT id, nombre, usa_mano_obra FROM familias WHERE id IN (${enLista})`)
    .all(params)
    .map((f) => {
      const v = vendidas.find((x) => x.familia_id === f.id) || {};
      return {
        familia_id: f.id,
        nombre: f.nombre,
        es_servicio: esFamiliaServicio(f),
        cantidad: v.cantidad || 0,
        ventas: v.ventas || 0,
        importe: Math.round(v.importe || 0),
      };
    })
    .sort((a, b) => b.importe - a.importe || a.nombre.localeCompare(b.nombre));
  return {
    familias,
    total: familias.reduce((a, f) => a + f.importe, 0),
    totalPeriodo: facturacion({ desde, hasta }),
  };
}

// Para el gráfico Productos / Servicios del Resumen: cuentan como servicio
// las familias de servicio (usa_mano_obra) y estas, por nombre, que el
// dueño considera trabajo y no mercadería. El resto es "productos".
const NOMBRES_FAMILIAS_SERVICIO = ['CODIFICADOS', 'SERVICIOS', 'DUPLICADOS'];
const normalizarNombre = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
function esFamiliaServicio(f) {
  return !!f.usa_mano_obra || NOMBRES_FAMILIAS_SERVICIO.includes(normalizarNombre(f.nombre));
}

// Lo vendido en el período partido en Productos y Servicios (mismo cálculo
// por línea que ventasPorFamilia, así productos + servicios = facturación).
// Las líneas sin producto cargado (texto libre) van aparte en "sinFamilia".
function productosVsServicios({ desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { desde, hasta });
  const porFamilia = db
    .prepare(
      `SELECT f.id, f.nombre, f.usa_mano_obra, SUM(vi.cantidad) AS cantidad,
              SUM((vi.cantidad * vi.precio_unitario - COALESCE(vi.descuento, 0))
                  * CASE WHEN v.subtotal > 0 THEN (v.total - ${SQL_CANJE_DE_VENTA}) / v.subtotal ELSE 0 END) AS importe
       FROM venta_items vi
       JOIN ventas v ON v.id = vi.venta_id
       LEFT JOIN productos p ON p.id = vi.producto_id
       LEFT JOIN familias f ON f.id = p.familia_id
       WHERE v.estado = 'cobrada' ${sql}
       GROUP BY f.id`
    )
    .all(params);
  const grupo = () => ({ total: 0, cantidad: 0 });
  const r = { productos: grupo(), servicios: grupo(), sinFamilia: grupo() };
  porFamilia.forEach((f) => {
    const destino = f.id == null ? r.sinFamilia : esFamiliaServicio(f) ? r.servicios : r.productos;
    destino.total += f.importe || 0;
    destino.cantidad += f.cantidad || 0;
  });
  Object.values(r).forEach((g) => {
    g.total = Math.round(g.total);
  });
  const familiasServicio = db
    .prepare('SELECT id, nombre, usa_mano_obra FROM familias WHERE activo = 1 ORDER BY nombre')
    .all()
    .filter(esFamiliaServicio)
    .map((f) => ({ id: f.id, nombre: f.nombre }));
  return { ...r, total: r.productos.total + r.servicios.total + r.sinFamilia.total, familiasServicio };
}

// Una venta cuenta como venta si tuvo algo pagado con plata real (no Canje).
function cantidadVentas({ anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { anio, mes, desde, hasta });
  return db
    .prepare(`SELECT COUNT(*) AS n FROM ventas v WHERE v.estado = 'cobrada' AND v.total - ${SQL_CANJE_DE_VENTA} > 0 ${sql}`)
    .get(params).n;
}

// Parte de lo facturado que quedó a cuenta del cliente (todavía no ingresó a caja).
function cuentaCorriente({ anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { anio, mes, desde, hasta });
  return db
    .prepare(
      `SELECT COALESCE(SUM(vp.monto), 0) AS total
       FROM venta_pagos vp JOIN ventas v ON v.id = vp.venta_id
       WHERE v.estado = 'cobrada' AND vp.forma_pago = 'Cuenta Corriente' ${sql}`
    )
    .get(params).total;
}

// Lo cobrado en efectivo (billetes en mano, va a la caja física).
function efectivo({ anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { anio, mes, desde, hasta });
  return db
    .prepare(
      `SELECT COALESCE(SUM(vp.monto), 0) AS total
       FROM venta_pagos vp JOIN ventas v ON v.id = vp.venta_id
       WHERE v.estado = 'cobrada' AND vp.forma_pago = 'Efectivo' ${sql}`
    )
    .get(params).total;
}

// Transferencias + tarjetas (débito/crédito) + QR: lo cobrado que nunca pasó por la caja física.
function pagoElectronico({ anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { anio, mes, desde, hasta });
  return db
    .prepare(
      `SELECT COALESCE(SUM(vp.monto), 0) AS total
       FROM venta_pagos vp JOIN ventas v ON v.id = vp.venta_id
       WHERE v.estado = 'cobrada' AND vp.forma_pago IN ('Transferencia', 'Transferencia Urgencia', 'Débito', 'Crédito', 'QR') ${sql}`
    )
    .get(params).total;
}

// Lo cobrado con cheque.
function cheque({ anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { anio, mes, desde, hasta });
  return db
    .prepare(
      `SELECT COALESCE(SUM(vp.monto), 0) AS total
       FROM venta_pagos vp JOIN ventas v ON v.id = vp.venta_id
       WHERE v.estado = 'cobrada' AND vp.forma_pago = 'Cheque' ${sql}`
    )
    .get(params).total;
}

// Desglose de lo cobrado por cada forma de pago (para el resumen de ventas).
function ventasPorFormaPago({ anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { anio, mes, desde, hasta });
  return db
    .prepare(
      `SELECT vp.forma_pago, COALESCE(SUM(vp.monto), 0) AS total
       FROM venta_pagos vp JOIN ventas v ON v.id = vp.venta_id
       WHERE v.estado = 'cobrada' AND vp.forma_pago != 'Canje' ${sql}
       GROUP BY vp.forma_pago
       ORDER BY total DESC`
    )
    .all(params);
}

// Egresos de caja (gastos, retiros, empleados, rendiciones a cerrajeros, etc.),
// sin contar los envíos a caja fuerte (esos se muestran aparte) ni los
// egresos de cuenta corriente (un cobro deshecho o la corrección de su forma
// de pago no son gastos: ya restan en cobrosCuentaCorrientePorFormas).
function gastos({ anio, mes, desde, hasta, tipo_egreso, forma_pago }) {
  const { sql, params } = condicionRango('creado_en', { anio, mes, desde, hasta });
  let extra = '';
  if (tipo_egreso) {
    extra += ' AND COALESCE(tipo_egreso, categoria) = @tipo_egreso';
    params.tipo_egreso = tipo_egreso;
  }
  if (forma_pago) {
    extra += ' AND forma_pago = @forma_pago';
    params.forma_pago = forma_pago;
  }
  return db
    .prepare(
      `SELECT COALESCE(SUM(monto), 0) AS total FROM caja_movimientos
       WHERE tipo = 'egreso' AND categoria NOT IN ('venta', 'caja_fuerte', 'cuenta_corriente') ${sql} ${extra}`
    )
    .get(params).total;
}

// Ingresos de caja sueltos, que no son ni venta ni cobro de cuenta
// corriente — por ejemplo, cuando no alcanza la plata para pagar los
// gastos del día y el dueño mete efectivo de su bolsillo para cubrirlos.
// No es facturación (no es plata que vino de vender ni de cobrar una
// deuda), pero sí es plata real que entró a la caja física — sin sumarla
// acá, esos días la Diferencia muestra como "falta plata" algo que en
// realidad está perfectamente explicado.
function ingresosVarios({ anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('creado_en', { anio, mes, desde, hasta });
  return db
    .prepare(
      `SELECT COALESCE(SUM(monto), 0) AS total FROM caja_movimientos
       WHERE tipo = 'ingreso' AND categoria NOT IN ('venta', 'cuenta_corriente') ${sql}`
    )
    .get(params).total;
}

// Plata que entra a la caja en este período por el cobro de deuda VIEJA de
// Cuenta Corriente (un cliente saldando una venta de otro momento), sumando
// solo las formas de pago indicadas — para repartir ese cobro dentro del
// bolsillo que le corresponde (Efectivo, Pago Electrónico o Cheque) en vez
// de dejarlo como un monto suelto sin clasificar. La venta que generó esa
// deuda ya restó su monto de "Facturación" en cuentaCorriente(); acá es
// donde se ve la plata real entrando de vuelta. Los egresos de esta misma
// categoría (un cobro deshecho, o la corrección de su forma de pago) restan:
// si no, un cobro cargado mal y corregido contaría dos veces.
function cobrosCuentaCorrientePorFormas(formas, { anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('creado_en', { anio, mes, desde, hasta });
  const placeholders = formas.map((_, i) => `@forma${i}`).join(',');
  formas.forEach((f, i) => {
    params[`forma${i}`] = f;
  });
  return db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN tipo = 'ingreso' THEN monto ELSE -monto END), 0) AS total FROM caja_movimientos
       WHERE categoria = 'cuenta_corriente' AND forma_pago IN (${placeholders}) ${sql}`
    )
    .get(params).total;
}

// Cuando se anula una venta que se había COBRADO ANTES del período elegido,
// la plata vuelve a salir de la caja recién en este período (queda un
// egreso categoria='venta' con la fecha de la anulación), pero
// facturacion() ya no ve esa venta en ningún lado (quedó "anulada", no
// "cobrada", sin importar cuándo pasó cada cosa). Si la venta se cobró Y se
// anuló dentro del MISMO período no hace falta este descuento (facturacion()
// ya excluye toda la venta, entrada y salida se cancelan solas); por eso
// solo cuenta las anulaciones cuya venta original es de otro período.
function reversasVentaAnuladaDeOtroPeriodo({ anio, mes, desde, hasta }) {
  const rango = limitesFecha({ anio, mes, desde, hasta });
  if (!rango.desde) return 0;
  const { sql, params } = condicionRango('cm.creado_en', { anio, mes, desde, hasta });
  return db
    .prepare(
      `SELECT COALESCE(SUM(cm.monto), 0) AS total
       FROM caja_movimientos cm
       JOIN ventas v ON v.id = cm.referencia_id
       WHERE cm.tipo = 'egreso' AND cm.categoria = 'venta' AND cm.referencia_tipo = 'venta'
         AND COALESCE(cm.forma_pago, '') != 'Canje' ${sql}
         AND date(v.cobrado_en) < date(@rangoDesde)`
    )
    .get({ ...params, rangoDesde: rango.desde }).total;
}

// Lo que se guardó en la caja fuerte al cerrar turnos en el período.
function cajaFuerte({ anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('creado_en', { anio, mes, desde, hasta });
  return db.prepare(`SELECT COALESCE(SUM(monto), 0) AS total FROM caja_movimientos WHERE categoria = 'caja_fuerte' ${sql}`).get(params).total;
}

function serieMensual({ anio }) {
  const meses = [];
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    meses.push({
      mes: mm,
      facturacion: facturacion({ anio, mes: mm }),
      gastos: gastos({ anio, mes: mm }),
      cajaFuerte: cajaFuerte({ anio, mes: mm }),
      pagoElectronico: pagoElectronico({ anio, mes: mm }),
    });
  }
  return meses;
}

// "limite" es para el gráfico del Dashboard; -1 trae todas las categorías.
function gastosPorTipo({ anio, mes, desde, hasta, forma_pago, limite = 15 }) {
  const { sql, params } = condicionRango('creado_en', { anio, mes, desde, hasta });
  let extra = '';
  if (forma_pago) {
    extra += ' AND forma_pago = @forma_pago';
    params.forma_pago = forma_pago;
  }
  params.limite = limite;
  return db
    .prepare(
      `SELECT COALESCE(tipo_egreso, categoria) AS etiqueta, SUM(monto) AS total, COUNT(*) AS cantidad
       FROM caja_movimientos
       WHERE tipo = 'egreso' AND categoria NOT IN ('venta', 'caja_fuerte', 'cuenta_corriente') ${sql} ${extra}
       GROUP BY etiqueta
       ORDER BY total DESC
       LIMIT @limite`
    )
    .all(params);
}

function aniosDisponibles() {
  const rows = db
    .prepare(
      `SELECT DISTINCT strftime('%Y', fecha) AS anio FROM (
         SELECT cobrado_en AS fecha FROM ventas WHERE cobrado_en IS NOT NULL
         UNION ALL SELECT creado_en AS fecha FROM caja_movimientos
       )
       WHERE fecha IS NOT NULL
       ORDER BY anio DESC`
    )
    .all()
    .map((r) => r.anio);
  const actual = String(new Date().getFullYear());
  if (!rows.includes(actual)) rows.unshift(actual);
  return rows;
}

function tiposEgresoDisponibles() {
  return db
    .prepare(
      `SELECT DISTINCT COALESCE(tipo_egreso, categoria) AS etiqueta
       FROM caja_movimientos
       WHERE tipo = 'egreso' AND categoria NOT IN ('venta', 'caja_fuerte', 'cuenta_corriente')
       ORDER BY etiqueta`
    )
    .all()
    .map((r) => r.etiqueta);
}

// Cuánto se vendió de un producto puntual en el período, más su stock actual
// (para decidir cuánto reponer).
function consultaProducto({ producto_id, anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { anio, mes, desde, hasta });
  params.producto_id = producto_id;
  const totales = db
    .prepare(
      `SELECT COALESCE(SUM(vi.cantidad), 0) AS cantidad,
              COALESCE(SUM(vi.cantidad * vi.precio_unitario - vi.descuento), 0) AS importe
       FROM venta_items vi JOIN ventas v ON v.id = vi.venta_id
       WHERE v.estado = 'cobrada' AND vi.producto_id = @producto_id ${sql}`
    )
    .get(params);
  const producto = db.prepare('SELECT id, codigo, descripcion, stock_actual, stock_minimo FROM productos WHERE id = ?').get(producto_id);
  return { producto, cantidad: totales.cantidad, importe: totales.importe };
}

// Igual que consultaProducto pero para todos los productos activos de una familia
// (incluye los que no tuvieron ventas en el período, con cantidad 0, para no
// perderlos de vista a la hora de decidir la reposición).
function consultaFamilia({ familia_id, anio, mes, desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { anio, mes, desde, hasta });
  params.familia_id = familia_id;
  const detalle = db
    .prepare(
      `SELECT p.id AS producto_id, p.codigo, p.descripcion AS nombre, p.stock_actual, p.stock_minimo,
              COALESCE(SUM(vi.cantidad), 0) AS cantidad,
              COALESCE(SUM(vi.cantidad * vi.precio_unitario - vi.descuento), 0) AS importe
       FROM productos p
       LEFT JOIN (
         SELECT vi.producto_id, vi.cantidad, vi.precio_unitario, vi.descuento
         FROM venta_items vi JOIN ventas v ON v.id = vi.venta_id
         WHERE v.estado = 'cobrada' ${sql}
       ) vi ON vi.producto_id = p.id
       WHERE p.familia_id = @familia_id AND p.activo = 1
       GROUP BY p.id
       ORDER BY cantidad DESC`
    )
    .all(params);
  const total = detalle.reduce((acc, r) => ({ cantidad: acc.cantidad + r.cantidad, importe: acc.importe + r.importe }), { cantidad: 0, importe: 0 });
  return { detalle, total };
}

// "desde"/"hasta" (rango de días libre) tiene prioridad sobre año/mes, igual
// que en el resto de las consultas — así se puede pedir, por ejemplo, "del
// 1 al 15 de agosto" en vez de todo el mes.
function dashboard({ anio, mes, desde, hasta, tipo_egreso, forma_pago }) {
  const anioUsado = anio || String(new Date().getFullYear());
  const fCuentaCorriente = cuentaCorriente({ anio: anioUsado, mes, desde, hasta });
  const fGastos = gastos({ anio: anioUsado, mes, desde, hasta, tipo_egreso, forma_pago });
  const fCajaFuerte = cajaFuerte({ anio: anioUsado, mes, desde, hasta });
  const fCambioFondo = cambioFondo({ anio: anioUsado, mes, desde, hasta });
  const fReversasVentaAnulada = reversasVentaAnuladaDeOtroPeriodo({ anio: anioUsado, mes, desde, hasta });

  // La Cuenta Corriente NO es Facturación hasta que se cobra: mientras la
  // venta quede a cuenta, esa parte no entra a ninguno de los tres bolsillos
  // de abajo. Cuando el cliente la salda (cobrosCuentaCorrientePorFormas),
  // recién ahí entra — y entra al bolsillo que corresponda según cómo pagó
  // (efectivo, electrónico o cheque), no como un monto aparte sin clasificar.
  const fEfectivo = efectivo({ anio: anioUsado, mes, desde, hasta }) + cobrosCuentaCorrientePorFormas(['Efectivo'], { anio: anioUsado, mes, desde, hasta });
  const fPagoElectronico =
    pagoElectronico({ anio: anioUsado, mes, desde, hasta }) +
    cobrosCuentaCorrientePorFormas(['Débito', 'Crédito', 'Transferencia', 'Transferencia Urgencia', 'QR'], { anio: anioUsado, mes, desde, hasta });
  const fCheque = cheque({ anio: anioUsado, mes, desde, hasta }) + cobrosCuentaCorrientePorFormas(['Cheque'], { anio: anioUsado, mes, desde, hasta });

  // Facturación = exactamente la suma de los tres bolsillos donde entró la
  // plata cobrada (Efectivo + Pago Electrónico + Cheque) — ni un peso más
  // (por eso no lleva la Cuenta Corriente pendiente) ni un peso menos.
  const fFacturacion = fEfectivo + fPagoElectronico + fCheque;

  const fIngresosVarios = ingresosVarios({ anio: anioUsado, mes, desde, hasta });

  // La Diferencia es un control SOLO del efectivo físico: de la plata que
  // entró en mano (ventas + cuenta corriente cobrada + ingresos sueltos
  // como plata puesta por el dueño para cubrir gastos), ¿se puede explicar
  // dónde quedó? Se gastó (Gastos), se guardó (Caja Fuerte), o sigue en el
  // cajón como fondo para el próximo turno (Fondo que quedó) — más las
  // reversas de ventas cobradas en otro período y anuladas en este. Pago
  // Electrónico y Cheque no pasan nunca por el cajón físico, así que no
  // entran en esta cuenta.
  const diferencia = fEfectivo + fIngresosVarios - fGastos - fCajaFuerte - fCambioFondo - fReversasVentaAnulada;

  return {
    anio: anioUsado,
    facturacion: fFacturacion,
    efectivo: fEfectivo,
    cuentaCorriente: fCuentaCorriente,
    gastos: fGastos,
    cajaFuerte: fCajaFuerte,
    pagoElectronico: fPagoElectronico,
    cheque: fCheque,
    ingresosVarios: fIngresosVarios,
    cambioFondo: fCambioFondo,
    reversasVentaAnulada: fReversasVentaAnulada,
    diferencia,
    porComprobante: facturacionPorComprobante({ anio: anioUsado, mes, desde, hasta }),
    serieMensual: serieMensual({ anio: anioUsado }),
    gastosPorTipo: gastosPorTipo({ anio: anioUsado, mes, desde, hasta, forma_pago }),
    aniosDisponibles: aniosDisponibles(),
    tiposEgresoDisponibles: tiposEgresoDisponibles(),
  };
}

// Resumen de ventas para un período (usado en el menú Resumen): total
// facturado y desglosado por forma de pago, más cuánto de eso fue efectivo /
// medios electrónicos / cuenta corriente y cuánto terminó en caja fuerte.
function resumenVentas({ desde, hasta }) {
  return {
    desde,
    hasta,
    total: facturacion({ desde, hasta }),
    efectivo: efectivo({ desde, hasta }),
    pagoElectronico: pagoElectronico({ desde, hasta }),
    cuentaCorriente: cuentaCorriente({ desde, hasta }),
    cajaFuerte: cajaFuerte({ desde, hasta }),
    porFormaPago: ventasPorFormaPago({ desde, hasta }),
    cantidadVentas: cantidadVentas({ desde, hasta }),
  };
}

// Resumen de gastos (egresos de caja, sin caja fuerte) para un período.
function resumenGastos({ desde, hasta }) {
  return {
    desde,
    hasta,
    total: gastos({ desde, hasta }),
    porTipo: gastosPorTipo({ desde, hasta, limite: -1 }),
  };
}

// Cada gasto de una categoría, para abrirla desde el Resumen de Gastos. El
// mismo corte que gastosPorTipo, así la lista suma lo que dice la categoría.
function gastosDeCategoria({ desde, hasta, tipo }) {
  const { sql, params } = condicionRango('creado_en', { desde, hasta });
  params.tipo = tipo;
  return db
    .prepare(
      `SELECT creado_en AS fecha, concepto, forma_pago, monto
       FROM caja_movimientos
       WHERE tipo = 'egreso' AND categoria NOT IN ('venta', 'caja_fuerte', 'cuenta_corriente')
         AND COALESCE(tipo_egreso, categoria) = @tipo ${sql}
       ORDER BY creado_en DESC, id DESC`
    )
    .all(params);
}

// Un renglón por egreso de caja (gasto puntual), para exportar a Excel.
function exportarFilasGastos({ desde, hasta }) {
  const { sql, params } = condicionRango('creado_en', { desde, hasta });
  return db
    .prepare(
      `SELECT creado_en AS fecha, COALESCE(tipo_egreso, categoria) AS tipo, concepto, forma_pago, monto
       FROM caja_movimientos
       WHERE tipo = 'egreso' AND categoria NOT IN ('venta', 'caja_fuerte', 'cuenta_corriente') ${sql}
       ORDER BY creado_en`
    )
    .all(params);
}

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
function textoPeriodo({ anio, mes, desde, hasta }) {
  if (desde || hasta) {
    if (desde && desde === hasta) return desde;
    return `${desde || 'inicio'} a ${hasta || 'hoy'}`;
  }
  if (anio && mes) return `${MESES[Number(mes) - 1]} ${anio}`;
  return anio ? `Año ${anio}` : 'Todo';
}

// Lo mismo que muestra la pantalla Ranking (consultaProducto / consultaFamilia),
// en filas para el Excel.
function exportarFilasConsulta({ producto_id, familia_id, anio, mes, desde, hasta }) {
  const periodo = textoPeriodo({ anio, mes, desde, hasta });
  const fila = (codigo, nombre, cantidad, importe, stock_actual, stock_minimo) => ({
    'Período': periodo,
    'Código': codigo,
    Producto: nombre,
    'Cantidad vendida': cantidad,
    Importe: Math.round(importe),
    'Stock actual': stock_actual,
    'Stock mínimo': stock_minimo,
  });
  if (producto_id) {
    const r = consultaProducto({ producto_id, anio, mes, desde, hasta });
    if (!r.producto) throw new Error('Producto no encontrado');
    return { nombre: r.producto.codigo, periodo, filas: [fila(r.producto.codigo, r.producto.descripcion, r.cantidad, r.importe, r.producto.stock_actual, r.producto.stock_minimo)] };
  }
  const familia = db.prepare('SELECT nombre FROM familias WHERE id = ?').get(familia_id);
  if (!familia) throw new Error('Familia no encontrada');
  const r = consultaFamilia({ familia_id, anio, mes, desde, hasta });
  const filas = r.detalle.map((d) => fila(d.codigo, d.nombre, d.cantidad, d.importe, d.stock_actual, d.stock_minimo));
  filas.push(fila('', 'TOTAL', r.total.cantidad, r.total.importe, '', ''));
  return { nombre: familia.nombre, periodo, filas };
}

// Servicios (1001) y urgencias (1009) vendidos entre dos fechas: cantidad
// y lo facturado de cada uno (mismo cálculo por línea que ventasPorFamilia:
// con su parte del descuento general y sin lo pagado con Canje).
// `excluir`: ids de cerrajeros que no se cuentan (0 = líneas sin cerrajero).
function serviciosEnRango(desde, hasta, excluir = []) {
  const params = { servicio: CODIGO_SERVICIO, urgencia: CODIGO_URGENCIA, desde, hasta };
  excluir.forEach((id, i) => {
    params[`excl${i}`] = id;
  });
  const condExcluir = excluir.length
    ? `AND COALESCE(vi.cerrajero_id, 0) NOT IN (${excluir.map((_, i) => `@excl${i}`).join(',')})`
    : '';
  const filas = db
    .prepare(
      `SELECT p.codigo, SUM(vi.cantidad) AS cantidad,
              SUM((vi.cantidad * vi.precio_unitario - COALESCE(vi.descuento, 0))
                  * CASE WHEN v.subtotal > 0 THEN (v.total - ${SQL_CANJE_DE_VENTA}) / v.subtotal ELSE 0 END) AS importe
       FROM venta_items vi
       JOIN ventas v ON v.id = vi.venta_id
       JOIN productos p ON p.id = vi.producto_id
       WHERE v.estado = 'cobrada' AND p.codigo IN (@servicio, @urgencia)
         AND date(v.cobrado_en) BETWEEN date(@desde) AND date(@hasta) ${condExcluir}
       GROUP BY p.codigo`
    )
    .all(params);
  const de = (codigo) => {
    const f = filas.find((x) => String(x.codigo) === codigo) || {};
    return { cantidad: f.cantidad || 0, importe: Math.round(f.importe || 0) };
  };
  return { servicios: de(CODIGO_SERVICIO), urgencias: de(CODIGO_URGENCIA) };
}

// Servicios y urgencias mes a mes, de los últimos `meses` meses (el actual,
// "en lo que va del mes", incluido). Como el mes en curso está incompleto,
// además se lo compara contra los mismos días del mes anterior (del 1 al
// día de hoy): es la comparación justa para ver si se viene en alza o en baja.
function serviciosPorMes({ meses = 3, excluir = [] } = {}) {
  const n = Math.min(24, Math.max(1, Math.floor(Number(meses)) || 3));
  const ex = excluir.map(Number).filter((x) => Number.isInteger(x) && x >= 0);
  const hoy = new Date();
  const dos = (x) => String(x).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  const lista = [];
  for (let i = n - 1; i >= 0; i--) {
    const inicio = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    const fin = i === 0 ? hoy : new Date(inicio.getFullYear(), inicio.getMonth() + 1, 0);
    lista.push({
      mes: iso(inicio).slice(0, 7),
      desde: iso(inicio),
      hasta: iso(fin),
      en_curso: i === 0,
      ...serviciosEnRango(iso(inicio), iso(fin), ex),
    });
  }
  const inicioAnterior = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  const diasMesAnterior = new Date(hoy.getFullYear(), hoy.getMonth(), 0).getDate();
  const finAnterior = new Date(inicioAnterior.getFullYear(), inicioAnterior.getMonth(), Math.min(hoy.getDate(), diasMesAnterior));
  return {
    codigos: { servicio: CODIGO_SERVICIO, urgencia: CODIGO_URGENCIA },
    meses: lista,
    excluidos: ex,
    mismoPeriodoAnterior: { desde: iso(inicioAnterior), hasta: iso(finAnterior), ...serviciosEnRango(iso(inicioAnterior), iso(finAnterior), ex) },
  };
}

// Cada producto vendido en el período, para el Excel del Resumen: el mismo
// corte y el mismo cálculo que "Productos" en productosVsServicios (sin las
// familias de servicio), así el total del Excel es el que se ve en pantalla.
function productosVendidos({ desde, hasta }) {
  const { sql, params } = condicionRango('v.cobrado_en', { desde, hasta });
  const productos = db
    .prepare(
      `SELECT p.codigo, p.descripcion, p.stock_actual, f.nombre AS familia, f.nombre, f.usa_mano_obra,
              SUM(vi.cantidad) AS cantidad,
              SUM((vi.cantidad * vi.precio_unitario - COALESCE(vi.descuento, 0))
                  * CASE WHEN v.subtotal > 0 THEN (v.total - ${SQL_CANJE_DE_VENTA}) / v.subtotal ELSE 0 END) AS importe
       FROM venta_items vi
       JOIN ventas v ON v.id = vi.venta_id
       JOIN productos p ON p.id = vi.producto_id
       JOIN familias f ON f.id = p.familia_id
       WHERE v.estado = 'cobrada' ${sql}
       GROUP BY p.id
       ORDER BY importe DESC, cantidad DESC`
    )
    .all(params)
    .filter((p) => !esFamiliaServicio(p));
  return {
    productos,
    cantidad: productos.reduce((a, p) => a + p.cantidad, 0),
    importe: productos.reduce((a, p) => a + p.importe, 0),
  };
}

function exportarFilasProductosVendidos({ desde, hasta }) {
  const r = productosVendidos({ desde, hasta });
  const centavos = (n) => Math.round(n * 100) / 100;
  const fila = (codigo, producto, familia, cantidad, importe, stock) => ({
    'Código': codigo,
    Producto: producto,
    Familia: familia,
    'Unidades vendidas': centavos(cantidad),
    'Importe vendido': centavos(importe),
    'Stock actual': stock,
  });
  const filas = r.productos.map((p) => fila(p.codigo, p.descripcion, p.familia, p.cantidad, p.importe, p.stock_actual));
  filas.push(fila('', 'TOTAL', '', r.cantidad, r.importe, ''));
  return filas;
}

// Lo vendido mes a mes (todo, productos y servicios, con el mismo cálculo
// que productosVsServicios) de los últimos `meses` meses, para ver si las
// ventas vienen en alza o en baja. Dos comparaciones parejas en días:
//  - lo que va del mes contra los mismos días del mes anterior;
//  - los últimos 91 días contra los 91 anteriores: son 13 semanas justas, así
//    los dos períodos tienen la misma cantidad de sábados y domingos.
// Lo anterior a la primera venta cargada no se compara: no es que se vendió
// $0, es que todavía no se usaba el sistema.
const DIAS_TENDENCIA = 91;
const DIAS_TOLERANCIA_INICIO = 5; // el mes pudo arrancar con feriado o domingo
function ventasPorMes({ meses = 6 } = {}) {
  const n = Math.min(24, Math.max(1, Math.floor(Number(meses)) || 6));
  const dos = (x) => String(x).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  const ahora = new Date();
  const hoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  const haceDias = (dias) => new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - dias);
  const primera = db.prepare("SELECT MIN(date(cobrado_en)) AS f FROM ventas WHERE estado = 'cobrada'").get().f;
  // ¿Ya se cargaban ventas cuando empezó este período?
  const conHistoria = (desde) => {
    if (!primera) return false;
    const limite = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() + DIAS_TOLERANCIA_INICIO);
    return primera <= iso(limite);
  };
  const enRango = (desde, hasta) => {
    const r = productosVsServicios({ desde: iso(desde), hasta: iso(hasta) });
    return {
      desde: iso(desde),
      hasta: iso(hasta),
      completo: conHistoria(desde),
      todo: { total: r.total, cantidad: r.productos.cantidad + r.servicios.cantidad + r.sinFamilia.cantidad },
      productos: r.productos,
      servicios: r.servicios,
    };
  };

  const lista = [];
  for (let i = n - 1; i >= 0; i--) {
    const inicio = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    const fin = i === 0 ? hoy : new Date(inicio.getFullYear(), inicio.getMonth() + 1, 0);
    if (i > 0 && (!primera || iso(fin) < primera)) continue; // antes de empezar a usar el sistema
    lista.push({ mes: iso(inicio).slice(0, 7), en_curso: i === 0, ...enRango(inicio, fin) });
  }
  const inicioAnterior = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  const diasMesAnterior = new Date(hoy.getFullYear(), hoy.getMonth(), 0).getDate();
  const finAnterior = new Date(inicioAnterior.getFullYear(), inicioAnterior.getMonth(), Math.min(hoy.getDate(), diasMesAnterior));
  return {
    primera_venta: primera || null,
    meses: lista,
    mismoPeriodoAnterior: enRango(inicioAnterior, finAnterior),
    ultimos: enRango(haceDias(DIAS_TENDENCIA - 1), hoy),
    anteriores: enRango(haceDias(DIAS_TENDENCIA * 2 - 1), haceDias(DIAS_TENDENCIA)),
  };
}

module.exports = {
  gastosDeCategoria,
  exportarFilasProductosVendidos,
  serviciosPorMes,
  ventasPorMes,
  dashboard,
  aniosDisponibles,
  consultaProducto,
  consultaFamilia,
  exportarFilasConsulta,
  ventasPorFamilia,
  productosVsServicios,
  resumenVentas,
  resumenGastos,
  exportarFilasGastos,
};
