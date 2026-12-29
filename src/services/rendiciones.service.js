const db = require('../db');
const cajaService = require('./caja.service');

function roundUpTo100(v) {
  return Math.ceil(v / 100) * 100;
}

// dd/mm sin año, para que el renglón del ticket de cierre entre en una línea
// (la comandera imprime en 80mm de ancho); si el período es de un solo día
// no repite la misma fecha dos veces.
function formatPeriodoCorto(desde, hasta) {
  const corta = (f) => {
    const [, m, d] = f.split('-');
    return `${d}/${m}`;
  };
  return desde === hasta ? corta(desde) : `${corta(desde)} a ${corta(hasta)}`;
}

// venta_items del cerrajero, de ventas cobradas dentro del período, que generan
// rendición (familia con usa_mano_obra=1 -> servicio sobre monto_mano_obra, o
// usa_precio_rendicion=1 -> duplicado sobre precio_rendicion) y que todavía no
// fueron incluidos en ninguna rendición previa (evita rendir dos veces la misma línea).
// El filtro "IS NOT NULL" es necesario porque las líneas agregadas a mano no tienen
// venta_item_id, y un NULL en el subquery de un NOT IN anula la comparación para todas
// las filas si no se excluye explícitamente.
// tipo: 'servicio' | 'duplicado' | undefined (todos). Sirve para rendir por
// separado cuando un cerrajero no hace ambas cosas todos los días (ej. hace
// duplicados solo algunos días y se le acumulan varios antes de rendírselos):
// así se puede pedir un rango amplio "solo duplicados" sin volver a traer
// servicios de esos mismos días que ya se rindieron aparte, día a día.
function elegibles(cerrajero_id, fecha_desde, fecha_hasta, tipo) {
  let condicionTipo = '(f.usa_mano_obra = 1 OR f.usa_precio_rendicion = 1)';
  if (tipo === 'servicio') condicionTipo = 'f.usa_mano_obra = 1';
  else if (tipo === 'duplicado') condicionTipo = 'f.usa_precio_rendicion = 1';
  return db
    .prepare(
      `SELECT vi.id AS venta_item_id, vi.descripcion, vi.cantidad, vi.monto_mano_obra,
              v.id AS venta_id, v.numero AS venta_numero, v.cobrado_en,
              p.codigo, f.usa_mano_obra, f.usa_precio_rendicion, p.precio_rendicion
       FROM venta_items vi
       JOIN ventas v ON v.id = vi.venta_id
       LEFT JOIN productos p ON p.id = vi.producto_id
       LEFT JOIN familias f ON f.id = p.familia_id
       WHERE vi.cerrajero_id = @cerrajero_id
         AND v.estado = 'cobrada'
         AND date(v.cobrado_en) BETWEEN date(@fecha_desde) AND date(@fecha_hasta)
         AND ${condicionTipo}
         AND vi.id NOT IN (SELECT venta_item_id FROM rendicion_detalle WHERE venta_item_id IS NOT NULL)
       ORDER BY v.cobrado_en`
    )
    .all({ cerrajero_id, fecha_desde, fecha_hasta });
}

// Une los elegibles de varios rangos/tipos en una sola rendición — permite
// combinar, por ejemplo, los servicios de hoy (un solo día) con los
// duplicados acumulados de toda la semana (rango largo, tipo distinto) en
// un único cálculo, en vez de estar atado a un solo rango+tipo para todo.
// Si dos filtros se superponen y traen la misma línea, no se duplica.
function elegiblesMultiple(cerrajero_id, filtros) {
  const vistos = new Set();
  const resultado = [];
  for (const f of filtros) {
    for (const r of elegibles(cerrajero_id, f.fecha_desde, f.fecha_hasta, f.tipo)) {
      if (vistos.has(r.venta_item_id)) continue;
      vistos.add(r.venta_item_id);
      resultado.push(r);
    }
  }
  resultado.sort((a, b) => (a.cobrado_en < b.cobrado_en ? -1 : a.cobrado_en > b.cobrado_en ? 1 : 0));
  return resultado;
}

// Proporción del total cobrado que se pagó con tarjeta de crédito (0 a 1).
// Una venta puede tener varios venta_pagos (pago combinado); solo la porción
// paga con "Crédito" activa el descuento de mano de obra del cerrajero.
function fraccionCredito(venta_id) {
  const pagos = db.prepare('SELECT forma_pago, monto FROM venta_pagos WHERE venta_id = ?').all(venta_id);
  const total = pagos.reduce((s, p) => s + p.monto, 0);
  if (total <= 0) return 0;
  const credito = pagos.filter((p) => p.forma_pago === 'Crédito').reduce((s, p) => s + p.monto, 0);
  return credito / total;
}

