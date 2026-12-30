const express = require('express');
const XLSX = require('xlsx');
const ventasService = require('../services/ventas.service');
const { emitVentaEvent } = require('../sockets');

const router = express.Router();

router.get('/', (req, res) => {
  const { fecha_desde, fecha_hasta, cliente_id, cliente, patente, cerrajero_id, estado, numero, dni, codigo, incluir_anuladas } = req.query;
  res.json(
    ventasService.listar({
      fecha_desde,
      fecha_hasta,
      cliente_id: cliente_id ? Number(cliente_id) : undefined,
      cliente,
      patente,
      cerrajero_id: cerrajero_id ? Number(cerrajero_id) : undefined,
      estado,
      numero,
      dni,
      codigo,
      incluir_anuladas,
    })
  );
});

// Total facturado con los mismos filtros que la búsqueda de arriba, para
// mostrar el monto total de la selección (no solo de las filas visibles en
// pantalla). Va antes de "/:id" para no ser tapada por esa ruta.
router.get('/total', (req, res) => {
  const { fecha_desde, fecha_hasta, cliente_id, cliente, patente, cerrajero_id, estado, numero, dni, codigo, incluir_anuladas } = req.query;
  res.json(
    ventasService.totalFacturado({
      fecha_desde,
      fecha_hasta,
      cliente_id: cliente_id ? Number(cliente_id) : undefined,
      cliente,
      patente,
      cerrajero_id: cerrajero_id ? Number(cerrajero_id) : undefined,
      estado,
      numero,
      dni,
      codigo,
      incluir_anuladas,
    })
  );
});

router.get('/exportar', (req, res) => {
  const { desde, hasta, cerrajero_id, codigo } = req.query;
  const filas = ventasService.exportarFilas({ desde, hasta, cerrajero_id: cerrajero_id ? Number(cerrajero_id) : undefined, codigo });
  const hoja = XLSX.utils.json_to_sheet(filas);
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Ventas');
  const buffer = XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
  const nombre = `ventas_${desde || 'inicio'}_a_${hasta || 'hoy'}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
  res.send(buffer);
});

router.get('/:id', (req, res) => {
  const venta = ventasService.obtener(Number(req.params.id));
  if (!venta) return res.status(404).json({ error: 'Venta no encontrada' });
  res.json(venta);
});

router.post('/', (req, res) => {
  try {
    const venta = ventasService.crear(req.body);
    emitVentaEvent('venta:nueva', venta);
    res.status(201).json(venta);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id', (req, res) => {
  try {
    const venta = ventasService.actualizar(Number(req.params.id), req.body);
    emitVentaEvent('venta:actualizada', venta);
    res.json(venta);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/cobrar', async (req, res) => {
  try {
    const venta = await ventasService.cobrar(Number(req.params.id), req.body);
    emitVentaEvent('venta:cobrada', venta);
    res.json(venta);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/facturar', async (req, res) => {
  try {
    const venta = await ventasService.facturarVentaExistente(Number(req.params.id), req.body);
    emitVentaEvent('venta:actualizada', venta);
    res.json(venta);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/nota-credito', async (req, res) => {
  try {
    const venta = await ventasService.emitirNotaCredito(Number(req.params.id), req.body);
    emitVentaEvent('venta:actualizada', venta);
    res.json(venta);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/anular', (req, res) => {
  try {
    const venta = ventasService.anular(Number(req.params.id), req.body);
    emitVentaEvent('venta:anulada', venta);
    res.json(venta);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/desanular', (req, res) => {
  try {
    const venta = ventasService.desanular(Number(req.params.id), req.body);
    emitVentaEvent('venta:actualizada', venta);
    res.json(venta);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  try {
    ventasService.borrarDefinitivo(Number(req.params.id));
    emitVentaEvent('venta:anulada', { id: Number(req.params.id) });
    res.status(204).end();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/enviar-caja', (req, res) => {
  try {
    const venta = ventasService.enviarACaja(Number(req.params.id));
    emitVentaEvent('venta:nueva', venta);
    res.json(venta);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/:id/qr-arca', async (req, res) => {
  try {
    res.json(await ventasService.qrArca(Number(req.params.id)));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id/pagos', (req, res) => {
  try {
    const venta = ventasService.cambiarFormaPago(Number(req.params.id), req.body);
    emitVentaEvent('venta:actualizada', venta);
    emitVentaEvent('caja:actualizada', { venta_id: venta.id });
    res.json(venta);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/items/:itemId/cerrajero', (req, res) => {
  const ok = ventasService.actualizarCerrajeroLinea(Number(req.params.itemId), req.body.cerrajero_id || null);
  if (!ok) return res.status(404).json({ error: 'Línea de venta no encontrada' });
  res.status(204).end();
});

module.exports = router;
