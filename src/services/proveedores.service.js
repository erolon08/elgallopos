// Proveedores: listado con cuántos productos y compras tiene cada uno,
// cambiar el nombre, unir dos repetidos (ej. "BRONZEN" y "BRONZEN S.A") y
// borrar uno que quedó sin productos ni compras.
const db = require('../db');

function listarConUso() {
  return db
    .prepare(
      `SELECT pr.*,
              (SELECT COUNT(*) FROM productos p WHERE p.proveedor_id = pr.id AND p.activo = 1) AS productos,
              (SELECT COUNT(*) FROM productos p WHERE p.proveedor_id = pr.id AND p.activo = 0) AS productos_inactivos,
              (SELECT COUNT(*) FROM compras c WHERE c.proveedor_id = pr.id) AS compras
       FROM proveedores pr
       WHERE pr.activo = 1
       ORDER BY pr.nombre COLLATE NOCASE`
    )
    .all();
}

function renombrar(id, nombre) {
  const limpio = String(nombre || '').trim();
  if (!limpio) throw new Error('El nombre no puede quedar vacío.');
  const otro = db.prepare('SELECT id FROM proveedores WHERE nombre = ? COLLATE NOCASE AND id != ?').get(limpio, id);
  if (otro) throw new Error(`Ya hay otro proveedor que se llama "${limpio}": si es el mismo, unilos.`);
  const info = db.prepare('UPDATE proveedores SET nombre = ? WHERE id = ?').run(limpio, id);
  if (!info.changes) throw new Error('Proveedor no encontrado.');
}

// Pasa todo lo del proveedor "desde" al proveedor "hacia" (productos,
// activos e inactivos, y compras) y borra "desde". El "deshacer" de los
// cambios de precios en tanda guarda el proveedor de cada producto: ahí
// también se cambia, para que deshacer no apunte a un proveedor borrado.
const unir = db.transaction((desdeId, haciaId) => {
  if (!desdeId || !haciaId || desdeId === haciaId) throw new Error('Elegí dos proveedores distintos.');
  const desde = db.prepare('SELECT * FROM proveedores WHERE id = ?').get(desdeId);
  const hacia = db.prepare('SELECT * FROM proveedores WHERE id = ?').get(haciaId);
  if (!desde || !hacia) throw new Error('Proveedor no encontrado.');
  const productos = db.prepare("UPDATE productos SET proveedor_id = ?, actualizado_en = datetime('now','localtime') WHERE proveedor_id = ?").run(haciaId, desdeId).changes;
  const compras = db.prepare('UPDATE compras SET proveedor_id = ? WHERE proveedor_id = ?').run(haciaId, desdeId).changes;
  db.prepare(
    `UPDATE precios_lotes_detalle SET antes = json_set(antes, '$.proveedor_id', ?)
     WHERE antes IS NOT NULL AND json_extract(antes, '$.proveedor_id') = ?`
  ).run(haciaId, desdeId);
  db.prepare('DELETE FROM proveedores WHERE id = ?').run(desdeId);
  return { productos, compras, desde: desde.nombre, hacia: hacia.nombre };
});

function borrar(id) {
  const p = listarConUso().find((x) => x.id === id);
  if (!p) throw new Error('Proveedor no encontrado.');
  if (p.productos || p.productos_inactivos || p.compras) {
    throw new Error(`"${p.nombre}" todavía tiene productos o compras: para sacarlo, unilo con el proveedor que corresponda.`);
  }
  db.prepare('DELETE FROM proveedores WHERE id = ?').run(id);
}

module.exports = { listarConUso, renombrar, unir, borrar };