// Código de producto de "Urgencia": algunos cerrajeros tienen un % de
// rendición distinto para este servicio puntual (ver porcentaje_urgencia en
// cerrajeros); 0 significa que no tiene un % propio y se usa el general.
const CODIGO_URGENCIA = '1009';
// Código del servicio común (el que se cuenta como "Servicios" en el
// resumen, al lado de las urgencias).
const CODIGO_SERVICIO = '1001';

// Descuento por tarjeta de crédito: reduce la mano de obra ANTES de aplicar el
// % de rendición del cerrajero, en la proporción del total que se pagó con
// crédito. Solo afecta líneas de servicio (usa "mano de obra"); los duplicados
// de llave no la usan.
function calcularDetalle(rows, cerrajero) {
  const fraccionCache = new Map();
  return rows.map((r) => {
    const tipo = r.usa_mano_obra ? 'servicio' : 'duplicado';
    let monto_base = (tipo === 'servicio' ? Number(r.monto_mano_obra) || 0 : Number(r.precio_rendicion) || 0) * r.cantidad;
    if (tipo === 'servicio' && cerrajero.descuento_tarjeta_credito > 0) {
      if (!fraccionCache.has(r.venta_id)) fraccionCache.set(r.venta_id, fraccionCredito(r.venta_id));
      const fraccion = fraccionCache.get(r.venta_id);
      if (fraccion > 0) {
        monto_base = Math.round(monto_base * (1 - fraccion * (cerrajero.descuento_tarjeta_credito / 100)));
      }
    }
    const porcentaje =
      r.codigo === CODIGO_URGENCIA && cerrajero.porcentaje_urgencia > 0
        ? cerrajero.porcentaje_urgencia
        : cerrajero.porcentaje_rendicion;
    const monto_rendido = Math.round(monto_base * (porcentaje / 100));
    return {
      venta_item_id: r.venta_item_id,
      codigo: r.codigo || null,
      descripcion: r.descripcion,
      venta_numero: r.venta_numero,
      cobrado_en: r.cobrado_en,
      cantidad: r.cantidad,
      tipo,
      monto_base,
      porcentaje,
      monto_rendido,
    };
  });
}

// Cable: un descuento por día hábil (lunes a viernes) que corre solo durante
// una tanda de cable_dias días contados desde cable_desde, y después se
// corta solo — así no hay que acordarse de ponerlo ni de sacarlo todos los
// días. Se cobra cada día hábil que cubren los rangos de la rendición (desde
// cable_desde en adelante) que todavía no se le haya cobrado en otra
// rendición, hasta completar la tanda. Cada día cobrado queda como una fila
// propia en rendicion_descuentos con su fecha: si se anula/borra la
// rendición o se quita esa fila, ese día vuelve a quedar pendiente.
// Para la tanda siguiente (meses después) alcanza con cargar en el
// cerrajero una fecha de arranque nueva.
function isoDia(d) {
  return d.toISOString().slice(0, 10);
}
function diasCable(cerrajero, filtros) {
  const total_dias = Number(cerrajero.cable_dias) || 0;
  const monto_dia = Number(cerrajero.cable_fijo) || 0;
  const vacio = { monto_dia, desde: cerrajero.cable_desde || null, total_dias, ya_cobrados: 0, dias: [] };
  if (monto_dia <= 0 || !cerrajero.cable_desde || total_dias <= 0) return vacio;

  const cobrados = new Set(
    db
      .prepare(
        `SELECT d.fecha FROM rendicion_descuentos d JOIN rendiciones r ON r.id = d.rendicion_id
         WHERE r.cerrajero_id = ? AND d.tipo = 'cable' AND d.fecha >= ?`
      )
      .all(cerrajero.id, cerrajero.cable_desde)
      .map((r) => r.fecha)
  );
  const restantes = Math.max(0, total_dias - cobrados.size);

  const candidatos = new Set();
  for (const f of filtros) {
    const desde = f.fecha_desde > cerrajero.cable_desde ? f.fecha_desde : cerrajero.cable_desde;
    // En UTC para que el cambio de horario no corra los días.
    for (let d = new Date(desde + 'T00:00:00Z'); isoDia(d) <= f.fecha_hasta; d.setUTCDate(d.getUTCDate() + 1)) {
      const dow = d.getUTCDay();
      const dia = isoDia(d);
      if (dow >= 1 && dow <= 5 && !cobrados.has(dia)) candidatos.add(dia);
    }
  }
  const dias = [...candidatos].sort().slice(0, restantes);
  return { ...vacio, ya_cobrados: cobrados.size, dias };
}

