const db = require('../db');
const stockService = require('./stock.service');
const cajaService = require('./caja.service');
const ccService = require('./cc.service');
const configuracionService = require('./configuracion.service');
const arcaFacturacionService = require('./arca-facturacion.service');
const QRCode = require('qrcode');

// 1 = productos, 2 = servicios, 3 = productos y servicios (lo que pide ARCA
// en cada comprobante). "items" ya trae usa_mano_obra por línea (servicio),
// tal como los arma cobrar().
function determinarConcepto(items) {
  const hayServicios = items.some((it) => it.usa_mano_obra);
  const hayProductos = items.some((it) => !it.usa_mano_obra);
  if (hayServicios && hayProductos) return 3;
  return hayServicios ? 2 : 1;
}

// Si corresponde Factura A/B y la facturación electrónica está activa,
// intenta emitirla contra ARCA ANTES de tocar la base (el pedido a ARCA es
// asíncrono y no puede ir dentro de la transacción sincrónica de cobrar()).
// Si ARCA falla por lo que sea (sin conexión, caído, error), no se bloquea
// el cobro: la venta se cobra igual, pero baja a "Eventual" — se puede
// facturar más tarde a mano desde la pantalla de Ventas.
async function intentarFacturar(tipoComprobante, total, cliente, items) {
  if (tipoComprobante !== 'Factura A' && tipoComprobante !== 'Factura B') {
    return { tipo_comprobante: tipoComprobante };
  }
  const config = configuracionService.obtener();
  if (!config.arca_facturacion_activa || !config.arca_punto_venta) {
    // Sin facturación electrónica activa no hay forma de conseguir un CAE
    // real — nunca se deja una venta marcada "Factura A/B" sin CAE, porque
    // eso imprimiría un comprobante que dice ser una factura sin serlo.
    return { tipo_comprobante: 'Eventual' };
  }
  try {
    const resultado = await arcaFacturacionService.emitirFactura({
      tipoComprobante,
      total,
      cliente,
      ptoVta: config.arca_punto_venta,
      concepto: determinarConcepto(items),
    });
    return {
      tipo_comprobante: tipoComprobante,
      numero_comprobante: resultado.numeroCompleto,
      cae: resultado.cae,
      cae_vencimiento: resultado.caeVencimiento,
      iva_neto: resultado.impNeto,
      iva_monto: resultado.impIva,
    };
  } catch (err) {
    console.error(`No se pudo facturar electrónicamente (queda como Eventual): ${err.message}`);
    return { tipo_comprobante: 'Eventual', arca_error: err.message };
  }
}


function generarNumero() {
  const { max } = db.prepare("SELECT MAX(CAST(numero AS INTEGER)) AS max FROM ventas").get();
  return String((max || 0) + 1).padStart(6, '0');
}

function calcularTotales(items, descuento_general) {
  const subtotal = items.reduce((acc, it) => {
    const bruto = Number(it.precio_unitario) * Number(it.cantidad || 1);
    return acc + (bruto - (Number(it.descuento) || 0));
  }, 0);
  const total = Math.max(0, subtotal - (Number(descuento_general) || 0));
  return { subtotal, total };
}

// Una venta nueva puede reemplazar a una ya cobrada: "Pasar a factura con
// cambios" (Eventual → Factura A/B) o "Modificar" (corregir una venta ya
// hecha: códigos, precios, productos). Se valida al crearla y otra vez
// antes de cobrarla (antes de pedir el CAE), así nunca se emite una
// factura que después no pueda reemplazar a la original.
function validarVentaAReemplazar(id) {
  const original = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!original) throw new Error('No se encontró la venta que se quiere modificar');
  if (original.estado !== 'cobrada') {
    throw new Error(`La venta N° ${original.numero} ya no está cobrada (¿ya se modificó, se pasó a factura o se anuló?): no se puede reemplazar`);
  }
  return original;
}

// Una factura ya emitida (con CAE) se puede corregir solo en lo que ARCA no
// ve: a ARCA se le informa el total, el tipo y el cliente, no los productos.
// Así que códigos, descripciones o cerrajeros se pueden cambiar, pero el
// total, el tipo de factura y el cliente tienen que quedar iguales — la
// venta corregida se queda con la misma factura (mismo número y CAE).
function validarCorreccionFactura(original, { total, cliente_id, tipo_comprobante }) {
  if (!original.cae) return;
  const factura = `${original.tipo_comprobante} ${original.numero_comprobante}`;
  if (Math.abs(Number(total) - Number(original.total)) > 0.005) {
    throw new Error(
      `La venta N° ${original.numero} es la ${factura}: se pueden corregir códigos, descripciones o cerrajeros, pero el total tiene que quedar igual ($ ${Math.round(original.total).toLocaleString('es-AR')}). ` +
        'Para cambiar el total de una factura hay que hacerle una Nota de Crédito y cargar la venta de nuevo.'
    );
  }
  if ((Number(cliente_id) || null) !== (Number(original.cliente_id) || null)) {
    throw new Error(`La venta N° ${original.numero} es la ${factura}: no se le puede cambiar el cliente (para eso hay que hacerle una Nota de Crédito y facturar de nuevo).`);
  }
  if (tipo_comprobante !== undefined && tipo_comprobante !== original.tipo_comprobante) {
    throw new Error(`La venta N° ${original.numero} es la ${factura}: la venta corregida tiene que seguir siendo ${original.tipo_comprobante}.`);
  }
}

// Al cobrar la venta nueva: anula la original (devuelve stock, saca de la
// caja lo que se había cobrado, revierte la cuenta corriente — lo mismo que
// "Anular") y, si algún trabajo de la original ya se le había rendido a un
// cerrajero, pasa esa rendición a la línea equivalente de la venta nueva
// (mismo producto y cerrajero), para que no se le vuelva a rendir.
// Si era una corrección (no un pase a factura), la venta nueva se queda con
// la fecha de la original: los reportes de ese día quedan corregidos. Si la
// original tenía factura, la factura pasa a la venta nueva.
function reemplazarVentaOriginal(nueva, { usuario_id, terminal, mantenerFecha } = {}) {
  const original = validarVentaAReemplazar(nueva.reemplaza_venta_id);
  let motivo = `Corregida en la venta N° ${nueva.numero}`;
  if (original.cae) motivo += ` (la ${original.tipo_comprobante} ${original.numero_comprobante} pasó a esa venta)`;
  else if (nueva.cae) motivo = `Pasada a ${nueva.tipo_comprobante} en la venta N° ${nueva.numero}`;
  anular(original.id, { motivo, usuario_id, terminal });
  if (original.cae) {
    db.prepare(
      `UPDATE ventas SET tipo_comprobante = 'Eventual', numero_comprobante = NULL, cae = NULL, cae_vencimiento = NULL,
         iva_neto = NULL, iva_monto = NULL, factura_emitida_en = NULL WHERE id = ?`
    ).run(original.id);
    db.prepare('UPDATE ventas SET factura_emitida_en = ? WHERE id = ?').run(original.factura_emitida_en || original.cobrado_en, nueva.id);
  }
  if (mantenerFecha) db.prepare('UPDATE ventas SET cobrado_en = ? WHERE id = ?').run(original.cobrado_en, nueva.id);
  const viejos = db.prepare('SELECT id, producto_id, cerrajero_id FROM venta_items WHERE venta_id = ? ORDER BY id').all(nueva.reemplaza_venta_id);
  const nuevos = db.prepare('SELECT id, producto_id, cerrajero_id FROM venta_items WHERE venta_id = ? ORDER BY id').all(nueva.id);
  const usados = new Set();
  viejos.forEach((v) => {
    if (!db.prepare('SELECT 1 FROM rendicion_detalle WHERE venta_item_id = ?').get(v.id)) return;
    const n = nuevos.find((x) => !usados.has(x.id) && x.producto_id === v.producto_id && (x.cerrajero_id || null) === (v.cerrajero_id || null));
    if (!n) return;
    usados.add(n.id);
    db.prepare('UPDATE rendicion_detalle SET venta_item_id = ? WHERE venta_item_id = ?').run(n.id, v.id);
  });
}

