const express = require('express');
const db = require('../db');
const proveedoresService = require('../services/proveedores.service');

const router = express.Router();

// Listado con cuántos productos y compras tiene cada uno (ventana Proveedores).
router.get('/uso', (req, res) => {
  res.json(proveedoresService.listarConUso());
});

// Unir dos repetidos: pasa todo de "desde" a "hacia" y borra "desde".
router.post('/unir', (req, res) => {
  try {
    res.json(proveedoresService.unir(Number(req.body.desde_id), Number(req.body.hacia_id)));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id', (req, res) => {
  try {
    proveedoresService.renombrar(Number(req.params.id), req.body.nombre);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  try {
    proveedoresService.borrar(Number(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/', (req, res) => {
  res.json(db.prepare('SELECT * FROM proveedores WHERE activo = 1 ORDER BY nombre').all());
});

router.post('/', (req, res) => {
  const { nombre } = req.body;
  if (!nombre || !nombre.trim()) {
    return res.status(400).json({ error: 'El nombre es obligatorio' });
  }
  try {
    const info = db.prepare('INSERT INTO proveedores (nombre) VALUES (?)').run(nombre.trim());
    res.status(201).json(db.prepare('SELECT * FROM proveedores WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'Ya existe un proveedor con ese nombre' });
    }
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