// El aporte fijo no se descuenta los sábados: solo corresponde si en los
// rangos de la rendición hay al menos un día de lunes a viernes. Una
// rendición de un sábado solo (o sábado y domingo) va sin aporte. Los
// feriados no se detectan solos: ese aporte se saca a mano desde la
// rendición ya generada (✕ en el descuento).
function correspondeAporte(filtros) {
  for (const f of filtros) {
    // En UTC para que el cambio de horario no corra los días.
    for (let d = new Date(f.fecha_desde + 'T00:00:00Z'); isoDia(d) <= f.fecha_hasta; d.setUTCDate(d.getUTCDate() + 1)) {
      const dow = d.getUTCDay();
      if (dow >= 1 && dow <= 5) return true;
    }
  }
  return false;
}

function aporteAplicable(cerrajero, filtros) {
  return cerrajero.aporte_fijo > 0 && correspondeAporte(filtros) ? cerrajero.aporte_fijo : 0;
}

// filtros: [{ fecha_desde, fecha_hasta, tipo }, ...] — uno o más rangos/tipos
// combinados en un mismo cálculo (ver elegiblesMultiple).
function previsualizar({ cerrajero_id, filtros }) {
  if (!Array.isArray(filtros) || !filtros.length) throw new Error('Faltan los rangos de fecha a calcular');
  const cerrajero = db.prepare('SELECT * FROM cerrajeros WHERE id = ?').get(cerrajero_id);
  if (!cerrajero) throw new Error('Cerrajero no encontrado');
  const rows = elegiblesMultiple(cerrajero_id, filtros);
  const detalle = calcularDetalle(rows, cerrajero);
  const total_bruto = detalle.reduce((s, d) => s + d.monto_rendido, 0);
  const cable = diasCable(cerrajero, filtros);
  const aporte = aporteAplicable(cerrajero, filtros);
  return { cerrajero, detalle, total_bruto, cable, aporte };
}

const TIPOS_DESCUENTO_EXTRA = ['repuesto', 'otro', 'adelanto'];

// El aporte fijo y el adelanto se descuentan a valor completo: el aporte
// ya es la parte del cerrajero (se le resta directo) y el adelanto es
// plata que ya se le entregó en mano, así que hay que restarle eso exacto,
// no una fracción. El estacionamiento fijo (y el cable), en cambio, se descuenta igual
// que un repuesto/otro: reduce la base ANTES de aplicar el % de rendición
// — como monto_rendido ya viene multiplicado por ese %, restar el gasto
// "escalado" al mismo % (en vez de a valor completo) es matemáticamente lo
// mismo que restarlo de la base antes de aplicar el %.
// Ej: base 229.000, gasto 50.000, % 30 -> (229.000-50.000)*0.30 = 53.700,
// que es lo mismo que 229.000*0.30 - 50.000*0.30.
const TIPOS_DESCUENTO_VALOR_COMPLETO = ['aporte', 'adelanto'];
function calcularTotalDescuentos(descuentos, porcentaje_rendicion) {
  return descuentos.reduce(
    (s, d) => s + (TIPOS_DESCUENTO_VALOR_COMPLETO.includes(d.tipo) ? d.monto : d.monto * (porcentaje_rendicion / 100)),
    0
  );
}

