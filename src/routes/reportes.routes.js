const express = require('express');
const XLSX = require('xlsx');
const reportesService = require('../services/reportes.service');
const cajaService = require('../services/caja.service');

const router = express.Router();

router.get('/dashboard', (req, res) => {
  const { anio, mes, desde, hasta, tipo_egreso, forma_pago } = req.query;
  res.json(reportesService.dashboard({ anio, mes, desde, hasta, tipo_egreso, forma_pago }));
});

router.get('/anios-disponibles', (req, res) => {
  res.json(reportesService.aniosDisponibles());
});

router.get('/consulta', (req, res) => {
  const { producto_id, familia_id, anio, mes, desde, hasta } = req.query;
  if (producto_id) {
    return res.json({ tipo: 'producto', ...reportesService.consultaProducto({ producto_id: Number(producto_id), anio, mes, desde, hasta }) });
  }
  if (familia_id) {
    return res.json({ tipo: 'familia', ...reportesService.consultaFamilia({ familia_id: Number(familia_id), anio, mes, desde, hasta }) });
  }
  res.status(400).json({ error: 'Debés indicar un producto o una familia' });
});

router.get('/consulta/exportar', (req, res) => {
  const { producto_id, familia_id, anio, mes, desde, hasta } = req.query;
  if (!producto_id && !familia_id) return res.status(400).json({ error: 'Debés indicar un producto o una familia' });
  try {
    const { nombre, periodo, filas } = reportesService.exportarFilasConsulta({
      producto_id: producto_id ? Number(producto_id) : null,
      familia_id: familia_id ? Number(familia_id) : null,
      anio,
      mes,
      desde,
      hasta,
    });
    const hoja = XLSX.utils.json_to_sheet(filas);
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, 'Ranking');
    const buffer = XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
    const archivo = `ranking_${nombre}_${periodo}`.replace(/[^\w\-áéíóúñÁÉÍÓÚÑ]+/g, '_') + '.xlsx';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="ranking.xlsx"; filename*=UTF-8''${encodeURIComponent(archivo)}`);
    res.send(buffer);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/resumen-ventas', (req, res) => {
  const { desde, hasta } = req.query;
  res.json(reportesService.resumenVentas({ desde, hasta }));
});

router.get('/servicios-por-mes', (req, res) => {
  const excluir = String(req.query.excluir || '').split(',').filter(Boolean).map(Number);
  res.json(reportesService.serviciosPorMes({ meses: req.query.meses, excluir }));
});

router.get('/ventas-por-mes', (req, res) => {
  res.json(reportesService.ventasPorMes({ meses: req.query.meses }));
});

router.get('/productos-vs-servicios', (req, res) => {
  const { desde, hasta } = req.query;
  res.json(reportesService.productosVsServicios({ desde, hasta }));
});

router.get('/ventas-por-familia', (req, res) => {
  const { desde, hasta, familias } = req.query;
  res.json(reportesService.ventasPorFamilia({ desde, hasta, familia_ids: String(familias || '').split(',').filter(Boolean) }));
});

router.get('/exportar-productos-vendidos', (req, res) => {
  const { desde, hasta } = req.query;
  const filas = reportesService.exportarFilasProductosVendidos({ desde, hasta });
  const hoja = XLSX.utils.json_to_sheet(filas);
  hoja['!cols'] = [{ wch: 16 }, { wch: 55 }, { wch: 24 }, { wch: 18 }, { wch: 18 }, { wch: 13 }];
  // Filtros en los títulos, sin incluir la fila del TOTAL.
  hoja['!autofilter'] = { ref: `A1:F${Math.max(1, filas.length)}` };
  // Miles separados en unidades (D) e importe (E).
  filas.forEach((_, i) => {
    hoja[`D${i + 2}`].z = '#,##0.##';
    hoja[`E${i + 2}`].z = '#,##0';
  });
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Productos vendidos');
  const buffer = XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
  // Las fechas vienen de la URL: en el nombre solo números y guiones.
  const limpia = (f, vacio) => String(f || '').replace(/[^\d-]/g, '') || vacio;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="productos_vendidos_${limpia(desde, 'inicio')}_a_${limpia(hasta, 'hoy')}.xlsx"`);
  res.send(buffer);
});

router.get('/gastos-de-categoria', (req, res) => {
  const { desde, hasta, tipo } = req.query;
  if (!tipo) return res.status(400).json({ error: 'Falta la categoría' });
  res.json(reportesService.gastosDeCategoria({ desde, hasta, tipo }));
});

router.get('/resumen-gastos', (req, res) => {
  const { desde, hasta } = req.query;
  res.json(reportesService.resumenGastos({ desde, hasta }));
});

router.get('/exportar-gastos', (req, res) => {
  const { desde, hasta } = req.query;
  const filas = reportesService.exportarFilasGastos({ desde, hasta });
  const hoja = XLSX.utils.json_to_sheet(filas);
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Gastos');
  const buffer = XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
  const nombre = `gastos_${desde || 'inicio'}_a_${hasta || 'hoy'}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
  res.send(buffer);
});

router.post('/gasto-manual', (req, res) => {
  try {
    const turno = cajaService.agregarGastoRapido(req.body);
    res.status(201).json(turno);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
