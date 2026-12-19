// Importar la lista de precios de un proveedor (ej. Brozen, ~3.000
// productos) sobre los productos que ya están cargados: los que ya existen
// (mismo código) se actualizan, los que no existen se crean, y los del
// proveedor que no vienen en la lista se pueden desactivar. No hace falta
// borrar el proveedor ni sus productos (eso perdería el historial de
// ventas, el stock y los favoritos).
//
// Cada planilla de proveedor viene con sus columnas y encabezados propios:
// se detectan solas (código, descripción, precio de lista) y en la pantalla
// se pueden corregir. El precio de cada producto se arma igual que en la
// ficha: precio de lista − descuento + IVA = costo, y de ahí el precio
// final con la forma de calcular elegida (ej. 80%), débito y efectivo. Las
// filas que dicen el texto indicado (ej. "precio neto") en cualquier celda
// van sin descuento.
const XLSX = require('xlsx');
const db = require('../db');
const { roundUpTo100, calcularPrecios, costoDesdePrecioInicio } = require('./pricing.service');
const lotes = require('./precios-lotes.service');

const normalizar = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const claveCodigo = (c) => String(c ?? '').trim().toUpperCase();

// "1.234,56", "$ 1.234,56", "1,234.56", "1234.5" o un número → número.
function parsearPrecio(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/[^\d.,-]/g, '');
  if (!s) return NaN;
  const coma = s.lastIndexOf(',');
  const punto = s.lastIndexOf('.');
  if (coma > punto) s = s.replace(/\./g, '').replace(',', '.');
  else if (punto > coma && coma >= 0) s = s.replace(/,/g, '');
  else if (coma < 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return Number(s);
}

// Lee el Excel: elige la hoja (la pedida, o la de más filas), busca la
// fila de encabezados en las primeras 30 y adivina las columnas.
function leerPlanilla(buffer, { hoja } = {}) {
  let libro;
  try {
    libro = XLSX.read(buffer, { type: 'buffer' });
  } catch {
    throw new Error('No se pudo leer el archivo. ¿Es un Excel (.xlsx / .xls) o un .csv?');
  }
  // Con las filas vacías incluidas y la primera fila de la hoja anotada,
  // así el número de fila que se muestra es el mismo que se ve en el Excel.
  const hojas = libro.SheetNames.map((nombre) => {
    const hojaXlsx = libro.Sheets[nombre];
    return {
      nombre,
      primeraFila: hojaXlsx['!ref'] ? XLSX.utils.decode_range(hojaXlsx['!ref']).s.r : 0,
      filas: XLSX.utils.sheet_to_json(hojaXlsx, { header: 1, defval: '', blankrows: true, raw: true }),
    };
  });
  const elegida = hojas.find((h) => h.nombre === hoja) || hojas.reduce((a, b) => (b.filas.length > a.filas.length ? b : a));
  const filas = elegida.filas;

  let filaEncabezado = -1;
  let mejor = 0;
  for (let i = 0; i < Math.min(30, filas.length); i++) {
    const textos = filas[i].map(normalizar);
    const puntos =
      (textos.some((t) => /cod|articulo|sku/.test(t)) ? 1 : 0) +
      (textos.some((t) => /desc|detalle|producto/.test(t)) ? 1 : 0) +
      (textos.some((t) => /precio|lista|importe|p\.? ?unit/.test(t)) ? 1 : 0);
    if (puntos > mejor) {
      mejor = puntos;
      filaEncabezado = i;
    }
    if (puntos === 3) break;
  }
  if (mejor < 2) filaEncabezado = -1;

  const anchoMax = filas.reduce((m, f) => Math.max(m, f.length), 0);
  const encabezados = Array.from({ length: anchoMax }, (_, i) => {
    const t = filaEncabezado >= 0 ? String(filas[filaEncabezado][i] ?? '').trim() : '';
    return t || `Columna ${XLSX.utils.encode_col(i)}`;
  });
  const enc = encabezados.map(normalizar);
  const buscar = (re, excluir = []) => enc.findIndex((t, i) => re.test(t) && !excluir.includes(i));
  let codigo = buscar(/cod|articulo|sku/);
  let descripcion = buscar(/desc|detalle|producto/, [codigo]);
  let precio = buscar(/precio|lista|importe|p\.? ?unit/, [codigo, descripcion]);
  // Sin encabezados reconocibles: la primera columna de números para el
  // precio, y código / descripción en las dos primeras.
  const datos = filas.slice(filaEncabezado + 1, filaEncabezado + 60);
  if (precio < 0) {
    precio = encabezados.findIndex((_, i) => i !== codigo && i !== descripcion && datos.filter((f) => parsearPrecio(f[i]) > 0 && typeof f[i] === 'number').length > datos.length / 2);
  }
  if (codigo < 0) codigo = 0;
  if (descripcion < 0) descripcion = codigo === 1 ? 0 : 1;
  return {
    hojas: hojas.map((h) => h.nombre),
    hoja: elegida.nombre,
    primeraFila: elegida.primeraFila,
    filas,
    filaEncabezado,
    encabezados,
    columnasDetectadas: { codigo, descripcion, precio },
  };
}