function generar({ cerrajero_id, filtros, descuentos_extra = [] }) {
  if (!Array.isArray(filtros) || !filtros.length) throw new Error('Faltan los rangos de fecha a rendir');
  const cerrajero = db.prepare('SELECT * FROM cerrajeros WHERE id = ?').get(cerrajero_id);
  if (!cerrajero) throw new Error('Cerrajero no encontrado');

  const rows = elegiblesMultiple(cerrajero_id, filtros);
  const detalle = calcularDetalle(rows, cerrajero);
  if (!detalle.length) throw new Error('No hay trabajos pendientes de rendir en el período elegido');
  const total_bruto = detalle.reduce((s, d) => s + d.monto_rendido, 0);
  // El período que queda guardado en la rendición cubre todos los rangos
  // combinados (del más temprano al más tardío), aunque no todos los días
  // intermedios hayan aportado líneas — es solo el rótulo del período, el
  // detalle real de qué se incluyó queda en rendicion_detalle.
  const fecha_desde = filtros.reduce((min, f) => (f.fecha_desde < min ? f.fecha_desde : min), filtros[0].fecha_desde);
  const fecha_hasta = filtros.reduce((max, f) => (f.fecha_hasta > max ? f.fecha_hasta : max), filtros[0].fecha_hasta);

  const descuentos = [];
  const aporte = aporteAplicable(cerrajero, filtros);
  if (aporte > 0) {
    descuentos.push({ tipo: 'aporte', descripcion: 'Aporte fijo', monto: aporte, fecha: null });
  }
  if (cerrajero.estacionamiento_fijo > 0) {
    descuentos.push({ tipo: 'estacionamiento', descripcion: 'Estacionamiento fijo', monto: cerrajero.estacionamiento_fijo, fecha: null });
  }
  const cable = diasCable(cerrajero, filtros);
  cable.dias.forEach((fecha, i) => {
    descuentos.push({
      tipo: 'cable',
      descripcion: `Cable ${formatPeriodoCorto(fecha, fecha)} (día ${cable.ya_cobrados + i + 1} de ${cable.total_dias})`,
      monto: cable.monto_dia,
      fecha,
    });
  });
  for (const d of descuentos_extra) {
    if (!TIPOS_DESCUENTO_EXTRA.includes(d.tipo)) throw new Error('Tipo de descuento inválido');
    const monto = Number(d.monto) || 0;
    if (monto <= 0) continue;
    descuentos.push({ tipo: d.tipo, descripcion: d.descripcion || '', monto, fecha: null });
  }
  const total_descuentos = calcularTotalDescuentos(descuentos, cerrajero.porcentaje_rendicion);
  const total_pagar = roundUpTo100(total_bruto - total_descuentos);

  const tx = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO rendiciones (cerrajero_id, fecha_desde, fecha_hasta, total_bruto, total_descuentos, total_pagar)
         VALUES (@cerrajero_id, @fecha_desde, @fecha_hasta, @total_bruto, @total_descuentos, @total_pagar)`
      )
      .run({ cerrajero_id, fecha_desde, fecha_hasta, total_bruto, total_descuentos, total_pagar });
    const rendicion_id = info.lastInsertRowid;

    const insDet = db.prepare(
      `INSERT INTO rendicion_detalle (rendicion_id, venta_item_id, tipo, codigo, descripcion, venta_numero, cantidad, monto_base, porcentaje, monto_rendido)
       VALUES (@rendicion_id, @venta_item_id, @tipo, @codigo, @descripcion, @venta_numero, @cantidad, @monto_base, @porcentaje, @monto_rendido)`
    );
    for (const d of detalle) insDet.run({ rendicion_id, ...d });

    const insDesc = db.prepare(
      `INSERT INTO rendicion_descuentos (rendicion_id, tipo, descripcion, monto, fecha) VALUES (@rendicion_id, @tipo, @descripcion, @monto, @fecha)`
    );
    for (const d of descuentos) insDesc.run({ rendicion_id, ...d });

    return rendicion_id;
  });

  return obtener(tx());
}

// Para cerrajeros con pago_manual: no se calcula nada por ventas, se carga
// directo el monto que se le paga (ej. Jorge, que cobra un fijo por mes en
// vez de un % de lo que vende). Queda como una rendición más, con una sola
// línea de detalle a modo de registro — desde ahí se puede marcar como
// pagada o editar igual que cualquier otra.
// Período que se le rinde en una rendición manual o por horas (ej. "del 1
// al 15"): las fechas elegidas, o el día de hoy si no vienen.
function periodoElegido(fecha_desde, fecha_hasta) {
  const hoy = db.prepare("SELECT date('now','localtime') AS hoy").get().hoy;
  const valida = (f) => (/^\d{4}-\d{2}-\d{2}$/.test(String(f || '')) ? String(f) : null);
  const desde = valida(fecha_desde) || valida(fecha_hasta) || hoy;
  const hasta = valida(fecha_hasta) || desde;
  if (desde > hasta) throw new Error('La fecha "Desde" no puede ser posterior a "Hasta".');
  return { desde, hasta };
}

function generarManual({ cerrajero_id, monto, descripcion, fecha_desde, fecha_hasta }) {
  const cerrajero = db.prepare('SELECT * FROM cerrajeros WHERE id = ?').get(cerrajero_id);
  if (!cerrajero) throw new Error('Cerrajero no encontrado');
  const montoNum = Number(monto);
  if (!montoNum || montoNum <= 0) throw new Error('El monto a pagar tiene que ser mayor a 0');
  const { desde, hasta } = periodoElegido(fecha_desde, fecha_hasta);
  const desc = descripcion && descripcion.trim() ? descripcion.trim() : 'Pago manual';

  const tx = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO rendiciones (cerrajero_id, fecha_desde, fecha_hasta, total_bruto, total_descuentos, total_pagar)
         VALUES (@cerrajero_id, @desde, @hasta, @monto, 0, @monto)`
      )
      .run({ cerrajero_id, desde, hasta, monto: montoNum });
    const rendicion_id = info.lastInsertRowid;

    db.prepare(
      `INSERT INTO rendicion_detalle (rendicion_id, venta_item_id, tipo, codigo, descripcion, venta_numero, cantidad, monto_base, porcentaje, monto_rendido)
       VALUES (@rendicion_id, NULL, 'codificado', NULL, @descripcion, NULL, 1, @monto, 100, @monto)`
    ).run({ rendicion_id, descripcion: desc, monto: montoNum });

    return rendicion_id;
  });

  return obtener(tx());
}