const crear = db.transaction((datos) => {
  if (!datos.items || !datos.items.length) throw new Error('La venta no tiene productos');
  const { subtotal, total } = calcularTotales(datos.items, datos.descuento_general);
  if (datos.reemplaza_venta_id) {
    const original = validarVentaAReemplazar(datos.reemplaza_venta_id);
    validarCorreccionFactura(original, { total, cliente_id: datos.cliente_id });
  }

  const info = db
    .prepare(
      `INSERT INTO ventas
        (numero, cliente_id, terminal_origen, usuario_id, estado, subtotal, descuento_general, total, tipo_comprobante, reemplaza_venta_id)
       VALUES (@numero, @cliente_id, @terminal_origen, @usuario_id, @estado, @subtotal, @descuento_general, @total, @tipo_comprobante, @reemplaza_venta_id)`
    )
    .run({
      reemplaza_venta_id: datos.reemplaza_venta_id ? Number(datos.reemplaza_venta_id) : null,
      numero: generarNumero(),
      cliente_id: datos.cliente_id || null,
      terminal_origen: datos.terminal_origen || 'ADMIN',
      usuario_id: datos.usuario_id || null,
      estado: datos.estado || 'pendiente',
      subtotal,
      descuento_general: Number(datos.descuento_general) || 0,
      total,
      tipo_comprobante: datos.tipo_comprobante || 'Eventual',
    });
  const venta_id = info.lastInsertRowid;

  const insertItem = db.prepare(`
    INSERT INTO venta_items
      (venta_id, producto_id, descripcion, cantidad, precio_unitario, tipo_precio, descuento, monto_mano_obra, cerrajero_id, pila_producto_id)
    VALUES (@venta_id, @producto_id, @descripcion, @cantidad, @precio_unitario, @tipo_precio, @descuento, @monto_mano_obra, @cerrajero_id, @pila_producto_id)
  `);
  datos.items.forEach((it) => {
    insertItem.run({
      venta_id,
      producto_id: it.producto_id || null,
      descripcion: it.descripcion,
      cantidad: Number(it.cantidad) || 1,
      precio_unitario: Number(it.precio_unitario) || 0,
      tipo_precio: it.tipo_precio || 'final',
      descuento: Number(it.descuento) || 0,
      monto_mano_obra: it.monto_mano_obra != null && it.monto_mano_obra !== '' ? Number(it.monto_mano_obra) : null,
      cerrajero_id: it.cerrajero_id || null,
      pila_producto_id: it.pila_producto_id || null,
    });
  });

  if (datos.presupuesto_id) {
    db.prepare("UPDATE presupuestos SET estado = 'convertido', venta_id = ? WHERE id = ?").run(venta_id, datos.presupuesto_id);
  }

  if (datos.direccion_id) {
    db.prepare("UPDATE direcciones SET estado = 'convertida', venta_id = ?, convertido_en = datetime('now','localtime') WHERE id = ?").run(venta_id, datos.direccion_id);
  }

  return obtener(venta_id);
});

function obtener(id) {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!venta) return null;
  const items = db
    .prepare(
      `SELECT vi.*, c.nombre AS cerrajero_nombre, p.codigo AS producto_codigo,
              pp.codigo AS pila_codigo, pp.descripcion AS pila_descripcion,
              pp.precio_final AS pila_precio_final, pp.precio_debito AS pila_precio_debito,
              pp.precio_efectivo AS pila_precio_efectivo
       FROM venta_items vi
       LEFT JOIN cerrajeros c ON c.id = vi.cerrajero_id
       LEFT JOIN productos p ON p.id = vi.producto_id
       LEFT JOIN productos pp ON pp.id = vi.pila_producto_id
       WHERE vi.venta_id = ? ORDER BY vi.id`
    )
    .all(id);
  const pagos = db.prepare('SELECT * FROM venta_pagos WHERE venta_id = ? ORDER BY id').all(id);
  const cliente = venta.cliente_id ? db.prepare('SELECT * FROM clientes WHERE id = ?').get(venta.cliente_id) : null;
  const reemplaza = venta.reemplaza_venta_id ? db.prepare('SELECT numero FROM ventas WHERE id = ?').get(venta.reemplaza_venta_id) : null;
  return { ...venta, items, pagos, cliente, reemplaza_venta_numero: reemplaza ? reemplaza.numero : null };
}

// Arma el WHERE de la búsqueda de ventas (usado tanto para listar() como
// para totalFacturado(), así los dos respetan siempre los mismos filtros).
function condicionesVentas({ fecha_desde, fecha_hasta, cliente_id, cliente, patente, cerrajero_id, estado, numero, dni, codigo, incluir_anuladas }) {
  let sql = 'WHERE 1 = 1';
  const params = {};
  // Filtra por la fecha en que se COBRÓ (no en que se creó el registro): una
  // venta puede haber quedado como pendiente varios días antes de cobrarse
  // recién hoy — si el filtro mirara creado_en, "Ventas de hoy" no la
  // mostraría aunque se haya cobrado hoy mismo. Para una que todavía no se
  // cobró (enviada_caja, sin cobrado_en) se usa su fecha de creación, para
  // que igual aparezca si se está mirando el rango en el que se cargó.
  if (fecha_desde) {
    sql += ' AND date(COALESCE(v.cobrado_en, v.creado_en)) >= date(@fecha_desde)';
    params.fecha_desde = fecha_desde;
  }
  if (fecha_hasta) {
    sql += ' AND date(COALESCE(v.cobrado_en, v.creado_en)) <= date(@fecha_hasta)';
    params.fecha_hasta = fecha_hasta;
  }
  if (cliente_id) {
    sql += ' AND v.cliente_id = @cliente_id';
    params.cliente_id = cliente_id;
  }
  if (cliente) {
    sql += ' AND cl.nombre LIKE @cliente';
    params.cliente = `%${cliente}%`;
  }
  if (numero) {
    sql += ' AND v.numero LIKE @numero';
    params.numero = `%${numero}%`;
  }
  if (patente) {
    sql += ' AND veh.patente LIKE @patente';
    params.patente = `%${patente.toUpperCase().replace(/\s+/g, '')}%`;
  }
  if (dni) {
    sql += ' AND cl.documento LIKE @dni';
    params.dni = `%${dni}%`;
  }
  // El código tiene que ser ese y no uno parecido (1005 no trae 10050 ni
  // 21005): se usa para saber cuánto se vendió con ese código.
  if (codigo) {
    sql += ' AND vi.producto_id IN (SELECT id FROM productos WHERE codigo = @codigo COLLATE NOCASE)';
    params.codigo = codigo;
  }
  if (cerrajero_id) {
    sql += ' AND vi.cerrajero_id = @cerrajero_id';
    params.cerrajero_id = cerrajero_id;
  }
  if (estado) {
    sql += ' AND v.estado = @estado';
    params.estado = estado;
  } else {
    // Sin un estado puntual pedido (ej. desde la bandeja de Pendientes, que
    // sí filtra por 'pendiente'/'enviada_caja'), el historial de Ventas
    // muestra solo lo que ya es una venta de verdad: una venta pasa a serlo
    // recién cuando se cobra, no antes. Pendientes y enviadas a caja son
    // borradores sin cobrar (viven en la bandeja de Pendientes, y desde
    // "Ver detalle" acá no hay forma de completarlas).
    sql += " AND v.estado NOT IN ('pendiente', 'enviada_caja')";
    // Las anuladas tampoco se muestran salvo que se pidan a propósito
    // (Configuración → "Mostrar ventas anuladas" prendido).
    if (!incluir_anuladas || incluir_anuladas === 'false') {
      sql += " AND v.estado != 'anulada'";
    }
  }
  return { sql, params };
}