// Calcula (y si aplicar = true, guarda) lo que pasa con cada fila.
function procesar(buffer, opciones = {}, { aplicar = false } = {}) {
  const planilla = leerPlanilla(buffer, { hoja: opciones.hoja });
  const col = {
    codigo: Number.isInteger(Number(opciones.col_codigo)) && opciones.col_codigo !== '' ? Number(opciones.col_codigo) : planilla.columnasDetectadas.codigo,
    descripcion: Number.isInteger(Number(opciones.col_descripcion)) && opciones.col_descripcion !== '' ? Number(opciones.col_descripcion) : planilla.columnasDetectadas.descripcion,
    precio: Number.isInteger(Number(opciones.col_precio)) && opciones.col_precio !== '' ? Number(opciones.col_precio) : planilla.columnasDetectadas.precio,
  };
  if (!(col.precio >= 0)) throw new Error('No se encontró la columna del precio: elegila en "Precio de lista".');

  const proveedor_id = Number(opciones.proveedor_id) || null;
  if (!proveedor_id) throw new Error('Elegí el proveedor de la lista.');
  const proveedor = db.prepare('SELECT * FROM proveedores WHERE id = ?').get(proveedor_id);
  if (!proveedor) throw new Error('Proveedor no encontrado.');
  const descuento = Number(opciones.descuento) || 0;
  const iva = Number(opciones.iva) || 0;
  const margen = Number(opciones.margen);
  if (!Number.isFinite(margen) || margen <= -100) throw new Error('Elegí la forma de calcular el precio (el % sobre el costo).');
  const textoSinDescuento = normalizar(opciones.texto_sin_descuento);
  const crearNuevos = opciones.crear_nuevos !== false && opciones.crear_nuevos !== 'false' && opciones.crear_nuevos !== '0';
  const actualizarDescripcion = opciones.actualizar_descripcion === true || opciones.actualizar_descripcion === 'true' || opciones.actualizar_descripcion === '1';
  const desactivarFaltantes = opciones.desactivar_faltantes === true || opciones.desactivar_faltantes === 'true' || opciones.desactivar_faltantes === '1';
  // Código ya cargado con otro proveedor (mal cargado): pasarlo a este y
  // actualizarlo. Sin esta opción, esos no se tocan.
  const pasarOtroProveedor = opciones.pasar_otro_proveedor === true || opciones.pasar_otro_proveedor === 'true' || opciones.pasar_otro_proveedor === '1';

  // Familia de los productos nuevos: la elegida, o la más usada en los
  // productos de este proveedor.
  const familiaSugerida = db
    .prepare('SELECT familia_id, COUNT(*) AS n FROM productos WHERE proveedor_id = ? GROUP BY familia_id ORDER BY n DESC LIMIT 1')
    .get(proveedor_id);
  const familiaNuevosId = Number(opciones.familia_id) || (familiaSugerida && familiaSugerida.familia_id) || null;
  const familiaNuevos = familiaNuevosId ? db.prepare('SELECT * FROM familias WHERE id = ?').get(familiaNuevosId) : null;

  const existentes = new Map();
  db.prepare(
    `SELECT p.*, f.usa_mano_obra, f.usa_precio_rendicion, f.descuento_debito, f.descuento_efectivo, pr.nombre AS proveedor_nombre
     FROM productos p JOIN familias f ON f.id = p.familia_id LEFT JOIN proveedores pr ON pr.id = p.proveedor_id`
  )
    .all()
    .forEach((p) => existentes.set(claveCodigo(p.codigo), p));

  const preciosDe = (precioFinal, p) => {
    if (p.usa_precio_rendicion) return { precio_debito: precioFinal, precio_efectivo: precioFinal };
    if (p.usar_regla_automatica) return calcularPrecios(precioFinal, p);
    // Precios cargados a mano: se mueven en la misma proporción que el final.
    const ratio = p.precio_final ? precioFinal / p.precio_final : 1;
    return { precio_debito: roundUpTo100(p.precio_debito * ratio), precio_efectivo: roundUpTo100(p.precio_efectivo * ratio) };
  };

  const vistos = new Set();
  const filas = [];
  const datos = planilla.filas.slice(planilla.filaEncabezado + 1);
  datos.forEach((celdasFila, i) => {
    const celdas = celdasFila || [];
    const numeroFila = planilla.primeraFila + planilla.filaEncabezado + 2 + i;
    const codigo = String(celdas[col.codigo] ?? '').trim();
    const descripcion = String(celdas[col.descripcion] ?? '').trim();
    const precioLista = parsearPrecio(celdas[col.precio]);
    if (!codigo && !descripcion) return; // fila vacía o título
    const fila = { fila: numeroFila, codigo, descripcion, precio_lista: Number.isFinite(precioLista) ? precioLista : null };
    if (!codigo) {
      filas.push({ ...fila, estado: 'error', motivo: 'Sin código' });
      return;
    }
    if (!(precioLista > 0)) {
      filas.push({ ...fila, estado: 'error', motivo: 'Sin precio' });
      return;
    }
    const clave = claveCodigo(codigo);
    if (vistos.has(clave)) {
      filas.push({ ...fila, estado: 'repetido', motivo: 'El código ya apareció más arriba en la planilla' });
      return;
    }
    vistos.add(clave);
    const neto = !!textoSinDescuento && celdas.some((c) => normalizar(c).includes(textoSinDescuento));
    const descuentoFila = neto ? 0 : descuento;
    const costo = costoDesdePrecioInicio(precioLista, descuentoFila, iva);
    const precio_final = roundUpTo100(costo * (1 + margen / 100));
    const calculo = { ...fila, neto, descuento: descuentoFila, costo, precio_final };
    const actual = existentes.get(clave);
    if (!actual) {
      if (!familiaNuevos) {
        filas.push({ ...calculo, estado: 'error', motivo: 'Producto nuevo: elegí la familia para los productos nuevos' });
        return;
      }
      const precios = preciosDe(precio_final, { ...familiaNuevos, usar_regla_automatica: 1 });
      filas.push({ ...calculo, ...precios, estado: crearNuevos ? 'nuevo' : 'nuevo_omitido' });
      return;
    }
    if (actual.usa_mano_obra) {
      filas.push({ ...calculo, estado: 'omitido', motivo: 'Es un servicio (su precio sale de la mano de obra)' });
      return;
    }
    const deOtroProveedor = !!actual.proveedor_id && actual.proveedor_id !== proveedor_id;
    if (deOtroProveedor && !pasarOtroProveedor) {
      filas.push({ ...calculo, estado: 'otro_proveedor', motivo: `Ese código ya está cargado con el proveedor ${actual.proveedor_nombre || '(otro)'}: no se toca` });
      return;
    }
    const precios = preciosDe(precio_final, actual);
    const igual =
      Number(actual.costo) === costo &&
      Number(actual.precio_final) === precio_final &&
      Number(actual.precio_debito) === precios.precio_debito &&
      Number(actual.precio_efectivo) === precios.precio_efectivo &&
      Number(actual.precio_inicio) === precioLista &&
      Number(actual.descuento_inicio) === descuentoFila &&
      Number(actual.iva) === iva &&
      actual.proveedor_id === proveedor_id &&
      actual.activo === 1;
    filas.push({
      ...calculo,
      ...precios,
      id: actual.id,
      descripcion_actual: actual.descripcion,
      costo_actual: actual.costo,
      precio_final_actual: actual.precio_final,
      precio_debito_actual: actual.precio_debito,
      precio_efectivo_actual: actual.precio_efectivo,
      reactiva: actual.activo !== 1,
      proveedor_anterior: deOtroProveedor ? actual.proveedor_nombre || '(otro)' : null,
      estado: igual ? 'igual' : 'actualiza',
    });
  });

  // Productos de este proveedor (activos) que no vienen en la lista.
  const faltantes = db
    .prepare('SELECT id, codigo, descripcion, precio_final FROM productos WHERE proveedor_id = ? AND activo = 1 ORDER BY codigo')
    .all(proveedor_id)
    .filter((p) => !vistos.has(claveCodigo(p.codigo)));

  const cuenta = (estado) => filas.filter((f) => f.estado === estado).length;
  const resumen = {
    filas: filas.length,
    actualiza: cuenta('actualiza'),
    nuevo: cuenta('nuevo'),
    nuevo_omitido: cuenta('nuevo_omitido'),
    igual: cuenta('igual'),
    otro_proveedor: cuenta('otro_proveedor'),
    omitido: cuenta('omitido'),
    repetido: cuenta('repetido'),
    error: cuenta('error'),
    netos: filas.filter((f) => f.neto && ['actualiza', 'nuevo', 'igual'].includes(f.estado)).length,
    reactiva: filas.filter((f) => f.reactiva && f.estado === 'actualiza').length,
    cambia_proveedor: filas.filter((f) => f.proveedor_anterior && f.estado === 'actualiza').length,
    faltantes: faltantes.length,
    del_proveedor: db.prepare('SELECT COUNT(*) AS n FROM productos WHERE proveedor_id = ?').get(proveedor_id).n,
  };

  let aplicado = null;
  if (aplicar) {
    const update = db.prepare(
      `UPDATE productos SET costo = @costo, precio_final = @precio_final, precio_debito = @precio_debito, precio_efectivo = @precio_efectivo,
         precio_inicio = @precio_inicio, descuento_inicio = @descuento_inicio, iva = @iva, proveedor_id = @proveedor_id,
         descripcion = @descripcion, activo = 1, actualizado_en = datetime('now','localtime')
       WHERE id = @id`
    );
    const insert = db.prepare(
      `INSERT INTO productos (codigo, descripcion, familia_id, proveedor_id, costo, precio_final, precio_debito, precio_efectivo,
         usar_regla_automatica, precio_inicio, descuento_inicio, iva)
       VALUES (@codigo, @descripcion, @familia_id, @proveedor_id, @costo, @precio_final, @precio_debito, @precio_efectivo,
         1, @precio_inicio, @descuento_inicio, @iva)`
    );
    const desactivar = db.prepare('UPDATE productos SET activo = 0 WHERE id = ?');
    aplicado = { actualizados: 0, creados: 0, desactivados: 0 };
    const productoActual = db.prepare('SELECT * FROM productos WHERE id = ?');
    db.transaction(() => {
      // Se guarda cómo estaba cada producto, para poder deshacer.
      const loteId = lotes.crearLote('lista_proveedor', `Lista de ${proveedor.nombre}`);
      aplicado.lote_id = loteId;
      filas.forEach((f) => {
        const comun = {
          costo: f.costo,
          precio_final: f.precio_final,
          precio_debito: f.precio_debito,
          precio_efectivo: f.precio_efectivo,
          precio_inicio: f.precio_lista,
          descuento_inicio: f.descuento,
          iva,
          proveedor_id,
        };
        if (f.estado === 'actualiza') {
          lotes.registrar(loteId, f.id, 'actualizado', productoActual.get(f.id));
          update.run({ ...comun, id: f.id, descripcion: actualizarDescripcion && f.descripcion ? f.descripcion : f.descripcion_actual });
          aplicado.actualizados += 1;
        } else if (f.estado === 'nuevo') {
          const id = insert.run({ ...comun, codigo: f.codigo, descripcion: f.descripcion || f.codigo, familia_id: familiaNuevos.id }).lastInsertRowid;
          lotes.registrar(loteId, id, 'creado', null);
          aplicado.creados += 1;
        }
      });
      if (desactivarFaltantes) {
        faltantes.forEach((p) => {
          lotes.registrar(loteId, p.id, 'desactivado', productoActual.get(p.id));
          desactivar.run(p.id);
        });
        aplicado.desactivados = faltantes.length;
      }
      lotes.cambiarDescripcion(
        loteId,
        `Lista de ${proveedor.nombre}: ${aplicado.actualizados} actualizados, ${aplicado.creados} creados${aplicado.desactivados ? `, ${aplicado.desactivados} desactivados` : ''}`
      );
      lotes.podar();
    })();
  }

  return {
    hojas: planilla.hojas,
    hoja: planilla.hoja,
    filaEncabezado: planilla.filaEncabezado >= 0 ? planilla.primeraFila + planilla.filaEncabezado + 1 : null,
    encabezados: planilla.encabezados,
    columnas: col,
    familia_nuevos_id: familiaNuevos ? familiaNuevos.id : null,
    proveedor: proveedor.nombre,
    resumen,
    filas,
    faltantes,
    aplicado,
  };
}

module.exports = { procesar, parsearPrecio, leerPlanilla };