// Para quien cobra por hora (ej. limpieza): horas × valor de la hora, sin
// calcular nada por ventas. Queda un renglón tipo 'horas' (cantidad =
// horas, monto_base = valor de la hora) para que el ticket muestre la cuenta.
function generarPorHoras({ cerrajero_id, horas, valor_hora, descripcion, fecha_desde, fecha_hasta }) {
  const cerrajero = db.prepare('SELECT * FROM cerrajeros WHERE id = ?').get(cerrajero_id);
  if (!cerrajero) throw new Error('Cerrajero no encontrado');
  const horasNum = Number(horas);
  const valorNum = Number(valor_hora);
  if (!(horasNum > 0)) throw new Error('La cantidad de horas tiene que ser mayor a 0');
  if (!(valorNum > 0)) throw new Error('El valor de la hora tiene que ser mayor a 0');
  const monto = Math.round(horasNum * valorNum);
  const { desde, hasta } = periodoElegido(fecha_desde, fecha_hasta);
  const desc = descripcion && descripcion.trim() ? descripcion.trim() : 'Horas trabajadas';

  const tx = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO rendiciones (cerrajero_id, fecha_desde, fecha_hasta, total_bruto, total_descuentos, total_pagar)
         VALUES (@cerrajero_id, @desde, @hasta, @monto, 0, @monto)`
      )
      .run({ cerrajero_id, desde, hasta, monto });
    const rendicion_id = info.lastInsertRowid;
    db.prepare(
      `INSERT INTO rendicion_detalle (rendicion_id, venta_item_id, tipo, codigo, descripcion, venta_numero, cantidad, monto_base, porcentaje, monto_rendido)
       VALUES (@rendicion_id, NULL, 'horas', NULL, @descripcion, NULL, @horas, @valor, 100, @monto)`
    ).run({ rendicion_id, descripcion: desc, horas: horasNum, valor: valorNum, monto });
    return rendicion_id;
  });

  return obtener(tx());
}

function listar({ cerrajero_id, estado } = {}) {
  let sql = `SELECT r.*, c.nombre AS cerrajero_nombre FROM rendiciones r JOIN cerrajeros c ON c.id = r.cerrajero_id WHERE 1=1`;
  const params = {};
  if (cerrajero_id) {
    sql += ' AND r.cerrajero_id = @cerrajero_id';
    params.cerrajero_id = cerrajero_id;
  }
  if (estado) {
    sql += ' AND r.estado = @estado';
    params.estado = estado;
  }
  sql += ' ORDER BY r.creado_en DESC';
  return db.prepare(sql).all(params);
}

function obtener(id) {
  const rendicion = db
    .prepare(`SELECT r.*, c.nombre AS cerrajero_nombre, c.firmantes FROM rendiciones r JOIN cerrajeros c ON c.id = r.cerrajero_id WHERE r.id = ?`)
    .get(id);
  if (!rendicion) return null;
  rendicion.detalle = db.prepare('SELECT * FROM rendicion_detalle WHERE rendicion_id = ? ORDER BY tipo DESC, id').all(id);
  rendicion.descuentos = db.prepare('SELECT * FROM rendicion_descuentos WHERE rendicion_id = ? ORDER BY id').all(id);
  return rendicion;
}

function recalcularTotales(rendicion_id) {
  const cerrajero = db
    .prepare('SELECT c.porcentaje_rendicion FROM rendiciones r JOIN cerrajeros c ON c.id = r.cerrajero_id WHERE r.id = ?')
    .get(rendicion_id);
  const total_bruto = db.prepare('SELECT COALESCE(SUM(monto_rendido),0) AS s FROM rendicion_detalle WHERE rendicion_id = ?').get(rendicion_id).s;
  const descuentos = db.prepare('SELECT tipo, monto FROM rendicion_descuentos WHERE rendicion_id = ?').all(rendicion_id);
  const total_descuentos = calcularTotalDescuentos(descuentos, cerrajero.porcentaje_rendicion);
  const total_pagar = roundUpTo100(total_bruto - total_descuentos);
  db.prepare('UPDATE rendiciones SET total_bruto = ?, total_descuentos = ?, total_pagar = ? WHERE id = ?').run(
    total_bruto,
    total_descuentos,
    total_pagar,
    rendicion_id
  );
}

function requerirGenerada(rendicion_id) {
  const r = db.prepare('SELECT * FROM rendiciones WHERE id = ?').get(rendicion_id);
  if (!r) throw new Error('Rendición no encontrada');
  if (r.estado !== 'generada') throw new Error('Solo se pueden editar líneas de una rendición en estado generada');
  return r;
}

// Línea agregada a mano por el admin (ej. un trabajo que no quedó cargado en una venta,
// o que se asignó al cerrajero equivocado). No tiene venta_item_id asociado.
function agregarLinea(rendicion_id, { tipo, codigo, descripcion, cantidad, precio_unitario, porcentaje }) {
  requerirGenerada(rendicion_id);
  if (!['servicio', 'duplicado', 'codificado'].includes(tipo)) throw new Error('Tipo de línea inválido');
  if (!descripcion || !descripcion.trim()) throw new Error('La descripción es obligatoria');
  const cant = Number(cantidad) || 1;
  const unitario = Number(precio_unitario) || 0;
  const pct = Number(porcentaje) || 0;
  const monto_base = unitario * cant;
  const monto_rendido = Math.round(monto_base * (pct / 100));

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO rendicion_detalle (rendicion_id, venta_item_id, tipo, codigo, descripcion, venta_numero, cantidad, monto_base, porcentaje, monto_rendido)
       VALUES (@rendicion_id, NULL, @tipo, @codigo, @descripcion, NULL, @cantidad, @monto_base, @porcentaje, @monto_rendido)`
    ).run({
      rendicion_id,
      tipo,
      codigo: codigo ? codigo.trim() : null,
      descripcion: descripcion.trim(),
      cantidad: cant,
      monto_base,
      porcentaje: pct,
      monto_rendido,
    });
    recalcularTotales(rendicion_id);
  });
  tx();
  return obtener(rendicion_id);
}

