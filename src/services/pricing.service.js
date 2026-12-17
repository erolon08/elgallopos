// Reglas de precio automáticas (sección 4.7 del documento maestro).
// Débito/Transferencia y Efectivo se calculan a partir del Precio Final
// aplicando el descuento de la familia, con redondeo hacia arriba a
// múltiplos de $100 (mismo criterio que la rendición de cerrajeros).

// Primero a centavos: sin eso, errores de punto flotante (25000 × 1,1 =
// 27500,000000000004) subían $100 de más.
function roundUpTo100(value) {
  return Math.ceil(Math.round(value * 100) / 10000) * 100;
}

function calcularPrecios(precioFinal, familia) {
  const debito = roundUpTo100(precioFinal * (1 - familia.descuento_debito / 100));
  const efectivo = roundUpTo100(precioFinal * (1 - familia.descuento_efectivo / 100));
  return { precio_debito: debito, precio_efectivo: efectivo };
}

// Servicios (familia con usa_mano_obra=1): el precio final no es un dato de
// catálogo, se calcula en el momento de la venta a partir de la mano de obra
// del trabajo, aplicando en cadena los recargos propios de ese código de
// servicio (ej. "11,21" o "11,21,18" para servicios de codificados).
function parsearRecargos(recargosStr) {
  if (!recargosStr) return [];
  return String(recargosStr)
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n !== 0);
}

function calcularPrecioFinalServicio(montoManoObra, recargosStr) {
  const recargos = parsearRecargos(recargosStr);
  const factor = recargos.reduce((acc, pct) => acc * (1 + pct / 100), 1);
  return roundUpTo100((Number(montoManoObra) || 0) * factor);
}

// Costo armado desde el precio de inicio (lista del proveedor): primero se
// le resta el descuento y después se le suma el IVA. Ej: $10.000 − 23% =
// $7.700, + 25% = $9.625. Es un costo, no un precio al público: se redondea
// al peso, no a $100.
function costoDesdePrecioInicio(precioInicio, descuentoPct, ivaPct) {
  return Math.round(Math.round((Number(precioInicio) || 0) * (1 - (Number(descuentoPct) || 0) / 100) * (1 + (Number(ivaPct) || 0) / 100) * 100) / 100);
}

// Lo inverso: qué precio de inicio da ese costo con ese descuento e IVA
// (para que el precio de inicio acompañe cuando el costo se recalcula en
// una actualización masiva). null si no se puede (descuento del 100%).
function precioInicioDesdeCosto(costo, descuentoPct, ivaPct) {
  const factor = (1 - (Number(descuentoPct) || 0) / 100) * (1 + (Number(ivaPct) || 0) / 100);
  if (!(factor > 0)) return null;
  return Math.round(((Number(costo) || 0) / factor) * 100) / 100;
}

module.exports = { roundUpTo100, calcularPrecios, parsearRecargos, calcularPrecioFinalServicio, costoDesdePrecioInicio, precioInicioDesdeCosto };
