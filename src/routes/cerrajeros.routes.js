const express = require('express');
const db = require('../db');

const router = express.Router();

// Un nombre por renglón, sin espacios de más ni renglones vacíos.
const limpiarFirmantes = (texto) =>
  String(texto || '')
    .split('\n')
    .map((n) => n.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .join('\n');

router.get('/', (req, res) => {
  const { todos } = req.query;
  const sql = todos === '1' ? 'SELECT * FROM cerrajeros ORDER BY nombre' : 'SELECT * FROM cerrajeros WHERE activo = 1 ORDER BY nombre';
  res.json(db.prepare(sql).all());
});

router.post('/', (req, res) => {
  const { nombre, porcentaje_rendicion, porcentaje_urgencia, aporte_fijo, estacionamiento_fijo, cable_fijo, cable_desde, cable_dias, descuento_tarjeta_credito, pago_manual, valor_hora, firmantes } = req.body;
  if (!nombre || !nombre.trim()) {
    return res.status(400).json({ error: 'El nombre es obligatorio' });
  }
  const info = db
    .prepare(
      `INSERT INTO cerrajeros (nombre, porcentaje_rendicion, porcentaje_urgencia, aporte_fijo, estacionamiento_fijo, cable_fijo, cable_desde, cable_dias, descuento_tarjeta_credito, pago_manual, valor_hora, firmantes)
       VALUES (@nombre, @porcentaje_rendicion, @porcentaje_urgencia, @aporte_fijo, @estacionamiento_fijo, @cable_fijo, @cable_desde, @cable_dias, @descuento_tarjeta_credito, @pago_manual, @valor_hora, @firmantes)`
    )
    .run({
      nombre: nombre.trim(),
      porcentaje_rendicion: porcentaje_rendicion != null ? Number(porcentaje_rendicion) : 30,
      porcentaje_urgencia: Number(porcentaje_urgencia) || 0,
      aporte_fijo: Number(aporte_fijo) || 0,
      estacionamiento_fijo: Number(estacionamiento_fijo) || 0,
      cable_fijo: Number(cable_fijo) || 0,
      cable_desde: cable_desde || null,
      cable_dias: cable_dias != null ? Number(cable_dias) || 0 : 20,
      descuento_tarjeta_credito: Number(descuento_tarjeta_credito) || 0,
      pago_manual: pago_manual ? 1 : 0,
      valor_hora: Number(valor_hora) || 0,
      firmantes: limpiarFirmantes(firmantes),
    });
  res.status(201).json(db.prepare('SELECT * FROM cerrajeros WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const cerrajero = db.prepare('SELECT * FROM cerrajeros WHERE id = ?').get(id);
  if (!cerrajero) return res.status(404).json({ error: 'Cerrajero no encontrado' });

  const { nombre, porcentaje_rendicion, porcentaje_urgencia, aporte_fijo, estacionamiento_fijo, cable_fijo, cable_desde, cable_dias, descuento_tarjeta_credito, pago_manual, valor_hora, firmantes, activo } = req.body;
  db.prepare(
    `UPDATE cerrajeros SET
       nombre = @nombre, porcentaje_rendicion = @porcentaje_rendicion, porcentaje_urgencia = @porcentaje_urgencia,
       aporte_fijo = @aporte_fijo, estacionamiento_fijo = @estacionamiento_fijo,
       cable_fijo = @cable_fijo, cable_desde = @cable_desde, cable_dias = @cable_dias,
       descuento_tarjeta_credito = @descuento_tarjeta_credito, pago_manual = @pago_manual, valor_hora = @valor_hora,
       firmantes = @firmantes, activo = @activo
     WHERE id = @id`
  ).run({
    id,
    nombre: (nombre ?? cerrajero.nombre).trim(),
    porcentaje_rendicion: porcentaje_rendicion != null ? Number(porcentaje_rendicion) : cerrajero.porcentaje_rendicion,
    porcentaje_urgencia: porcentaje_urgencia != null ? Number(porcentaje_urgencia) : cerrajero.porcentaje_urgencia,
    aporte_fijo: aporte_fijo != null ? Number(aporte_fijo) : cerrajero.aporte_fijo,
    estacionamiento_fijo: estacionamiento_fijo != null ? Number(estacionamiento_fijo) : cerrajero.estacionamiento_fijo,
    cable_fijo: cable_fijo != null ? Number(cable_fijo) : cerrajero.cable_fijo,
    cable_desde: cable_desde !== undefined ? cable_desde || null : cerrajero.cable_desde,
    cable_dias: cable_dias != null ? Number(cable_dias) || 0 : cerrajero.cable_dias,
    descuento_tarjeta_credito:
      descuento_tarjeta_credito != null ? Number(descuento_tarjeta_credito) : cerrajero.descuento_tarjeta_credito,
    pago_manual: pago_manual != null ? (pago_manual ? 1 : 0) : cerrajero.pago_manual,
    valor_hora: valor_hora != null ? Number(valor_hora) || 0 : cerrajero.valor_hora,
    firmantes: firmantes != null ? limpiarFirmantes(firmantes) : cerrajero.firmantes,
    activo: activo != null ? (activo ? 1 : 0) : cerrajero.activo,
  });
  res.json(db.prepare('SELECT * FROM cerrajeros WHERE id = ?').get(id));
});

module.exports = router;