function quitarLinea(rendicion_id, detalle_id) {
  requerirGenerada(rendicion_id);
  const linea = db.prepare('SELECT * FROM rendicion_detalle WHERE id = ? AND rendicion_id = ?').get(detalle_id, rendicion_id);
  if (!linea) throw new Error('Línea no encontrada');
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM rendicion_detalle WHERE id = ?').run(detalle_id);
    recalcularTotales(rendicion_id);
  });
  tx();
  return obtener(rendicion_id);
}

// Gasto/descuento agregado a mano después de generada la rendición (ej. un
// repuesto que el cerrajero avisa recién más tarde, o un adelanto).
function agregarDescuento(rendicion_id, { tipo, descripcion, monto }) {
  requerirGenerada(rendicion_id);
  if (!TIPOS_DESCUENTO_EXTRA.includes(tipo)) throw new Error('Tipo de descuento inválido');
  const m = Number(monto) || 0;
  if (m <= 0) throw new Error('El monto tiene que ser mayor a 0');

  const tx = db.transaction(() => {
    db.prepare('INSERT INTO rendicion_descuentos (rendicion_id, tipo, descripcion, monto) VALUES (?, ?, ?, ?)').run(
      rendicion_id,
      tipo,
      descripcion ? descripcion.trim() : '',
      m
    );
    recalcularTotales(rendicion_id);
  });
  tx();
  return obtener(rendicion_id);
}

function quitarDescuento(rendicion_id, descuento_id) {
  requerirGenerada(rendicion_id);
  const descuento = db.prepare('SELECT * FROM rendicion_descuentos WHERE id = ? AND rendicion_id = ?').get(descuento_id, rendicion_id);
  if (!descuento) throw new Error('Descuento no encontrado');
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM rendicion_descuentos WHERE id = ?').run(descuento_id);
    recalcularTotales(rendicion_id);
  });
  tx();
  return obtener(rendicion_id);
}