function listar(filtros = {}) {
  // GROUP_CONCAT junta la descripción de todas las líneas de la venta en un
  // solo texto (para mostrar "qué se vendió" en el listado sin tener que
  // abrir el detalle) — reemplaza al DISTINCT que hacía falta antes para
  // no repetir la fila de venta por cada línea/vehículo que matcheaba el
  // JOIN, ya que ahora GROUP BY v.id cumple ese mismo propósito.
  const { sql: condiciones, params } = condicionesVentas(filtros);
  // Ordena por la misma fecha "efectiva" que se usa para filtrar (cobro, o
  // creación si todavía no se cobró) — v.id solo no alcanza, porque una
  // venta creada días atrás y cobrada recién hoy tiene un id viejo pero
  // tiene que listarse arriba, junto con lo demás de hoy.
  const sql = `
    SELECT v.*, cl.nombre AS cliente_nombre, GROUP_CONCAT(vi.descripcion, ', ') AS descripcion_items
    FROM ventas v
    LEFT JOIN clientes cl ON cl.id = v.cliente_id
    LEFT JOIN venta_items vi ON vi.venta_id = v.id
    LEFT JOIN vehiculos veh ON veh.cliente_id = v.cliente_id
    ${condiciones}
    GROUP BY v.id ORDER BY COALESCE(v.cobrado_en, v.creado_en) DESC LIMIT 300
  `;
  const ventas = db.prepare(sql).all(params);
  if (!filtros.codigo) return ventas;
  // Buscando por código, cada venta lleva además las líneas de ese código
  // (qué se vendió, cuánto y a cuánto), sin el resto de lo que tenga el ticket.
  const lineas = db.prepare(
    `SELECT vi.descripcion, vi.cantidad, ${SQL_IMPORTE_LINEA} AS importe
     FROM venta_items vi JOIN ventas v ON v.id = vi.venta_id JOIN productos p ON p.id = vi.producto_id
     WHERE vi.venta_id = @venta_id AND p.codigo = @codigo COLLATE NOCASE ${filtros.cerrajero_id ? 'AND vi.cerrajero_id = @cerrajero_id' : ''}
     ORDER BY vi.id`
  );
  return ventas.map((v) => {
    const p = { venta_id: v.id, codigo: filtros.codigo };
    if (filtros.cerrajero_id) p.cerrajero_id = filtros.cerrajero_id;
    return { ...v, lineas_codigo: lineas.all(p) };
  });
}

// Lo que entró por una línea: con su descuento, la parte que le toca del
// descuento general y sin lo pagado con Canje. Es la misma cuenta que usan
// los reportes de productos, para que los números coincidan.
const SQL_IMPORTE_LINEA = `(vi.cantidad * vi.precio_unitario - COALESCE(vi.descuento, 0))
  * CASE WHEN v.subtotal > 0
      THEN (v.total - COALESCE((SELECT SUM(vp.monto) FROM venta_pagos vp WHERE vp.venta_id = v.id AND vp.forma_pago = 'Canje'), 0)) / v.subtotal
      ELSE 0 END`;

