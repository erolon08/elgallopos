// "Deshacer" de los cambios de precios en tanda (importar la lista de un
// proveedor, Actualizar precios masivo). Antes de tocar cada producto se
// guarda cómo estaba (un "lote"); deshacer el último lote lo deja todo como
// antes: precios, costo, precio de inicio, proveedor, descripción y si
// estaba activo. Los productos que el lote creó se borran (o se
// desactivan, si mientras tanto ya se usaron en una venta, compra, etc.).
//
// Solo se puede deshacer el último lote que no se deshizo: si dos tandas
// tocaron el mismo producto, deshacer la vieja pisaría la nueva.
const db = require('../db');

const CAMPOS = ['costo', 'precio_final', 'precio_debito', 'precio_efectivo', 'precio_inicio', 'descuento_inicio', 'iva', 'proveedor_id', 'descripcion', 'activo'];
const LOTES_GUARDADOS = 20; // de los más viejos se borra el detalle

function crearLote(tipo, descripcion) {
  return db.prepare('INSERT INTO precios_lotes (tipo, descripcion) VALUES (?, ?)').run(tipo, descripcion).lastInsertRowid;
}

function cambiarDescripcion(loteId, descripcion) {
  db.prepare('UPDATE precios_lotes SET descripcion = ? WHERE id = ?').run(descripcion, loteId);
}

// accion: 'actualizado' | 'desactivado' (antes = la fila del producto tal
// como estaba) o 'creado' (antes = null).
function registrar(loteId, productoId, accion, antes) {
  const guardado = antes ? JSON.stringify(Object.fromEntries(CAMPOS.map((c) => [c, antes[c] ?? null]))) : null;
  db.prepare('INSERT INTO precios_lotes_detalle (lote_id, producto_id, accion, antes) VALUES (?, ?, ?, ?)').run(loteId, productoId, accion, guardado);
}

// Deja el detalle solo de los últimos lotes (el resto ya no se puede deshacer).
function podar() {
  const viejos = db
    .prepare('SELECT id FROM precios_lotes ORDER BY id DESC LIMIT -1 OFFSET ?')
    .all(LOTES_GUARDADOS)
    .map((l) => l.id);
  if (!viejos.length) return;
  const borrarDetalle = db.prepare('DELETE FROM precios_lotes_detalle WHERE lote_id = ?');
  const marcar = db.prepare("UPDATE precios_lotes SET deshecho_en = COALESCE(deshecho_en, 'vencido') WHERE id = ?");
  viejos.forEach((id) => {
    borrarDetalle.run(id);
    marcar.run(id);
  });
}

function resumenLote(lote) {
  if (!lote) return null;
  const cuenta = (accion) => db.prepare('SELECT COUNT(*) AS n FROM precios_lotes_detalle WHERE lote_id = ? AND accion = ?').get(lote.id, accion).n;
  return { ...lote, actualizados: cuenta('actualizado'), creados: cuenta('creado'), desactivados: cuenta('desactivado') };
}

// El último lote que todavía se puede deshacer (o null). Deshecho uno, el
// anterior queda disponible: se puede ir volviendo de a uno.
function ultimo() {
  const lote = db.prepare('SELECT * FROM precios_lotes WHERE deshecho_en IS NULL ORDER BY id DESC LIMIT 1').get();
  if (!lote) return null;
  const r = resumenLote(lote);
  return r.actualizados + r.creados + r.desactivados > 0 ? r : null;
}

const deshacer = db.transaction((loteId) => {
  const lote = db.prepare('SELECT * FROM precios_lotes WHERE id = ?').get(loteId);
  if (!lote) throw new Error('No se encontró ese cambio de precios.');
  if (lote.deshecho_en) throw new Error('Ese cambio de precios ya se deshizo.');
  const posterior = db.prepare('SELECT id FROM precios_lotes WHERE id > ? AND deshecho_en IS NULL').get(loteId);
  if (posterior) throw new Error('Después de este hubo otro cambio de precios en tanda: primero hay que deshacer ese.');

  const sets = CAMPOS.map((c) => `${c} = @${c}`).join(', ');
  const restaurar = db.prepare(`UPDATE productos SET ${sets}, actualizado_en = datetime('now','localtime') WHERE id = @id`);
  const borrar = db.prepare('DELETE FROM productos WHERE id = ?');
  const desactivar = db.prepare("UPDATE productos SET activo = 0, actualizado_en = datetime('now','localtime') WHERE id = ?");
  const r = { restaurados: 0, borrados: 0, desactivados: 0 };
  db.prepare('SELECT * FROM precios_lotes_detalle WHERE lote_id = ? ORDER BY id DESC')
    .all(loteId)
    .forEach((d) => {
      if (d.accion === 'creado') {
        // Si ya se usó (venta, compra, stock, presupuesto) no se puede
        // borrar sin romper ese historial: se desactiva.
        try {
          borrar.run(d.producto_id);
          r.borrados += 1;
        } catch {
          desactivar.run(d.producto_id);
          r.desactivados += 1;
        }
        return;
      }
      const antes = JSON.parse(d.antes || '{}');
      const existe = db.prepare('SELECT 1 FROM productos WHERE id = ?').get(d.producto_id);
      if (!existe) return;
      restaurar.run({ id: d.producto_id, ...Object.fromEntries(CAMPOS.map((c) => [c, antes[c] ?? null])) });
      r.restaurados += 1;
    });
  db.prepare("UPDATE precios_lotes SET deshecho_en = datetime('now','localtime') WHERE id = ?").run(loteId);
  return { ...r, descripcion: lote.descripcion };
});

module.exports = { crearLote, cambiarDescripcion, registrar, podar, ultimo, deshacer };