// Pagarle a un cerrajero su rendición es plata que sale de la caja en
// efectivo: se registra como egreso en el turno abierto de la terminal
// desde la que se paga, igual que un retiro o un envío a caja fuerte.
const marcarPagada = db.transaction((id, { terminal, usuario_id } = {}) => {
  const r = db
    .prepare('SELECT r.*, c.nombre AS cerrajero_nombre FROM rendiciones r JOIN cerrajeros c ON c.id = r.cerrajero_id WHERE r.id = ?')
    .get(id);
  if (!r) throw new Error('Rendición no encontrada');
  if (r.estado !== 'generada') throw new Error('Solo se puede marcar como pagada una rendición en estado generada');

  // Si los descuentos superan el bruto (ej. un adelanto grande), total_pagar
  // queda en 0 o negativo: no sale plata de la caja, así que no se genera egreso.
  let caja_movimiento_id = null;
  if (r.total_pagar > 0) {
    const turno = cajaService.turnoAbiertoOCrear(terminal || 'ADMIN');
    const info = db
      .prepare(
        `INSERT INTO caja_movimientos (caja_turno_id, tipo, categoria, tipo_egreso, concepto, monto, forma_pago, referencia_tipo, referencia_id, usuario_id)
         VALUES (?, 'egreso', 'rendicion', ?, ?, ?, 'Efectivo', 'rendicion', ?, ?)`
      )
      .run(turno.id, r.cerrajero_nombre, `${r.cerrajero_nombre} (${formatPeriodoCorto(r.fecha_desde, r.fecha_hasta)})`, r.total_pagar, id, usuario_id || null);
    caja_movimiento_id = info.lastInsertRowid;
  }

  db.prepare(
    `UPDATE rendiciones SET estado = 'pagada', pagado_en = datetime('now','localtime'), caja_movimiento_id = ? WHERE id = ?`
  ).run(caja_movimiento_id, id);
  return obtener(id);
});

function anular(id) {
  const r = db.prepare('SELECT * FROM rendiciones WHERE id = ?').get(id);
  if (!r) throw new Error('Rendición no encontrada');
  if (r.estado !== 'generada') throw new Error('Solo se puede anular una rendición en estado generada (no una ya pagada)');
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM rendicion_detalle WHERE rendicion_id = ?').run(id);
    db.prepare('DELETE FROM rendicion_descuentos WHERE rendicion_id = ?').run(id);
    db.prepare('DELETE FROM rendiciones WHERE id = ?').run(id);
  });
  tx();
}

// A diferencia de anular() (que solo permite deshacer una rendición
// generada, todavía sin pagar), esto borra CUALQUIER rendición sin
// importar el estado — pensado para vaciar el historial (ej. arrancar de
// cero después de pruebas), no para el flujo normal de trabajo. Si estaba
// pagada, también borra el egreso de caja que había generado (primero la
// rendición, que es quien tiene la referencia, y recién después el
// movimiento, para no romper la clave foránea).
function borrarDefinitivo(id) {
  const r = db.prepare('SELECT * FROM rendiciones WHERE id = ?').get(id);
  if (!r) throw new Error('Rendición no encontrada');
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM rendicion_detalle WHERE rendicion_id = ?').run(id);
    db.prepare('DELETE FROM rendicion_descuentos WHERE rendicion_id = ?').run(id);
    db.prepare('DELETE FROM rendiciones WHERE id = ?').run(id);
    if (r.caja_movimiento_id) {
      db.prepare('DELETE FROM caja_movimientos WHERE id = ?').run(r.caja_movimiento_id);
    }
  });
  tx();
}