// Cuánto se vendió de un código en TODA la selección (no solo en las 300
// ventas que se listan). Las anuladas no cuentan, aunque se estén mostrando.
function totalPorCodigo(filtros) {
  const producto = db.prepare('SELECT codigo, descripcion FROM productos WHERE codigo = ? COLLATE NOCASE').get(filtros.codigo);
  if (!producto) return { producto: null, unidades: 0, importe: 0, ventas: 0 };
  const { sql: condiciones, params } = condicionesVentas(filtros);
  // DISTINCT: el JOIN con vehículos repite la línea si el cliente tiene varios.
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(t.cantidad), 0) AS unidades, COALESCE(SUM(t.importe), 0) AS importe, COUNT(DISTINCT t.venta_id) AS ventas
       FROM (
         SELECT DISTINCT vi.id, vi.venta_id, vi.cantidad, ${SQL_IMPORTE_LINEA} AS importe
         FROM ventas v
         JOIN venta_items vi ON vi.venta_id = v.id
         LEFT JOIN clientes cl ON cl.id = v.cliente_id
         LEFT JOIN vehiculos veh ON veh.cliente_id = v.cliente_id
         ${condiciones} AND v.estado = 'cobrada'
       ) t`
    )
    .get(params);
  return { producto, ...r };
}

// Total facturado y cantidad de ventas para los mismos filtros que listar(),
// pero sin el LIMIT 300 del listado — así el total que se muestra en
// pantalla es el de TODA la selección, no solo el de las filas visibles.
// Lo pagado con Canje no es plata que entró: no suma al total, y una venta
// pagada entera con Canje no cuenta como venta (sigue existiendo, para
// rendírsela al cerrajero).
function totalFacturado(filtros = {}) {
  const { sql: condiciones, params } = condicionesVentas(filtros);
  const sql = `
    SELECT COALESCE(SUM(t.total), 0) AS total, COALESCE(SUM(t.total > 0), 0) AS cantidad
    FROM (
      SELECT v.id, v.total - COALESCE((SELECT SUM(vp.monto) FROM venta_pagos vp WHERE vp.venta_id = v.id AND vp.forma_pago = 'Canje'), 0) AS total
      FROM ventas v
      LEFT JOIN clientes cl ON cl.id = v.cliente_id
      LEFT JOIN venta_items vi ON vi.venta_id = v.id
      LEFT JOIN vehiculos veh ON veh.cliente_id = v.cliente_id
      ${condiciones}
      GROUP BY v.id
    ) t
  `;
  const r = db.prepare(sql).get(params);
  return filtros.codigo ? { ...r, codigo: totalPorCodigo(filtros) } : r;
}

// Un renglón por línea de venta (no por venta), para exportar a Excel: permite
// filtrar/pivotear en la planilla por producto, cerrajero, forma de pago, etc.
// para armar una rendición puntual sin depender de este sistema.
function exportarFilas({ desde, hasta, cerrajero_id, codigo }) {
  const params = {};
  let cond = "WHERE v.estado = 'cobrada'";
  if (desde) {
    cond += ' AND date(v.cobrado_en) >= date(@desde)';
    params.desde = desde;
  }
  if (hasta) {
    cond += ' AND date(v.cobrado_en) <= date(@hasta)';
    params.hasta = hasta;
  }
  if (cerrajero_id) {
    cond += ' AND vi.cerrajero_id = @cerrajero_id';
    params.cerrajero_id = cerrajero_id;
  }
  if (codigo) {
    cond += ' AND p.codigo = @codigo COLLATE NOCASE';
    params.codigo = codigo;
  }

  const pagosPorVenta = {};
  db.prepare('SELECT venta_id, forma_pago, monto FROM venta_pagos').all().forEach((p) => {
    const txt = `${p.forma_pago}: $${Math.round(p.monto)}`;
    pagosPorVenta[p.venta_id] = pagosPorVenta[p.venta_id] ? `${pagosPorVenta[p.venta_id]} / ${txt}` : txt;
  });

  const items = db
    .prepare(
      `SELECT v.id AS venta_id, v.numero, v.cobrado_en, v.tipo_comprobante, v.total AS total_venta,
              cl.nombre AS cliente, vi.descripcion, vi.cantidad, vi.precio_unitario, vi.descuento,
              c.nombre AS cerrajero, f.nombre AS familia, p.codigo AS producto_codigo
       FROM ventas v
       LEFT JOIN clientes cl ON cl.id = v.cliente_id
       JOIN venta_items vi ON vi.venta_id = v.id
       LEFT JOIN cerrajeros c ON c.id = vi.cerrajero_id
       LEFT JOIN productos p ON p.id = vi.producto_id
       LEFT JOIN familias f ON f.id = p.familia_id
       ${cond}
       ORDER BY v.cobrado_en, v.id`
    )
    .all(params);

  return items.map((it) => ({
    Fecha: it.cobrado_en,
    'N° Venta': it.numero,
    Cliente: it.cliente || 'Consumidor Final',
    Comprobante: it.tipo_comprobante,
    'Código': it.producto_codigo || '',
    Producto: it.descripcion,
    Familia: it.familia || '',
    Cantidad: it.cantidad,
    'Precio Unitario': Math.round(it.precio_unitario),
    Descuento: Math.round(it.descuento || 0),
    'Subtotal Línea': Math.round(it.precio_unitario * it.cantidad - (it.descuento || 0)),
    Cerrajero: it.cerrajero || '',
    'Formas de Pago': pagosPorVenta[it.venta_id] || '',
    'Total Venta': Math.round(it.total_venta),
  }));
}

// Transacción sincrónica de cobro en sí (better-sqlite3 no admite await
// adentro de una transacción) — cobrar(), más abajo, primero resuelve la
// parte asíncrona (facturación electrónica) y recién después llama a esta.
const cobrarTx = db.transaction((id, datos) => {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!venta) throw new Error('Venta no encontrada');
  if (venta.estado === 'cobrada') throw new Error('La venta ya fue cobrada');
  if (venta.estado === 'anulada') throw new Error('La venta está anulada');
  if (!datos.pagos || !datos.pagos.length) throw new Error('Falta el detalle de pago');

  const sumaPagos = datos.pagos.reduce((acc, p) => acc + (Number(p.monto) || 0), 0);
  if (Math.abs(sumaPagos - venta.total) > 1) {
    throw new Error(`El total pagado ($${sumaPagos}) no coincide con el total de la venta ($${venta.total})`);
  }

  const items = db.prepare('SELECT vi.*, f.usa_mano_obra FROM venta_items vi LEFT JOIN productos p ON p.id = vi.producto_id LEFT JOIN familias f ON f.id = p.familia_id WHERE vi.venta_id = ?').all(id);
  items.forEach((it) => {
    if (it.producto_id && !it.usa_mano_obra) {
      stockService.registrarMovimiento({
        producto_id: it.producto_id,
        tipo: 'venta',
        cantidad: -Math.abs(it.cantidad),
        motivo: `Venta N° ${venta.numero}`,
        referencia_tipo: 'venta',
        referencia_id: id,
        usuario_id: datos.usuario_id,
        terminal: datos.terminal,
      });
    }
    // Pila consumida al vender un producto de una familia "pregunta_pila"
    // (ej. codificados): se descuenta del stock aparte, sin cobrarla —
    // ya está incluida en el precio del codificado.
    if (it.pila_producto_id) {
      stockService.registrarMovimiento({
        producto_id: it.pila_producto_id,
        tipo: 'venta',
        cantidad: -Math.abs(it.cantidad),
        motivo: `Pila usada en Venta N° ${venta.numero}`,
        referencia_tipo: 'venta',
        referencia_id: id,
        usuario_id: datos.usuario_id,
        terminal: datos.terminal,
      });
    }
  });

  const turno = cajaService.turnoAbiertoOCrear(datos.terminal || venta.terminal_origen);

  const insertPago = db.prepare('INSERT INTO venta_pagos (venta_id, forma_pago, marca, monto) VALUES (?, ?, ?, ?)');
  const insertCajaMov = db.prepare(`
    INSERT INTO caja_movimientos (caja_turno_id, tipo, categoria, concepto, monto, forma_pago, referencia_tipo, referencia_id, usuario_id)
    VALUES (@caja_turno_id, 'ingreso', 'venta', @concepto, @monto, @forma_pago, 'venta', @referencia_id, @usuario_id)
  `);
  datos.pagos.forEach((p) => {
    insertPago.run(id, p.forma_pago, p.marca || null, Number(p.monto) || 0);
    // El Canje no es plata real (se paga con mercadería/trabajo): queda en
    // venta_pagos para la rendición del cerrajero, pero no entra a la caja.
    if (p.forma_pago === 'Canje') return;
    insertCajaMov.run({
      caja_turno_id: turno.id,
      concepto: `Venta N° ${venta.numero} — ${p.forma_pago}${p.marca ? ' (' + p.marca + ')' : ''}`,
      monto: Number(p.monto) || 0,
      forma_pago: p.forma_pago,
      referencia_id: id,
      usuario_id: datos.usuario_id || null,
    });
    // La parte pagada "Cuenta Corriente" suma como deuda del cliente. Si es
    // Factura A/B ya facturada, el motivo queda con el número de factura
    // (el que el cliente reconoce), no el número interno de venta.
    if (p.forma_pago === 'Cuenta Corriente' && venta.cliente_id) {
      const esFacturaAB = (datos.tipo_comprobante === 'Factura A' || datos.tipo_comprobante === 'Factura B') && datos.numero_comprobante;
      ccService.registrarMovimiento({
        cliente_id: venta.cliente_id,
        tipo: 'venta',
        monto: Math.abs(Number(p.monto) || 0),
        motivo: esFacturaAB ? `Factura N° ${datos.numero_comprobante}` : `Venta N° ${venta.numero}`,
        referencia_tipo: 'venta',
        referencia_id: id,
        usuario_id: datos.usuario_id,
        terminal: datos.terminal,
      });
    }
  });

  const formaPagoResumen = datos.pagos.length > 1 ? 'Pago combinado' : datos.pagos[0].forma_pago;
  // Cuánto de esta venta quedó a Cuenta Corriente sin cobrar todavía — arranca
  // pendiente del total (si tuvo parte Cta. Cte.), y baja después con cada
  // pago del cliente (ver registrarPago en cc.service.js).
  const totalCtaCte = datos.pagos
    .filter((p) => p.forma_pago === 'Cuenta Corriente')
    .reduce((acc, p) => acc + (Number(p.monto) || 0), 0);

  db.prepare(
    `UPDATE ventas SET estado = 'cobrada', forma_pago = ?, tipo_comprobante = ?,
       numero_comprobante = ?, cae = ?, cae_vencimiento = ?, iva_neto = ?, iva_monto = ?,
       caja_turno_id = ?, cta_cte_saldo_pendiente = ?, cobrado_en = datetime('now','localtime') WHERE id = ?`
  ).run(
    formaPagoResumen,
    datos.tipo_comprobante || venta.tipo_comprobante,
    datos.numero_comprobante || null,
    datos.cae || null,
    datos.cae_vencimiento || null,
    datos.iva_neto ?? null,
    datos.iva_monto ?? null,
    turno.id,
    totalCtaCte,
    id
  );
  if (datos.cae) {
    db.prepare("UPDATE ventas SET factura_emitida_en = datetime('now','localtime') WHERE id = ?").run(id);
  }

  if (venta.reemplaza_venta_id) {
    const cobrada = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
    reemplazarVentaOriginal(cobrada, { usuario_id: datos.usuario_id, terminal: datos.terminal, mantenerFecha: datos.reemplazo_mantener_fecha });
  }

  return obtener(id);
});

// Punto de entrada real para cobrar una venta: si corresponde Factura A/B
// con facturación electrónica activa, primero intenta conseguir el CAE
// (async, fuera de la transacción) y recién con ese resultado (CAE
// conseguido, o "Eventual" si ARCA falló) ejecuta el cobro en sí.
async function cobrar(id, datos) {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!venta) throw new Error('Venta no encontrada');
  if (venta.estado === 'cobrada') throw new Error('La venta ya fue cobrada');
  if (venta.estado === 'anulada') throw new Error('La venta está anulada');

  const tipoComprobantePedido = datos.tipo_comprobante || venta.tipo_comprobante;
  const pideFactura = tipoComprobantePedido === 'Factura A' || tipoComprobantePedido === 'Factura B';
  const original = venta.reemplaza_venta_id ? validarVentaAReemplazar(venta.reemplaza_venta_id) : null;
  if (original) validarCorreccionFactura(original, { total: venta.total, cliente_id: venta.cliente_id, tipo_comprobante: tipoComprobantePedido });

  let facturaInfo = { tipo_comprobante: tipoComprobantePedido };
  if (original && original.cae) {
    // Corrección de una factura ya emitida: no se pide otro CAE, la venta
    // corregida se queda con la misma factura.
    facturaInfo = {
      tipo_comprobante: original.tipo_comprobante,
      numero_comprobante: original.numero_comprobante,
      cae: original.cae,
      cae_vencimiento: original.cae_vencimiento,
      iva_neto: original.iva_neto,
      iva_monto: original.iva_monto,
    };
  } else if (pideFactura) {
    const items = db
      .prepare(
        'SELECT vi.*, f.usa_mano_obra FROM venta_items vi LEFT JOIN productos p ON p.id = vi.producto_id LEFT JOIN familias f ON f.id = p.familia_id WHERE vi.venta_id = ?'
      )
      .all(id);
    const cliente = venta.cliente_id ? db.prepare('SELECT * FROM clientes WHERE id = ?').get(venta.cliente_id) : null;
    facturaInfo = await intentarFacturar(tipoComprobantePedido, venta.total, cliente, items);
  }

  // Pase de Eventual a factura: la venta nueva es de hoy (la factura es de
  // hoy). Cualquier otra corrección conserva la fecha de la original.
  const reemplazo_mantener_fecha = !!original && !(!original.cae && pideFactura);
  const ventaCobrada = cobrarTx(id, { ...datos, ...facturaInfo, reemplazo_mantener_fecha });
  // arca_error es informativo para esta respuesta puntual (avisarle al
  // cajero que quedó "Eventual" por una falla de ARCA, no porque él lo haya
  // elegido) — no se guarda en la base, la venta ya quedó bien como Eventual.
  return facturaInfo.arca_error ? { ...ventaCobrada, arca_error: facturaInfo.arca_error } : ventaCobrada;
}

// Convierte una venta ya cobrada como "Eventual" en una Factura A/B real,
// pidiendo el CAE a ARCA en el momento (a diferencia de cobrar(), acá si
// falla se corta con un error — no hay a qué "bajar", ya está cobrada).
// Emite en ARCA la Nota de Crédito (A o B, según la factura) que compensa
// fiscalmente la factura de esta venta, por el total, y además la anula:
// devuelve el stock, descuenta de la caja lo cobrado con la misma forma de
// pago (efectivo, transferencia, etc.) y baja la deuda de cuenta corriente
// — todo lo que hace anular(). Si la venta ya estaba anulada, eso ya se
// hizo y solo queda lo fiscal. Como toda emisión, es real e irreversible,
// así que si ARCA falla se corta con error y la venta queda como estaba.
async function emitirNotaCredito(id, { usuario_id, terminal } = {}) {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!venta) throw new Error('Venta no encontrada');
  if (!venta.cae || !venta.numero_comprobante) {
    throw new Error('Esta venta no tiene una factura electrónica emitida — no hay nada que compensar con una nota de crédito.');
  }
  if (venta.nc_cae) {
    throw new Error(`Esta venta ya tiene la Nota de Crédito ${venta.nc_numero_comprobante} emitida.`);
  }

  const config = configuracionService.obtener();
  if (!config.arca_facturacion_activa || !config.arca_punto_venta) {
    throw new Error('La facturación electrónica no está activa (Configuración → Facturación electrónica).');
  }

  const cliente = venta.cliente_id ? db.prepare('SELECT * FROM clientes WHERE id = ?').get(venta.cliente_id) : null;
  const items = db
    .prepare(
      'SELECT vi.*, f.usa_mano_obra FROM venta_items vi LEFT JOIN productos p ON p.id = vi.producto_id LEFT JOIN familias f ON f.id = p.familia_id WHERE vi.venta_id = ?'
    )
    .all(id);
  // Fecha de la factura original en AAAAMMDD, para el comprobante asociado
  // (factura_emitida_en/cobrado_en vienen "AAAA-MM-DD HH:MM:SS"; la factura
  // pudo emitirse después del cobro con el botón "Facturar". Si por algo no
  // está, va sin fecha y ARCA la valida igual por tipo/punto de venta/número).
  const fechaFactura = venta.factura_emitida_en || venta.cobrado_en;
  const fechaOriginal = fechaFactura ? fechaFactura.slice(0, 10).replace(/-/g, '') : null;

  const resultado = await arcaFacturacionService.emitirNotaCredito({
    tipoComprobanteOriginal: venta.tipo_comprobante,
    numeroComprobanteOriginal: venta.numero_comprobante,
    fechaOriginal,
    total: venta.total,
    cliente,
    ptoVta: config.arca_punto_venta,
    concepto: determinarConcepto(items),
  });

  aplicarNotaCredito(id, resultado, { usuario_id, terminal });

  return obtener(id);
}

// Parte sincrónica de emitirNotaCredito: se ejecuta recién después de que
// ARCA confirmó la Nota de Crédito, para no revertir nada si la emisión
// fiscal termina fallando.
const aplicarNotaCredito = db.transaction((id, resultado, { usuario_id, terminal } = {}) => {
  anular(id, { motivo: `Nota de crédito N° ${resultado.numeroCompleto}`, usuario_id, terminal });
  db.prepare(
    `UPDATE ventas SET nc_numero_comprobante = ?, nc_cae = ?, nc_cae_vencimiento = ?,
       nc_emitida_en = datetime('now','localtime') WHERE id = ?`
  ).run(resultado.numeroCompleto, resultado.cae, resultado.caeVencimiento, id);
});

async function facturarVentaExistente(id, { tipo_comprobante, cliente_id } = {}) {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!venta) throw new Error('Venta no encontrada');
  if (venta.estado !== 'cobrada') throw new Error('Solo se puede facturar una venta ya cobrada');
  if (venta.cae) throw new Error('Esta venta ya tiene una factura electrónica emitida');
  if (tipo_comprobante !== 'Factura A' && tipo_comprobante !== 'Factura B') {
    throw new Error('Elegí Factura A o Factura B');
  }

  const config = configuracionService.obtener();
  if (!config.arca_facturacion_activa || !config.arca_punto_venta) {
    throw new Error('La facturación electrónica no está activa (Configuración → Facturación electrónica).');
  }

  const clienteIdFinal = cliente_id || venta.cliente_id;
  const cliente = clienteIdFinal ? db.prepare('SELECT * FROM clientes WHERE id = ?').get(clienteIdFinal) : null;
  const items = db
    .prepare(
      'SELECT vi.*, f.usa_mano_obra FROM venta_items vi LEFT JOIN productos p ON p.id = vi.producto_id LEFT JOIN familias f ON f.id = p.familia_id WHERE vi.venta_id = ?'
    )
    .all(id);

  const resultado = await arcaFacturacionService.emitirFactura({
    tipoComprobante: tipo_comprobante,
    total: venta.total,
    cliente,
    ptoVta: config.arca_punto_venta,
    concepto: determinarConcepto(items),
  });

  db.prepare(
    `UPDATE ventas SET tipo_comprobante = ?, numero_comprobante = ?, cae = ?, cae_vencimiento = ?,
       iva_neto = ?, iva_monto = ?, cliente_id = ?, factura_emitida_en = datetime('now','localtime') WHERE id = ?`
  ).run(
    tipo_comprobante,
    resultado.numeroCompleto,
    resultado.cae,
    resultado.caeVencimiento,
    resultado.impNeto,
    resultado.impIva,
    clienteIdFinal || null,
    id
  );

  return obtener(id);
}

const actualizar = db.transaction((id, datos) => {
  const actual = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!actual) throw new Error('Venta no encontrada');
  if (actual.estado !== 'pendiente' && actual.estado !== 'enviada_caja') {
    throw new Error('Solo se pueden modificar ventas pendientes o enviadas a Caja');
  }
  if (!datos.items || !datos.items.length) throw new Error('La venta no tiene productos');
  const { subtotal, total } = calcularTotales(datos.items, datos.descuento_general);

  db.prepare(
    `UPDATE ventas SET cliente_id = @cliente_id, subtotal = @subtotal, descuento_general = @descuento_general, total = @total
     WHERE id = @id`
  ).run({
    id,
    cliente_id: datos.cliente_id || null,
    subtotal,
    descuento_general: Number(datos.descuento_general) || 0,
    total,
  });

  db.prepare('DELETE FROM venta_items WHERE venta_id = ?').run(id);
  const insertItem = db.prepare(`
    INSERT INTO venta_items
      (venta_id, producto_id, descripcion, cantidad, precio_unitario, tipo_precio, descuento, monto_mano_obra, cerrajero_id, pila_producto_id)
    VALUES (@venta_id, @producto_id, @descripcion, @cantidad, @precio_unitario, @tipo_precio, @descuento, @monto_mano_obra, @cerrajero_id, @pila_producto_id)
  `);
  datos.items.forEach((it) => {
    insertItem.run({
      venta_id: id,
      producto_id: it.producto_id || null,
      descripcion: it.descripcion,
      cantidad: Number(it.cantidad) || 1,
      precio_unitario: Number(it.precio_unitario) || 0,
      tipo_precio: it.tipo_precio || 'final',
      descuento: Number(it.descuento) || 0,
      monto_mano_obra: it.monto_mano_obra != null && it.monto_mano_obra !== '' ? Number(it.monto_mano_obra) : null,
      cerrajero_id: it.cerrajero_id || null,
      pila_producto_id: it.pila_producto_id || null,
    });
  });

  return obtener(id);
});

function enviarACaja(id) {
  const info = db.prepare("UPDATE ventas SET estado = 'enviada_caja' WHERE id = ? AND estado = 'pendiente'").run(id);
  if (info.changes === 0) throw new Error('La venta no está disponible para enviar a Caja');
  return obtener(id);
}

const anular = db.transaction((id, { motivo, usuario_id, terminal } = {}) => {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!venta) throw new Error('Venta no encontrada');
  if (venta.estado === 'anulada') return obtener(id);

  if (venta.estado === 'cobrada') {
    const items = db.prepare('SELECT vi.*, f.usa_mano_obra FROM venta_items vi LEFT JOIN productos p ON p.id = vi.producto_id LEFT JOIN familias f ON f.id = p.familia_id WHERE vi.venta_id = ?').all(id);
    // Una versión anterior emitía la nota de crédito devolviendo solo el
    // stock (sin anular la venta): si esta venta pasó por eso, el stock ya
    // volvió y no hay que devolverlo de nuevo.
    const stockYaDevuelto = db
      .prepare("SELECT 1 FROM stock_movimientos WHERE referencia_tipo = 'venta' AND referencia_id = ? AND tipo = 'nota_credito' AND motivo LIKE 'Nota de crédito venta%'")
      .get(id);
    if (!stockYaDevuelto) items.forEach((it) => {
      if (it.producto_id && !it.usa_mano_obra) {
        stockService.registrarMovimiento({
          producto_id: it.producto_id,
          tipo: 'nota_credito',
          cantidad: Math.abs(it.cantidad),
          motivo: `Anulación venta N° ${venta.numero}${motivo ? ' — ' + motivo : ''}`,
          referencia_tipo: 'venta',
          referencia_id: id,
          usuario_id,
          terminal,
        });
      }
      if (it.pila_producto_id) {
        stockService.registrarMovimiento({
          producto_id: it.pila_producto_id,
          tipo: 'nota_credito',
          cantidad: Math.abs(it.cantidad),
          motivo: `Anulación venta N° ${venta.numero} — pila devuelta${motivo ? ' — ' + motivo : ''}`,
          referencia_tipo: 'venta',
          referencia_id: id,
          usuario_id,
          terminal,
        });
      }
    });
    const turno = cajaService.turnoAbiertoOCrear(terminal || venta.terminal_origen);
    const pagos = db.prepare('SELECT * FROM venta_pagos WHERE venta_id = ?').all(id);
    const insertCajaMov = db.prepare(`
      INSERT INTO caja_movimientos (caja_turno_id, tipo, categoria, concepto, monto, forma_pago, referencia_tipo, referencia_id, usuario_id)
      VALUES (?, 'egreso', 'venta', ?, ?, ?, 'venta', ?, ?)
    `);
    pagos.forEach((p) => {
      if (p.forma_pago === 'Canje') return;
      insertCajaMov.run(
        turno.id,
        `Anulación venta N° ${venta.numero}${motivo ? ' — ' + motivo : ''} (${p.forma_pago})`,
        p.monto,
        p.forma_pago,
        id,
        usuario_id || null
      );
      // Revierte la deuda que había sumado esta venta a la cuenta corriente.
      if (p.forma_pago === 'Cuenta Corriente' && venta.cliente_id) {
        ccService.registrarMovimiento({
          cliente_id: venta.cliente_id,
          tipo: 'nota_credito',
          monto: -Math.abs(Number(p.monto) || 0),
          motivo: `Anulación venta N° ${venta.numero}${motivo ? ' — ' + motivo : ''}`,
          referencia_tipo: 'venta',
          referencia_id: id,
          usuario_id,
          terminal,
        });
      }
    });
  }

  db.prepare("UPDATE ventas SET estado = 'anulada', cta_cte_saldo_pendiente = 0, motivo_anulacion = ? WHERE id = ?").run(motivo || null, id);
  return obtener(id);
});

// Deshace una anulación por error: espejo exacto de lo que "anular"
// deshizo. Si la venta ya se había cobrado antes de anularla (tiene
// cobrado_en), vuelve a descontar el stock, vuelve a generar el ingreso en
// caja y, si tuvo pago por Cuenta Corriente, vuelve a sumar la deuda —
// todo como movimientos NUEVOS (no se borra nada de lo que dejó la
// anulación, que queda como historial de que esa reversión pasó de
// verdad). Si nunca llegó a cobrarse (se anuló estando pendiente o
// enviada a caja), simplemente vuelve a "pendiente" — no hay nada de
// stock/caja/cta-cte que reconstruir en ese caso.
const desanular = db.transaction((id, { usuario_id, terminal } = {}) => {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!venta) throw new Error('Venta no encontrada');
  if (venta.estado !== 'anulada') throw new Error('La venta no está anulada');
  if (venta.nc_cae) {
    throw new Error(`Esta venta tiene la Nota de Crédito ${venta.nc_numero_comprobante} emitida en ARCA: la factura ya quedó sin efecto y no se puede volver atrás. Si hay que cobrarla de nuevo, cargala como una venta nueva.`);
  }
  const reemplazo = db.prepare("SELECT numero FROM ventas WHERE reemplaza_venta_id = ? AND estado = 'cobrada'").get(id);
  if (reemplazo) {
    throw new Error(`Esta venta se reemplazó por la venta N° ${reemplazo.numero} (se corrigió o se pasó a factura): no se puede volver atrás, quedaría cobrada dos veces.`);
  }

  if (!venta.cobrado_en) {
    db.prepare("UPDATE ventas SET estado = 'pendiente', motivo_anulacion = NULL WHERE id = ?").run(id);
    return obtener(id);
  }

  const items = db
    .prepare('SELECT vi.*, f.usa_mano_obra FROM venta_items vi LEFT JOIN productos p ON p.id = vi.producto_id LEFT JOIN familias f ON f.id = p.familia_id WHERE vi.venta_id = ?')
    .all(id);
  items.forEach((it) => {
    if (it.producto_id && !it.usa_mano_obra) {
      stockService.registrarMovimiento({
        producto_id: it.producto_id,
        tipo: 'venta',
        cantidad: -Math.abs(it.cantidad),
        motivo: `Venta N° ${venta.numero} (se deshizo la anulación)`,
        referencia_tipo: 'venta',
        referencia_id: id,
        usuario_id,
        terminal,
      });
    }
    if (it.pila_producto_id) {
      stockService.registrarMovimiento({
        producto_id: it.pila_producto_id,
        tipo: 'venta',
        cantidad: -Math.abs(it.cantidad),
        motivo: `Venta N° ${venta.numero} — pila usada (se deshizo la anulación)`,
        referencia_tipo: 'venta',
        referencia_id: id,
        usuario_id,
        terminal,
      });
    }
  });

  const turno = cajaService.turnoAbiertoOCrear(terminal || venta.terminal_origen);
  const pagos = db.prepare('SELECT * FROM venta_pagos WHERE venta_id = ?').all(id);
  const insertCajaMov = db.prepare(`
    INSERT INTO caja_movimientos (caja_turno_id, tipo, categoria, concepto, monto, forma_pago, referencia_tipo, referencia_id, usuario_id)
    VALUES (?, 'ingreso', 'venta', ?, ?, ?, 'venta', ?, ?)
  `);
  let totalCtaCte = 0;
  pagos.forEach((p) => {
    if (p.forma_pago === 'Canje') return;
    insertCajaMov.run(
      turno.id,
      `Venta N° ${venta.numero} — ${p.forma_pago} (se deshizo la anulación)`,
      p.monto,
      p.forma_pago,
      id,
      usuario_id || null
    );
    if (p.forma_pago === 'Cuenta Corriente' && venta.cliente_id) {
      ccService.registrarMovimiento({
        cliente_id: venta.cliente_id,
        tipo: 'venta',
        monto: Math.abs(Number(p.monto) || 0),
        motivo: `Venta N° ${venta.numero} (se deshizo la anulación)`,
        referencia_tipo: 'venta',
        referencia_id: id,
        usuario_id,
        terminal,
      });
      totalCtaCte += Number(p.monto) || 0;
    }
  });

  db.prepare("UPDATE ventas SET estado = 'cobrada', cta_cte_saldo_pendiente = ?, motivo_anulacion = NULL WHERE id = ?").run(totalCtaCte, id);
  return obtener(id);
});

// Borra para siempre una venta ya anulada — para vaciar el historial (ej.
// arrancar de cero después de pruebas), no para el flujo normal de trabajo
// (para eso está "anular", que preserva todo como registro). Solo se
// permite sobre ventas ya anuladas: una cobrada/pendiente hay que anularla
// primero (así se revierte el stock y la cuenta corriente).
//
// A diferencia de "anular" (que deja el movimiento de caja como historial
// de que esa plata entró/salió de verdad), acá se borran también los
// movimientos de caja de esta venta — si se está borrando del todo es
// porque esa plata no cuenta para nada (prueba, error, etc.), así que no
// tiene que seguir sumando en el resumen de caja.
//
// Lo que referencia a esta venta pero no depende de que siga intacta
// (direcciones, presupuestos, el detalle de una rendición) se desvincula
// en vez de borrarse — esos registros son historia propia, no dejan de
// existir porque se borre la venta que los originó.
const borrarDefinitivo = db.transaction((id) => {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!venta) throw new Error('Venta no encontrada');
  if (venta.estado !== 'anulada') throw new Error('Solo se puede borrar una venta ya anulada');

  db.prepare('UPDATE direcciones SET venta_id = NULL WHERE venta_id = ?').run(id);
  db.prepare('UPDATE presupuestos SET venta_id = NULL WHERE venta_id = ?').run(id);
  db.prepare('UPDATE ventas SET reemplaza_venta_id = NULL WHERE reemplaza_venta_id = ?').run(id);
  db.prepare(
    `UPDATE rendicion_detalle SET venta_item_id = NULL
     WHERE venta_item_id IN (SELECT id FROM venta_items WHERE venta_id = ?)`
  ).run(id);
  db.prepare("DELETE FROM caja_movimientos WHERE referencia_tipo = 'venta' AND referencia_id = ?").run(id);
  db.prepare('DELETE FROM venta_pagos WHERE venta_id = ?').run(id);
  db.prepare('DELETE FROM mp_pagos WHERE venta_id = ?').run(id);
  db.prepare('DELETE FROM venta_items WHERE venta_id = ?').run(id);
  db.prepare('DELETE FROM ventas WHERE id = ?').run(id);
});

// Corrige la forma de pago de una venta ya cobrada (ej. se cargó
// "Transferencia" y era "Efectivo"). Vale para Eventual y para Factura A/B:
// en las facturas solo se corrige en el sistema (para que cuadre la caja),
// ante ARCA no cambia nada — el WSFE no informa la forma de pago. El total
// no cambia.
// Siguiendo el patrón de anular, no se borra nada de la caja: se agrega un
// egreso por cada pago viejo y un ingreso por cada pago nuevo (en el turno
// abierto), y la Cuenta Corriente se ajusta con movimientos inversos.
const cambiarFormaPago = db.transaction((id, { pagos, usuario_id, terminal } = {}) => {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!venta) throw new Error('Venta no encontrada');
  if (venta.estado !== 'cobrada') throw new Error('Solo se puede cambiar la forma de pago de una venta cobrada');
  if (venta.nc_cae) {
    throw new Error('Esta factura ya tiene una nota de crédito emitida: no se puede cambiar la forma de pago');
  }
  if (!pagos || !pagos.length) throw new Error('Falta el detalle de pago');
  pagos = pagos.map((p) => ({ forma_pago: p.forma_pago, marca: p.marca || null, monto: Number(p.monto) || 0 }));
  if (pagos.some((p) => !p.forma_pago || p.monto <= 0)) throw new Error('Cada pago tiene que tener forma y un monto mayor a cero');
  const sumaPagos = pagos.reduce((acc, p) => acc + p.monto, 0);
  if (Math.abs(sumaPagos - venta.total) > 1) {
    throw new Error(`El total pagado ($${sumaPagos}) no coincide con el total de la venta ($${venta.total})`);
  }

  const pagosViejos = db.prepare('SELECT * FROM venta_pagos WHERE venta_id = ?').all(id);
  const ctaCteVieja = pagosViejos
    .filter((p) => p.forma_pago === 'Cuenta Corriente')
    .reduce((acc, p) => acc + (Number(p.monto) || 0), 0);
  const ctaCteNueva = pagos.filter((p) => p.forma_pago === 'Cuenta Corriente').reduce((acc, p) => acc + p.monto, 0);
  if (ctaCteNueva > 0) {
    const cliente = venta.cliente_id ? db.prepare('SELECT * FROM clientes WHERE id = ?').get(venta.cliente_id) : null;
    if (!cliente) throw new Error('La Cuenta Corriente requiere un cliente: esta venta es a Consumidor Final');
    if (!cliente.venta_a_credito) throw new Error(`${cliente.nombre} no tiene la Cuenta Corriente habilitada`);
  }
  // Si el cliente ya pagó parte de esa deuda, cambiarla descuadraría los
  // cobros ya imputados: primero hay que deshacer esos cobros.
  if (ctaCteVieja > 0 && Math.abs((venta.cta_cte_saldo_pendiente || 0) - ctaCteVieja) > 0.01) {
    throw new Error('El cliente ya pagó parte de esta venta desde su Cuenta Corriente. Deshacé ese cobro antes de cambiar la forma de pago.');
  }

  const turno = cajaService.turnoAbiertoOCrear(terminal || venta.terminal_origen);
  const insertCajaMov = db.prepare(`
    INSERT INTO caja_movimientos (caja_turno_id, tipo, categoria, concepto, monto, forma_pago, referencia_tipo, referencia_id, usuario_id)
    VALUES (?, ?, 'venta', ?, ?, ?, 'venta', ?, ?)
  `);
  const ajustarCtaCte = (monto, tipo) =>
    venta.cliente_id &&
    ccService.registrarMovimiento({
      cliente_id: venta.cliente_id,
      tipo,
      monto,
      motivo: `Venta N° ${venta.numero} (cambio de forma de pago)`,
      referencia_tipo: 'venta',
      referencia_id: id,
      usuario_id,
      terminal,
    });

  pagosViejos.forEach((p) => {
    if (p.forma_pago === 'Canje') return;
    insertCajaMov.run(
      turno.id,
      'egreso',
      `Venta N° ${venta.numero} — cambio de forma de pago: sale ${p.forma_pago}${p.marca ? ' (' + p.marca + ')' : ''}`,
      p.monto,
      p.forma_pago,
      id,
      usuario_id || null
    );
    if (p.forma_pago === 'Cuenta Corriente') ajustarCtaCte(-Math.abs(Number(p.monto) || 0), 'nota_credito');
  });
  db.prepare('DELETE FROM venta_pagos WHERE venta_id = ?').run(id);

  const insertPago = db.prepare('INSERT INTO venta_pagos (venta_id, forma_pago, marca, monto) VALUES (?, ?, ?, ?)');
  pagos.forEach((p) => {
    insertPago.run(id, p.forma_pago, p.marca, p.monto);
    if (p.forma_pago === 'Canje') return;
    insertCajaMov.run(
      turno.id,
      'ingreso',
      `Venta N° ${venta.numero} — cambio de forma de pago: entra ${p.forma_pago}${p.marca ? ' (' + p.marca + ')' : ''}`,
      p.monto,
      p.forma_pago,
      id,
      usuario_id || null
    );
    if (p.forma_pago === 'Cuenta Corriente') ajustarCtaCte(Math.abs(p.monto), 'venta');
  });

  const formaPagoResumen = pagos.length > 1 ? 'Pago combinado' : pagos[0].forma_pago;
  db.prepare('UPDATE ventas SET forma_pago = ?, cta_cte_saldo_pendiente = ? WHERE id = ?').run(formaPagoResumen, ctaCteNueva, id);
  return obtener(id);
});

// QR de ARCA de la factura electrónica de esta venta, como imagen (data URL)
// para el comprobante A4. null si la venta no tiene CAE (Eventual) o falta
// el CUIT del negocio en Configuración.
async function qrArca(id) {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(id);
  if (!venta) throw new Error('Venta no encontrada');
  if (!venta.cae) return null;
  const cliente = venta.cliente_id ? db.prepare('SELECT * FROM clientes WHERE id = ?').get(venta.cliente_id) : null;
  const url = arcaFacturacionService.urlQrComprobante({
    fecha: String(venta.factura_emitida_en || venta.cobrado_en || venta.creado_en).slice(0, 10),
    cuitEmisor: configuracionService.obtener().cuit_negocio,
    tipoComprobante: venta.tipo_comprobante,
    numeroCompleto: venta.numero_comprobante,
    total: venta.total,
    cliente,
    cae: venta.cae,
  });
  if (!url) return null;
  return { url, imagen: await QRCode.toDataURL(url, { margin: 1, width: 300 }) };
}

// Cambia el cerrajero de una línea (desde "Ver detalle") y deja anotado
// cuándo se cambió y quién estaba antes, para que se vea en el detalle.
function actualizarCerrajeroLinea(venta_item_id, cerrajero_id) {
  const actual = db
    .prepare('SELECT vi.cerrajero_id, c.nombre AS cerrajero_nombre FROM venta_items vi LEFT JOIN cerrajeros c ON c.id = vi.cerrajero_id WHERE vi.id = ?')
    .get(venta_item_id);
  if (!actual) return false;
  const nuevo = Number(cerrajero_id) || null;
  if ((actual.cerrajero_id || null) === nuevo) return true; // no cambió nada
  db.prepare(
    `UPDATE venta_items SET cerrajero_id = ?, cerrajero_anterior = ?, cerrajero_modificado_en = datetime('now','localtime') WHERE id = ?`
  ).run(nuevo, actual.cerrajero_nombre || 'Sin asignar', venta_item_id);
  return true;
}

module.exports = {
  crear,
  obtener,
  listar,
  totalFacturado,
  exportarFilas,
  cobrar,
  facturarVentaExistente,
  emitirNotaCredito,
  enviarACaja,
  anular,
  desanular,
  borrarDefinitivo,
  actualizar,
  actualizarCerrajeroLinea,
  cambiarFormaPago,
  qrArca,
  generarNumero,
};