// Resumen de rendiciones YA GENERADAS (no de trabajos pendientes) en un
// período, agrupado por cerrajero — para el menú Resumen: "cuánto le pagué
// a cada cerrajero entre estas fechas".
// `excluir`: ids de cerrajeros que no entran en el resumen (ej. la persona
// de limpieza, o el que hace solo codificados o autos).
function resumen({ desde, hasta, excluir = [] }) {
  const params = {};
  let cond = '';
  const idsExcluidos = excluir.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  idsExcluidos.forEach((id, i) => {
    params[`excl${i}`] = id;
  });
  const enExcluidos = idsExcluidos.map((_, i) => `@excl${i}`).join(',');
  if (desde) {
    cond += ' AND date(r.creado_en) >= date(@desde)';
    params.desde = desde;
  }
  if (hasta) {
    cond += ' AND date(r.creado_en) <= date(@hasta)';
    params.hasta = hasta;
  }
  const filas = db
    .prepare(
      `SELECT r.id, r.creado_en, r.fecha_desde, r.fecha_hasta, r.estado, r.total_bruto, r.total_descuentos, r.total_pagar,
              c.nombre AS cerrajero_nombre
       FROM rendiciones r JOIN cerrajeros c ON c.id = r.cerrajero_id
       WHERE 1=1 ${cond} ${idsExcluidos.length ? `AND r.cerrajero_id NOT IN (${enExcluidos})` : ''}
       ORDER BY r.creado_en`
    )
    .all(params);

  const porCerrajero = {};
  const grupo = (nombre) => {
    if (!porCerrajero[nombre]) {
      porCerrajero[nombre] = { cerrajero_nombre: nombre, cantidad: 0, total_bruto: 0, total_descuentos: 0, total_pagar: 0, mano_obra: 0, servicios: 0, urgencias: 0 };
    }
    return porCerrajero[nombre];
  };
  filas.forEach((f) => {
    const g = grupo(f.cerrajero_nombre);
    g.cantidad += 1;
    g.total_bruto += f.total_bruto;
    g.total_descuentos += f.total_descuentos;
    g.total_pagar += f.total_pagar;
  });

  // Mano de obra facturada por cada cerrajero en el período: la de los
  // servicios que hizo en ventas cobradas (por fecha de cobro, no de la
  // rendición) más el precio de rendición de los duplicados de llaves — la
  // misma base sobre la que se le calcula la rendición.
  // Un cerrajero que facturó pero todavía no se le rindió aparece igual,
  // con 0 rendiciones. De paso se cuentan cuántos servicios (1001) y
  // urgencias (1009) hizo cada uno, por cantidad.
  const condVentas = cond.replace(/r\.creado_en/g, 'v.cobrado_en');
  db.prepare(
    `SELECT c.nombre AS cerrajero_nombre,
            SUM(CASE WHEN f.usa_mano_obra = 1 THEN COALESCE(vi.monto_mano_obra, 0)
                     ELSE COALESCE(p.precio_rendicion, 0) END * vi.cantidad) AS mano_obra,
            SUM(CASE WHEN p.codigo = @codigo_servicio THEN vi.cantidad ELSE 0 END) AS servicios,
            SUM(CASE WHEN p.codigo = @codigo_urgencia THEN vi.cantidad ELSE 0 END) AS urgencias
     FROM venta_items vi
     JOIN ventas v ON v.id = vi.venta_id
     JOIN cerrajeros c ON c.id = vi.cerrajero_id
     JOIN productos p ON p.id = vi.producto_id
     JOIN familias f ON f.id = p.familia_id
     WHERE v.estado = 'cobrada' AND (f.usa_mano_obra = 1 OR f.usa_precio_rendicion = 1) ${condVentas}
       ${idsExcluidos.length ? `AND vi.cerrajero_id NOT IN (${enExcluidos})` : ''}
     GROUP BY c.id`
  )
    .all({ ...params, codigo_servicio: CODIGO_SERVICIO, codigo_urgencia: CODIGO_URGENCIA })
    .forEach((m) => {
      if (!m.mano_obra && !m.servicios && !m.urgencias) return;
      const g = grupo(m.cerrajero_nombre);
      g.mano_obra += m.mano_obra || 0;
      g.servicios += m.servicios || 0;
      g.urgencias += m.urgencias || 0;
    });

  const totalGeneral = filas.reduce((s, f) => s + f.total_pagar, 0);
  const lista = Object.values(porCerrajero);
  const totalManoObra = lista.reduce((s, g) => s + g.mano_obra, 0);
  const totalServicios = lista.reduce((s, g) => s + g.servicios, 0);
  const totalUrgencias = lista.reduce((s, g) => s + g.urgencias, 0);
  return { desde, hasta, excluidos: idsExcluidos, filas, porCerrajero: lista, totalGeneral, totalManoObra, totalServicios, totalUrgencias };
}

// Un renglón por rendición (no por línea de detalle), para exportar a Excel.
function exportarFilas({ desde, hasta, excluir }) {
  return resumen({ desde, hasta, excluir }).filas;
}

module.exports = {
  previsualizar,
  generar,
  generarManual,
  generarPorHoras,
  listar,
  obtener,
  marcarPagada,
  anular,
  borrarDefinitivo,
  agregarLinea,
  quitarLinea,
  agregarDescuento,
  quitarDescuento,
  resumen,
  exportarFilas,
  CODIGO_SERVICIO,
  CODIGO_URGENCIA,
};
