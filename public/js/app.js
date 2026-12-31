const titles = {
  dashboard: 'Dashboard', productos: 'Productos', familias: 'Familias', stock: 'Stock', compras: 'Sugerencia de compra', clientes: 'Clientes',
  cuentacorriente: 'Cuenta Corriente',
  venta: 'Venta', direcciones: 'Agenda de direcciones', pendientes: 'Pendientes', ventas: 'Ventas', presupuestos: 'Presupuestos', 'ticket-screen': 'Ticket',
  rendicion: 'Rendición cerrajeros',
  caja: 'Caja y turnos', ranking: 'Ranking', resumen: 'Resumen', configuracion: 'Configuración',
  recuperarCierre: 'Recuperar cierre',
};

// ============================================================
// TEMA DE COLORES
// ============================================================
function aplicarTema(tema) {
  document.documentElement.setAttribute('data-theme', tema);
  document.querySelectorAll('.theme-swatch').forEach((b) => b.classList.toggle('active', b.dataset.theme === tema));
  localStorage.setItem('gallo_theme', tema);
}
document.querySelectorAll('.theme-swatch').forEach((b) => b.addEventListener('click', () => aplicarTema(b.dataset.theme)));
aplicarTema(localStorage.getItem('gallo_theme') || 'rojo');

document.querySelectorAll('.nav button[data-screen]').forEach((b) =>
  b.addEventListener('click', () => showScreen(b.dataset.screen))
);

let ultimaPantallaAntesDelTicket = 'venta';

// Configuración → "Usar en el celular": un QR por cada dirección de esta PC
// a la que puede llegar un celular (Tailscale primero, después el WiFi).
async function cargarAccesoCelular() {
  const cont = document.getElementById('accesoCelular');
  let lista = [];
  try {
    const res = await fetch('/api/sistema/acceso-celular');
    if (res.ok) lista = await res.json();
  } catch {
    // sin conexión: queda el aviso de abajo
  }
  const tarjetas = lista.map((d) => `
    <div>
      <b>${d.tipo === 'tailscale' ? '🌎 Desde cualquier lado' : '📶 Con el WiFi del local'}</b>
      <img src="${d.qr}" alt="Código QR de ${escapeHtml(d.url)}">
      <div class="small" style="word-break:break-all">${escapeHtml(d.url)}</div>
      <div class="small" style="margin-top:4px">${d.tipo === 'tailscale' ? 'El celular tiene que tener Tailscale instalado y conectado.' : 'El celular tiene que estar conectado al WiFi del local.'}</div>
    </div>`);
  if (!lista.some((d) => d.tipo === 'tailscale')) {
    tarjetas.unshift('<div><b>🌎 Desde cualquier lado</b><p class="small">En la PC donde corre el sistema no se encontró Tailscale conectado. Fijate que el ícono al lado del reloj diga "Connected" y volvé a entrar a esta pantalla.</p></div>');
  }
  cont.innerHTML = tarjetas.join('');
}

// Menú lateral en el celular: escondido, se abre con ☰ (en la PC está
// siempre a la vista y esto no hace nada: ver styles.css, "Celular").
function abrirMenuCelular() {
  document.body.classList.add('menu-abierto');
}
function cerrarMenuCelular() {
  document.body.classList.remove('menu-abierto');
}

function showScreen(id) {
  cerrarMenuCelular();
  const actualActiva = document.querySelector('.screen.active');
  if (actualActiva && actualActiva.id !== 'ticket-screen' && id === 'ticket-screen') {
    ultimaPantallaAntesDelTicket = actualActiva.id;
  }
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  document.querySelectorAll('.nav button[data-screen]').forEach((b) =>
    b.classList.toggle('active', b.dataset.screen === id)
  );
  document.getElementById('screenTitle').textContent = titles[id] || id;
  document.querySelector('.main').classList.toggle('venta-compacta', id === 'venta');
  if (id === 'dashboard') cargarDashboard();
  if (id === 'ranking') cargarRanking();
  if (id === 'configuracion') { cargarCerrajerosAdmin(); cargarConfiguracion(); cargarUsuariosClaves(); cargarBackupEstado(); cargarAccesoCelular(); }
  if (id === 'productos') cargarProductos();
  if (id === 'familias') cargarFamiliasTabla();
  if (id === 'clientes') cargarClientes();
  if (id === 'direcciones') cargarDirecciones();
  if (id === 'pendientes') cargarPendientes();
  if (id === 'ventas') cargarVentasHistorial();
  if (id === 'presupuestos') cargarPresupuestos();
  if (id === 'rendicion') { cargarCerrajerosAdmin(); cargarRendiciones(); }
  if (id === 'caja') cargarCaja();
  if (id === 'compras') cargarCompras();
  if (id === 'cuentacorriente') cargarCcDeudas();
  if (id === 'resumen') inicializarResumen();
  if (id === 'venta') { actualizarHintVenta(); cargarBotoneraVenta(); ajustarAltoVenta(); }
}

function ajustarAltoVenta() {
  const shell = document.getElementById('ventaShell');
  if (!shell) return;
  const top = shell.getBoundingClientRect().top;
  shell.style.height = Math.max(300, window.innerHeight - top - 20) + 'px';
}
window.addEventListener('resize', () => {
  if (document.getElementById('venta').classList.contains('active')) ajustarAltoVenta();
});

const money = new Intl.NumberFormat('es-AR');
// ARCA devuelve las fechas del CAE como "AAAAMMDD" (ej. "20260811"); esto
// las pasa a "11/08/2026" para mostrarlas en el ticket.
function formatFechaAfip(aaaammdd) {
  const s = String(aaaammdd || '');
  if (s.length !== 8) return s;
  return `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}`;
}
// Primero a centavos (ver roundUpTo100 en pricing.service.js).
function roundUpTo100(v) {
  return Math.ceil(Math.round(v * 100) / 10000) * 100;
}
// Costo armado desde el precio de inicio: − descuento, + IVA, redondeado al
// peso (ver costoDesdePrecioInicio en pricing.service.js).
function costoDesdePrecioInicio(precioInicio, descuentoPct, ivaPct) {
  return Math.round(Math.round((Number(precioInicio) || 0) * (1 - (Number(descuentoPct) || 0) / 100) * (1 + (Number(ivaPct) || 0) / 100) * 100) / 100);
}

const ESTADO_LABEL = {
  correcto: { text: 'Correcto', cls: 's-ok' },
  reponer: { text: 'Reponer', cls: 's-bad' },
  sin_stock: { text: 'Sin stock', cls: 's-bad' },
};

let ajusteProductoId = null;
let familiasCache = [];
let proveedoresCache = [];

function populateSelect(select, items, { placeholder } = {}) {
  const previous = select.value;
  select.innerHTML = '';
  if (placeholder) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = placeholder;
    select.appendChild(opt);
  }
  items.forEach((it) => {
    const opt = document.createElement('option');
    opt.value = it.id;
    opt.textContent = it.nombre;
    select.appendChild(opt);
  });
  if ([...select.options].some((o) => o.value === previous)) select.value = previous;
}

async function cargarFamiliasGlobal() {
  const res = await fetch('/api/familias?soloActivas=true');
  familiasCache = await res.json();
  populateSelect(document.getElementById('stockFamilia'), familiasCache, { placeholder: 'Todas' });
  populateSelect(document.getElementById('comprasFamilia'), familiasCache, { placeholder: 'Todas' });
  populateSelect(document.getElementById('prodFamilia'), familiasCache, { placeholder: 'Todas' });
  populateSelect(document.getElementById('prodFamiliaSel'), familiasCache);
  populateSelect(document.getElementById('rkFamiliaId'), familiasCache, { placeholder: 'Elegir familia' });
  populateSelect(document.getElementById('masPrecFamilia'), familiasCache, { placeholder: 'Todas' });
  renderResFamLista();
}

async function cargarProveedoresGlobal() {
  const res = await fetch('/api/proveedores');
  proveedoresCache = await res.json();
  populateSelect(document.getElementById('prodProveedor'), proveedoresCache, { placeholder: 'Todos' });
  populateSelect(document.getElementById('masPrecProveedor'), proveedoresCache, { placeholder: 'Todos' });

  const modalSel = document.getElementById('prodProveedorSel');
  const previous = modalSel.value;
  modalSel.innerHTML = '<option value="">Sin proveedor</option>';
  proveedoresCache.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.nombre;
    modalSel.appendChild(opt);
  });
  const nuevoOpt = document.createElement('option');
  nuevoOpt.value = '__nuevo__';
  nuevoOpt.textContent = '+ Nuevo proveedor...';
  modalSel.appendChild(nuevoOpt);
  if ([...modalSel.options].some((o) => o.value === previous)) modalSel.value = previous;
}

// ============================================================
// STOCK
// ============================================================
async function cargarStock() {
  const q = document.getElementById('stockSearch').value.trim();
  const familia_id = document.getElementById('stockFamilia').value;
  const soloBajoMinimo = document.getElementById('stockSoloBajoMinimo').checked;

  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (familia_id) params.set('familia_id', familia_id);
  if (soloBajoMinimo) params.set('soloBajoMinimo', 'true');

  const res = await fetch('/api/stock?' + params.toString());
  const rows = await res.json();
  renderStock(rows);
}

function renderStock(rows) {
  const tbody = document.getElementById('stockBody');
  tbody.innerHTML = '';
  rows.forEach((r) => tbody.appendChild(filaStock(r)));
}

function filaStock(r) {
  const tr = document.createElement('tr');
  tr.dataset.productoId = r.id;
  const estado = ESTADO_LABEL[r.estado] || ESTADO_LABEL.correcto;
  tr.innerHTML = `
    <td>${r.codigo}</td>
    <td>${r.descripcion}</td>
    <td>${r.familia}</td>
    <td class="celda-actual">${money.format(r.stock_actual)}</td>
    <td>${money.format(r.stock_minimo)}</td>
    <td class="celda-estado"><span class="status ${estado.cls}">${estado.text}</span></td>
    <td>
      <button class="btn light" onclick="openAjuste(${r.id}, '${r.descripcion.replace(/'/g, "\\'")}')">Ajustar</button>
      <button class="btn outline" onclick="abrirHistorialStock(${r.id}, '${r.descripcion.replace(/'/g, "\\'")}')">Historial</button>
    </td>
  `;
  return tr;
}

// ============================================================
// COMPRAS — sugerencia (vendido en el último mes + poco stock hoy)
// ============================================================
async function cargarCompras() {
  const familia_id = document.getElementById('comprasFamilia').value;
  const stock_maximo = document.getElementById('comprasStockMaximo').value;

  const params = new URLSearchParams();
  if (familia_id) params.set('familia_id', familia_id);
  if (stock_maximo !== '') params.set('stock_maximo', stock_maximo);

  const res = await fetch('/api/stock/sugerencia-compra?' + params.toString());
  const rows = await res.json();
  const tbody = document.getElementById('comprasBody');
  tbody.innerHTML = '';
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--muted)">No hay productos que se hayan vendido en el último mes con ese stock.</td></tr>';
    return;
  }
  rows.forEach((r) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${r.codigo}</td>
      <td>${r.descripcion}</td>
      <td>${r.familia}</td>
      <td>${r.proveedor || '—'}</td>
      <td>${money.format(r.vendidas_mes)}</td>
      <td class="celda-actual">${money.format(r.stock_actual)}</td>
      <td><b>${money.format(r.sugerido)}</b></td>
    `;
    tbody.appendChild(tr);
  });
}
document.getElementById('btnBuscarCompras').addEventListener('click', cargarCompras);
document.getElementById('comprasFamilia').addEventListener('change', cargarCompras);
document.getElementById('comprasStockMaximo').addEventListener('change', cargarCompras);

function openAjuste(producto_id, descripcion) {
  ajusteProductoId = producto_id;
  document.getElementById('ajusteTitulo').textContent = 'Ajuste de stock — ' + descripcion;
  document.getElementById('ajusteCantidad').value = '';
  document.getElementById('ajusteMotivo').value = '';
  document.getElementById('ajusteModal').classList.add('open');
}

function closeAjuste() {
  document.getElementById('ajusteModal').classList.remove('open');
  ajusteProductoId = null;
}

let historialStockProductoId = null;
const TIPO_MOVIMIENTO_STOCK_LABEL = { venta: 'Venta', compra: 'Compra', ajuste: 'Ajuste', nota_credito: 'Nota de crédito' };

function abrirHistorialStock(producto_id, descripcion) {
  historialStockProductoId = producto_id;
  document.getElementById('historialStockTitulo').textContent = 'Historial de stock: ' + descripcion;
  document.getElementById('historialStockDesde').value = '';
  document.getElementById('historialStockHasta').value = '';
  document.getElementById('historialStockModal').classList.add('open');
  cargarHistorialStock();
}

function closeHistorialStock() {
  document.getElementById('historialStockModal').classList.remove('open');
  historialStockProductoId = null;
}

async function cargarHistorialStock() {
  const desde = document.getElementById('historialStockDesde').value;
  const hasta = document.getElementById('historialStockHasta').value;
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  const rows = await (await fetch(`/api/stock/${historialStockProductoId}/movimientos?` + params.toString())).json();

  document.getElementById('historialStockActual').textContent = rows.length
    ? `Stock actual: ${money.format(rows[0].stock_resultante)}`
    : 'Sin movimientos en el rango seleccionado.';

  document.getElementById('historialStockBody').innerHTML = rows
    .map((m) => {
      let descripcion = TIPO_MOVIMIENTO_STOCK_LABEL[m.tipo] || m.tipo;
      if (m.tipo === 'venta' && m.venta_numero) descripcion += `: ${m.venta_numero}`;
      else if (m.tipo === 'compra' && m.compra_numero) descripcion += `: ${m.compra_numero}`;
      if (m.motivo) descripcion += ` (${m.motivo})`;
      const fecha = new Date(m.creado_en).toLocaleString('es-AR');
      const cantidadClase = m.cantidad < 0 ? 'text-red' : 'text-green';
      return `
        <tr>
          <td>${fecha}</td>
          <td>${descripcion}</td>
          <td class="${cantidadClase}">${m.cantidad > 0 ? '+' : ''}${money.format(m.cantidad)}</td>
          <td>${money.format(m.stock_resultante)}</td>
          <td>${m.usuario_nombre || m.terminal || '—'}</td>
        </tr>`;
    })
    .join('');
}

['historialStockDesde', 'historialStockHasta'].forEach((id) =>
  document.getElementById(id).addEventListener('change', cargarHistorialStock)
);

async function confirmarAjuste() {
  const cantidad = Number(document.getElementById('ajusteCantidad').value);
  const motivo = document.getElementById('ajusteMotivo').value.trim();
  if (!cantidad) {
    alert('Ingresá una cantidad distinta de 0.');
    return;
  }
  const res = await fetch(`/api/stock/${ajusteProductoId}/ajuste`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cantidad, motivo, terminal: session.rol, usuario_id: session.id }),
  });
  if (!res.ok) {
    const err = await res.json();
    alert('Error: ' + err.error);
    return;
  }
  closeAjuste();
  cargarStock();
}

function actualizarFilaEnVivo(producto) {
  const tr = document.querySelector(`#stockBody tr[data-producto-id="${producto.id}"]`);
  if (!tr) return; // no está en la vista/filtro actual
  const estado = ESTADO_LABEL[producto.estado] || ESTADO_LABEL.correcto;
  tr.querySelector('.celda-actual').textContent = money.format(producto.stock_actual);
  tr.querySelector('.celda-estado').innerHTML = `<span class="status ${estado.cls}">${estado.text}</span>`;
}

document.getElementById('btnBuscarStock').addEventListener('click', cargarStock);
document.getElementById('stockSearch').addEventListener('input', cargarStock);
document.getElementById('stockFamilia').addEventListener('change', cargarStock);
document.getElementById('stockSoloBajoMinimo').addEventListener('change', cargarStock);

// ============================================================
// PRODUCTOS
// ============================================================
let productoEditId = null;

// Aviso con "↩️ Deshacer" del último cambio de precios en tanda (lista de
// proveedor o Actualizar precios masivo), mientras se pueda deshacer.
async function cargarUltimoLotePrecios() {
  const cont = document.getElementById('prodDeshacerAviso');
  if (!cont) return;
  let lote = null;
  try {
    lote = await (await fetch('/api/productos/precios-lotes/ultimo')).json();
  } catch {
    lote = null;
  }
  if (!lote || session.rol === 'VENTA') {
    cont.innerHTML = '';
    return;
  }
  const cuando = new Date(lote.creado_en.replace(' ', 'T')).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  cont.innerHTML = `
    <div class="notice" style="margin:10px 0;display:flex;flex-wrap:wrap;align-items:center;gap:10px">
      <span>Último cambio de precios en tanda (${cuando}): <b>${escapeHtml(lote.descripcion)}</b>. Si salió mal, lo podés volver atrás.</span>
      <button class="btn light" onclick="deshacerUltimoLotePrecios(${lote.id})">↩️ Deshacer</button>
    </div>`;
}
async function deshacerUltimoLotePrecios(id) {
  const lote = await (await fetch('/api/productos/precios-lotes/ultimo')).json();
  if (!lote || lote.id !== id) {
    alert('Ese cambio ya no se puede deshacer.');
    cargarProductos();
    return;
  }
  const partes = [];
  if (lote.actualizados) partes.push(`${lote.actualizados} producto(s) vuelven a los precios que tenían antes`);
  if (lote.creados) partes.push(`${lote.creados} producto(s) que se crearon se borran (o se desactivan, si ya se usaron en alguna venta o compra)`);
  if (lote.desactivados) partes.push(`${lote.desactivados} producto(s) que se desactivaron vuelven a estar activos`);
  const texto =
    `Deshacer "${lote.descripcion}":\n\n- ${partes.join('\n- ')}\n\n` +
    'Si después cambiaste a mano alguno de esos productos, también vuelve a como estaba antes. ¿Deshacer?';
  if (!confirm(texto)) return;
  const res = await fetch(`/api/productos/precios-lotes/${id}/deshacer`, { method: 'POST' });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  alert(
    `Listo, se deshizo. ${data.restaurados} producto(s) volvieron a como estaban` +
      (data.borrados ? `, se borraron ${data.borrados} que se habían creado` : '') +
      (data.desactivados ? `, se desactivaron ${data.desactivados} creados que ya se habían usado` : '') +
      '.'
  );
  cargarProductos();
}

async function cargarProductos() {
  cargarUltimoLotePrecios();
  const q = document.getElementById('prodSearch').value.trim();
  const familia_id = document.getElementById('prodFamilia').value;
  const proveedor_id = document.getElementById('prodProveedor').value;
  const stock = document.getElementById('prodStock').value;
  const incompletos = document.getElementById('prodIncompletos').checked;

  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (familia_id) params.set('familia_id', familia_id);
  if (proveedor_id) params.set('proveedor_id', proveedor_id);
  if (stock) params.set('stock', stock);
  if (incompletos) params.set('incompletos', 'true');

  const res = await fetch('/api/productos?' + params.toString());
  const rows = await res.json();
  const tbody = document.getElementById('prodBody');
  tbody.innerHTML = '';
  rows.forEach((p) => tbody.appendChild(filaProducto(p)));
}

// Baja a Excel lo mismo que se está filtrando en pantalla (ej. elegir la
// familia Duplicados y bajar todos sus productos con todos los datos).
function descargarExcelProductos() {
  const params = new URLSearchParams();
  const q = document.getElementById('prodSearch').value.trim();
  const familia_id = document.getElementById('prodFamilia').value;
  const proveedor_id = document.getElementById('prodProveedor').value;
  const stock = document.getElementById('prodStock').value;
  if (q) params.set('q', q);
  if (familia_id) params.set('familia_id', familia_id);
  if (proveedor_id) params.set('proveedor_id', proveedor_id);
  if (stock) params.set('stock', stock);
  if (document.getElementById('prodIncompletos').checked) params.set('incompletos', 'true');
  window.open('/api/productos/exportar?' + params.toString(), '_blank');
}

async function importarExcel(event) {
  const input = event.target;
  const archivo = input.files[0];
  if (!archivo) return;

  if (!confirm(`¿Importar "${archivo.name}"? Los productos con código existente se actualizan, el resto se crea nuevo.`)) {
    input.value = '';
    return;
  }

  const formData = new FormData();
  formData.append('archivo', archivo);

  const boton = document.querySelector('button[onclick*="prodImportarInput"]');
  const textoOriginal = boton.textContent;
  boton.textContent = 'Importando...';
  boton.disabled = true;

  try {
    const res = await fetch('/api/productos/importar', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok) {
      alert('Error al importar: ' + data.error);
      return;
    }
    let msg = `Importación completa.\nCreados: ${data.creados}\nActualizados: ${data.actualizados}`;
    if (data.familiasNuevas.length) msg += `\nFamilias nuevas: ${data.familiasNuevas.join(', ')}`;
    if (data.totalErrores) msg += `\nFilas con error: ${data.totalErrores} (revisá códigos/descripciones vacíos)`;
    alert(msg);
    await cargarFamiliasGlobal();
    await cargarProveedoresGlobal();
    cargarProductos();
  } catch (err) {
    alert('Error al importar: ' + err.message);
  } finally {
    boton.textContent = textoOriginal;
    boton.disabled = false;
    input.value = '';
  }
}

// Actualización masiva de proveedor a partir de una planilla chica (Código
// + Proveedor): pensada para corregir productos que quedaron sin proveedor
// (o con uno mal cargado) después de la importación grande, sin tocar
// precios, costos ni ningún otro dato — y sin tener que editar producto
// por producto.
async function importarProveedoresExcel(event) {
  const input = event.target;
  const archivo = input.files[0];
  if (!archivo) return;

  if (
    !confirm(
      `¿Importar "${archivo.name}"? Columnas esperadas: Código (el mismo que ya tiene el producto cargado acá) y Proveedor. Solo se actualiza el proveedor de los productos que ya existen — no se toca ningún otro dato ni se crean productos nuevos.`
    )
  ) {
    input.value = '';
    return;
  }

  const formData = new FormData();
  formData.append('archivo', archivo);

  const boton = document.querySelector('button[onclick*="prodImportarProveedoresInput"]');
  const textoOriginal = boton.textContent;
  boton.textContent = 'Importando...';
  boton.disabled = true;

  try {
    const res = await fetch('/api/productos/importar-proveedores', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok) {
      alert('Error al importar: ' + data.error);
      return;
    }
    let msg = `Importación completa.\nProductos actualizados: ${data.actualizados}`;
    if (data.sinCambios) msg += `\nYa tenían ese mismo proveedor (sin cambios): ${data.sinCambios}`;
    if (data.noEncontrados) msg += `\nCódigos no encontrados (revisar a mano): ${data.noEncontrados}`;
    if (data.totalErrores) msg += `\nFilas con error: ${data.totalErrores}`;
    alert(msg);
    await cargarProveedoresGlobal();
    cargarProductos();
  } catch (err) {
    alert('Error al importar: ' + err.message);
  } finally {
    boton.textContent = textoOriginal;
    boton.disabled = false;
    input.value = '';
  }
}

function filaProducto(p) {
  const tr = document.createElement('tr');
  const incompletoMsg = p.usa_mano_obra ? 'Falta configurar los recargos de mano de obra' : 'Falta proveedor, costo o precio final';
  const incompletoTag = p.incompleto ? ` <span class="status s-warn" title="${incompletoMsg}">Incompleto</span>` : '';

  const columnasPrecio = p.usa_mano_obra
    ? `<td colspan="3">Fórmula: mano de obra ${formatearRecargos(p.recargos_mano_obra)}</td><td>—</td>`
    : p.usa_precio_rendicion
    ? `<td colspan="3">Precio único: $ ${money.format(p.precio_final)}</td><td>$ ${money.format(p.costo)}</td>`
    : `
    <td>$ ${money.format(p.precio_final)}</td>
    <td>$ ${money.format(p.precio_debito)}</td>
    <td>$ ${money.format(p.precio_efectivo)}</td>
    <td>$ ${money.format(p.costo)}</td>`;

  tr.innerHTML = `
    <td>${p.codigo}</td>
    <td>${p.descripcion}${incompletoTag}</td>
    <td>${p.familia}</td>
    <td>${p.proveedor || '—'}</td>
    ${columnasPrecio}
    <td>${money.format(p.stock_minimo)}</td>
    <td>${p.iva}%</td>
    <td>
      <button class="btn light" title="${p.favorito ? 'Quitar de la botonera' : 'Agregar a la botonera de Venta'}" onclick="toggleFavoritoProducto(${p.id})">${p.favorito ? '⭐' : '☆'}</button>
      <button class="btn light" onclick="openProducto(${p.id})">Editar</button>
    </td>
  `;
  return tr;
}

async function toggleFavoritoProducto(id) {
  await fetch(`/api/productos/${id}/favorito`, { method: 'POST' });
  cargarProductos();
}

function formatearRecargos(recargosStr) {
  const recargos = (recargosStr || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return recargos.length ? recargos.map((r) => `+${r}%`).join(' ') : '(sin configurar)';
}

function updateRendicionFieldVisibility() {
  const familia = familiasCache.find((f) => String(f.id) === String(document.getElementById('prodFamiliaSel').value));
  document.getElementById('prodRendicionField').style.display = familia && familia.usa_precio_rendicion ? 'block' : 'none';
}

function esFamiliaServicio() {
  const familia = familiasCache.find((f) => String(f.id) === String(document.getElementById('prodFamiliaSel').value));
  return !!(familia && familia.usa_mano_obra);
}

function esFamiliaPrecioUnico() {
  const familia = familiasCache.find((f) => String(f.id) === String(document.getElementById('prodFamiliaSel').value));
  return !!(familia && familia.usa_precio_rendicion);
}

function toggleCamposPorFamilia() {
  const esServicio = esFamiliaServicio();
  const precioUnico = esFamiliaPrecioUnico();
  document.getElementById('prodCamposNormales').style.display = esServicio ? 'none' : 'block';
  document.getElementById('prodCamposServicio').style.display = esServicio ? 'block' : 'none';
  document.getElementById('prodCostoField').style.display = esServicio ? 'none' : 'flex';
  document.getElementById('prodPrecioInicioField').style.display = esServicio ? 'none' : 'flex';
  document.getElementById('prodDescuentoInicioField').style.display = esServicio ? 'none' : 'flex';
  document.getElementById('prodMargenField').style.display = esServicio ? 'none' : 'flex';
  // Familias de precio único (ej. DUPLICADOS): un solo precio, sin la regla
  // de descuento débito/efectivo ni el checkbox que la activa/desactiva.
  document.getElementById('prodReglaAutomaticaRow').style.display = precioUnico ? 'none' : 'block';
  document.getElementById('prodPrecioDebitoField').style.display = precioUnico ? 'none' : 'block';
  document.getElementById('prodPrecioEfectivoField').style.display = precioUnico ? 'none' : 'block';
  document.getElementById('prodPrecioFinalLabel').textContent = precioUnico ? 'Precio' : 'Precio final';
  if (esServicio) recalcularPreviewServicio();
}

function recalcularPreviewServicio() {
  const recargos = document
    .getElementById('prodRecargos')
    .value.split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n !== 0);
  const manoObra = Number(document.getElementById('prodManoObraPrueba').value) || 0;
  const factor = recargos.reduce((acc, pct) => acc * (1 + pct / 100), 1);
  document.getElementById('prodPrecioFinalPrueba').value = manoObra ? '$ ' + money.format(roundUpTo100(manoObra * factor)) : '';
}

function toggleReglaAutomatica() {
  const usaRegla = document.getElementById('prodUsaRegla').checked;
  document.getElementById('prodPrecioDebito').readOnly = usaRegla;
  document.getElementById('prodPrecioEfectivo').readOnly = usaRegla;
  if (usaRegla) recalcularPreview();
}

function recalcularPreview() {
  if (!document.getElementById('prodUsaRegla').checked) return;
  const familia = familiasCache.find((f) => String(f.id) === String(document.getElementById('prodFamiliaSel').value));
  if (!familia) return;
  const precioFinal = Number(document.getElementById('prodPrecioFinal').value) || 0;
  document.getElementById('prodPrecioDebito').value = roundUpTo100(precioFinal * (1 - familia.descuento_debito / 100));
  document.getElementById('prodPrecioEfectivo').value = roundUpTo100(precioFinal * (1 - familia.descuento_efectivo / 100));
}

// Formas de calcular el precio final desde el costo: el margen va en un input
// (el que leen los cálculos) y al lado un selector con las dos formas fijas
// del negocio — 115% (costo × 2,15), 90,5% (costo × 1,905) y 80% (costo × 1,8) — más "Otro
// margen…", que muestra el input para escribir cualquier otro %. Un
// selector con opción "" (vacío) deja el input vacío ("no tocar el costo").
function aplicarFormaCalculo(selectId, inputId) {
  const valor = document.getElementById(selectId).value;
  const input = document.getElementById(inputId);
  input.style.display = valor === 'otro' ? '' : 'none';
  if (valor === 'otro') input.focus();
  else input.value = valor;
}
// Lo inverso: pone el selector según el margen que ya tiene el input.
function sincronizarFormaCalculo(selectId, inputId) {
  const select = document.getElementById(selectId);
  const input = document.getElementById(inputId);
  const texto = String(input.value).trim();
  const fija = [...select.options].find((o) => o.value !== 'otro' && (o.value === '' ? texto === '' : texto !== '' && Number(o.value) === Number(texto)));
  select.value = fija ? fija.value : 'otro';
  input.style.display = fija ? 'none' : '';
}

// El margen sale de la familia; se puede cambiar en la ficha para este cálculo
// puntual (no se guarda en el producto).
function cargarMargenDeFamilia() {
  const familia = familiasCache.find((f) => String(f.id) === String(document.getElementById('prodFamiliaSel').value));
  document.getElementById('prodMargen').value = familia && familia.margen != null ? familia.margen : 115;
  sincronizarFormaCalculo('prodFormaCalculo', 'prodMargen');
}

// Al escribir el costo (o cambiar el margen): precio final = costo × (1 +
// margen), redondeado hacia arriba a $100, y de ahí débito y efectivo con los
// descuentos de la familia (recalcularPreview, si la regla automática está
// prendida). Solo corre cuando se escribe: abrir un producto no le cambia
// los precios que ya tiene.
// Precio de inicio (lista del proveedor) − descuento + IVA = costo, y de
// ahí sigue lo de siempre (precio final con la forma elegida, débito y
// efectivo). Solo corre al escribir: abrir un producto no cambia nada.
function calcularCostoDesdeInicio() {
  const inicio = Number(document.getElementById('prodPrecioInicio').value) || 0;
  if (inicio > 0) {
    document.getElementById('prodCosto').value = costoDesdePrecioInicio(
      inicio,
      document.getElementById('prodDescuentoInicio').value,
      document.getElementById('prodIva').value
    );
    calcularPreciosDesdeCosto();
  }
  actualizarDetalleCosto();
}
// Debajo del costo, la cuenta: "$10.000 − 23% = $7.700 + IVA 25% = $9.625".
// Si el costo se escribió a mano y no coincide con el precio de inicio, avisa.
function actualizarDetalleCosto() {
  const cont = document.getElementById('prodCostoDetalle');
  const inicio = Number(document.getElementById('prodPrecioInicio').value) || 0;
  if (!(inicio > 0)) {
    cont.textContent = '';
    return;
  }
  const desc = Number(document.getElementById('prodDescuentoInicio').value) || 0;
  const iva = Number(document.getElementById('prodIva').value) || 0;
  const conDesc = Math.round(inicio * (1 - desc / 100) * 100) / 100;
  const costo = costoDesdePrecioInicio(inicio, desc, iva);
  const actual = Number(document.getElementById('prodCosto').value) || 0;
  cont.textContent =
    actual === costo
      ? `$ ${money.format(inicio)} − ${desc}% = $ ${money.format(conDesc)} + IVA ${iva}% = $ ${money.format(costo)}`
      : `Ojo: con el precio de inicio el costo daría $ ${money.format(costo)}`;
}

function calcularPreciosDesdeCosto() {
  const costo = Number(document.getElementById('prodCosto').value) || 0;
  const margen = Number(document.getElementById('prodMargen').value);
  if (!(costo > 0) || !Number.isFinite(margen)) return;
  document.getElementById('prodPrecioFinal').value = roundUpTo100(costo * (1 + margen / 100));
  recalcularPreview();
}

document.getElementById('prodFamiliaSel').addEventListener('change', () => {
  updateRendicionFieldVisibility();
  toggleCamposPorFamilia();
  cargarMargenDeFamilia();
  recalcularPreview();
});

document.getElementById('prodProveedorSel').addEventListener('change', async (e) => {
  if (e.target.value !== '__nuevo__') return;
  const nombre = prompt('Nombre del nuevo proveedor:');
  if (!nombre || !nombre.trim()) {
    e.target.value = '';
    return;
  }
  const res = await fetch('/api/proveedores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nombre: nombre.trim() }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    e.target.value = '';
    return;
  }
  await cargarProveedoresGlobal();
  document.getElementById('prodProveedorSel').value = data.id;
});

async function openProducto(id) {
  productoEditId = id || null;
  document.getElementById('productoTitulo').textContent = id ? 'Editar producto' : 'Nuevo producto';
  document.getElementById('btnEliminarProd').style.display = id ? 'inline-block' : 'none';

  if (id) {
    const res = await fetch(`/api/productos/${id}`);
    const p = await res.json();
    document.getElementById('prodCodigo').value = p.codigo;
    document.getElementById('prodDescripcion').value = p.descripcion;
    document.getElementById('prodFamiliaSel').value = p.familia_id;
    document.getElementById('prodProveedorSel').value = p.proveedor_id || '';
    document.getElementById('prodCosto').value = p.costo;
    document.getElementById('prodPrecioInicio').value = p.precio_inicio ?? '';
    document.getElementById('prodDescuentoInicio').value = p.precio_inicio ? p.descuento_inicio : '';
    document.getElementById('prodStockMinimo').value = p.stock_minimo;
    document.getElementById('prodIva').value = p.iva;
    actualizarDetalleCosto();
    document.getElementById('prodPrecioRendicion').value = p.precio_rendicion ?? '';
    document.getElementById('prodPrecioFinal').value = p.precio_final;
    document.getElementById('prodUsaRegla').checked = !!p.usar_regla_automatica;
    document.getElementById('prodRecargos').value = p.recargos_mano_obra || '';
    document.getElementById('prodManoObraPrueba').value = '';
    document.getElementById('prodPrecioFinalPrueba').value = '';
    document.getElementById('prodFavorito').checked = !!p.favorito;
    document.getElementById('prodEsPila').checked = !!p.es_pila;
    cargarMargenDeFamilia();
    updateRendicionFieldVisibility();
    toggleCamposPorFamilia();
    toggleReglaAutomatica();
    if (!p.usar_regla_automatica) {
      document.getElementById('prodPrecioDebito').value = p.precio_debito;
      document.getElementById('prodPrecioEfectivo').value = p.precio_efectivo;
    }
  } else {
    document.getElementById('prodCodigo').value = '';
    document.getElementById('prodDescripcion').value = '';
    document.getElementById('prodFamiliaSel').selectedIndex = 0;
    document.getElementById('prodProveedorSel').value = '';
    document.getElementById('prodCosto').value = '';
    document.getElementById('prodPrecioInicio').value = '';
    document.getElementById('prodDescuentoInicio').value = '';
    document.getElementById('prodStockMinimo').value = '';
    document.getElementById('prodIva').value = 21;
    actualizarDetalleCosto();
    document.getElementById('prodPrecioRendicion').value = '';
    document.getElementById('prodPrecioFinal').value = '';
    document.getElementById('prodUsaRegla').checked = true;
    document.getElementById('prodRecargos').value = '';
    document.getElementById('prodManoObraPrueba').value = '';
    document.getElementById('prodPrecioFinalPrueba').value = '';
    document.getElementById('prodFavorito').checked = false;
    document.getElementById('prodEsPila').checked = false;
    cargarMargenDeFamilia();
    updateRendicionFieldVisibility();
    toggleCamposPorFamilia();
    toggleReglaAutomatica();
  }
  document.getElementById('productoModal').classList.add('open');
}

function closeProducto() {
  document.getElementById('productoModal').classList.remove('open');
  productoEditId = null;
}

async function guardarProducto() {
  const esServicio = esFamiliaServicio();
  const payload = {
    codigo: document.getElementById('prodCodigo').value.trim(),
    descripcion: document.getElementById('prodDescripcion').value.trim(),
    familia_id: Number(document.getElementById('prodFamiliaSel').value),
    proveedor_id: document.getElementById('prodProveedorSel').value || null,
    stock_minimo: Number(document.getElementById('prodStockMinimo').value) || 0,
    iva: Number(document.getElementById('prodIva').value) || 0,
    precio_rendicion: document.getElementById('prodPrecioRendicion').value || null,
    favorito: document.getElementById('prodFavorito').checked,
    es_pila: document.getElementById('prodEsPila').checked,
  };
  if (esServicio) {
    payload.recargos_mano_obra = document.getElementById('prodRecargos').value.trim() || null;
  } else {
    payload.costo = Number(document.getElementById('prodCosto').value) || 0;
    payload.precio_inicio = Number(document.getElementById('prodPrecioInicio').value) || null;
    payload.descuento_inicio = Number(document.getElementById('prodDescuentoInicio').value) || 0;
    payload.precio_final = Number(document.getElementById('prodPrecioFinal').value) || 0;
    payload.usar_regla_automatica = document.getElementById('prodUsaRegla').checked;
    payload.precio_debito = Number(document.getElementById('prodPrecioDebito').value) || 0;
    payload.precio_efectivo = Number(document.getElementById('prodPrecioEfectivo').value) || 0;
  }
  if (!payload.codigo || !payload.descripcion || !payload.familia_id) {
    alert('Código, descripción y familia son obligatorios.');
    return;
  }
  if (esServicio && !payload.recargos_mano_obra) {
    if (!confirm('No configuraste los recargos de mano de obra para este servicio. ¿Guardar de todas formas?')) return;
  }
  const url = productoEditId ? `/api/productos/${productoEditId}` : '/api/productos';
  const method = productoEditId ? 'PUT' : 'POST';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  closeProducto();
  cargarProductos();
}

async function eliminarProducto() {
  if (!productoEditId) return;
  if (!confirm('¿Desactivar este producto? Ya no aparecerá en las listas de venta ni stock.')) return;
  await fetch(`/api/productos/${productoEditId}`, { method: 'DELETE' });
  closeProducto();
  cargarProductos();
}

document.getElementById('btnBuscarProd').addEventListener('click', cargarProductos);
document.getElementById('prodSearch').addEventListener('input', cargarProductos);
['prodFamilia', 'prodProveedor', 'prodStock', 'prodIncompletos'].forEach((id) =>
  document.getElementById(id).addEventListener('change', cargarProductos)
);

// Actualización masiva de precios por proveedor y/o familia (ej: "subió
// Bronzen 15%"): primero arma una vista previa (sin tocar la base) para que
// el usuario vea exactamente qué códigos y montos van a cambiar antes de
// aplicar de verdad.
let masPrecPreviewFilas = [];
let masPrecModo = 'costo';

function cambiarModoMasPrec(modo) {
  masPrecModo = modo;
  document.querySelectorAll('#masPrecModoTabs button').forEach((b) => b.classList.toggle('active', b.dataset.modo === modo));
  document.getElementById('masPrecCamposCosto').style.display = modo === 'costo' ? 'block' : 'none';
  document.getElementById('masPrecCamposFinal').style.display = modo === 'final' ? 'block' : 'none';
  document.getElementById('masPrecCamposMargen').style.display = modo === 'margen' ? 'block' : 'none';
  // Cambiar de modo invalida la vista previa que estaba armada.
  masPrecPreviewFilas = [];
  document.getElementById('masPrecPreviewWrap').style.display = 'none';
}

function abrirActualizarPrecios() {
  document.getElementById('masPrecProveedor').value = '';
  document.getElementById('masPrecFamilia').value = '';
  ['masPrecAumentoCosto', 'masPrecMargen', 'masPrecAumentoFinal', 'masPrecMargenFinal', 'masPrecMargenMargen', 'masPrecFiltro'].forEach((id) => {
    document.getElementById(id).value = '';
  });
  document.getElementById('masPrecMargen').value = 115;
  document.getElementById('masPrecMargenMargen').value = 115;
  sincronizarFormaCalculo('masPrecFormaCosto', 'masPrecMargen');
  sincronizarFormaCalculo('masPrecFormaFinal', 'masPrecMargenFinal');
  sincronizarFormaCalculo('masPrecFormaMargen', 'masPrecMargenMargen');
  cambiarModoMasPrec('costo');
  document.getElementById('actualizarPreciosModal').classList.add('open');
}
function closeActualizarPrecios() {
  document.getElementById('actualizarPreciosModal').classList.remove('open');
}

// Junta y valida lo cargado en la ventana según el modo; devuelve null (y
// avisa) si falta algo.
function parametrosMasPrec() {
  const proveedor_id = document.getElementById('masPrecProveedor').value;
  const familia_id = document.getElementById('masPrecFamilia').value;
  if (!proveedor_id && !familia_id) {
    alert('Elegí un proveedor y/o una familia.');
    return null;
  }
  const esNumero = (v) => v !== '' && Number.isFinite(Number(v));
  const p = { proveedor_id: proveedor_id || '', familia_id: familia_id || '', modo: masPrecModo };
  if (masPrecModo === 'final') {
    const aumento_final = document.getElementById('masPrecAumentoFinal').value;
    const margen = document.getElementById('masPrecMargenFinal').value.trim();
    if (!esNumero(aumento_final)) {
      alert('Ingresá el % de aumento del precio final.');
      return null;
    }
    if (margen !== '' && !esNumero(margen)) {
      alert('Escribí el margen para recalcular el costo (o elegí "No tocar el costo").');
      return null;
    }
    return { ...p, aumento_final, margen };
  }
  if (masPrecModo === 'margen') {
    const margen = document.getElementById('masPrecMargenMargen').value;
    if (!esNumero(margen)) {
      alert('Escribí el margen sobre el costo (o elegí 115% / 90,5% / 80%).');
      return null;
    }
    return { ...p, margen };
  }
  const aumento_costo = document.getElementById('masPrecAumentoCosto').value;
  const margen = document.getElementById('masPrecMargen').value;
  if (!esNumero(aumento_costo)) {
    alert('Ingresá el % de aumento del costo (puede ser 0).');
    return null;
  }
  if (!esNumero(margen)) {
    alert('Escribí el margen sobre el costo (o elegí 115% / 90,5% / 80%).');
    return null;
  }
  return { ...p, aumento_costo, margen };
}

async function previsualizarActualizarPrecios() {
  const parametros = parametrosMasPrec();
  if (!parametros) return;
  const res = await fetch('/api/productos/actualizar-precios/preview?' + new URLSearchParams(parametros).toString());
  const filas = await res.json();
  if (!res.ok) return alert('Error: ' + filas.error);

  masPrecPreviewFilas = filas;
  document.getElementById('masPrecFiltro').value = '';
  renderMasPrecPreview();
  document.getElementById('masPrecPreviewWrap').style.display = 'block';
}

// El filtro de la vista previa es solo para revisar cómo queda un producto
// puntual dentro de los ~cientos que puede tocar un cambio masivo — no
// restringe lo que se va a aplicar (eso sigue siendo TODO lo que matchea
// proveedor/familia, filtrado o no).
// Celda de la vista previa: el valor nuevo arriba y "antes $…" abajo (si
// no cambia, el valor solo).
function masPrecCelda(actual, nuevo, resaltar) {
  if (Number(actual) === Number(nuevo)) return `<span style="white-space:nowrap">$ ${money.format(actual)}</span>`;
  const n = `<span style="white-space:nowrap">$ ${money.format(nuevo)}</span>`;
  return `${resaltar ? `<b>${n}</b>` : n}<br><span class="small" style="color:var(--muted);white-space:nowrap">antes $ ${money.format(actual)}</span>`;
}
function renderMasPrecPreview() {
  const q = (document.getElementById('masPrecFiltro').value || '').trim().toLowerCase();
  const filas = q
    ? masPrecPreviewFilas.filter((f) => f.codigo.toLowerCase().includes(q) || f.descripcion.toLowerCase().includes(q))
    : masPrecPreviewFilas;
  const tbody = document.getElementById('masPrecPreviewBody');
  tbody.innerHTML = filas.length
    ? filas
        .map(
          (f) =>
            f.sin_costo
              ? `<tr><td>${escapeHtml(f.codigo)}</td><td>${escapeHtml(f.descripcion)}</td><td class="small">Sin costo cargado</td><td colspan="3" class="small">no se toca ($ ${money.format(f.precio_final_actual)} / $ ${money.format(f.precio_debito_actual)} / $ ${money.format(f.precio_efectivo_actual)})</td></tr>`
              : `<tr><td>${escapeHtml(f.codigo)}</td><td>${escapeHtml(f.descripcion)}</td><td>${masPrecCelda(f.costo_actual, f.costo_nuevo, false)}</td><td>${masPrecCelda(f.precio_final_actual, f.precio_final_nuevo, true)}</td>` +
                (f.precio_unico
                  ? '<td colspan="2" class="small">precio único (duplicados)</td></tr>'
                  : `<td>${masPrecCelda(f.precio_debito_actual, f.precio_debito_nuevo, true)}</td><td>${masPrecCelda(f.precio_efectivo_actual, f.precio_efectivo_nuevo, true)}</td></tr>`)
        )
        .join('')
    : '<tr><td colspan="6">Ningún producto de la vista previa matchea ese filtro.</td></tr>';
  const aActualizar = masPrecPreviewFilas.filter((f) => !f.sin_costo).length;
  const sinCosto = masPrecPreviewFilas.length - aActualizar;
  const notaSinCosto = sinCosto ? ` ${sinCosto} sin costo cargado no se tocan.` : '';
  document.getElementById('masPrecPreviewTotal').textContent = q
    ? `Mostrando ${filas.length} de ${masPrecPreviewFilas.length} producto(s) (el filtro es solo para revisar: se actualizan los ${aActualizar} igual).${notaSinCosto}`
    : `${aActualizar} producto(s) van a actualizarse.${notaSinCosto}`;
}
async function confirmarActualizarPrecios() {
  const parametros = parametrosMasPrec();
  if (!parametros) return;
  if (!confirm('¿Confirmás aplicar este cambio de precios? Si sale mal, lo podés volver atrás con el botón "↩️ Deshacer" en Productos.')) return;

  const res = await fetch('/api/productos/actualizar-precios', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(parametros),
  });
  const data = await res.json();
  if (!res.ok) return alert('Error: ' + data.error);
  alert(`Listo, se actualizaron ${data.actualizados} producto(s).\n\nSi algo salió mal, en Productos tenés el botón "↩️ Deshacer".`);
  closeActualizarPrecios();
  cargarProductos();
}

// ============================================================
// PROVEEDORES: ver, unir repetidos, cambiar nombre, borrar vacíos
// ============================================================
let provLista = [];
// "BRONZEN S.A." y "Bronzen" dan lo mismo: sin acentos, sin puntuación y
// sin la forma societaria del final.
function nombreProveedorBase(nombre) {
  const sufijos = new Set(['sa', 'srl', 'sas', 'sh', 'saic', 'sacif', 'sacifi', 'sacifia', 'sca', 'scs', 'ltda', 'cia', 'y', 'hnos']);
  return String(nombre || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b([a-z])\.(?=[a-z]\.?)/g, '$1') // s.a. → sa, s.r.l. → srl
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((p, i, todas) => !(i > 0 && sufijos.has(p) && todas.slice(i).every((x) => sufijos.has(x))))
    .join(' ');
}
async function abrirProveedores() {
  document.getElementById('proveedoresModal').classList.add('open');
  await cargarProveedoresUso();
}
function cerrarProveedores() {
  document.getElementById('proveedoresModal').classList.remove('open');
}
async function cargarProveedoresUso() {
  provLista = await (await fetch('/api/proveedores/uso')).json();
  const porBase = {};
  provLista.forEach((p) => {
    const base = nombreProveedorBase(p.nombre);
    (porBase[base] = porBase[base] || []).push(p);
  });
  const opciones = provLista.map((p) => `<option value="${p.id}">${escapeHtml(p.nombre)} (${p.productos} productos)</option>`).join('');
  const desde = document.getElementById('provUnirDesde');
  const hacia = document.getElementById('provUnirHacia');
  desde.innerHTML = '<option value="">Elegí…</option>' + opciones;
  hacia.innerHTML = '<option value="">Elegí…</option>' + opciones;
  // Si hay repetidos, la unión queda preparada: del que tiene menos
  // productos al que tiene más.
  const grupo = Object.values(porBase).find((g) => g.length > 1);
  if (grupo) {
    const orden = [...grupo].sort((a, b) => b.productos + b.compras - (a.productos + a.compras));
    hacia.value = orden[0].id;
    desde.value = orden[1].id;
  }
  document.getElementById('provBody').innerHTML =
    provLista
      .map((p) => {
        const gemelos = porBase[nombreProveedorBase(p.nombre)].filter((x) => x.id !== p.id);
        const vacio = !p.productos && !p.productos_inactivos && !p.compras;
        return `<tr>
          <td><b>${escapeHtml(p.nombre)}</b>${gemelos.length ? `<br><span class="status s-warn">parece el mismo que ${escapeHtml(gemelos.map((g) => g.nombre).join(', '))}</span>` : ''}</td>
          <td>${p.productos}${p.productos_inactivos ? ` <span class="small">(+${p.productos_inactivos} inactivos)</span>` : ''}</td>
          <td>${p.compras}</td>
          <td style="white-space:nowrap">
            <button class="btn light" onclick="renombrarProveedor(${p.id})">✏️ Nombre</button>
            <button class="btn light" onclick="document.getElementById('provUnirDesde').value='${p.id}';document.getElementById('provUnirHacia').focus()" title="Pasar todo lo de este proveedor a otro">Unir a otro…</button>
            ${vacio ? `<button class="btn light" onclick="borrarProveedor(${p.id})">🗑️ Borrar</button>` : ''}
          </td>
        </tr>`;
      })
      .join('') || '<tr><td colspan="4" class="small">No hay proveedores cargados.</td></tr>';
}
async function despuesDeCambiarProveedores() {
  await cargarProveedoresUso();
  if (typeof cargarProveedoresGlobal === 'function') await cargarProveedoresGlobal();
  cargarProductos();
}
async function unirProveedores() {
  const desdeId = Number(document.getElementById('provUnirDesde').value);
  const haciaId = Number(document.getElementById('provUnirHacia').value);
  if (!desdeId || !haciaId) return alert('Elegí los dos proveedores.');
  if (desdeId === haciaId) return alert('Elegí dos proveedores distintos.');
  const desde = provLista.find((p) => p.id === desdeId);
  const hacia = provLista.find((p) => p.id === haciaId);
  const cant = desde.productos + desde.productos_inactivos;
  if (
    !confirm(
      `Pasar todo de "${desde.nombre}" a "${hacia.nombre}":\n\n` +
        `- ${cant} producto(s)${desde.compras ? ` y ${desde.compras} compra(s)` : ''} pasan a "${hacia.nombre}".\n` +
        `- "${desde.nombre}" se borra.\n\n¿Unir?`
    )
  )
    return;
  const res = await fetch('/api/proveedores/unir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ desde_id: desdeId, hacia_id: haciaId }),
  });
  const data = await res.json();
  if (!res.ok) return alert('Error: ' + data.error);
  alert(`Listo: ${data.productos} producto(s)${data.compras ? ` y ${data.compras} compra(s)` : ''} pasaron a "${data.hacia}", y "${data.desde}" se borró.`);
  despuesDeCambiarProveedores();
}
async function renombrarProveedor(id) {
  const p = provLista.find((x) => x.id === id);
  const nombre = prompt('Nuevo nombre del proveedor:', p ? p.nombre : '');
  if (nombre == null || !nombre.trim() || (p && nombre.trim() === p.nombre)) return;
  const res = await fetch(`/api/proveedores/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre }) });
  const data = await res.json();
  if (!res.ok) return alert('Error: ' + data.error);
  despuesDeCambiarProveedores();
}
async function borrarProveedor(id) {
  const p = provLista.find((x) => x.id === id);
  if (!confirm(`¿Borrar el proveedor "${p ? p.nombre : ''}"? No tiene productos ni compras.`)) return;
  const res = await fetch(`/api/proveedores/${id}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) return alert('Error: ' + data.error);
  despuesDeCambiarProveedores();
}

// ============================================================
// IMPORTAR LISTA DE PRECIOS DE UN PROVEEDOR
// ============================================================
// Variables propias (lp*): no se cruzan con las del masivo (masPrec*).
// Las opciones (proveedor, descuento, texto, IVA, forma) se recuerdan en
// esta PC para la próxima lista del mismo proveedor.
const CLAVE_LISTA_PROV = 'gallo_lista_proveedor_opciones';
let lpUltimo = null;
let lpVistaEstado = 'cambios';

function abrirListaProveedor() {
  const opcProv = proveedoresCache.map((p) => `<option value="${p.id}">${escapeHtml(p.nombre)}</option>`).join('');
  document.getElementById('lpProveedor').innerHTML = `<option value="">Elegí el proveedor…</option>${opcProv}`;
  const familias = familiasCache.filter((f) => !f.usa_mano_obra && f.activo !== 0);
  document.getElementById('lpFamilia').innerHTML =
    '<option value="">La más usada en ese proveedor</option>' + familias.map((f) => `<option value="${f.id}">${escapeHtml(f.nombre)}</option>`).join('');
  let guardadas = {};
  try {
    guardadas = JSON.parse(localStorage.getItem(CLAVE_LISTA_PROV) || '{}') || {};
  } catch {
    guardadas = {};
  }
  if (guardadas.proveedor_id && proveedoresCache.some((p) => String(p.id) === String(guardadas.proveedor_id))) {
    document.getElementById('lpProveedor').value = guardadas.proveedor_id;
  }
  if (guardadas.descuento != null) document.getElementById('lpDescuento').value = guardadas.descuento;
  if (guardadas.texto != null) document.getElementById('lpTextoNeto').value = guardadas.texto;
  if (guardadas.iva != null) document.getElementById('lpIva').value = guardadas.iva;
  document.getElementById('lpMargen').value = guardadas.margen != null ? guardadas.margen : 80;
  sincronizarFormaCalculo('lpForma', 'lpMargen');
  document.getElementById('lpArchivo').value = '';
  document.getElementById('lpResultado').innerHTML = '';
  lpUltimo = null;
  document.getElementById('listaProvModal').classList.add('open');
}
function cerrarListaProveedor() {
  document.getElementById('listaProvModal').classList.remove('open');
}
function lpArchivoElegido() {
  lpUltimo = null; // archivo nuevo: se vuelven a detectar las columnas
  document.getElementById('lpResultado').innerHTML = '';
}

function lpFormData() {
  const archivo = document.getElementById('lpArchivo').files[0];
  if (!archivo) {
    alert('Elegí la planilla del proveedor.');
    return null;
  }
  if (!document.getElementById('lpProveedor').value) {
    alert('Elegí el proveedor de la lista.');
    return null;
  }
  const margen = document.getElementById('lpMargen').value;
  if (margen === '' || !Number.isFinite(Number(margen))) {
    alert('Elegí la forma de calcular el precio.');
    return null;
  }
  const fd = new FormData();
  fd.append('archivo', archivo);
  fd.append('proveedor_id', document.getElementById('lpProveedor').value);
  fd.append('familia_id', document.getElementById('lpFamilia').value);
  fd.append('descuento', document.getElementById('lpDescuento').value || '0');
  fd.append('texto_sin_descuento', document.getElementById('lpTextoNeto').value.trim());
  fd.append('iva', document.getElementById('lpIva').value || '0');
  fd.append('margen', margen);
  fd.append('crear_nuevos', document.getElementById('lpCrearNuevos').checked ? '1' : '0');
  fd.append('actualizar_descripcion', document.getElementById('lpActualizarDesc').checked ? '1' : '0');
  fd.append('desactivar_faltantes', document.getElementById('lpDesactivarFaltantes').checked ? '1' : '0');
  fd.append('pasar_otro_proveedor', document.getElementById('lpPasarOtroProveedor').checked ? '1' : '0');
  // Columnas y hoja: las que se eligieron en la vista previa (si ya hubo una).
  ['lpHoja', 'lpColCodigo', 'lpColDescripcion', 'lpColPrecio'].forEach((id) => {
    const el = document.getElementById(id);
    if (el && lpUltimo) fd.append({ lpHoja: 'hoja', lpColCodigo: 'col_codigo', lpColDescripcion: 'col_descripcion', lpColPrecio: 'col_precio' }[id], el.value);
  });
  return fd;
}

async function lpAnalizar() {
  const fd = lpFormData();
  if (!fd) return;
  const boton = document.getElementById('lpBtnAnalizar');
  boton.disabled = true;
  boton.textContent = 'Leyendo planilla…';
  try {
    const res = await fetch('/api/productos/lista-proveedor/analizar', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) {
      alert('Error: ' + data.error);
      return;
    }
    lpUltimo = data;
    lpVistaEstado = 'cambios';
    renderListaProveedor();
  } catch (err) {
    alert('No se pudo leer la planilla: ' + err.message);
  } finally {
    boton.disabled = false;
    boton.textContent = 'Leer planilla y ver vista previa';
  }
}

const LP_ESTADOS = {
  actualiza: 'Se actualiza',
  nuevo: 'Nuevo: se crea',
  nuevo_omitido: 'Nuevo: no se crea',
  igual: 'Sin cambios',
  otro_proveedor: 'Otro proveedor: no se toca',
  omitido: 'No se toca',
  repetido: 'Repetido: no se toca',
  error: 'Error',
};

function renderListaProveedor() {
  const r = lpUltimo;
  if (!r) return;
  const s = r.resumen;
  const opcCol = (sel) => r.encabezados.map((t, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('');
  const hojas = r.hojas.length > 1
    ? `<div class="field"><label>Hoja</label><select id="lpHoja" onchange="lpAnalizar()">${r.hojas.map((h) => `<option ${h === r.hoja ? 'selected' : ''}>${escapeHtml(h)}</option>`).join('')}</select></div>`
    : `<input type="hidden" id="lpHoja" value="${escapeHtml(r.hoja)}">`;
  const filtro = (document.getElementById('lpFiltro') || {}).value || '';
  const q = filtro.trim().toLowerCase();
  const enVista = r.filas.filter((f) => {
    if (lpVistaEstado === 'cambios' && !['actualiza', 'nuevo'].includes(f.estado)) return false;
    if (lpVistaEstado === 'cambia_proveedor' && !(f.proveedor_anterior && f.estado === 'actualiza')) return false;
    if (!['cambios', 'todas', 'cambia_proveedor'].includes(lpVistaEstado) && f.estado !== lpVistaEstado) return false;
    return !q || f.codigo.toLowerCase().includes(q) || (f.descripcion || '').toLowerCase().includes(q);
  });
  const MAX = 300;
  const precio = (f, campo) => (f.estado === 'actualiza' ? masPrecCelda(f[campo + '_actual'], f[campo], true) : f[campo] != null ? `$ ${money.format(f[campo])}` : '');
  const filasHtml = enVista
    .slice(0, MAX)
    .map(
      (f) => `<tr>
        <td class="small">${f.fila}</td><td>${escapeHtml(f.codigo)}</td>
        <td>${escapeHtml(f.descripcion)}${f.estado === 'actualiza' && f.descripcion_actual && f.descripcion_actual !== f.descripcion ? `<br><span class="small" style="color:var(--muted)">en el sistema: ${escapeHtml(f.descripcion_actual)}</span>` : ''}</td>
        <td>${f.precio_lista != null ? '$ ' + money.format(f.precio_lista) : ''}</td>
        <td>${f.estado === 'error' || f.estado === 'repetido' ? '' : f.neto ? '<b>neto</b>' : `${f.descuento}%`}</td>
        <td>${precio(f, 'costo')}</td><td>${precio(f, 'precio_final')}</td><td>${precio(f, 'precio_debito')}</td><td>${precio(f, 'precio_efectivo')}</td>
        <td>${LP_ESTADOS[f.estado] || f.estado}${f.reactiva ? ' (se reactiva)' : ''}${f.proveedor_anterior && f.estado === 'actualiza' ? `<br><span class="small">pasa de ${escapeHtml(f.proveedor_anterior)} a ${escapeHtml(r.proveedor)}</span>` : ''}${f.motivo ? `<br><span class="small" style="color:var(--muted)">${escapeHtml(f.motivo)}</span>` : ''}</td>
      </tr>`
    )
    .join('');
  const chip = (estado, texto, n) =>
    n || estado === 'cambios' || estado === 'todas'
      ? `<button class="btn ${lpVistaEstado === estado ? 'primary' : 'light'}" onclick="lpVistaEstado='${estado}';renderListaProveedor()">${texto}${n != null ? ` (${n})` : ''}</button>`
      : '';
  const familiaNuevos = familiasCache.find((f) => f.id === r.familia_nuevos_id);
  const faltantesHtml = r.faltantes.length
    ? `<details style="margin-top:10px"><summary><b>${r.faltantes.length} producto(s) de ${escapeHtml(r.proveedor)} que están en el sistema y no vienen en la lista</b> ${document.getElementById('lpDesactivarFaltantes').checked ? '— se van a <b>desactivar</b>' : '— no se tocan'}</summary>
        <div class="table-wrap" style="max-height:200px;margin-top:6px"><table><thead><tr><th>Código</th><th>Descripción</th><th>Precio final</th></tr></thead><tbody>
        ${r.faltantes.slice(0, 500).map((p) => `<tr><td>${escapeHtml(p.codigo)}</td><td>${escapeHtml(p.descripcion)}</td><td>$ ${money.format(p.precio_final)}</td></tr>`).join('')}
        </tbody></table></div></details>`
    : '';
  document.getElementById('lpResultado').innerHTML = `
    <hr style="margin:14px 0;border:0;border-top:1px solid var(--line)">
    <div class="toolbar">
      ${hojas}
      <div class="field"><label>Columna del código</label><select id="lpColCodigo" onchange="lpAnalizar()">${opcCol(r.columnas.codigo)}</select></div>
      <div class="field"><label>Columna de la descripción</label><select id="lpColDescripcion" onchange="lpAnalizar()">${opcCol(r.columnas.descripcion)}</select></div>
      <div class="field"><label>Columna del precio de lista</label><select id="lpColPrecio" onchange="lpAnalizar()">${opcCol(r.columnas.precio)}</select></div>
    </div>
    <div class="small">${r.filaEncabezado ? `Encabezados en la fila ${r.filaEncabezado} de la hoja "${escapeHtml(r.hoja)}".` : 'No se encontraron encabezados: revisá que las columnas elegidas sean las correctas.'} Si alguna columna está mal, elegí la correcta y la vista previa se recalcula.</div>
    <p style="margin:10px 0 6px"><b>${s.filas}</b> productos en la planilla de <b>${escapeHtml(r.proveedor)}</b>:
      <b>${s.actualiza}</b> se actualizan${s.reactiva ? ` (${s.reactiva} estaban desactivados y se reactivan)` : ''}${s.cambia_proveedor ? ` (${s.cambia_proveedor} estaban con otro proveedor y pasan a ${escapeHtml(r.proveedor)})` : ''},
      <b>${s.nuevo}</b> nuevo(s) se crean${s.nuevo && familiaNuevos ? ` en la familia ${escapeHtml(familiaNuevos.nombre)}` : ''},
      <b>${s.igual}</b> sin cambios${s.otro_proveedor ? `, <b>${s.otro_proveedor}</b> con el código cargado en otro proveedor (no se tocan — <label style="white-space:nowrap"><input type="checkbox" onchange="document.getElementById('lpPasarOtroProveedor').checked = this.checked; lpAnalizar()"> pasarlos a ${escapeHtml(r.proveedor)} y actualizarlos</label>)` : ''}${s.nuevo_omitido ? `, ${s.nuevo_omitido} nuevos que no se crean` : ''}${s.repetido ? `, ${s.repetido} repetidos` : ''}${s.omitido ? `, ${s.omitido} servicios (no se tocan)` : ''}${s.error ? `, <b>${s.error}</b> con error` : ''}.
      <b>${s.netos}</b> van como "neto" (sin descuento).</p>
    ${s.del_proveedor > 0 && s.nuevo > s.actualiza + s.igual
      ? `<div class="notice" style="margin:8px 0;border-left-color:var(--red);background:color-mix(in srgb, var(--red) 10%, var(--card))"><b>Ojo antes de aplicar:</b> ya tenés ${s.del_proveedor} producto(s) de ${escapeHtml(r.proveedor)} cargados, pero la mayoría de la planilla aparece como <b>nueva</b>. Puede ser que los códigos estén escritos distinto en el sistema que en la planilla (por ejemplo, con letras o ceros adelante), o que la columna del código no sea la correcta. Si aplicás así, se van a crear productos repetidos. Revisá la columna del código y algunos productos antes de seguir.</div>`
      : ''}
    <div class="toolbar" style="gap:6px">
      ${chip('cambios', 'Lo que cambia', s.actualiza + s.nuevo)}
      ${chip('actualiza', 'Se actualizan', s.actualiza)}
      ${chip('nuevo', 'Nuevos', s.nuevo)}
      ${chip('igual', 'Sin cambios', s.igual)}
      ${chip('cambia_proveedor', 'Cambian de proveedor', s.cambia_proveedor)}
      ${chip('otro_proveedor', 'Otro proveedor', s.otro_proveedor)}
      ${chip('error', 'Con error', s.error)}
      ${chip('repetido', 'Repetidos', s.repetido)}
      ${chip('todas', 'Todas')}
      <div class="field" style="min-width:220px"><input id="lpFiltro" placeholder="Buscar código o descripción…" value="${escapeHtml(filtro)}" oninput="renderListaProveedor(); this.focus(); this.setSelectionRange(this.value.length, this.value.length)"></div>
    </div>
    <div class="table-wrap" style="max-height:340px;margin-top:6px"><table>
      <thead><tr><th>Fila</th><th>Código</th><th>Descripción</th><th>Lista</th><th>Desc.</th><th>Costo</th><th>Precio final</th><th>Débito / Transf.</th><th>Efectivo</th><th>Qué pasa</th></tr></thead>
      <tbody>${filasHtml || '<tr><td colspan="10" class="small">Nada para mostrar con este filtro.</td></tr>'}</tbody>
    </table></div>
    <div class="small" style="margin-top:4px">${enVista.length > MAX ? `Mostrando ${MAX} de ${enVista.length}: usá el buscador para ver otros.` : `${enVista.length} fila(s).`}</div>
    ${faltantesHtml}
    <div class="toolbar" style="margin-top:12px">
      <button class="btn primary" onclick="lpAplicar()">Aplicar: actualizar ${s.actualiza} y crear ${s.nuevo}</button>
      <button class="btn outline" onclick="cerrarListaProveedor()">Cancelar</button>
    </div>`;
}

async function lpAplicar() {
  if (!lpUltimo) return;
  const s = lpUltimo.resumen;
  const desactiva = document.getElementById('lpDesactivarFaltantes').checked ? s.faltantes : 0;
  const texto =
    `Se van a actualizar ${s.actualiza} producto(s)${s.cambia_proveedor ? ` (${s.cambia_proveedor} pasan de otro proveedor a ${lpUltimo.proveedor})` : ''} y crear ${s.nuevo} nuevo(s)` +
    (desactiva ? `, y desactivar ${desactiva} que no vienen en la lista` : '') +
    '.\n\nSi sale mal, lo podés volver atrás con el botón "↩️ Deshacer" en Productos. ¿Aplicar?';
  if (!confirm(texto)) return;
  const fd = lpFormData();
  if (!fd) return;
  const res = await fetch('/api/productos/lista-proveedor/aplicar', { method: 'POST', body: fd });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  try {
    localStorage.setItem(
      CLAVE_LISTA_PROV,
      JSON.stringify({
        proveedor_id: document.getElementById('lpProveedor').value,
        descuento: document.getElementById('lpDescuento').value,
        texto: document.getElementById('lpTextoNeto').value,
        iva: document.getElementById('lpIva').value,
        margen: document.getElementById('lpMargen').value,
      })
    );
  } catch {
    // no se pudo recordar: la próxima vez se cargan a mano
  }
  const a = data.aplicado;
  alert(`Listo: se actualizaron ${a.actualizados} producto(s) y se crearon ${a.creados}.${a.desactivados ? ` Se desactivaron ${a.desactivados}.` : ''}\n\nSi algo salió mal, en Productos tenés el botón "↩️ Deshacer".`);
  cerrarListaProveedor();
  cargarProductos();
}

// ============================================================
// FAMILIAS
// ============================================================
let familiaEditId = null;

async function cargarFamiliasTabla() {
  const res = await fetch('/api/familias');
  const familias = await res.json();
  const tbody = document.getElementById('familiasBody');
  tbody.innerHTML = '';
  familias.forEach((f) => tbody.appendChild(filaFamilia(f)));
}

function filaFamilia(f) {
  const tr = document.createElement('tr');
  const estado = f.activo
    ? '<span class="status s-ok">Activa</span>'
    : '<span class="status s-bad">Inactiva</span>';
  tr.innerHTML = `
    <td>${f.nombre}</td>
    <td>${f.margen ?? 115}%</td>
    <td>${f.descuento_debito}%</td>
    <td>${f.descuento_efectivo}%</td>
    <td>${f.usa_precio_rendicion ? 'Sí' : '—'}</td>
    <td>${f.usa_mano_obra ? 'Sí' : '—'}</td>
    <td>${estado}</td>
    <td>
      <button class="btn light" onclick="openFamilia(${f.id})">Editar</button>
      <button class="btn light" onclick="toggleFamiliaActiva(${f.id}, ${f.activo})">${f.activo ? 'Desactivar' : 'Activar'}</button>
      <button class="btn light" onclick="eliminarFamilia(${f.id})">Eliminar</button>
    </td>
  `;
  return tr;
}

async function openFamilia(id) {
  familiaEditId = id || null;
  document.getElementById('familiaTitulo').textContent = id ? 'Editar familia' : 'Nueva familia';
  document.getElementById('famActivaWrap').style.display = id ? 'block' : 'none';

  if (id) {
    const familias = await (await fetch('/api/familias')).json();
    const f = familias.find((x) => x.id === id);
    document.getElementById('famNombre').value = f.nombre;
    document.getElementById('famDebito').value = f.descuento_debito;
    document.getElementById('famEfectivo').value = f.descuento_efectivo;
    document.getElementById('famMargen').value = f.margen ?? 115;
    sincronizarFormaCalculo('famFormaCalculo', 'famMargen');
    document.getElementById('famUsaRendicion').checked = !!f.usa_precio_rendicion;
    document.getElementById('famUsaManoObra').checked = !!f.usa_mano_obra;
    document.getElementById('famPreguntaPila').checked = !!f.pregunta_pila;
    document.getElementById('famActiva').checked = !!f.activo;
  } else {
    document.getElementById('famNombre').value = '';
    document.getElementById('famDebito').value = 20;
    document.getElementById('famEfectivo').value = 30;
    document.getElementById('famMargen').value = 115;
    sincronizarFormaCalculo('famFormaCalculo', 'famMargen');
    document.getElementById('famUsaRendicion').checked = false;
    document.getElementById('famUsaManoObra').checked = false;
    document.getElementById('famPreguntaPila').checked = false;
    document.getElementById('famActiva').checked = true;
  }
  document.getElementById('familiaModal').classList.add('open');
}

function closeFamilia() {
  document.getElementById('familiaModal').classList.remove('open');
  familiaEditId = null;
}

async function guardarFamilia() {
  const payload = {
    nombre: document.getElementById('famNombre').value.trim(),
    descuento_debito: Number(document.getElementById('famDebito').value) || 0,
    descuento_efectivo: Number(document.getElementById('famEfectivo').value) || 0,
    margen: document.getElementById('famMargen').value,
    usa_precio_rendicion: document.getElementById('famUsaRendicion').checked,
    usa_mano_obra: document.getElementById('famUsaManoObra').checked,
    pregunta_pila: document.getElementById('famPreguntaPila').checked,
    activo: document.getElementById('famActiva').checked,
  };
  if (!payload.nombre) {
    alert('El nombre es obligatorio.');
    return;
  }
  const url = familiaEditId ? `/api/familias/${familiaEditId}` : '/api/familias';
  const method = familiaEditId ? 'PUT' : 'POST';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  closeFamilia();
  cargarFamiliasTabla();
  cargarFamiliasGlobal();
}

async function toggleFamiliaActiva(id, activo) {
  await fetch(`/api/familias/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ activo: !activo }),
  });
  cargarFamiliasTabla();
  cargarFamiliasGlobal();
}

async function eliminarFamilia(id) {
  if (!confirm('¿Eliminar esta familia? Solo se puede si ningún producto activo la usa.')) return;
  const res = await fetch(`/api/familias/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json();
    alert('Error: ' + data.error);
    return;
  }
  cargarFamiliasTabla();
  cargarFamiliasGlobal();
}

// ============================================================
// CLIENTES
// ============================================================
let clienteEditId = null;
let vehiculosEnEdicion = [];

async function cargarClientes() {
  const q = document.getElementById('cliSearch').value.trim();
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  const res = await fetch('/api/clientes?' + params.toString());
  const rows = await res.json();
  const tbody = document.getElementById('cliBody');
  tbody.innerHTML = '';
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="small">Sin resultados.</td></tr>';
    return;
  }
  rows.forEach((c) => tbody.appendChild(filaCliente(c)));
}

function filaCliente(c) {
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td>${c.codigo}</td>
    <td>${c.nombre}</td>
    <td>${c.documento || c.cuit || '—'}</td>
    <td>${c.telefono || '—'}</td>
    <td>${c.condicion_iva}</td>
    <td>${
      c.venta_a_credito
        ? `<span class="status ${Number(c.saldo_cta_cte) > 0 ? 's-bad' : 's-blue'}" style="cursor:pointer" onclick="abrirCtaCte(${c.id}, '${c.nombre.replace(/'/g, "\\'")}')" title="Ver movimientos de cuenta corriente">$ ${money.format(c.saldo_cta_cte)}</span>`
        : '—'
    }</td>
    <td>${c.patentes || '—'}</td>
    <td>
      <button class="btn light" onclick="openCliente(${c.id})">Ver / Editar</button>
      <button class="btn primary" onclick="elegirClienteParaVenta(${c.id})">Usar en venta</button>
    </td>
  `;
  return tr;
}

document.getElementById('btnBuscarCli').addEventListener('click', cargarClientes);
document.getElementById('cliSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') cargarClientes(); });
document.getElementById('cliSearch').addEventListener('input', cargarClientes);

function toggleLimiteCredito() {
  document.getElementById('cliLimiteField').style.display = document.getElementById('cliVentaCredito').checked ? 'block' : 'none';
}

function filaVehiculoModal(v) {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td>${v.marca_modelo || '—'}</td><td>${v.patente || '—'}</td><td><button class="btn light" onclick="quitarVehiculoUI(${v.id})">Quitar</button></td>`;
  return tr;
}
function renderVehiculosModal() {
  const tbody = document.getElementById('cliVehiculosBody');
  tbody.innerHTML = '';
  vehiculosEnEdicion.forEach((v) => tbody.appendChild(filaVehiculoModal(v)));
}

let vehiculoTempId = -1;

async function agregarVehiculoUI() {
  const marca_modelo = prompt('Marca / Modelo del vehículo:');
  if (marca_modelo == null) return;
  const patente = prompt('Patente:');
  if (patente == null) return;
  if (!clienteEditId) {
    // Cliente todavía no guardado: se acumula localmente y se sube recién al guardar.
    vehiculosEnEdicion.push({ id: vehiculoTempId--, marca_modelo, patente });
    renderVehiculosModal();
    return;
  }
  const res = await fetch(`/api/clientes/${clienteEditId}/vehiculos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ marca_modelo, patente }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  vehiculosEnEdicion.push(data);
  renderVehiculosModal();
}

async function quitarVehiculoUI(vehiculoId) {
  if (!confirm('¿Quitar este vehículo del cliente?')) return;
  if (vehiculoId > 0) {
    await fetch(`/api/clientes/vehiculos/${vehiculoId}`, { method: 'DELETE' });
  }
  vehiculosEnEdicion = vehiculosEnEdicion.filter((v) => v.id !== vehiculoId);
  renderVehiculosModal();
}

// Buscador en vivo mientras se tipea el DNI o CUIT: a medida que se
// agregan dígitos va mostrando como sugerencias los clientes existentes
// que coinciden hasta ahora (para elegir uno y no duplicarlo), y en cuanto
// no queda ninguna coincidencia lo marca como cliente nuevo. clienteEditId
// se manda como excluir_id para no sugerirse a sí mismo al editar una
// ficha ya cargada.
async function buscarSugerenciasDocCliente(tipo) {
  const inputId = tipo === 'documento' ? 'cliDocumento' : 'cliCuit';
  const valor = document.getElementById(inputId).value.trim();
  const cont = document.getElementById(tipo === 'documento' ? 'cliDocumentoResultados' : 'cliCuitResultados');
  const estado = document.getElementById(tipo === 'documento' ? 'cliDocumentoEstadoDup' : 'cliCuitEstadoDup');
  if (valor.length < 3) {
    cont.style.display = 'none';
    estado.textContent = '';
    return;
  }
  const params = new URLSearchParams({ tipo, valor });
  if (clienteEditId) params.set('excluir_id', clienteEditId);
  const rows = await (await fetch('/api/clientes/buscar-documento-cuit?' + params.toString())).json();
  if (!rows.length) {
    cont.style.display = 'none';
    estado.className = 'small text-green';
    estado.textContent = '✅ Sin coincidencias: es un cliente nuevo';
    return;
  }
  estado.textContent = '';
  cont.innerHTML = rows
    .map(
      (c) =>
        `<div class="search-result-item" onclick='elegirClienteSugerido(${c.id})'><b>${c.nombre}</b> — N° ${c.codigo}<div class="small">${
          tipo === 'documento' ? 'DNI ' + (c.documento || '') : 'CUIT ' + (c.cuit || '')
        }</div></div>`
    )
    .join('');
  cont.style.display = 'block';
}
function verificarDniDuplicado() {
  buscarSugerenciasDocCliente('documento');
}
function verificarCuitDuplicado() {
  buscarSugerenciasDocCliente('cuit');
}
async function elegirClienteSugerido(id) {
  document.getElementById('cliDocumentoResultados').style.display = 'none';
  document.getElementById('cliCuitResultados').style.display = 'none';
  await openCliente(id);
}

// Al completar el CUIT en la ficha de cliente, trae razón social y
// domicilio desde ARCA para no tener que tipearlos a mano. Solo pisa los
// campos que estén vacíos (así no borra datos ya cargados si solo se está
// corrigiendo el CUIT de un cliente existente).
async function buscarClienteEnArca() {
  const cuitInput = document.getElementById('cliCuit');
  const estado = document.getElementById('cliCuitEstadoArca');
  const cuit = cuitInput.value.replace(/\D/g, '');
  if (cuit.length !== 11) {
    estado.textContent = '';
    return;
  }
  estado.textContent = 'Buscando en ARCA...';
  try {
    const res = await fetch('/api/clientes/consultar-cuit/' + cuit);
    const data = await res.json();
    if (!res.ok) {
      estado.textContent = '⚠️ ' + data.error;
      return;
    }
    const nombreEl = document.getElementById('cliNombre');
    const direccionEl = document.getElementById('cliDireccion');
    const localidadEl = document.getElementById('cliLocalidad');
    if (data.nombre && !nombreEl.value.trim()) nombreEl.value = data.nombre;
    if (data.direccion && !direccionEl.value.trim()) direccionEl.value = data.direccion;
    if (data.localidad && !localidadEl.value.trim()) localidadEl.value = data.localidad;
    if (data.condicion_iva) document.getElementById('cliCondicionIva').value = data.condicion_iva;
    estado.textContent = '✅ Datos completados desde ARCA';
  } catch (err) {
    estado.textContent = '⚠️ No se pudo conectar con ARCA';
  }
}

async function openCliente(id) {
  clienteEditId = id || null;
  document.getElementById('clienteTitulo').textContent = id ? 'Editar cliente' : 'Nuevo cliente';
  document.getElementById('btnEliminarCli').style.display = id ? 'inline-block' : 'none';

  const c = id ? await (await fetch(`/api/clientes/${id}`)).json() : null;
  document.getElementById('clienteCodigoBadge').textContent = c ? `N° cliente: ${c.codigo}` : '';
  document.getElementById('cliNombre').value = c ? c.nombre : '';
  document.getElementById('cliCondicionIva').value = c ? c.condicion_iva : 'Consumidor Final';
  document.getElementById('cliDocumento').value = c ? c.documento || '' : '';
  document.getElementById('cliCuit').value = c ? c.cuit || '' : '';
  document.getElementById('cliCuitEstadoArca').textContent = '';
  document.getElementById('cliDocumentoEstadoDup').textContent = '';
  document.getElementById('cliCuitEstadoDup').textContent = '';
  document.getElementById('cliDocumentoResultados').style.display = 'none';
  document.getElementById('cliCuitResultados').style.display = 'none';
  document.getElementById('cliTelefono').value = c ? c.telefono || '' : '';
  document.getElementById('cliEmail').value = c ? c.email || '' : '';
  document.getElementById('cliDireccion').value = c ? c.direccion || '' : '';
  document.getElementById('cliLocalidad').value = c ? c.localidad || '' : '';
  document.getElementById('cliVentaCredito').checked = c ? !!c.venta_a_credito : false;
  document.getElementById('cliLimiteCredito').value = c ? c.limite_credito : '';
  toggleLimiteCredito();
  vehiculosEnEdicion = c ? c.vehiculos : [];
  renderVehiculosModal();
  document.getElementById('clienteModal').classList.add('open');
}

function closeCliente() {
  document.getElementById('clienteModal').classList.remove('open');
  clienteEditId = null;
  vehiculosEnEdicion = [];
  clienteModalOrigenVenta = false;
}

async function guardarCliente() {
  const payload = {
    nombre: document.getElementById('cliNombre').value.trim(),
    condicion_iva: document.getElementById('cliCondicionIva').value,
    documento: document.getElementById('cliDocumento').value.trim() || null,
    cuit: document.getElementById('cliCuit').value.trim() || null,
    telefono: document.getElementById('cliTelefono').value.trim() || null,
    email: document.getElementById('cliEmail').value.trim() || null,
    direccion: document.getElementById('cliDireccion').value.trim() || null,
    localidad: document.getElementById('cliLocalidad').value.trim() || null,
    venta_a_credito: document.getElementById('cliVentaCredito').checked,
    limite_credito: Number(document.getElementById('cliLimiteCredito').value) || 0,
  };
  if (!payload.nombre) {
    alert('El nombre / razón social es obligatorio.');
    return;
  }
  const url = clienteEditId ? `/api/clientes/${clienteEditId}` : '/api/clientes';
  const method = clienteEditId ? 'PUT' : 'POST';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  if (!clienteEditId) {
    // Recién creado: subimos los vehículos que se habían cargado localmente antes de guardar.
    const pendientes = vehiculosEnEdicion.filter((v) => v.id < 0);
    for (const v of pendientes) {
      const vres = await fetch(`/api/clientes/${data.id}/vehiculos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ marca_modelo: v.marca_modelo, patente: v.patente }),
      });
      if (!vres.ok) {
        const verr = await vres.json();
        alert(`Cliente guardado, pero no se pudo agregar el vehículo ${v.patente}: ${verr.error}`);
      }
    }
    const actualizado = await (await fetch(`/api/clientes/${data.id}`)).json();
    if (clienteModalOrigenVenta) {
      // Se creó desde la búsqueda rápida de la pantalla de Venta: lo dejamos
      // seleccionado ahí mismo y cerramos, sin quedarse en modo edición.
      clienteModalOrigenVenta = false;
      closeCliente();
      elegirClienteEnVenta(actualizado);
      cargarClientes();
      return;
    }
    clienteEditId = data.id;
    document.getElementById('clienteTitulo').textContent = 'Editar cliente';
    document.getElementById('clienteCodigoBadge').textContent = `N° cliente: ${data.codigo}`;
    document.getElementById('btnEliminarCli').style.display = 'inline-block';
    vehiculosEnEdicion = actualizado.vehiculos;
    renderVehiculosModal();
  } else if (clienteModalOrigenVenta) {
    // Se editó desde la pantalla de Venta el mismo cliente que ya estaba
    // elegido ahí: refrescamos nombre/datos en el encabezado y cerramos,
    // sin quedarse en modo edición.
    clienteModalOrigenVenta = false;
    closeCliente();
    if (clienteVentaActual && clienteVentaActual.id === data.id) {
      elegirClienteEnVenta(data);
    }
    cargarClientes();
    return;
  }
  cargarClientes();
}

async function eliminarCliente() {
  if (!clienteEditId) return;
  if (!confirm('¿Desactivar este cliente?')) return;
  await fetch(`/api/clientes/${clienteEditId}`, { method: 'DELETE' });
  closeCliente();
  cargarClientes();
}

async function importarClientesExcel(event) {
  const input = event.target;
  const archivo = input.files[0];
  if (!archivo) return;
  if (!confirm(`¿Importar "${archivo.name}"? Se agregan solo los clientes con un código que todavía no existe en el sistema; los que ya existen se saltean (no se duplican ni se actualizan).`)) {
    input.value = '';
    return;
  }
  const formData = new FormData();
  formData.append('archivo', archivo);
  const boton = document.querySelector('button[onclick*="cliImportarInput"]');
  const textoOriginal = boton.textContent;
  boton.textContent = 'Importando...';
  boton.disabled = true;
  try {
    const res = await fetch('/api/clientes/importar', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok) {
      alert('Error al importar: ' + data.error);
      return;
    }
    let msg = `Importación completa.\nClientes creados: ${data.creados}\nYa existían (salteados): ${data.omitidos}`;
    if (data.recodificados) msg += `\nSin código en la planilla (se les asignó uno nuevo): ${data.recodificados}`;
    if (data.totalErrores) msg += `\nFilas con error: ${data.totalErrores}`;
    alert(msg);
    cargarClientes();
  } catch (err) {
    alert('Error al importar: ' + err.message);
  } finally {
    boton.textContent = textoOriginal;
    boton.disabled = false;
    input.value = '';
  }
}

// Carga masiva del stock físico real al poner el sistema en marcha, para no
// tener que tipear el stock de cada producto a mano uno por uno. Se puede
// correr más de una vez sin duplicar nada: siempre DEJA el stock en la
// cantidad de la fila (no lo suma).
async function importarStockExcel(event) {
  const input = event.target;
  const archivo = input.files[0];
  if (!archivo) return;
  if (
    !confirm(
      `¿Importar "${archivo.name}"? Columnas esperadas: Código (el mismo que ya tiene el producto cargado acá) y Cantidad. El stock del producto queda en esa cantidad exacta (no se suma a lo que ya tenía).`
    )
  ) {
    input.value = '';
    return;
  }
  const formData = new FormData();
  formData.append('archivo', archivo);
  const boton = document.querySelector('button[onclick*="stockImportarInput"]');
  const textoOriginal = boton.textContent;
  boton.textContent = 'Importando...';
  boton.disabled = true;
  try {
    const res = await fetch('/api/productos/importar-stock', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok) {
      alert('Error al importar: ' + data.error);
      return;
    }
    let msg = `Importación completa.\nProductos actualizados: ${data.cargados}`;
    if (data.sinCambios) msg += `\nYa tenían esa misma cantidad (sin cambios): ${data.sinCambios}`;
    if (data.noEncontrados) msg += `\nCódigos no encontrados (revisar a mano): ${data.noEncontrados}`;
    if (data.totalErrores) msg += `\nFilas con error: ${data.totalErrores}`;
    alert(msg);
    cargarStock();
  } catch (err) {
    alert('Error al importar: ' + err.message);
  } finally {
    boton.textContent = textoOriginal;
    boton.disabled = false;
    input.value = '';
  }
}

async function importarSaldosExcel(event) {
  const input = event.target;
  const archivo = input.files[0];
  if (!archivo) return;
  if (
    !confirm(
      `¿Importar "${archivo.name}"? Columnas esperadas, en este orden: Código (el mismo que ya tiene el cliente cargado acá) | Razón Social (solo informativa) | Número de Factura | Monto. Cada factura queda como una deuda que se puede cancelar por separado. Si una factura ya fue importada antes para ese cliente, se saltea, para no duplicarla.`
    )
  ) {
    input.value = '';
    return;
  }
  const formData = new FormData();
  formData.append('archivo', archivo);
  const boton = document.querySelector('button[onclick*="cliImportarSaldosInput"]');
  const textoOriginal = boton.textContent;
  boton.textContent = 'Importando...';
  boton.disabled = true;
  try {
    const res = await fetch('/api/clientes/importar-saldos', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok) {
      alert('Error al importar: ' + data.error);
      return;
    }
    let msg = `Importación completa.\nFacturas cargadas: ${data.cargados}`;
    if (data.noEncontrados) msg += `\nCódigos no encontrados (revisar a mano): ${data.noEncontrados}`;
    if (data.yaImportadas) msg += `\nFacturas ya importadas antes (salteadas): ${data.yaImportadas}`;
    if (data.sinMonto) msg += `\nFilas sin monto o en $0 (ignoradas): ${data.sinMonto}`;
    if (data.totalErrores) msg += `\nFilas con error: ${data.totalErrores}`;
    alert(msg);
    cargarClientes();
  } catch (err) {
    alert('Error al importar: ' + err.message);
  } finally {
    boton.textContent = textoOriginal;
    boton.disabled = false;
    input.value = '';
  }
}

// ============================================================
// CUENTA CORRIENTE DE CLIENTES
// ============================================================
let ctaCteClienteId = null;

// Si la venta es Factura A/B (tiene número de comprobante fiscal real), en
// cuenta corriente se identifica por ESE número — no por el número interno
// de venta, que no es el que el cliente reconoce en su factura.
function etiquetaComprobanteVenta(numero, numeroComprobante, tipoComprobante) {
  const esFacturaAB = (tipoComprobante === 'Factura A' || tipoComprobante === 'Factura B') && numeroComprobante;
  return esFacturaAB ? `Factura N° ${numeroComprobante}` : `Venta N° ${numero}`;
}

async function abrirCtaCte(clienteId, nombre) {
  ctaCteClienteId = clienteId;
  document.getElementById('ctaCteTitulo').textContent = `Cuenta Corriente — ${nombre}`;
  document.getElementById('ctaCteMontoCobro').value = '';
  await cargarCtaCte();
  document.getElementById('ctaCteModal').classList.add('open');
}

function closeCtaCte() {
  document.getElementById('ctaCteModal').classList.remove('open');
  ctaCteClienteId = null;
}

let ctaCtePendientesCache = [];

async function cargarCtaCte() {
  const cliente = await (await fetch(`/api/clientes/${ctaCteClienteId}`)).json();
  document.getElementById('ctaCteSaldo').textContent = `$ ${money.format(cliente.saldo_cta_cte)}`;
  document.getElementById('ctaCteSaldo').className = Number(cliente.saldo_cta_cte) > 0 ? 'status s-bad' : 'status s-blue';

  ctaCtePendientesCache = await (await fetch(`/api/clientes/${ctaCteClienteId}/cta-cte/pendientes`)).json();
  const select = document.getElementById('ctaCteVentaSelect');
  select.innerHTML =
    '<option value="">Pago libre (se aplica a la factura más vieja primero)</option>' +
    ctaCtePendientesCache
      .map(
        (v, i) =>
          `<option value="${i}">${v.tipo === 'migrada' ? `Factura N° ${v.numero} (migrada)` : etiquetaComprobanteVenta(v.numero, v.numero_comprobante, v.tipo_comprobante)} — $ ${money.format(v.saldo_pendiente)} pendiente</option>`
      )
      .join('');

  const movs = await (await fetch(`/api/clientes/${ctaCteClienteId}/cta-cte/movimientos`)).json();
  const tbody = document.getElementById('ctaCteBody');
  tbody.innerHTML = '';
  if (!movs.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted)">Todavía no hay movimientos.</td></tr>';
    return;
  }
  const TIPO_LABEL = { saldo_inicial: 'Saldo inicial', venta: 'Venta', pago: 'Pago', ajuste: 'Ajuste', nota_credito: 'Nota de crédito' };
  movs.forEach((m, i) => {
    const tr = document.createElement('tr');
    const fecha = new Date(m.creado_en.replace(' ', 'T')).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
    // Solo el ÚLTIMO movimiento se puede deshacer (y solo si es un cobro):
    // misma regla que aplica el servidor, así el botón no aparece donde
    // igual iba a fallar.
    const puedeDeshacer = i === 0 && m.tipo === 'pago' && session.rol !== 'VENTA';
    tr.innerHTML = `
      <td>${fecha}</td>
      <td>${TIPO_LABEL[m.tipo] || m.tipo}${m.venta_numero ? ` (${etiquetaComprobanteVenta(m.venta_numero, m.venta_numero_comprobante, m.venta_tipo_comprobante)})` : ''}${m.tipo === 'pago' && m.forma_pago ? ` · ${m.forma_pago}` : ''}<br><span class="small" style="color:var(--muted)">${m.motivo || ''}</span></td>
      <td style="text-align:right;white-space:nowrap;color:${m.monto > 0 ? 'var(--red)' : 'inherit'}">${m.monto > 0 ? '+' : ''}$ ${money.format(m.monto)}</td>
      <td style="text-align:right;white-space:nowrap"><b>$ ${money.format(m.saldo_resultante)}</b></td>
      <td style="white-space:nowrap">${puedeDeshacer ? `<button class="btn light" onclick="deshacerCobroCtaCte(${m.id})" title="Deshace este cobro para volver a cargarlo bien (ej. con otra forma de pago)">↩️ Deshacer</button>` : ''}</td>
    `;
    tbody.appendChild(tr);
  });
}

// Deshace el último cobro cargado (ej. se puso Efectivo y fue Transferencia):
// el saldo vuelve a subir, las facturas que había saldado vuelven a quedar
// pendientes y en caja se compensa el ingreso equivocado con un egreso por
// la misma forma de pago. Después se carga el cobro de nuevo, bien.
async function deshacerCobroCtaCte(movId) {
  if (
    !confirm(
      '¿Deshacer este cobro? El saldo del cliente vuelve a subir, las facturas que había saldado vuelven a quedar pendientes, y en la caja se compensa el ingreso con un egreso por la misma forma de pago. Después podés volver a cargarlo con la forma de pago correcta.'
    )
  )
    return;
  const res = await fetch(`/api/clientes/${ctaCteClienteId}/cta-cte/cobros/${movId}/deshacer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario_id: session.id, terminal: session.rol }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  alert(`Listo, se deshizo el cobro de $ ${money.format(data.monto)} (${data.forma_pago}). Ahora podés volver a cargarlo con la forma de pago correcta.`);
  await cargarCtaCte();
  cargarClientes();
}

// Al elegir una factura puntual, precarga el monto con lo que le queda
// pendiente a ESA venta (se puede bajar a mano para un pago parcial de esa
// misma factura, pero no puede superarlo — eso lo valida el servidor).
function cambiarVentaSeleccionadaCtaCte() {
  const idx = document.getElementById('ctaCteVentaSelect').value;
  if (idx === '') return;
  const deuda = ctaCtePendientesCache[Number(idx)];
  if (deuda) document.getElementById('ctaCteMontoCobro').value = deuda.saldo_pendiente;
}

async function registrarCobroCtaCte() {
  const monto = Number(document.getElementById('ctaCteMontoCobro').value);
  const forma_pago = document.getElementById('ctaCteFormaPago').value;
  const idx = document.getElementById('ctaCteVentaSelect').value;
  const deudaSeleccionada = idx === '' ? null : ctaCtePendientesCache[Number(idx)];
  if (!monto || monto <= 0) {
    alert('Ingresá un monto válido.');
    return;
  }
  const res = await fetch(`/api/clientes/${ctaCteClienteId}/cta-cte/cobro`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      monto,
      forma_pago,
      deuda_id: deudaSeleccionada ? deudaSeleccionada.id : null,
      deuda_tipo: deudaSeleccionada ? deudaSeleccionada.tipo : null,
      usuario_id: session.id,
      terminal: session.rol,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  document.getElementById('ctaCteMontoCobro').value = '';
  closeCtaCte();
  await cargarClientes();
  mostrarTicketCtaCte(data);
}

// ============================================================
// PANTALLA "CUENTA CORRIENTE" — todas las deudas de clientes
// ============================================================
async function cargarCcDeudas() {
  const rows = await (await fetch('/api/clientes/cta-cte/deudas')).json();
  const tbody = document.getElementById('ccDeudasBody');
  tbody.innerHTML = '';
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted)">No hay clientes con cuenta corriente pendiente ni con movimientos en los últimos 30 días.</td></tr>';
    return;
  }
  rows.forEach((c) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${c.codigo}</td>
      <td>${c.nombre}</td>
      <td>${c.telefono || '—'}</td>
      <td><span class="status ${Number(c.saldo_cta_cte) > 0 ? 's-bad' : 's-blue'}">$ ${money.format(c.saldo_cta_cte)}</span></td>
      <td><button class="btn light" onclick="abrirCtaCte(${c.id}, '${c.nombre.replace(/'/g, "\\'")}')">Ver / Cobrar</button></td>
    `;
    tbody.appendChild(tr);
  });
}

// Comprobante imprimible de un cobro de Cta. Cte.: cuánto debía, cuánto pagó
// y con qué, y cuánto le queda (o "CUENTA SALDADA" si llegó a $0).
function construirTicketCtaCteHtml(data) {
  const saldada = Number(data.saldo_nuevo) <= 0;
  const ventasHtml =
    data.ventas_afectadas && data.ventas_afectadas.length
      ? `<b>FACTURAS ABONADAS</b><br>${data.ventas_afectadas
          .map(
            (v) =>
              `${v.tipo === 'migrada' ? `Factura N° ${v.numero}` : etiquetaComprobanteVenta(v.numero, v.numero_comprobante, v.tipo_comprobante)}&nbsp;&nbsp;${moneyStr(v.aplicado)}${v.saldada ? ' (saldada)' : ' (parcial)'}<br>`
          )
          .join('')}<hr>`
      : '';
  return `
    ${ticketEncabezadoHtml()}
    <div class="center">COMPROBANTE DE PAGO — CUENTA CORRIENTE</div><hr>
    Cliente: ${data.cliente_nombre}<br>
    Fecha: ${new Date().toLocaleString('es-AR')}<hr>
    SALDO ANTERIOR&nbsp;&nbsp;${moneyStr(data.saldo_anterior)}<br>
    PAGO (${data.forma_pago})&nbsp;&nbsp;${moneyStr(-data.monto_pagado)}<hr>
    ${ventasHtml}
    SALDO ACTUAL&nbsp;&nbsp;<b>${moneyStr(data.saldo_nuevo)}</b><br>
    ${saldada ? '<hr><div class="center"><b>CUENTA SALDADA</b></div>' : ''}
    ${ticketPieHtml()}
  `;
}

function mostrarTicketCtaCte(data) {
  ultimoDocumentoParaTicket = { tipo: 'cta-cte', data };
  document.getElementById('btnEnviarImagenWhatsapp').style.display = 'none';
  document.getElementById('btnEnviarImagenA4Whatsapp').style.display = 'none';
  document.getElementById('btnDescargarPdfA4').style.display = 'none';
  document.getElementById('btnImprimirA4').style.display = 'none';
  document.getElementById('btnEditarTicketRendicion').style.display = 'none';
  document.getElementById('btnEditarTicketCierre').style.display = 'none';
  document.getElementById('btnTicketCajaFuerte').style.display = 'none';
  document.getElementById('btnTicketRendicion').style.display = 'none';
  mostrarTicketComoTermico(construirTicketCtaCteHtml(data));
  showScreen('ticket-screen');
}

// ============================================================
// CAJA Y TURNOS
// ============================================================
let cajaTurnoActual = null;
let cajaMovimientoEditandoId = null;

const FORMATO_MONEDA_CAJA = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
function moneyStr(v) {
  return FORMATO_MONEDA_CAJA.format(Number(v) || 0);
}

// La caja es una sola compartida por todo el negocio (no una por rol/terminal):
// da lo mismo si es ADMIN o CAJA quien mira esta pantalla, siempre se ve el
// mismo turno abierto (o la falta de uno) y el mismo historial completo.
async function cargarCaja() {
  const res = await fetch('/api/caja/turno-activo');
  cajaTurnoActual = await res.json();
  if (!cajaTurnoActual) {
    const sugRes = await fetch('/api/caja/fondo-sugerido');
    const { fondo_sugerido } = await sugRes.json();
    document.getElementById('cajaFondoInicial').value = fondo_sugerido;
  }
  renderCaja();
  cargarHistorialCaja();
}

function renderCaja() {
  const sinTurno = document.getElementById('cajaSinTurno');
  const conTurno = document.getElementById('cajaConTurno');
  if (!cajaTurnoActual) {
    sinTurno.style.display = 'block';
    conTurno.style.display = 'none';
    return;
  }
  sinTurno.style.display = 'none';
  conTurno.style.display = 'block';
  document.getElementById('cajaTurnoNumero').textContent = cajaTurnoActual.numero;
  document.getElementById('cajaTurnoTerminal').textContent = cajaTurnoActual.terminal;
  document.getElementById('cajaTurnoAbiertoEn').textContent = new Date(cajaTurnoActual.abierto_en).toLocaleString('es-AR');
  document.getElementById('cajaTurnoFondo').textContent = moneyStr(cajaTurnoActual.fondo_inicial);
  document.getElementById('cajaTotalIngresos').textContent = moneyStr(cajaTurnoActual.resumen.totalIngresos);
  document.getElementById('cajaTotalEgresos').textContent = moneyStr(cajaTurnoActual.resumen.totalEgresos);
  document.getElementById('cajaEfectivoEsperado').textContent = moneyStr(cajaTurnoActual.resumen.efectivoEsperado);

  const formasBody = document.getElementById('cajaResumenFormasBody');
  const formas = Object.entries(cajaTurnoActual.resumen.porFormaPago);
  formasBody.innerHTML = formas.length
    ? formas.map(([fp, r]) => `<tr><td>${fp}</td><td>${moneyStr(r.ingresos)}</td><td>${moneyStr(r.egresos)}</td></tr>`).join('')
    : '<tr><td colspan="3" class="small">Sin movimientos todavía.</td></tr>';

  const movBody = document.getElementById('cajaMovimientosBody');
  const movimientosManuales = cajaTurnoActual.movimientos.filter((m) => m.categoria !== 'venta');
  // Un cobro de cuenta corriente ya deshecho tiene en este mismo turno un
  // egreso que lo cancela (mismo cobro por cc_movimiento_id, o — en cobros
  // anteriores a que se guardara ese dato — mismo cliente, monto y forma de
  // pago). A esos no se les ofrece deshacer de nuevo.
  const cobroCcYaDeshecho = (m) =>
    cajaTurnoActual.movimientos.some(
      (e) =>
        e.tipo === 'egreso' &&
        e.categoria === 'cuenta_corriente' &&
        e.referencia_tipo !== 'cc_correccion' &&
        (m.cc_movimiento_id
          ? e.cc_movimiento_id === m.cc_movimiento_id
          : e.referencia_id === m.referencia_id && Number(e.monto) === Number(m.monto) && (e.forma_pago || '') === (m.forma_pago || ''))
    );
  const accionesMovimiento = (m) => {
    if (!m.referencia_tipo) {
      return `<button class="btn light" onclick="editarMovimientoCaja(${m.id})">✎</button> <button class="btn light" onclick="quitarMovimientoCaja(${m.id})">✕</button>`;
    }
    if (m.categoria === 'cuenta_corriente' && m.tipo === 'ingreso' && m.referencia_tipo === 'cliente' && !cobroCcYaDeshecho(m)) {
      return `<button class="btn light" onclick="abrirCcFormaPago(${m.id})" title="Corregir solo la forma de pago (no cambia lo que debe el cliente)">💳 Forma de pago</button>
        <button class="btn light" onclick="deshacerCobroCcDesdeCaja(${m.id})" title="Deshace este cobro (el saldo del cliente vuelve a subir y acá se compensa con un egreso) para volver a cargarlo bien">↩️ Deshacer cobro</button>`;
    }
    return '';
  };
  movBody.innerHTML = movimientosManuales.length
    ? [...movimientosManuales].reverse().map((m) => `
        <tr>
          <td>${new Date(m.creado_en).toLocaleString('es-AR')}</td>
          <td>${m.tipo === 'ingreso' ? 'Ingreso' : 'Egreso'}</td>
          <td>${escapeHtml(labelCategoriaMovimiento(m.categoria))}${m.tipo_egreso ? ' — ' + escapeHtml(m.tipo_egreso) : ''}</td>
          <td>${m.concepto || ''}</td>
          <td>${m.forma_pago || ''}${formaCorregidaCobroCc(m)}</td>
          <td>${moneyStr(m.monto)}</td>
          <td style="white-space:nowrap">${accionesMovimiento(m)}</td>
        </tr>
      `).join('')
    : '<tr><td colspan="7" class="small">Sin movimientos manuales todavía.</td></tr>';

  const fondoSiguienteInput = document.getElementById('cajaFondoSiguiente');
  if (!fondoSiguienteInput.value) fondoSiguienteInput.value = cajaTurnoActual.fondo_inicial;
  actualizarCajaFuerteCierre();
}

function actualizarCajaFuerteCierre() {
  const contado = Number(document.getElementById('cajaEfectivoContado').value) || 0;
  const fondoSiguiente = Number(document.getElementById('cajaFondoSiguiente').value) || 0;
  const aCajaFuerte = contado - fondoSiguiente;
  const el = document.getElementById('cajaFuerteCierrePreview');
  el.textContent = aCajaFuerte < 0
    ? 'El fondo para el próximo turno no puede ser mayor al efectivo contado.'
    : `A caja fuerte: ${moneyStr(aCajaFuerte)}`;
}

// ============================================================
// ARQUEO DE BILLETES — para cargar "Fondo para el próximo turno" contando
// los billetes uno por uno en vez de escribir un número a ojo.
// ============================================================
const DENOMINACIONES_ARS = [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20, 10];
let arqueoBilletesTargetId = null;

function abrirArqueoBilletes(targetInputId) {
  arqueoBilletesTargetId = targetInputId;
  const body = document.getElementById('arqueoBilletesBody');
  body.innerHTML = DENOMINACIONES_ARS.map(
    (valor, i) => `
      <tr>
        <td>$ ${money.format(valor)}</td>
        <td><input type="number" min="0" step="1" value="0" style="width:70px" data-valor="${valor}" oninput="actualizarTotalArqueo()" id="arqueoCant${i}"></td>
        <td id="arqueoSubtotal${i}">$ 0</td>
      </tr>`
  ).join('');
  actualizarTotalArqueo();
  document.getElementById('arqueoBilletesModal').classList.add('open');
}

function actualizarTotalArqueo() {
  let total = 0;
  DENOMINACIONES_ARS.forEach((valor, i) => {
    const cantidad = Number(document.getElementById(`arqueoCant${i}`).value) || 0;
    const subtotal = valor * cantidad;
    total += subtotal;
    document.getElementById(`arqueoSubtotal${i}`).textContent = '$ ' + money.format(subtotal);
  });
  document.getElementById('arqueoBilletesTotal').textContent = '$ ' + money.format(total);
  return total;
}

function cerrarArqueoBilletes() {
  document.getElementById('arqueoBilletesModal').classList.remove('open');
  arqueoBilletesTargetId = null;
}

function confirmarArqueoBilletes() {
  const total = actualizarTotalArqueo();
  const target = document.getElementById(arqueoBilletesTargetId);
  target.value = total;
  if (arqueoBilletesTargetId === 'cajaFondoSiguiente') actualizarCajaFuerteCierre();
  if (arqueoBilletesTargetId === 'recupFondoSiguiente') actualizarRecuperarCajaFuertePreview();
  cerrarArqueoBilletes();
}

async function abrirTurnoCaja() {
  const fondo_inicial = document.getElementById('cajaFondoInicial').value;
  const res = await fetch('/api/caja/abrir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ terminal: session.rol, usuario_id: session.id, fondo_inicial }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  cajaTurnoActual = data;
  renderCaja();
  cargarHistorialCaja();
}

async function vaciarMovimientosCajaActual() {
  if (!cajaTurnoActual) return;
  if (!confirm('¿Vaciar TODOS los movimientos de este turno (ventas, cuenta corriente, gastos, todo)? El turno sigue abierto con el mismo fondo inicial, pero el historial de movimientos se borra para siempre.')) return;
  const res = await fetch(`/api/caja/${cajaTurnoActual.id}/movimientos`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  cajaTurnoActual = data;
  renderCaja();
}

// Categoría de los movimientos de caja: lista extensible (el usuario puede
// agregar las que le hagan falta con el botón "+"), no un select fijo — así
// se puede discriminar después en vez de que todo lo que no entra en
// Retiro/Caja fuerte/Gasto/Empleados quede mezclado en "Otro".
const CATEGORIA_MOVIMIENTO_LABEL_FIJA = { retiro: 'Retiro', caja_fuerte: 'Caja fuerte', gasto: 'Gasto', empleados: 'Empleados', otro: 'Otro' };
function labelCategoriaMovimiento(nombre) {
  return CATEGORIA_MOVIMIENTO_LABEL_FIJA[nombre] || nombre;
}
async function cargarCategoriasMovimientoCaja(seleccionar) {
  const categorias = await (await fetch('/api/caja/categorias')).json();
  const sel = document.getElementById('cajaMovCategoria');
  const previo = seleccionar || sel.value || 'retiro';
  sel.innerHTML = categorias
    .map((c) => `<option value="${escapeHtml(c.nombre)}">${escapeHtml(labelCategoriaMovimiento(c.nombre))}</option>`)
    .join('');
  if ([...sel.options].some((o) => o.value === previo)) sel.value = previo;
}
async function agregarCategoriaMovimiento() {
  const nombre = prompt('Nombre de la categoría nueva (ej: Combustible):');
  if (!nombre || !nombre.trim()) return;
  const res = await fetch('/api/caja/categorias', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nombre: nombre.trim() }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  await cargarCategoriasMovimientoCaja(nombre.trim());
}

function mostrarFormMovimientoCaja() {
  cajaMovimientoEditandoId = null;
  document.getElementById('cajaMovTipo').value = 'egreso';
  document.getElementById('cajaMovConcepto').value = '';
  document.getElementById('cajaMovFormaPago').value = 'Efectivo';
  document.getElementById('cajaMovMonto').value = '';
  document.getElementById('btnGuardarMovimientoCaja').textContent = 'Guardar';
  document.getElementById('cajaFormMovimiento').style.display = 'flex';
  cargarCategoriasMovimientoCaja('retiro');
}

function editarMovimientoCaja(movId) {
  const m = cajaTurnoActual.movimientos.find((x) => x.id === movId);
  if (!m) return;
  cajaMovimientoEditandoId = movId;
  document.getElementById('cajaMovTipo').value = m.tipo;
  document.getElementById('cajaMovConcepto').value = m.concepto || '';
  document.getElementById('cajaMovFormaPago').value = m.forma_pago || 'Efectivo';
  document.getElementById('cajaMovMonto').value = m.monto;
  document.getElementById('btnGuardarMovimientoCaja').textContent = 'Guardar cambios';
  document.getElementById('cajaFormMovimiento').style.display = 'flex';
  cargarCategoriasMovimientoCaja(m.categoria);
}

async function quitarMovimientoCaja(movId) {
  const res = await fetch(`/api/caja/${cajaTurnoActual.id}/movimientos/${movId}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  cajaTurnoActual = data;
  renderCaja();
}

async function confirmarMovimientoCaja() {
  const tipo = document.getElementById('cajaMovTipo').value;
  const categoria = document.getElementById('cajaMovCategoria').value;
  const concepto = document.getElementById('cajaMovConcepto').value;
  const forma_pago = document.getElementById('cajaMovFormaPago').value;
  const monto = document.getElementById('cajaMovMonto').value;
  const editando = cajaMovimientoEditandoId;
  const url = editando ? `/api/caja/${cajaTurnoActual.id}/movimientos/${editando}` : `/api/caja/${cajaTurnoActual.id}/movimientos`;
  const res = await fetch(url, {
    method: editando ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tipo, categoria, concepto, forma_pago, monto, usuario_id: session.id }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  cajaTurnoActual = data;
  cajaMovimientoEditandoId = null;
  document.getElementById('cajaMovConcepto').value = '';
  document.getElementById('cajaMovMonto').value = '';
  document.getElementById('cajaFormMovimiento').style.display = 'none';
  renderCaja();
}

// Deshacer un cobro de cuenta corriente desde su fila en la caja (ej. se
// cargó en Efectivo y fue por Transferencia): el saldo del cliente vuelve a
// subir, sus facturas vuelven a quedar pendientes y acá aparece un egreso
// que cancela este ingreso. Después se vuelve a cobrar bien desde la
// Cuenta Corriente del cliente.
// Si a un cobro de cuenta corriente se le corrigió la forma de pago, en su
// fila se ve a cuál (la última corrección).
function formaCorregidaCobroCc(m) {
  if (!(m.categoria === 'cuenta_corriente' && m.tipo === 'ingreso' && m.referencia_tipo === 'cliente' && m.cc_movimiento_id)) return '';
  const correcciones = cajaTurnoActual.movimientos.filter(
    (e) => e.referencia_tipo === 'cc_correccion' && e.tipo === 'ingreso' && e.cc_movimiento_id === m.cc_movimiento_id
  );
  if (!correcciones.length) return '';
  return `<br><span class="small" style="color:var(--muted)">corregido a ${escapeHtml(correcciones[correcciones.length - 1].forma_pago)}</span>`;
}

// Corregir solo la forma de pago de un cobro de cuenta corriente.
// Variables propias (ccFp*), no se cruzan con el cobro de ventas.
let ccFpMovId = null;
function abrirCcFormaPago(movId) {
  const m = cajaTurnoActual.movimientos.find((x) => x.id === movId);
  if (!m) return;
  const correcciones = cajaTurnoActual.movimientos.filter(
    (e) => e.referencia_tipo === 'cc_correccion' && e.tipo === 'ingreso' && m.cc_movimiento_id && e.cc_movimiento_id === m.cc_movimiento_id
  );
  const formaActual = correcciones.length ? correcciones[correcciones.length - 1].forma_pago : m.forma_pago || 'Efectivo';
  ccFpMovId = movId;
  document.getElementById('ccFormaPagoTexto').innerHTML = `${escapeHtml(m.concepto || 'Cobro cuenta corriente')}<br><b>${moneyStr(m.monto)}</b> — hoy figura como <b>${escapeHtml(formaActual)}</b>.`;
  const sel = document.getElementById('ccFormaPagoNueva');
  sel.value = formaActual === 'Efectivo' ? 'Transferencia' : 'Efectivo';
  document.getElementById('ccFormaPagoModal').classList.add('open');
}
function cerrarCcFormaPago() {
  document.getElementById('ccFormaPagoModal').classList.remove('open');
  ccFpMovId = null;
}
async function confirmarCcFormaPago() {
  if (!ccFpMovId) return;
  const res = await fetch(`/api/caja/movimientos/${ccFpMovId}/forma-pago-cobro-cc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ forma_pago: document.getElementById('ccFormaPagoNueva').value, usuario_id: session.id, terminal: session.rol }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  cerrarCcFormaPago();
  cajaTurnoActual = data;
  renderCaja();
  cargarHistorialCaja();
}

async function deshacerCobroCcDesdeCaja(movId) {
  if (
    !confirm(
      '¿Deshacer este cobro de cuenta corriente? El saldo del cliente vuelve a subir, sus facturas vuelven a quedar pendientes, y acá se compensa este ingreso con un egreso por la misma forma de pago. Después volvé a cobrarlo con la forma de pago correcta desde la Cuenta Corriente del cliente.'
    )
  )
    return;
  const res = await fetch(`/api/caja/movimientos/${movId}/deshacer-cobro-cc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario_id: session.id, terminal: session.rol }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  cajaTurnoActual = data;
  renderCaja();
  cargarHistorialCaja();
  alert('Listo, se deshizo el cobro. Ahora volvé a cobrarlo con la forma de pago correcta desde la Cuenta Corriente del cliente.');
}

async function cerrarTurnoCaja() {
  const efectivo_contado = document.getElementById('cajaEfectivoContado').value;
  const fondo_turno_siguiente = document.getElementById('cajaFondoSiguiente').value;
  const observacion = document.getElementById('cajaObservacionCierre').value;
  const res = await fetch(`/api/caja/${cajaTurnoActual.id}/cerrar`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ efectivo_contado, fondo_turno_siguiente, observacion }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  cajaTurnoActual = null;
  document.getElementById('cajaEfectivoContado').value = '';
  document.getElementById('cajaFondoSiguiente').value = '';
  document.getElementById('cajaObservacionCierre').value = '';
  document.getElementById('cajaFuerteCierrePreview').textContent = '';
  await cargarCaja();
  mostrarTicketCierre(data);
}

// Igual que la rendición, siempre en A4 (nunca como ticket térmico): tiene
// varias tablas y no entra bien en 80mm. A diferencia de venta/presupuesto/
// rendición, acá arriba NO va el encabezado completo del negocio (logo,
// domicilio, etc.) — es un comprobante interno, no algo que se le entrega a
// un cliente, así que alcanza con un recuadro chico que diga "CIERRE DE
// CAJA" para no alargarlo de más.
function construirCierreA4Html(t) {
  const ventasMov = t.movimientos.filter((m) => m.categoria === 'venta');
  const porFormaVentas = {};
  ventasMov.forEach((m) => {
    const fp = m.forma_pago || 'Otro';
    porFormaVentas[fp] = (porFormaVentas[fp] || 0) + (m.tipo === 'ingreso' ? m.monto : -m.monto);
  });
  const totalVentas = Object.values(porFormaVentas).reduce((a, b) => a + b, 0);
  const filasVentas = Object.entries(porFormaVentas)
    .filter(([, monto]) => monto !== 0)
    .map(([fp, monto]) => `<tr><td>${fp}</td><td class="a4-num">$${money.format(monto)}</td></tr>`)
    .join('');

  // Los cobros de Cuenta Corriente (clientes saldando deuda vieja) se
  // muestran aparte, por forma de pago, igual que las ventas del día —
  // aunque ambos sumen al mismo total de caja, no son lo mismo.
  // Un cobro deshecho (deshacerCobroCtaCte) deja un egreso en esta misma
  // categoría que cancela al ingreso equivocado: tiene que restar, no sumar.
  const ctaCteMov = t.movimientos.filter((m) => m.categoria === 'cuenta_corriente');
  const porFormaCtaCte = {};
  ctaCteMov.forEach((m) => {
    const fp = m.forma_pago || 'Otro';
    porFormaCtaCte[fp] = (porFormaCtaCte[fp] || 0) + (m.tipo === 'ingreso' ? m.monto : -m.monto);
  });
  const totalCtaCteCobrada = Object.values(porFormaCtaCte).reduce((a, b) => a + b, 0);
  const filasCtaCte = Object.entries(porFormaCtaCte)
    .map(([fp, monto]) => `<tr><td>${fp}</td><td class="a4-num">$${money.format(monto)}</td></tr>`)
    .join('');

  // Egresos e ingresos separados en dos tablas (antes iban mezclados en una
  // sola, con +/- según el tipo) — así se distingue de un vistazo qué salió
  // de la caja y qué entró, sin tener que fijarse en el signo de cada fila.
  const movimientosSueltos = t.movimientos.filter((m) => m.categoria !== 'venta' && m.categoria !== 'caja_fuerte' && m.categoria !== 'cuenta_corriente');
  const egresosMov = movimientosSueltos.filter((m) => m.tipo === 'egreso');
  const ingresosMov = movimientosSueltos.filter((m) => m.tipo === 'ingreso');
  const totalEgresosMov = egresosMov.reduce((a, m) => a + m.monto, 0);
  const totalIngresosMov = ingresosMov.reduce((a, m) => a + m.monto, 0);
  const filasEgresosMov = egresosMov.map((m) => `<tr><td>${m.concepto || m.categoria}</td><td class="a4-num">$${money.format(m.monto)}</td></tr>`).join('');
  const filasIngresosMov = ingresosMov.map((m) => `<tr><td>${m.concepto || m.categoria}</td><td class="a4-num">$${money.format(m.monto)}</td></tr>`).join('');

  // Suma todos los envíos a caja fuerte del turno, no solo el automático del
  // cierre: también puede haber traslados cargados a mano durante el turno
  // (categoría "Caja fuerte" en Movimientos), y el comprobante tiene que
  // mostrar el total real enviado, no solo el primero que encuentre.
  const totalCajaFuerte = t.movimientos.filter((m) => m.categoria === 'caja_fuerte').reduce((a, m) => a + m.monto, 0);
  const diferencia = t.diferencia || 0;
  const estadoDif = Math.abs(diferencia) < 1 ? 'CAJA EXACTA' : diferencia > 0 ? 'SOBRANTE' : 'FALTANTE';

  return `
    <div class="a4-top" style="grid-template-columns:auto 1fr">
      <div style="border:1px solid #000;padding:10px 18px;font-weight:800;font-size:15px;text-align:center;white-space:nowrap">CIERRE DE CAJA</div>
      <div class="a4-doc-info">
        <div class="a4-doc-numero">Turno N° ${t.numero}</div>
        <div>Terminal: ${t.terminal}</div>
      </div>
    </div>
    <div class="a4-datos">
      <p><b>Apertura:</b> ${new Date(t.abierto_en).toLocaleString('es-AR')}</p>
      <p><b>Cierre:</b> ${t.cerrado_en ? new Date(t.cerrado_en).toLocaleString('es-AR') : '—'}</p>
      <p><b>Saldo inicial:</b> $${money.format(t.fondo_inicial)}</p>
      ${t.observacion ? `<p><b>Observación:</b> ${t.observacion}</p>` : ''}
    </div>
    <h3 style="margin:14px 0 6px;font-size:13px">Ventas por forma de pago</h3>
    <table class="a4-tabla">
      <thead><tr><th>Forma de pago</th><th>Monto</th></tr></thead>
      <tbody>${filasVentas || '<tr><td colspan="2">Sin ventas.</td></tr>'}</tbody>
    </table>
    <div class="a4-total a4-total-verde a4-total-inline">TOTAL VENTAS&nbsp; $${money.format(totalVentas)}</div>
    ${
      totalCtaCteCobrada > 0
        ? `<h3 style="margin:14px 0 6px;font-size:13px">Cuenta corriente cobrada</h3>
    <table class="a4-tabla">
      <thead><tr><th>Forma de pago</th><th>Monto</th></tr></thead>
      <tbody>${filasCtaCte}</tbody>
    </table>
    <div class="a4-total a4-total-verde a4-total-inline">TOTAL CTA. CTE. COBRADA&nbsp; $${money.format(totalCtaCteCobrada)}</div>`
        : ''
    }
    <h3 style="margin:14px 0 6px;font-size:13px">Egresos</h3>
    <table class="a4-tabla">
      <thead><tr><th>Concepto</th><th>Monto</th></tr></thead>
      <tbody>${filasEgresosMov || '<tr><td colspan="2">Sin egresos.</td></tr>'}</tbody>
    </table>
    <div class="a4-total a4-total-rojo a4-total-inline">TOTAL EGRESOS&nbsp; $${money.format(totalEgresosMov)}</div>
    ${
      ingresosMov.length
        ? `<h3 style="margin:14px 0 6px;font-size:13px">Ingresos</h3>
    <table class="a4-tabla">
      <thead><tr><th>Concepto</th><th>Monto</th></tr></thead>
      <tbody>${filasIngresosMov}</tbody>
    </table>
    <div class="a4-total a4-total-verde a4-total-inline">TOTAL INGRESOS&nbsp; $${money.format(totalIngresosMov)}</div>`
        : ''
    }
    <div class="a4-abajo">
      <div class="a4-observaciones">Observaciones / Firma</div>
      <div style="display:flex;flex-direction:column;gap:6px">
        <div class="a4-total">DIFERENCIA (${estadoDif})<br>$${money.format(diferencia)}</div>
        <div class="a4-total">FONDO PRÓXIMO TURNO<br>$${money.format(t.fondo_turno_siguiente)}</div>
        ${totalCajaFuerte > 0 ? `<div class="a4-total a4-total-verde">ENVÍO CAJA FUERTE<br>$${money.format(totalCajaFuerte)}</div>` : ''}
      </div>
    </div>
  `;
}

// El ticket térmico y el A4 comparten la misma pantalla (#ticket-screen);
// según el tipo de documento se muestra uno u otro, ocultando y vaciando el
// que no corresponde para no dejar contenido viejo pisado atrás.
function mostrarTicketComoTermico(html) {
  const elA4 = document.getElementById('ticketA4Contenido');
  elA4.style.display = 'none';
  elA4.innerHTML = '';
  const el = document.getElementById('ticketContenido');
  el.style.display = '';
  el.innerHTML = html;
}
function mostrarTicketComoA4(html) {
  const el = document.getElementById('ticketContenido');
  el.style.display = 'none';
  el.innerHTML = '';
  const elA4 = document.getElementById('ticketA4Contenido');
  elA4.style.display = 'block';
  elA4.innerHTML = html;
}

async function mostrarTicketCierre(t) {
  await cargarConfiguracionGlobal();
  ultimoDocumentoParaTicket = { tipo: 'cierre', data: t };
  document.getElementById('btnEnviarImagenWhatsapp').style.display = 'none';
  document.getElementById('btnEnviarImagenA4Whatsapp').style.display = '';
  document.getElementById('btnDescargarPdfA4').style.display = '';
  document.getElementById('btnImprimirA4').style.display = 'none';
  document.getElementById('btnEditarTicketRendicion').style.display = 'none';
  document.getElementById('btnEditarTicketCierre').style.display = '';
  // Solo tiene sentido el ticket para abrochar a la plata si de verdad se
  // mandó algo a caja fuerte en este cierre (si todo quedó de fondo para el
  // próximo turno, no hay nada que abrochar).
  document.getElementById('btnTicketCajaFuerte').style.display = montoCajaFuerteDe(t) > 0 ? '' : 'none';
  document.getElementById('btnTicketRendicion').style.display = 'none';
  mostrarTicketComoA4(construirCierreA4Html(t));
  showScreen('ticket-screen');
}

function editarCierreDesdeTicket() {
  if (!ultimoDocumentoParaTicket || ultimoDocumentoParaTicket.tipo !== 'cierre') return;
  showScreen('caja');
  abrirModificarCierre(ultimoDocumentoParaTicket.data.id);
}

// Monto que se mandó a caja fuerte en un cierre ya hecho: suma TODOS los
// movimientos con categoría "caja_fuerte" del turno, no solo el automático
// que genera el cierre — también puede haber traslados cargados a mano
// durante el turno (categoría "Caja fuerte" en Movimientos). Mismo cálculo
// que ya usa el recuadro verde "ENVÍO CAJA FUERTE" del ticket completo A4,
// en construirCierreA4Html.
function montoCajaFuerteDe(t) {
  return t.movimientos.filter((m) => m.categoria === 'caja_fuerte').reduce((a, m) => a + m.monto, 0);
}

// Ticket aparte, chico y en letra grande, pensado para imprimir en la
// comandera térmica (80mm) y abrochar directo al fajo de plata que se
// manda a caja fuerte — no es el resumen completo del cierre (ese es el
// A4 de construirCierreA4Html), es solo "cuánto y cuándo".
function construirTicketCajaFuerteHtml(t) {
  const fecha = new Date(t.cerrado_en || Date.now()).toLocaleString('es-AR');
  const monto = montoCajaFuerteDe(t);
  return `
    <div class="center" style="font-size:22px;font-weight:900">CAJA FUERTE</div>
    <hr>
    <div style="font-size:15px">Turno: ${t.numero}</div>
    <div style="font-size:15px;margin-top:6px">Fecha:</div>
    <div style="font-size:20px;font-weight:900">${fecha}</div>
    <hr>
    <div class="center" style="font-size:15px;margin-top:6px">MONTO</div>
    <div class="center" style="font-size:34px;font-weight:900;border:2px solid #000;border-radius:6px;padding:10px 4px;margin-top:4px">$${money.format(monto)}</div>
  `;
}

function mostrarTicketCajaFuerte() {
  if (!ultimoDocumentoParaTicket || ultimoDocumentoParaTicket.tipo !== 'cierre') return;
  mostrarTicketComoTermico(construirTicketCajaFuerteHtml(ultimoDocumentoParaTicket.data));
}

async function imprimirTicketCierre(turnoId) {
  const t = await (await fetch(`/api/caja/${turnoId}`)).json();
  mostrarTicketCierre(t);
}

let cierreModalTurno = null;
let cierreMovEditandoId = null;

async function abrirModificarCierre(turnoId) {
  const t = await (await fetch(`/api/caja/${turnoId}`)).json();
  cierreModalTurno = t;
  cierreMovEditandoId = null;
  document.getElementById('cierreModalTurnoId').value = t.id;
  document.getElementById('cierreModalContado').value = t.efectivo_contado;
  document.getElementById('cierreModalFondoSiguiente').value = t.fondo_turno_siguiente;
  document.getElementById('cierreModalObservacion').value = t.observacion || '';
  document.getElementById('cierreFormMovimiento').style.display = 'none';
  renderCierreModalMovimientos();
  document.getElementById('editarCierreModal').classList.add('open');
}

function closeEditarCierre() {
  document.getElementById('editarCierreModal').classList.remove('open');
  cierreModalTurno = null;
  cierreMovEditandoId = null;
}

// Los movimientos de un cierre ya hecho se editan acá mismo (no solo el
// resumen final): al agregar/editar/borrar uno, el backend recalcula el
// efectivo esperado y la diferencia del turno, pero deja el efectivo
// contado / fondo siguiente / observación tal como estaban hasta que se
// guarden a mano con "Guardar".
function renderCierreModalMovimientos() {
  if (!cierreModalTurno) return;
  const body = document.getElementById('cierreModalMovimientosBody');
  const movimientosManuales = cierreModalTurno.movimientos.filter((m) => m.categoria !== 'venta');
  body.innerHTML = movimientosManuales.length
    ? [...movimientosManuales].reverse().map((m) => `
        <tr>
          <td>${new Date(m.creado_en).toLocaleString('es-AR')}</td>
          <td>${m.tipo === 'ingreso' ? 'Ingreso' : 'Egreso'}</td>
          <td>${escapeHtml(labelCategoriaMovimiento(m.categoria))}${m.tipo_egreso ? ' — ' + escapeHtml(m.tipo_egreso) : ''}</td>
          <td>${m.concepto || ''}</td>
          <td>${m.forma_pago || ''}</td>
          <td>${moneyStr(m.monto)}</td>
          <td>${!m.referencia_tipo
            ? `<button class="btn light" type="button" onclick="editarMovimientoCierre(${m.id})">✎</button> <button class="btn light" type="button" onclick="quitarMovimientoCierre(${m.id})">✕</button>`
            : ''}</td>
        </tr>
      `).join('')
    : '<tr><td colspan="7" class="small">Sin movimientos manuales todavía.</td></tr>';
  const esperado = cierreModalTurno.resumen.efectivoEsperado;
  const contado = Number(cierreModalTurno.efectivo_contado) || 0;
  document.getElementById('cierreModalEsperadoPreview').textContent =
    `Efectivo esperado (recalculado con estos movimientos): ${moneyStr(esperado)} — Diferencia con lo contado (${moneyStr(contado)}): ${moneyStr(contado - esperado)}`;
}

async function cargarCategoriasMovimientoCierre(seleccionar) {
  const categorias = await (await fetch('/api/caja/categorias')).json();
  const sel = document.getElementById('cierreMovCategoria');
  const previo = seleccionar || sel.value || 'retiro';
  sel.innerHTML = categorias
    .map((c) => `<option value="${escapeHtml(c.nombre)}">${escapeHtml(labelCategoriaMovimiento(c.nombre))}</option>`)
    .join('');
  if ([...sel.options].some((o) => o.value === previo)) sel.value = previo;
}

async function agregarCategoriaMovimientoCierre() {
  const nombre = prompt('Nombre de la categoría nueva (ej: Combustible):');
  if (!nombre || !nombre.trim()) return;
  const res = await fetch('/api/caja/categorias', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nombre: nombre.trim() }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  await cargarCategoriasMovimientoCierre(nombre.trim());
}

function mostrarFormMovimientoCierre() {
  cierreMovEditandoId = null;
  document.getElementById('cierreMovTipo').value = 'egreso';
  document.getElementById('cierreMovConcepto').value = '';
  document.getElementById('cierreMovFormaPago').value = 'Efectivo';
  document.getElementById('cierreMovMonto').value = '';
  document.getElementById('btnGuardarMovimientoCierre').textContent = 'Guardar';
  document.getElementById('cierreFormMovimiento').style.display = 'flex';
  cargarCategoriasMovimientoCierre('retiro');
}

function editarMovimientoCierre(movId) {
  const m = cierreModalTurno.movimientos.find((x) => x.id === movId);
  if (!m) return;
  cierreMovEditandoId = movId;
  document.getElementById('cierreMovTipo').value = m.tipo;
  document.getElementById('cierreMovConcepto').value = m.concepto || '';
  document.getElementById('cierreMovFormaPago').value = m.forma_pago || 'Efectivo';
  document.getElementById('cierreMovMonto').value = m.monto;
  document.getElementById('btnGuardarMovimientoCierre').textContent = 'Guardar cambios';
  document.getElementById('cierreFormMovimiento').style.display = 'flex';
  cargarCategoriasMovimientoCierre(m.categoria);
}

async function quitarMovimientoCierre(movId) {
  const id = document.getElementById('cierreModalTurnoId').value;
  const res = await fetch(`/api/caja/${id}/movimientos/${movId}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  cierreModalTurno = data;
  renderCierreModalMovimientos();
}

async function confirmarMovimientoCierre() {
  const id = document.getElementById('cierreModalTurnoId').value;
  const tipo = document.getElementById('cierreMovTipo').value;
  const categoria = document.getElementById('cierreMovCategoria').value;
  const concepto = document.getElementById('cierreMovConcepto').value;
  const forma_pago = document.getElementById('cierreMovFormaPago').value;
  const monto = document.getElementById('cierreMovMonto').value;
  const editando = cierreMovEditandoId;
  const url = editando ? `/api/caja/${id}/movimientos/${editando}` : `/api/caja/${id}/movimientos`;
  const res = await fetch(url, {
    method: editando ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tipo, categoria, concepto, forma_pago, monto, usuario_id: session.id }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  cierreModalTurno = data;
  cierreMovEditandoId = null;
  document.getElementById('cierreMovConcepto').value = '';
  document.getElementById('cierreMovMonto').value = '';
  document.getElementById('cierreFormMovimiento').style.display = 'none';
  renderCierreModalMovimientos();
}

async function confirmarModificarCierre() {
  const id = document.getElementById('cierreModalTurnoId').value;
  const efectivo_contado = document.getElementById('cierreModalContado').value;
  const fondo_turno_siguiente = document.getElementById('cierreModalFondoSiguiente').value;
  const observacion = document.getElementById('cierreModalObservacion').value;
  const res = await fetch(`/api/caja/${id}/cierre`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ efectivo_contado, fondo_turno_siguiente, observacion }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  closeEditarCierre();
  await cargarHistorialCaja();
  mostrarTicketCierre(data);
}

async function borrarCierreCaja(id) {
  if (
    !confirm(
      '¿Borrar este cierre de caja para siempre? No se puede deshacer y se pierden todos sus movimientos.\n\n¿Te equivocaste al cerrar (efectivo contado, fondo siguiente)? Cancelá y usá el botón ✎ "Modificar cierre" en vez de borrar — corrige el cierre sin perder nada.\n\n¿Cerraste por error y el turno siguiente todavía no tiene movimientos? Mejor usá ↩️ "Reabrir" — deshace el cierre por completo, como si no lo hubieras hecho.'
    )
  )
    return;
  const res = await fetch(`/api/caja/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json();
    alert('Error: ' + data.error);
    return;
  }
  await cargarHistorialCaja();
}

// Deshacer un cierre: solo funciona mientras el turno siguiente (el que se
// abrió solo al cerrar este) sigue sin movimientos propios — apenas hay
// alguna venta o movimiento cargado ahí, ya no se puede volver atrás y
// queda como corrección definitiva (para eso está "Modificar cierre").
async function reabrirTurnoCaja(id) {
  if (
    !confirm(
      '¿Deshacer este cierre y volver a abrir el turno? El turno siguiente (que todavía no tiene movimientos) se borra, y este turno vuelve a quedar abierto tal como estaba antes de cerrarlo.'
    )
  )
    return;
  const res = await fetch(`/api/caja/${id}/reabrir`, { method: 'PUT' });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  await cargarCaja();
}

// Recuperar el cierre de una fecha y turno (mañana/tarde) puntuales —
// pensado para cuando el cierre real de esa franja ya no existe (se borró
// por error). Primero se consulta qué hay para esa franja: si el turno de
// caja sigue existiendo se muestra su ticket real tal cual, y si sigue
// abierto se avisa que se cierre ahí normal. Si no queda nada, se pasa a la
// pantalla "Recuperando cierre" — igual a la de un turno abierto normal —
// para completar los egresos/gastos que falten y generar un cierre nuevo.
async function simularCierrePorFecha() {
  const fecha = document.getElementById('simCierreFecha').value;
  const turno = document.getElementById('simCierreTurno').value;
  if (!fecha) {
    alert('Elegí una fecha primero.');
    return;
  }
  const res = await fetch(`/api/caja/simular-cierre?fecha=${fecha}&turno=${turno}`);
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  if (data.modo === 'turno_abierto') {
    alert(`El turno de esa franja (${data.numero}) todavía está abierto — andá a "Caja — turno actual" y cerralo ahí normalmente.`);
    return;
  }
  if (data.modo === 'real') {
    mostrarTicketCierre(data.ticket);
    return;
  }
  abrirRecuperarCierre(fecha, turno, data.ticket);
}

// ============================================================
// RECUPERAR CIERRE — misma pantalla y misma lógica que "Caja — turno
// actual" (grilla de resumen, movimientos, cerrar turno), pero para una
// fecha y franja horaria que ya no tienen turno guardado, y trabajando
// del lado del cliente hasta el final: las ventas de esa franja llegan de
// solo lectura (recuperarCierreVentasMovs) y los egresos/gastos que se
// hayan perdido se cargan a mano acá (recuperarCierreMovimientos), todo en
// memoria — recién se escribe en la base al generar el cierre.
// ============================================================
let recuperarCierreContext = null;
let recuperarCierreVentasMovs = [];
let recuperarCierreMovimientos = [];
let recupMovEditandoId = null;
let recupMovSiguienteId = 1;

function abrirRecuperarCierre(fecha, turno, ticketPreview) {
  recuperarCierreContext = { fecha, turno };
  recuperarCierreVentasMovs = ticketPreview.movimientos || [];
  recuperarCierreMovimientos = [];
  recupMovEditandoId = null;
  recupMovSiguienteId = 1;

  document.getElementById('recupTituloFranja').textContent =
    `${fecha} — ${turno === 'manana' ? 'Mañana (8:00 a 12:30)' : 'Tarde (16:00 a 20:00)'}`;
  document.getElementById('recupInfoAbierto').textContent = new Date(ticketPreview.abierto_en).toLocaleString('es-AR');
  document.getElementById('recupFondoInicial').value = 0;
  document.getElementById('recupEfectivoContado').value = '';
  document.getElementById('recupFondoSiguiente').value = '';
  document.getElementById('recupObservacion').value = '';
  document.getElementById('recuperarFormMovimiento').style.display = 'none';

  renderRecuperarCierrePantalla();
  showScreen('recuperarCierre');
}

function cancelarRecuperarCierre() {
  recuperarCierreContext = null;
  recuperarCierreVentasMovs = [];
  recuperarCierreMovimientos = [];
  showScreen('caja');
}

// Recalcula todo (totales, resumen por forma de pago, tabla de
// movimientos) combinando las ventas de solo lectura con los movimientos
// manuales — igual que renderCaja() hace con un turno real, pero sin
// pedirle nada al servidor.
function resumenLocalRecuperar(fondoInicial, movimientos) {
  const porFormaPago = {};
  movimientos.forEach((m) => {
    const fp = m.forma_pago || 'Otro';
    if (!porFormaPago[fp]) porFormaPago[fp] = { ingresos: 0, egresos: 0 };
    porFormaPago[fp][m.tipo === 'ingreso' ? 'ingresos' : 'egresos'] += Number(m.monto) || 0;
  });
  const ingresosEfectivo = (porFormaPago['Efectivo'] || {}).ingresos || 0;
  const egresosEfectivo = (porFormaPago['Efectivo'] || {}).egresos || 0;
  const totalIngresos = movimientos.filter((m) => m.tipo === 'ingreso').reduce((a, m) => a + (Number(m.monto) || 0), 0);
  const totalEgresos = movimientos.filter((m) => m.tipo === 'egreso').reduce((a, m) => a + (Number(m.monto) || 0), 0);
  const efectivoEsperado = (Number(fondoInicial) || 0) + ingresosEfectivo - egresosEfectivo;
  return { totalIngresos, totalEgresos, porFormaPago, efectivoEsperado };
}

function renderRecuperarCierrePantalla() {
  const fondoInicial = Number(document.getElementById('recupFondoInicial').value) || 0;
  const combinados = recuperarCierreVentasMovs.concat(recuperarCierreMovimientos);
  const resumen = resumenLocalRecuperar(fondoInicial, combinados);

  document.getElementById('recupTotalIngresos').textContent = moneyStr(resumen.totalIngresos);
  document.getElementById('recupTotalEgresos').textContent = moneyStr(resumen.totalEgresos);
  document.getElementById('recupEfectivoEsperado').textContent = moneyStr(resumen.efectivoEsperado);

  const formasBody = document.getElementById('recupResumenFormasBody');
  const formas = Object.entries(resumen.porFormaPago);
  formasBody.innerHTML = formas.length
    ? formas.map(([fp, r]) => `<tr><td>${fp}</td><td>${moneyStr(r.ingresos)}</td><td>${moneyStr(r.egresos)}</td></tr>`).join('')
    : '<tr><td colspan="3" class="small">Sin movimientos todavía.</td></tr>';

  const movBody = document.getElementById('recuperarCierreMovimientosBody');
  movBody.innerHTML = recuperarCierreMovimientos.length
    ? [...recuperarCierreMovimientos].reverse().map((m) => `
        <tr>
          <td>${m.tipo === 'ingreso' ? 'Ingreso' : 'Egreso'}</td>
          <td>${escapeHtml(labelCategoriaMovimiento(m.categoria))}</td>
          <td>${m.concepto || ''}</td>
          <td>${m.forma_pago || ''}</td>
          <td>${moneyStr(m.monto)}</td>
          <td><button class="btn light" type="button" onclick="editarMovimientoRecuperar(${m._localId})">✎</button> <button class="btn light" type="button" onclick="quitarMovimientoRecuperar(${m._localId})">✕</button></td>
        </tr>
      `).join('')
    : '<tr><td colspan="6" class="small">Sin movimientos manuales todavía.</td></tr>';

  const fondoSiguienteInput = document.getElementById('recupFondoSiguiente');
  if (!fondoSiguienteInput.value) fondoSiguienteInput.value = fondoInicial;
  actualizarRecuperarCajaFuertePreview();
}

function actualizarRecuperarCajaFuertePreview() {
  const contado = Number(document.getElementById('recupEfectivoContado').value) || 0;
  const fondoSiguiente = Number(document.getElementById('recupFondoSiguiente').value) || 0;
  const aCajaFuerte = contado - fondoSiguiente;
  const el = document.getElementById('recupCajaFuertePreview');
  el.textContent = aCajaFuerte < 0
    ? 'El fondo para el próximo turno no puede ser mayor al efectivo contado.'
    : `A caja fuerte: ${moneyStr(aCajaFuerte)}`;
}

async function cargarCategoriasMovimientoRecuperar(seleccionar) {
  const categorias = await (await fetch('/api/caja/categorias')).json();
  const sel = document.getElementById('recupMovCategoria');
  const previo = seleccionar || sel.value || 'retiro';
  sel.innerHTML = categorias
    .map((c) => `<option value="${escapeHtml(c.nombre)}">${escapeHtml(labelCategoriaMovimiento(c.nombre))}</option>`)
    .join('');
  if ([...sel.options].some((o) => o.value === previo)) sel.value = previo;
}

async function agregarCategoriaMovimientoRecuperar() {
  const nombre = prompt('Nombre de la categoría nueva (ej: Combustible):');
  if (!nombre || !nombre.trim()) return;
  const res = await fetch('/api/caja/categorias', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nombre: nombre.trim() }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  await cargarCategoriasMovimientoRecuperar(nombre.trim());
}

function mostrarFormMovimientoRecuperar() {
  recupMovEditandoId = null;
  document.getElementById('recupMovTipo').value = 'egreso';
  document.getElementById('recupMovConcepto').value = '';
  document.getElementById('recupMovFormaPago').value = 'Efectivo';
  document.getElementById('recupMovMonto').value = '';
  document.getElementById('btnGuardarMovimientoRecuperar').textContent = 'Guardar';
  document.getElementById('recuperarFormMovimiento').style.display = 'flex';
  cargarCategoriasMovimientoRecuperar('retiro');
}

function editarMovimientoRecuperar(localId) {
  const m = recuperarCierreMovimientos.find((x) => x._localId === localId);
  if (!m) return;
  recupMovEditandoId = localId;
  document.getElementById('recupMovTipo').value = m.tipo;
  document.getElementById('recupMovConcepto').value = m.concepto || '';
  document.getElementById('recupMovFormaPago').value = m.forma_pago || 'Efectivo';
  document.getElementById('recupMovMonto').value = m.monto;
  document.getElementById('btnGuardarMovimientoRecuperar').textContent = 'Guardar cambios';
  document.getElementById('recuperarFormMovimiento').style.display = 'flex';
  cargarCategoriasMovimientoRecuperar(m.categoria);
}

function quitarMovimientoRecuperar(localId) {
  recuperarCierreMovimientos = recuperarCierreMovimientos.filter((m) => m._localId !== localId);
  renderRecuperarCierrePantalla();
}

function confirmarMovimientoRecuperar() {
  const tipo = document.getElementById('recupMovTipo').value;
  const categoria = document.getElementById('recupMovCategoria').value;
  const concepto = document.getElementById('recupMovConcepto').value;
  const forma_pago = document.getElementById('recupMovFormaPago').value;
  const monto = Number(document.getElementById('recupMovMonto').value);
  if (!(monto > 0)) {
    alert('El monto debe ser mayor a 0.');
    return;
  }
  if (recupMovEditandoId != null) {
    const m = recuperarCierreMovimientos.find((x) => x._localId === recupMovEditandoId);
    Object.assign(m, { tipo, categoria, concepto, forma_pago, monto });
  } else {
    recuperarCierreMovimientos.push({ _localId: recupMovSiguienteId++, tipo, categoria, concepto, forma_pago, monto });
  }
  recupMovEditandoId = null;
  document.getElementById('recuperarFormMovimiento').style.display = 'none';
  renderRecuperarCierrePantalla();
}

async function confirmarRecuperarCierre() {
  if (!recuperarCierreContext) return;
  const fondo_inicial = document.getElementById('recupFondoInicial').value;
  const efectivo_contado = document.getElementById('recupEfectivoContado').value;
  const fondo_turno_siguiente = document.getElementById('recupFondoSiguiente').value;
  const observacion = document.getElementById('recupObservacion').value;
  const res = await fetch('/api/caja/recuperar-cierre', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fecha: recuperarCierreContext.fecha,
      turno: recuperarCierreContext.turno,
      movimientos: recuperarCierreMovimientos.map(({ tipo, categoria, concepto, forma_pago, monto }) => ({ tipo, categoria, concepto, forma_pago, monto })),
      fondo_inicial,
      efectivo_contado,
      fondo_turno_siguiente,
      observacion,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  recuperarCierreContext = null;
  recuperarCierreVentasMovs = [];
  recuperarCierreMovimientos = [];
  await cargarHistorialCaja();
  mostrarTicketCierre(data);
}

async function cargarHistorialCaja() {
  const res = await fetch('/api/caja');
  const turnos = await res.json();
  const body = document.getElementById('cajaHistorialBody');
  body.innerHTML = turnos.length
    ? turnos.map((t) => `
        <tr>
          <td>${t.numero}</td>
          <td>${t.terminal}</td>
          <td>${new Date(t.abierto_en).toLocaleString('es-AR')}</td>
          <td>${t.cerrado_en ? new Date(t.cerrado_en).toLocaleString('es-AR') : '—'}</td>
          <td>${moneyStr(t.fondo_inicial)}</td>
          <td>${t.efectivo_esperado != null ? moneyStr(t.efectivo_esperado) : '—'}</td>
          <td>${t.efectivo_contado != null ? moneyStr(t.efectivo_contado) : '—'}</td>
          <td>${t.diferencia != null ? moneyStr(t.diferencia) : '—'}</td>
          <td>${t.fondo_turno_siguiente != null ? moneyStr(t.fondo_turno_siguiente) : '—'}</td>
          <td>${t.estado === 'abierto' ? '<span class="badge green">Abierto</span>' : '<span class="badge">Cerrado</span>'}</td>
          <td>${t.estado === 'cerrado'
            ? `<button class="btn light" onclick="imprimirTicketCierre(${t.id})">🖨️</button> <button class="btn light" onclick="abrirModificarCierre(${t.id})">✎</button> <button class="btn light" onclick="reabrirTurnoCaja(${t.id})" title="Deshacer este cierre (solo si el turno siguiente todavía no tiene movimientos)">↩️ Reabrir</button> <button class="btn light" onclick="borrarCierreCaja(${t.id})">🗑️</button>`
            : ''}</td>
        </tr>
      `).join('')
    : '<tr><td colspan="11" class="small">Sin turnos registrados.</td></tr>';
}

// ============================================================
// DASHBOARD — panel financiero
// ============================================================
function fechaLocalHoy() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function moneyDash(v) {
  return '$ ' + money.format(Math.round(v));
}

async function cargarDashboard() {
  if (!document.getElementById('gmFecha').value) {
    document.getElementById('gmFecha').value = fechaLocalHoy();
  }
  const params = new URLSearchParams();
  const anio = document.getElementById('dashAnio').value;
  const mes = document.getElementById('dashMes').value;
  const desde = document.getElementById('dashDesde').value;
  const hasta = document.getElementById('dashHasta').value;
  const tipoEgreso = document.getElementById('dashTipoEgreso').value;
  const formaPago = document.getElementById('dashFormaPago').value;
  if (anio) params.set('anio', anio);
  if (mes) params.set('mes', mes);
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  if (tipoEgreso) params.set('tipo_egreso', tipoEgreso);
  if (formaPago) params.set('forma_pago', formaPago);
  const r = await (await fetch('/api/reportes/dashboard?' + params.toString())).json();

  const selAnio = document.getElementById('dashAnio');
  if (!selAnio.options.length) {
    selAnio.innerHTML = r.aniosDisponibles.map((a) => `<option value="${a}">${a}</option>`).join('');
    selAnio.value = r.anio;
  }
  const selTipo = document.getElementById('dashTipoEgreso');
  const tipoPrevio = selTipo.value;
  selTipo.innerHTML =
    '<option value="">Todos los egresos</option>' +
    r.tiposEgresoDisponibles.map((t) => `<option value="${t}" ${t === tipoPrevio ? 'selected' : ''}>${t}</option>`).join('');

  renderDashboardKpis(r);
  renderControlCierre(r);
  renderChartComprobantes(r.porComprobante);
  renderChartMensual(r.serieMensual);
  renderChartTipos(r.gastosPorTipo);
}

function renderDashboardKpis(r) {
  document.getElementById('dkFacturacion').textContent = moneyDash(r.facturacion);
  document.getElementById('dkEfectivo').textContent = moneyDash(r.efectivo);
  document.getElementById('dkPagoElectronico').textContent = moneyDash(r.pagoElectronico);
  document.getElementById('dkCheque').textContent = moneyDash(r.cheque);
  document.getElementById('dkGastos').textContent = moneyDash(r.gastos);
  document.getElementById('dkCajaFuerte').textContent = moneyDash(r.cajaFuerte);
}

function renderControlCierre(r) {
  document.getElementById('ccEfectivo').textContent = moneyDash(r.efectivo);
  document.getElementById('ccPagoElectronicoSuma').textContent = moneyDash(r.pagoElectronico);
  document.getElementById('ccChequeSuma').textContent = moneyDash(r.cheque);
  document.getElementById('ccFacturacion').textContent = moneyDash(r.facturacion);
  document.getElementById('ccIngresosVarios').textContent = moneyDash(r.ingresosVarios);
  document.getElementById('ccGastos').textContent = moneyDash(r.gastos);
  document.getElementById('ccCajaFuerte').textContent = moneyDash(r.cajaFuerte);
  document.getElementById('ccPagoElectronicoResta').textContent = moneyDash(r.pagoElectronico);
  document.getElementById('ccChequeResta').textContent = moneyDash(r.cheque);
  document.getElementById('ccCambioFondo').textContent = moneyDash(r.cambioFondo);
  document.getElementById('ccCuentaCorriente').textContent = moneyDash(r.cuentaCorriente);
}

// Torta 3D en SVG puro (sin librerías: el local no siempre tiene internet).
// La torta se "acuesta" achatando el eje Y (ry < rx) y se le da espesor
// dibujando la pared de cada porción solo en la mitad de adelante (ángulos
// 0..π, que con Y hacia abajo son los que quedan hacia el que mira).
// items: [{ nombre, total, top, lado, detalle }] (top/lado: color de la
// cara de arriba y de la pared; detalle: texto extra del tooltip).
let tortaSvgId = 0;
function svgTorta3D(items, { titulo = 'Gráfico' } = {}) {
  const total = items.reduce((a, d) => a + d.total, 0);
  const W = 300, H = 200, cx = 150, cy = 88, rx = 130, ry = 70, alto = 26;
  const gradId = `brilloTorta${++tortaSvgId}`;
  const pt = (a, dy = 0) => `${(cx + rx * Math.cos(a)).toFixed(2)} ${(cy + dy + ry * Math.sin(a)).toFixed(2)}`;
  const porciones = [];
  let desde = -Math.PI / 2;
  items.forEach((d) => {
    if (!(d.total > 0)) return;
    const tramo = (d.total / total) * Math.PI * 2;
    porciones.push({ ...d, a0: desde, a1: desde + tramo, pct: (d.total / total) * 100 });
    desde += tramo;
  });

  let paredes = '';
  let tapas = '';
  porciones.forEach((p) => {
    const tooltip = `<title>${escapeHtml(p.nombre)}: ${moneyStr(p.total)} (${pctComprobante(p.pct)})${p.detalle ? ' — ' + escapeHtml(p.detalle) : ''}</title>`;
    const completa = p.a1 - p.a0 >= Math.PI * 2 - 1e-6;
    // Pared: la parte de la porción que cae en la mitad de adelante [0, π]
    // (o [2π, 3π], porque las porciones pueden pasar de la vuelta).
    [[0, Math.PI], [Math.PI * 2, Math.PI * 3]].forEach(([f0, f1]) => {
      const s = completa ? f0 : Math.max(p.a0, f0);
      const e = completa ? f1 : Math.min(p.a1, f1);
      if (e - s <= 1e-6) return;
      paredes += `<path d="M ${pt(s)} A ${rx} ${ry} 0 0 1 ${pt(e)} L ${pt(e, alto)} A ${rx} ${ry} 0 0 0 ${pt(s, alto)} Z" fill="${p.lado}">${tooltip}</path>`;
    });
    if (completa) {
      tapas += `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${p.top}">${tooltip}</ellipse>`;
    } else {
      const grande = p.a1 - p.a0 > Math.PI ? 1 : 0;
      tapas += `<path d="M ${cx} ${cy} L ${pt(p.a0)} A ${rx} ${ry} 0 ${grande} 1 ${pt(p.a1)} Z" fill="${p.top}" stroke="rgba(255,255,255,.55)" stroke-width="1">${tooltip}</path>`;
    }
    // Porcentaje sobre la porción (solo si entra)
    if (p.pct >= 7) {
      const medio = (p.a0 + p.a1) / 2;
      const lx = completa ? cx : cx + rx * 0.62 * Math.cos(medio);
      const ly = completa ? cy : cy + ry * 0.62 * Math.sin(medio);
      tapas += `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" font-size="13" font-weight="800" fill="#fff" style="paint-order:stroke" stroke="rgba(0,0,0,.35)" stroke-width="2" pointer-events="none">${Math.round(p.pct)}%</text>`;
    }
  });

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:340px;display:block;margin:0 auto" role="img" aria-label="${escapeHtml(titulo)}">
      <defs>
        <radialGradient id="${gradId}" cx="35%" cy="25%" r="75%">
          <stop offset="0" stop-color="#fff" stop-opacity=".35"/>
          <stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <ellipse cx="${cx}" cy="${cy + alto + 14}" rx="${rx * 0.95}" ry="${ry * 0.45}" fill="rgba(0,0,0,.14)"/>
      ${paredes}
      ${tapas}
      <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#${gradId})" pointer-events="none"/>
    </svg>`;
}

const COLORES_COMPROBANTE = {
  'Factura A': { top: '#2f86d6', lado: '#15548f' },
  'Factura B': { top: '#8b5cf6', lado: '#5b2bb8' },
  Eventual: { top: '#f0a72a', lado: '#b26f00' },
};
const pctComprobante = (n) => n.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
function renderChartComprobantes(datos) {
  const cont = document.getElementById('dashChartComprobantes');
  const total = datos.reduce((a, d) => a + d.total, 0);
  if (!total) {
    cont.innerHTML = '<p class="small" style="padding:30px 0;text-align:center">Sin ventas en el período.</p>';
    return;
  }
  const svg = svgTorta3D(
    datos.map((d) => ({ nombre: d.tipo, total: d.total, ...COLORES_COMPROBANTE[d.tipo], detalle: `${d.cantidad} ventas` })),
    { titulo: 'Ventas por comprobante' }
  );
  const leyenda = datos
    .map((d) => {
      const c = COLORES_COMPROBANTE[d.tipo];
      const pct = total ? (d.total / total) * 100 : 0;
      return `<div class="comp-fila">
        <i style="background:linear-gradient(135deg, ${c.top}, ${c.lado})"></i>
        <span class="comp-tipo">${d.tipo}</span>
        <span class="comp-cant">${d.cantidad} ${d.cantidad === 1 ? 'venta' : 'ventas'}</span>
        <b class="comp-monto">${moneyDash(d.total)}</b>
        <span class="comp-pct">${pctComprobante(pct)}</span>
      </div>`;
    })
    .join('');
  cont.innerHTML = `${svg}<div class="comp-leyenda">${leyenda}<div class="comp-fila comp-total"><i></i><span class="comp-tipo">Total</span><span class="comp-cant"></span><b class="comp-monto">${moneyDash(total)}</b><span class="comp-pct"></span></div></div>`;
}

const MESES_LABEL_DASH = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
function renderChartMensual(serie) {
  const cont = document.getElementById('dashChartMensual');
  const max = Math.max(1, ...serie.flatMap((m) => [m.facturacion, m.gastos, m.cajaFuerte, m.pagoElectronico]));
  const leyenda = `
    <div class="chart-legend">
      <span><i style="background:var(--green)"></i>Facturación</span>
      <span><i style="background:var(--red)"></i>Gastos</span>
      <span><i style="background:var(--blue)"></i>Caja Fuerte</span>
      <span><i style="background:#7c3aed"></i>Electrónico</span>
    </div>`;
  const barras = serie
    .map(
      (m, i) => `
    <div class="chart-mensual-mes" title="${MESES_LABEL_DASH[i]}: Facturación ${moneyDash(m.facturacion)}, Gastos ${moneyDash(m.gastos)}, Caja fuerte ${moneyDash(m.cajaFuerte)}, Electrónico ${moneyDash(m.pagoElectronico)}">
      <div class="chart-mensual-barras">
        <div style="height:${(m.facturacion / max) * 100}%;background:var(--green)"></div>
        <div style="height:${(m.gastos / max) * 100}%;background:var(--red)"></div>
        <div style="height:${(m.cajaFuerte / max) * 100}%;background:var(--blue)"></div>
        <div style="height:${(m.pagoElectronico / max) * 100}%;background:#7c3aed"></div>
      </div>
      <div class="chart-mensual-label">${MESES_LABEL_DASH[i]}</div>
    </div>`
    )
    .join('');
  cont.innerHTML = leyenda + `<div class="chart-mensual">${barras}</div>`;
}

function renderChartTipos(rows) {
  const cont = document.getElementById('dashChartTipos');
  if (!rows.length) {
    cont.innerHTML = '<p class="small">Sin gastos en el período.</p>';
    return;
  }
  const max = Math.max(...rows.map((r) => r.total));
  cont.innerHTML = rows
    .map(
      (r) => `
    <div class="chart-tipos-fila">
      <div class="chart-tipos-label" title="${r.etiqueta}">${r.etiqueta}</div>
      <div class="chart-tipos-barra-wrap"><div class="chart-tipos-barra" style="width:${(r.total / max) * 100}%"></div></div>
      <div class="chart-tipos-monto">${moneyDash(r.total)}</div>
    </div>`
    )
    .join('');
}

async function guardarGastoManualDashboard() {
  const fecha = document.getElementById('gmFecha').value;
  const tipo_egreso = document.getElementById('gmTipo').value.trim();
  const detalle = document.getElementById('gmDetalle').value.trim();
  const monto = Number(document.getElementById('gmMonto').value) || 0;
  const forma_pago = document.getElementById('gmFormaPago').value;
  if (!tipo_egreso) {
    alert('Ingresá el tipo de gasto.');
    return;
  }
  if (monto <= 0) {
    alert('El monto debe ser mayor a 0.');
    return;
  }
  const res = await fetch('/api/reportes/gasto-manual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ terminal: session.rol, usuario_id: session.id, fecha, tipo_egreso, detalle, monto, forma_pago }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  document.getElementById('gmTipo').value = '';
  document.getElementById('gmDetalle').value = '';
  document.getElementById('gmMonto').value = 0;
  cargarDashboard();
}

// ============================================================
// RANKING — cuánto se vendió de un producto o familia + stock actual
// ============================================================
async function cargarRanking() {
  const sel = document.getElementById('rkConsultaAnio');
  if (sel.options.length) return;
  const anios = await (await fetch('/api/reportes/anios-disponibles')).json();
  sel.innerHTML = anios.map((a) => `<option value="${a}">${a}</option>`).join('');
}


// AAAA-MM-DD de hoy en hora local (toISOString usa UTC: en Argentina,
// después de las 21 hs ya daría el día siguiente).
function hoyISOLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

let rkObjetivoTipo = 'producto';
let rkFechaModo = 'mes';
let rkProductoSeleccionado = null;

function cambiarObjetivoRanking(tipo) {
  rkObjetivoTipo = tipo;
  document.querySelectorAll('#rkObjetivoTabs button').forEach((b) => b.classList.toggle('active', b.dataset.obj === tipo));
  document.getElementById('rkObjetivoProducto').style.display = tipo === 'producto' ? 'block' : 'none';
  document.getElementById('rkObjetivoFamilia').style.display = tipo === 'familia' ? 'block' : 'none';
}

function cambiarModoFechaRanking(modo) {
  rkFechaModo = modo;
  document.querySelectorAll('#rkFechaTabs button').forEach((b) => b.classList.toggle('active', b.dataset.modo === modo));
  document.getElementById('rkFechaDiaFields').style.display = modo === 'dia' ? 'flex' : 'none';
  document.getElementById('rkFechaMesFields').style.display = modo === 'mes' ? 'flex' : 'none';
  document.getElementById('rkFechaRangoFields').style.display = modo === 'rango' ? 'flex' : 'none';
  const dia = document.getElementById('rkConsultaDia');
  if (modo === 'dia' && !dia.value) dia.value = hoyISOLocal();
}

function elegirProductoRanking(p) {
  rkProductoSeleccionado = p;
  document.getElementById('rkProductoSeleccionadoTxt').innerHTML = `Elegido: <b>${p.codigo}</b> — ${p.descripcion}`;
  document.getElementById('rkProductoResultados').style.display = 'none';
  document.getElementById('rkProductoBuscar').value = '';
}

async function buscarProductoRanking() {
  const q = document.getElementById('rkProductoBuscar').value.trim();
  const cont = document.getElementById('rkProductoResultados');
  if (!q) {
    cont.style.display = 'none';
    return;
  }
  const res = await fetch('/api/productos?q=' + encodeURIComponent(q));
  const rows = (await res.json()).slice(0, 12);
  cont.innerHTML = rows.length
    ? rows.map((p) => `<div class="search-result-item" data-id="${p.id}"><b>${p.codigo}</b> — ${p.descripcion}</div>`).join('')
    : '<div class="small" style="padding:8px 12px">Sin resultados.</div>';
  cont.querySelectorAll('.search-result-item').forEach((el) => {
    const p = rows.find((x) => String(x.id) === el.dataset.id);
    el.onclick = () => elegirProductoRanking(p);
  });
  inicializarItemsBuscador('rkProductoResultados');
  cont.style.display = 'block';
}
document.getElementById('rkProductoBuscar').addEventListener('input', buscarProductoRanking);
document.getElementById('rkProductoBuscar').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    moverBuscadorIndice('rkProductoResultados', 1);
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    moverBuscadorIndice('rkProductoResultados', -1);
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    elegirResultadoConEnter('rkProductoResultados');
  }
});
document.addEventListener('click', (e) => {
  const cont = document.getElementById('rkProductoResultados');
  if (cont && !e.target.closest('#rkObjetivoProducto')) cont.style.display = 'none';
});

function filaStockClase(p) {
  if (p.stock_actual <= 0) return 's-bad';
  if (p.stock_actual < p.stock_minimo) return 's-bad';
  return 's-ok';
}

async function consultarRanking() {
  const params = new URLSearchParams();
  if (rkObjetivoTipo === 'producto') {
    if (!rkProductoSeleccionado) {
      alert('Elegí un producto de la lista de resultados.');
      return;
    }
    params.set('producto_id', rkProductoSeleccionado.id);
  } else {
    const familiaId = document.getElementById('rkFamiliaId').value;
    if (!familiaId) {
      alert('Elegí una familia.');
      return;
    }
    params.set('familia_id', familiaId);
  }
  if (rkFechaModo === 'dia') {
    const dia = document.getElementById('rkConsultaDia').value;
    if (!dia) {
      alert('Elegí la fecha de venta.');
      return;
    }
    params.set('desde', dia);
    params.set('hasta', dia);
  } else if (rkFechaModo === 'mes') {
    const anio = document.getElementById('rkConsultaAnio').value;
    const mes = document.getElementById('rkConsultaMes').value;
    if (anio) params.set('anio', anio);
    if (mes) params.set('mes', mes);
  } else {
    const desde = document.getElementById('rkConsultaDesde').value;
    const hasta = document.getElementById('rkConsultaHasta').value;
    if (desde) params.set('desde', desde);
    if (hasta) params.set('hasta', hasta);
  }

  const r = await (await fetch('/api/reportes/consulta?' + params.toString())).json();
  const cont = document.getElementById('rkConsultaResultado');
  // El Excel usa los filtros de esta consulta (lo que está en pantalla),
  // aunque después se toquen los campos sin volver a consultar.
  rkUltimosParams = params.toString();
  const botonExcel = `<div style="margin-top:12px"><button class="btn outline" onclick="descargarExcelRanking()">📥 Descargar Excel</button></div>`;

  if (r.tipo === 'producto') {
    const p = r.producto;
    cont.innerHTML = `
      <div class="grid dash-kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <div class="card kpi kpi-green"><div class="label">Cantidad vendida</div><div class="value">${r.cantidad}</div><div class="hint">${p.codigo} — ${p.descripcion}</div></div>
        <div class="card kpi kpi-blue"><div class="label">Importe facturado</div><div class="value">${moneyDash(r.importe)}</div></div>
        <div class="card kpi"><div class="label">Stock actual</div><div class="value"><span class="status ${filaStockClase(p)}">${money.format(p.stock_actual)}</span></div><div class="hint">Mínimo: ${money.format(p.stock_minimo)}</div></div>
      </div>${botonExcel}`;
  } else {
    const filas = r.detalle
      .map(
        (d) => `<tr><td>${d.codigo}</td><td>${d.nombre}</td><td>${d.cantidad}</td><td>${moneyDash(d.importe)}</td><td><span class="status ${filaStockClase(d)}">${money.format(d.stock_actual)}</span></td></tr>`
      )
      .join('');
    cont.innerHTML = `
      <table class="table">
        <thead><tr><th>Código</th><th>Producto</th><th>Cantidad vendida</th><th>Importe</th><th>Stock actual</th></tr></thead>
        <tbody>${filas || '<tr><td colspan="5" class="small">Esta familia no tiene productos activos.</td></tr>'}</tbody>
        <tfoot><tr><td colspan="2"><b>Total</b></td><td><b>${r.total.cantidad}</b></td><td><b>${moneyDash(r.total.importe)}</b></td><td></td></tr></tfoot>
      </table>${botonExcel}`;
  }
}

let rkUltimosParams = null;
function descargarExcelRanking() {
  if (!rkUltimosParams) return;
  window.open('/api/reportes/consulta/exportar?' + rkUltimosParams, '_blank');
}

// ============================================================
// CONFIGURACIÓN — negocio, impresora, cerrajeros, notas de ticket
// ============================================================
let configCache = null;

async function cargarConfiguracionGlobal() {
  configCache = await (await fetch('/api/configuracion')).json();
}

async function cargarUsuariosClaves() {
  const usuarios = await (await fetch('/api/usuarios')).json();
  const tbody = document.getElementById('usuariosClavesBody');
  tbody.innerHTML = usuarios
    .map(
      (u) => `
      <tr>
        <td><b>${u.rol}</b></td>
        <td>${u.usuario}</td>
        <td><input type="password" id="claveActual-${u.id}" placeholder="${u.rol === 'ADMIN' ? 'Clave actual' : 'Clave actual o de ADMIN'}" style="width:170px"></td>
        <td><input type="password" id="clave-${u.id}" placeholder="Nueva clave" style="width:140px"></td>
        <td><button class="btn light" onclick="guardarClaveUsuario(${u.id})">Guardar</button></td>
      </tr>`
    )
    .join('');
}

async function guardarClaveUsuario(id) {
  const passwordActual = document.getElementById(`claveActual-${id}`).value.trim();
  const input = document.getElementById(`clave-${id}`);
  const password = input.value.trim();
  if (!passwordActual) {
    alert('Ingresá la clave actual de ese puesto (o, si se la olvidaron, la clave del ADMIN) para poder cambiarla.');
    return;
  }
  if (!password) return;
  const res = await fetch(`/api/usuarios/${id}/password`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, passwordActual }),
  });
  if (!res.ok) {
    const data = await res.json();
    alert(data.error || 'No se pudo guardar la clave.');
    return;
  }
  input.value = '';
  document.getElementById(`claveActual-${id}`).value = '';
  alert('Clave actualizada.');
}

async function cargarConfiguracion() {
  await cargarConfiguracionGlobal();
  document.getElementById('cfgImpresoraNombre').value = configCache.impresora_nombre || '';
  document.getElementById('cfgImpresoraAncho').value = String(configCache.impresora_ancho_mm || 80);
  document.getElementById('cfgNombreNegocio').value = configCache.nombre_negocio || '';
  document.getElementById('cfgSubtitulo').value = configCache.subtitulo || '';
  document.getElementById('cfgLogoPreview').src = configCache.logo_url || '/img/logo-badge.png';
  document.getElementById('cfgTicketEncabezado').value = configCache.ticket_encabezado || '';
  document.getElementById('cfgTicketPie').value = configCache.ticket_pie || '';
  document.getElementById('cfgResponsableNombre').value = configCache.responsable_nombre || '';
  document.getElementById('cfgCuitNegocio').value = configCache.cuit_negocio || '';
  document.getElementById('cfgCondicionFiscalNegocio').value = configCache.condicion_fiscal_negocio || '';
  document.getElementById('cfgDomicilioNegocio').value = configCache.domicilio_negocio || '';
  document.getElementById('cfgInicioActividades').value = configCache.inicio_actividades || '';
  document.getElementById('cfgIngresosBrutos').value = configCache.ingresos_brutos || '';
  document.getElementById('cfgTelefonoRecuperacion').value = configCache.telefono_recuperacion || '';
  document.getElementById('cfgArcaPuntoVenta').value = configCache.arca_punto_venta || '';
  document.getElementById('cfgArcaActiva').checked = !!configCache.arca_facturacion_activa;
  document.getElementById('cfgMpAccessToken').value = configCache.mp_access_token || '';
  document.getElementById('cfgMpActiva').checked = !!configCache.mp_activo;
  mostrarEstadoQrFijoMp();
  document.getElementById('cfgWaToken').value = configCache.whatsapp_token || '';
  document.getElementById('cfgWaPhoneId').value = configCache.whatsapp_phone_number_id || '';
  document.getElementById('cfgWaVerifyToken').value = configCache.whatsapp_verify_token || '';
  document.getElementById('cfgWaAppSecret').value = configCache.whatsapp_app_secret || '';
  document.getElementById('cfgAnthropicKey').value = configCache.anthropic_api_key || '';
  document.getElementById('cfgWaInstrucciones').value = configCache.whatsapp_instrucciones || '';
  document.getElementById('cfgWaActivo').checked = !!configCache.whatsapp_activo;
  document.getElementById('cfgMostrarAnuladasVentas').checked = !!configCache.mostrar_anuladas_ventas;
  // La dirección pública la sabe Tailscale (en la PC del servidor): se le
  // pregunta, así se pega en Meta tal cual sin tener que armarla a mano.
  const urlWebhook = document.getElementById('cfgWaWebhookUrl');
  urlWebhook.value = 'Buscando la dirección de Tailscale...';
  fetch('/api/whatsapp/webhook-url')
    .then((r) => r.json())
    .then(({ url }) => {
      urlWebhook.value = url || 'https://NOMBRE-DE-LA-PC.TU-RED.ts.net/webhook (Tailscale no respondió: copiá el nombre desde el ícono de Tailscale)';
    })
    .catch(() => {
      urlWebhook.value = 'https://NOMBRE-DE-LA-PC.TU-RED.ts.net/webhook';
    });
}

function mostrarEstadoQrFijoMp() {
  const estadoEl = document.getElementById('mpQrFijoEstado');
  const wrap = document.getElementById('mpQrFijoImagenWrap');
  if (configCache.mp_qr_fijo_image_url) {
    estadoEl.textContent = 'QR fijo ya configurado.';
    document.getElementById('mpQrFijoImagen').src = configCache.mp_qr_fijo_image_url;
    const linkTemplate = document.getElementById('mpQrFijoTemplateLink');
    if (configCache.mp_qr_fijo_template_url) {
      linkTemplate.href = configCache.mp_qr_fijo_template_url;
      linkTemplate.style.display = 'inline';
    } else {
      linkTemplate.style.display = 'none';
    }
    wrap.style.display = 'block';
  } else {
    estadoEl.textContent = 'Todavía no configurado (se usa un QR nuevo por cada venta).';
    wrap.style.display = 'none';
  }
}

async function configurarQrFijoMp() {
  if (!configCache.mp_access_token) {
    alert('Primero cargá y guardá el Access Token de Mercado Pago.');
    return;
  }
  document.getElementById('mpQrFijoEstado').textContent = 'Configurando…';
  const res = await fetch('/api/mercadopago/qr-fijo/configurar', { method: 'POST' });
  const data = await res.json();
  if (!res.ok) {
    document.getElementById('mpQrFijoEstado').textContent = '';
    alert('Error: ' + data.error);
    return;
  }
  await cargarConfiguracionGlobal();
  mostrarEstadoQrFijoMp();
  alert('Listo, se configuró el QR fijo. Imprimilo y pegalo en el mostrador.');
}

async function guardarArcaConfig() {
  const payload = {
    arca_punto_venta: document.getElementById('cfgArcaPuntoVenta').value.trim(),
    arca_facturacion_activa: document.getElementById('cfgArcaActiva').checked,
  };
  await fetch('/api/configuracion', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  await cargarConfiguracionGlobal();
  alert('Configuración de facturación electrónica guardada.');
}

async function guardarMostrarAnuladasVentasConfig() {
  const payload = { mostrar_anuladas_ventas: document.getElementById('cfgMostrarAnuladasVentas').checked };
  await fetch('/api/configuracion', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  await cargarConfiguracionGlobal();
  alert(payload.mostrar_anuladas_ventas ? 'Listo: ahora el menú Ventas muestra también las anuladas.' : 'Listo: el menú Ventas vuelve a ocultar las anuladas.');
}

async function guardarMpConfig() {
  const payload = {
    mp_access_token: document.getElementById('cfgMpAccessToken').value.trim(),
    mp_activo: document.getElementById('cfgMpActiva').checked,
  };
  await fetch('/api/configuracion', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  await cargarConfiguracionGlobal();
  alert('Configuración de cobro con QR guardada.');
}

async function guardarWaConfig() {
  const payload = {
    whatsapp_token: document.getElementById('cfgWaToken').value.trim(),
    whatsapp_phone_number_id: document.getElementById('cfgWaPhoneId').value.trim(),
    whatsapp_verify_token: document.getElementById('cfgWaVerifyToken').value.trim(),
    whatsapp_app_secret: document.getElementById('cfgWaAppSecret').value.trim(),
    anthropic_api_key: document.getElementById('cfgAnthropicKey').value.trim(),
    whatsapp_instrucciones: document.getElementById('cfgWaInstrucciones').value.trim(),
    whatsapp_activo: document.getElementById('cfgWaActivo').checked,
  };
  await fetch('/api/configuracion', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  await cargarConfiguracionGlobal();
  alert('Configuración del bot de WhatsApp guardada.');
}

async function probarWaConexion() {
  const telefono = document.getElementById('cfgWaProbarTelefono').value.trim();
  if (!telefono) {
    alert('Escribí un número de teléfono para mandarle el mensaje de prueba.');
    return;
  }
  const res = await fetch('/api/whatsapp/probar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ telefono }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  alert('Mensaje de prueba enviado. Revisá el WhatsApp de ese número.');
}

async function guardarTelefonoRecuperacionConfig() {
  const payload = { telefono_recuperacion: document.getElementById('cfgTelefonoRecuperacion').value.trim() };
  await fetch('/api/configuracion', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  await cargarConfiguracionGlobal();
  alert('Teléfono de recuperación guardado.');
}

async function guardarImpresoraConfig() {
  const payload = {
    impresora_nombre: document.getElementById('cfgImpresoraNombre').value.trim() || null,
    impresora_ancho_mm: Number(document.getElementById('cfgImpresoraAncho').value),
  };
  await fetch('/api/configuracion', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  await cargarConfiguracionGlobal();
  alert('Impresora guardada.');
}

async function guardarDatosNegocioConfig() {
  const payload = {
    nombre_negocio: document.getElementById('cfgNombreNegocio').value.trim() || 'CERRAJERÍA EL GALLO',
    subtitulo: document.getElementById('cfgSubtitulo').value.trim(),
  };
  const archivo = document.getElementById('cfgLogoInput').files[0];
  if (archivo) {
    const fd = new FormData();
    fd.append('logo', archivo);
    await fetch('/api/configuracion/logo', { method: 'POST', body: fd });
    document.getElementById('cfgLogoInput').value = '';
  }
  await fetch('/api/configuracion', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  await cargarConfiguracionGlobal();
  document.getElementById('cfgLogoPreview').src = configCache.logo_url || '/img/logo-badge.png';
  alert('Datos del negocio guardados.');
}

async function guardarDatosFiscalesConfig() {
  const payload = {
    responsable_nombre: document.getElementById('cfgResponsableNombre').value.trim(),
    cuit_negocio: document.getElementById('cfgCuitNegocio').value.trim(),
    condicion_fiscal_negocio: document.getElementById('cfgCondicionFiscalNegocio').value.trim(),
    domicilio_negocio: document.getElementById('cfgDomicilioNegocio').value.trim(),
    inicio_actividades: document.getElementById('cfgInicioActividades').value.trim(),
    ingresos_brutos: document.getElementById('cfgIngresosBrutos').value.trim(),
  };
  await fetch('/api/configuracion', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  await cargarConfiguracionGlobal();
  alert('Datos fiscales guardados.');
}

async function guardarNotasTicketConfig() {
  const payload = {
    ticket_encabezado: document.getElementById('cfgTicketEncabezado').value.trim() || null,
    ticket_pie: document.getElementById('cfgTicketPie').value.trim() || null,
  };
  await fetch('/api/configuracion', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  await cargarConfiguracionGlobal();
  alert('Notas del ticket guardadas.');
}

async function cargarBackupEstado() {
  const el = document.getElementById('backupEstado');
  const elDrive = document.getElementById('backupEstadoDrive');
  try {
    const estado = await (await fetch('/api/sistema/backup/estado')).json();
    if (!estado.fecha) {
      el.textContent = 'Todavía no se hizo ningún backup automático.';
    } else {
      const kb = Math.round(estado.tamanioBytes / 1024);
      el.textContent = `Último backup automático: ${estado.fecha} (${kb.toLocaleString('es-AR')} KB)`;
    }
    elDrive.textContent = estado.driveFecha
      ? `Última subida a Google Drive: ${estado.driveFecha}${estado.driveCarpetaPorId ? '' : ' (ubicando la carpeta por nombre — si no la encontrás, configurá el ID de la carpeta, ver más abajo)'}`
      : 'Todavía no se subió ningún backup a Google Drive.';
  } catch (err) {
    el.textContent = '';
    elDrive.textContent = '';
  }
}

async function subirBackupADriveAhora() {
  const btn = document.getElementById('btnSubirBackupDrive');
  const textoOriginal = btn.textContent;
  btn.textContent = 'Subiendo...';
  btn.disabled = true;
  try {
    const res = await fetch('/api/sistema/backup/subir-drive', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      alert('Error: ' + data.error);
      return;
    }
    alert('Backup subido a Google Drive correctamente.');
    cargarBackupEstado();
  } catch (err) {
    alert('Error al subir: ' + err.message);
  } finally {
    btn.textContent = textoOriginal;
    btn.disabled = false;
  }
}

function descargarBackup() {
  window.location.href = '/api/sistema/backup/descargar';
}

async function resetearSistema() {
  const password = document.getElementById('resetPassword').value;
  const confirmacion = document.getElementById('resetConfirmacion').value;
  if (!password) {
    alert('Ingresá la clave de ADMIN.');
    return;
  }
  if (confirmacion.trim().toUpperCase() !== 'BORRAR TODO') {
    alert('Escribí exactamente "BORRAR TODO" para confirmar.');
    return;
  }
  if (!confirm('Esto borra TODAS las ventas, presupuestos, rendiciones y cajas para siempre. Clientes y productos quedan intactos. ¿Confirmás?')) {
    return;
  }
  const res = await fetch('/api/sistema/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, confirmacion }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    alert('Error: ' + (data.error || 'No se pudo resetear el sistema.'));
    return;
  }
  alert('Sistema reseteado. La página se va a recargar.');
  location.reload();
}

function ticketEncabezadoHtml() {
  const cfg = configCache || {};
  document.getElementById('ticketContenido').style.width = (cfg.impresora_ancho_mm || 80) + 'mm';
  const logo = cfg.logo_url || '/img/logo-badge.png';
  const nombre = cfg.nombre_negocio || 'CERRAJERÍA EL GALLO';
  const sub = cfg.subtitulo ? `<div class="center">${cfg.subtitulo}</div>` : '';
  const nota = cfg.ticket_encabezado ? `<div class="center">${cfg.ticket_encabezado.replace(/\n/g, '<br>')}</div>` : '';
  return `<img src="${logo}" class="ticket-logo" alt="${nombre}"><h4>${nombre}</h4>${sub}${nota}`;
}

function ticketPieHtml() {
  const cfg = configCache || {};
  if (!cfg.ticket_pie) return '';
  return `<hr><div class="center">${cfg.ticket_pie.replace(/\n/g, '<br>')}</div>`;
}

// ============================================================
// VENTANAS (modales) — se pueden arrastrar tomándolas del título, y se
// cierran con Escape. Genérico para las ~19 pantallas modales del
// sistema: no hace falta tocar cada una para sumarle esto.
// ============================================================

// Qué función cierra cada modal — la misma que ya usa su botón "✕", así
// Escape hace exactamente lo mismo que cerrarlo a mano (incluido resetear
// las variables de edición que tenga cada una). cobroModal queda afuera a
// propósito: ya tiene su propio manejo de Escape, junto con los atajos
// F1-F9 para elegir forma de pago.
const MODAL_CLOSERS = {
  agendaAvisoModal: () => cerrarAgendaAviso(),
  olvideClaveModal: () => closeOlvideClave(),
  facturarVentaModal: () => closeFacturarVenta(),
  actualizarPreciosModal: () => closeActualizarPrecios(),
  arqueoBilletesModal: () => cerrarArqueoBilletes(),
  editarCierreModal: () => closeEditarCierre(),
  ajusteModal: () => closeAjuste(),
  historialStockModal: () => closeHistorialStock(),
  productoModal: () => closeProducto(),
  familiaModal: () => closeFamilia(),
  ctaCteModal: () => closeCtaCte(),
  pilaModal: () => cancelarDialogoPila(),
  cerrajeroModal: () => closeCerrajero(),
  rendicionDetalleModal: () => closeRendicionDetalle(),
  trabajosCodificadosModal: () => closeTrabajosCodificados(),
  clienteModal: () => closeCliente(),
  detalleVentaModal: () => closeDetalleVenta(),
  mensajesModal: () => cerrarMensajes(),
};

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (document.getElementById('cobroModal')?.classList.contains('open')) return;
  const abiertos = [...document.querySelectorAll('.modal.open')];
  if (!abiertos.length) return;
  // Entre modales abiertos a la vez (ej. "Contar billetes" sobre "Modificar
  // cierre"), el de arriba es el de mayor z-index y, a igual z-index, el
  // último en el HTML (mismo criterio que usa el navegador para pintarlos).
  const maxZ = Math.max(...abiertos.map((m) => Number(getComputedStyle(m).zIndex) || 0));
  const candidatos = abiertos.filter((m) => (Number(getComputedStyle(m).zIndex) || 0) === maxZ);
  const top = candidatos[candidatos.length - 1];
  const cerrar = MODAL_CLOSERS[top.id];
  if (cerrar) cerrar();
  else top.classList.remove('open');
});

// Arrastrar una ventana tomándola de su título (el resto del contenido
// sigue funcionando normal: solo agarra el arrastre si el clic no fue
// sobre un botón/input/select/link). Se mueve con transform, que no
// afecta el resto del layout; al volver a abrirse (cualquier modal),
// queda otra vez centrada como al principio.
(function habilitarArrastreModales() {
  let arrastre = null; // { box, dx, dy }

  document.addEventListener('mousedown', (e) => {
    const cabecera = e.target.closest('.modal.open > .modal-box > .section-title:first-child');
    if (!cabecera || e.target.closest('button, input, select, textarea, a')) return;
    const box = cabecera.closest('.modal-box');
    const rect = box.getBoundingClientRect();
    arrastre = { box, dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!arrastre) return;
    const { box, dx, dy } = arrastre;
    box.style.position = 'fixed';
    box.style.margin = '0';
    box.style.left = `${Math.max(0, Math.min(window.innerWidth - 80, e.clientX - dx))}px`;
    box.style.top = `${Math.max(0, Math.min(window.innerHeight - 40, e.clientY - dy))}px`;
  });

  document.addEventListener('mouseup', () => {
    arrastre = null;
  });

  // Cada vez que un modal se abre (se le agrega la clase "open"), su
  // ventana vuelve a la posición centrada de siempre — no queda "pegada"
  // donde la hayan dejado la vez anterior.
  document.querySelectorAll('.modal').forEach((modal) => {
    new MutationObserver((mutaciones) => {
      if (!mutaciones.some((m) => m.attributeName === 'class') || !modal.classList.contains('open')) return;
      const box = modal.querySelector('.modal-box');
      if (box) {
        box.style.position = '';
        box.style.left = '';
        box.style.top = '';
        box.style.margin = '';
      }
    }).observe(modal, { attributes: true, attributeFilter: ['class'] });
  });
})();

// ============================================================
// SOCKET.IO — sincronización en tiempo real entre terminales
// ============================================================
const socket = io();
socket.on('stock:updated', (producto) => {
  actualizarFilaEnVivo(producto);
  const badge = document.getElementById('liveBadge');
  badge.textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-AR');
  setTimeout(() => (badge.textContent = 'Sincronizado'), 2000);
});
['venta:nueva', 'venta:cobrada', 'venta:anulada', 'venta:actualizada'].forEach((evento) => {
  socket.on(evento, () => {
    const activa = document.querySelector('.screen.active');
    if (!activa) return;
    if (activa.id === 'pendientes') cargarPendientes();
    if (activa.id === 'ventas') cargarVentasHistorial();
    if (activa.id === 'presupuestos') cargarPresupuestos();
    if (activa.id === 'caja') cargarCaja();
  });
});
socket.on('caja:actualizada', () => {
  const activa = document.querySelector('.screen.active');
  if (activa && activa.id === 'caja') cargarCaja();
});
// Otra terminal reseteó el sistema (Configuración → Zona de peligro): esta
// PC puede estar en medio de una venta o un turno de caja que ya no existe,
// así que recarga directo en vez de seguir operando sobre datos borrados.
socket.on('sistema:reseteado', () => {
  alert('Se reseteó el sistema desde otra terminal. La página se va a recargar.');
  location.reload();
});
// Notificación de escritorio (Windows la muestra por encima de cualquier otro
// programa, no solo del navegador) para que alguien que está trabajando en
// otra ventana se entere de un mensaje nuevo sin tener que estar mirando El
// Gallo POS. Hay que pedir permiso una vez por PC/navegador; si lo niegan o
// el navegador no lo soporta, se sigue avisando con el alert() de siempre.
function pedirPermisoNotificaciones() {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

socket.on('mensaje:nuevo', (mensaje) => {
  if (!session || mensaje.para_rol !== session.rol) return;
  const modalAbierto = document.getElementById('mensajesModal').classList.contains('open');
  const viendoEsaConversacion = modalAbierto && mensajesConversacionActual === mensaje.de_rol;
  if (viendoEsaConversacion) {
    abrirConversacion(mensaje.de_rol);
    return;
  }
  actualizarBadgeMensajes();
  if ('Notification' in window && Notification.permission === 'granted') {
    const notif = new Notification(`💬 Mensaje de ${mensaje.de_rol}`, {
      body: mensaje.texto,
      icon: '/favicon.png',
      tag: 'gallo-mensaje-' + mensaje.de_rol, // reemplaza la anterior del mismo remitente en vez de amontonar
      requireInteraction: true, // no se autoborra: queda en pantalla hasta que la vean o la cierren
    });
    notif.onclick = () => {
      window.focus();
      abrirMensajes().then(() => abrirConversacion(mensaje.de_rol));
      notif.close();
    };
  } else {
    alert(`💬 Nuevo mensaje de ${mensaje.de_rol}: ${mensaje.texto}`);
  }
});

// ============================================================
// SESIÓN / LOGIN POR ROL
// ============================================================
let session = null;
const PANTALLAS_POR_ROL = {
  // Stock queda reservado exclusivamente al puesto STOCK, ni ADMIN lo ve.
  ADMIN: ['dashboard', 'ranking', 'resumen', 'configuracion', 'productos', 'familias', 'clientes', 'cuentacorriente', 'direcciones', 'pendientes', 'venta', 'ventas', 'presupuestos', 'rendicion', 'caja', 'compras'],
  CAJA: ['venta', 'direcciones', 'pendientes', 'ventas', 'presupuestos', 'clientes', 'cuentacorriente', 'rendicion', 'caja'],
  VENTA: ['venta', 'direcciones', 'pendientes', 'ventas', 'presupuestos', 'clientes', 'cuentacorriente'],
  STOCK: ['stock', 'productos', 'compras'],
};

function cargarSesion() {
  const raw = localStorage.getItem('gallo_session');
  session = raw ? JSON.parse(raw) : null;
}

// El link de recuperar clave solo tiene sentido con ADMIN elegido: los demás
// puestos, si olvidan la clave, la piden a un ADMIN (que se las cambia desde
// Configuración → Usuarios y claves), no tienen recuperación por WhatsApp.
function actualizarLinkOlvideClave() {
  const rol = document.querySelector('.login-role.selected').dataset.rol;
  document.getElementById('linkOlvideClave').style.display = rol === 'ADMIN' ? '' : 'none';
}
document.querySelectorAll('.login-role').forEach((el) =>
  el.addEventListener('click', () => {
    document.querySelectorAll('.login-role').forEach((x) => x.classList.remove('selected'));
    el.classList.add('selected');
    document.getElementById('loginPassword').focus();
    actualizarLinkOlvideClave();
  })
);
actualizarLinkOlvideClave();
document.getElementById('loginPassword').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') doLogin();
});

async function doLogin() {
  const rolEl = document.querySelector('.login-role.selected');
  const rol = rolEl.dataset.rol;
  const password = document.getElementById('loginPassword').value;
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rol, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    document.getElementById('loginError').textContent = data.error;
    return;
  }
  session = data;
  localStorage.setItem('gallo_session', JSON.stringify(session));
  document.getElementById('loginPassword').value = '';
  document.getElementById('loginError').textContent = '';
  aplicarSesion();
}

// Recuperar clave sin conocer la vieja: como el sistema no tiene integración
// con la API de WhatsApp Business (paga, requiere aprobación de Meta), no
// puede enviar mensajes por sí solo. En cambio genera un código y abre
// WhatsApp con el texto ya armado para que quien esté en la PC se lo mande
// al teléfono de recuperación configurado en Configuración — mismo truco que
// ya se usa para mandar los tickets.
function abrirOlvideClave(event) {
  event.preventDefault();
  const rolEl = document.querySelector('.login-role.selected');
  document.getElementById('olvideClavePuesto').textContent = 'Puesto: ' + rolEl.dataset.rol;
  document.getElementById('olvideClavePaso1').style.display = 'block';
  document.getElementById('olvideClavePaso2').style.display = 'none';
  document.getElementById('olvideClaveCodigo').value = '';
  document.getElementById('olvideClaveNueva').value = '';
  document.getElementById('olvideClaveError').textContent = '';
  document.getElementById('olvideClaveModal').classList.add('open');
}

function closeOlvideClave() {
  document.getElementById('olvideClaveModal').classList.remove('open');
}

async function enviarCodigoOlvideClave() {
  const rol = document.querySelector('.login-role.selected').dataset.rol;
  const cfg = await (await fetch('/api/configuracion')).json();
  if (!cfg.telefono_recuperacion) {
    document.getElementById('olvideClaveError').textContent = 'No hay un teléfono de recuperación configurado. Pedile al admin que lo cargue en Configuración → Usuarios y claves.';
    return;
  }
  const res = await fetch('/api/usuarios/recuperar/solicitar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rol }),
  });
  const data = await res.json();
  if (!res.ok) {
    document.getElementById('olvideClaveError').textContent = data.error;
    return;
  }
  const texto = `Código para recuperar la clave de ${rol} en EL GALLO POS: ${data.codigo} (vale por 15 minutos)`;
  window.open(`https://wa.me/${telefonoWhatsappCompleto(cfg.telefono_recuperacion)}?text=${encodeURIComponent(texto)}`, '_blank');
  document.getElementById('olvideClavePaso1').style.display = 'none';
  document.getElementById('olvideClavePaso2').style.display = 'block';
  document.getElementById('olvideClaveError').textContent = '';
}

async function confirmarOlvideClave() {
  const rol = document.querySelector('.login-role.selected').dataset.rol;
  const codigo = document.getElementById('olvideClaveCodigo').value.trim();
  const password = document.getElementById('olvideClaveNueva').value.trim();
  if (!codigo || !password) return;
  const res = await fetch('/api/usuarios/recuperar/confirmar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rol, codigo, password }),
  });
  if (!res.ok) {
    const data = await res.json();
    document.getElementById('olvideClaveError').textContent = data.error;
    return;
  }
  closeOlvideClave();
  alert('Clave actualizada. Ya podés ingresar con la clave nueva.');
}

function logout() {
  session = null;
  localStorage.removeItem('gallo_session');
  document.getElementById('loginScreen').style.display = 'flex';
  cerrarMensajes();
  document.getElementById('mensajesBadge').classList.remove('visible');
}

function aplicarSesion() {
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('sessionRoleLabel').textContent = session.rol;
  const permitidas = PANTALLAS_POR_ROL[session.rol];
  document.querySelectorAll('.nav button[data-screen]').forEach((b) => {
    b.style.display = !permitidas || permitidas.includes(b.dataset.screen) ? 'block' : 'none';
  });
  const inicio = session.rol === 'VENTA' ? 'venta' : session.rol === 'CAJA' ? 'pendientes' : session.rol === 'STOCK' ? 'stock' : 'dashboard';
  showScreen(inicio);
  actualizarBadgeMensajes();
  pedirPermisoNotificaciones();
  chequearAgendaAviso();
}

function actualizarHintVenta() {
  const hint = document.getElementById('ventaHint');
  if (!hint || !session) return;
  hint.textContent =
    session.rol === 'VENTA'
      ? 'En esta terminal, F10 envía la venta a Caja por LAN. No se muestran formas de pago.'
      : 'En esta terminal, F10 abre el cobro directamente.';
  // ADMIN puede cobrar en el momento, pero también puede mandar la venta a
  // Caja por LAN (igual que hace VENTA), en vez de cobrarla ahí mismo.
  const btnEnviarACaja = document.getElementById('btnEnviarACajaVenta');
  if (btnEnviarACaja) btnEnviarACaja.style.display = session.rol === 'ADMIN' ? '' : 'none';
}

async function enviarACajaDesdeVenta() {
  if (!carritoVenta.length) {
    alert('Agregá al menos un producto.');
    return;
  }
  if (ventaPendienteIdEnCurso) {
    const payload = {
      cliente_id: clienteVentaActual ? clienteVentaActual.id : null,
      descuento_general: calcularDescuentoGeneralMonto(),
      items: itemsParaApi(),
    };
    const res = await fetch(`/api/ventas/${ventaPendienteIdEnCurso}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      alert('Error: ' + data.error);
      return;
    }
    if (data.estado !== 'enviada_caja') {
      const res2 = await fetch(`/api/ventas/${ventaPendienteIdEnCurso}/enviar-caja`, { method: 'POST' });
      const data2 = await res2.json();
      if (!res2.ok) {
        alert('Error: ' + data2.error);
        return;
      }
    }
    alert('Venta enviada a Caja por LAN.');
    limpiarCarrito();
    return;
  }
  const payload = {
    cliente_id: clienteVentaActual ? clienteVentaActual.id : null,
    terminal_origen: session.rol,
    usuario_id: session.id,
    estado: 'enviada_caja',
    descuento_general: calcularDescuentoGeneralMonto(),
    items: itemsParaApi(),
    presupuesto_id: presupuestoOrigenId,
    direccion_id: direccionOrigenId,
    reemplaza_venta_id: ventaReemplazoOrigen ? ventaReemplazoOrigen.id : null,
  };
  const res = await fetch('/api/ventas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  alert('Venta enviada a Caja por LAN.');
  limpiarCarrito();
}

// ============================================================
// CERRAJEROS (cache global para selects)
// ============================================================
let cerrajerosCache = [];
async function cargarCerrajerosGlobal() {
  const res = await fetch('/api/cerrajeros');
  cerrajerosCache = await res.json();
  const opts = (sel) => {
    const previo = sel.value;
    sel.innerHTML = '<option value="">Sin asignar</option>';
    cerrajerosCache.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.nombre;
      sel.appendChild(opt);
    });
    if ([...sel.options].some((o) => o.value === previo)) sel.value = previo;
  };
  opts(document.getElementById('ventaCerrajeroDefault'));
  opts(document.getElementById('ventasCerrajero'));
  opts(document.getElementById('direccionCerrajero'));
}

// ============================================================
// CERRAJEROS — administración (ABM)
// ============================================================
let cerrajeroEditId = null;

async function cargarCerrajerosAdmin() {
  const res = await fetch('/api/cerrajeros?todos=1');
  const cerrajeros = await res.json();
  cerrajerosCache = cerrajeros;
  const tbody = document.getElementById('cerrajerosBody');
  tbody.innerHTML = '';
  cerrajeros.forEach((c) => tbody.appendChild(filaCerrajero(c)));

  const opts = (sel, conPlaceholder) => {
    const previo = sel.value;
    sel.innerHTML = conPlaceholder ? '<option value="">Todos</option>' : '';
    cerrajeros.filter((c) => c.activo).forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.nombre;
      sel.appendChild(opt);
    });
    if ([...sel.options].some((o) => o.value === previo)) sel.value = previo;
  };
  opts(document.getElementById('rendCerrajero'), false);
  opts(document.getElementById('rendHistCerrajero'), true);
  cambiarModoRendicion();
}

function filaCerrajero(c) {
  const tr = document.createElement('tr');
  const estado = c.activo ? '<span class="status s-ok">Activo</span>' : '<span class="status s-bad">Inactivo</span>';
  tr.innerHTML = `
    <td>${c.nombre}${c.valor_hora > 0 ? ` <span class="status s-blue">Por hora $ ${money.format(c.valor_hora)}</span>` : c.pago_manual ? ' <span class="status s-warn">Pago manual</span>' : ''}</td>
    <td>${c.porcentaje_rendicion}%</td>
    <td>${c.porcentaje_urgencia > 0 ? c.porcentaje_urgencia + '%' : '—'}</td>
    <td>$ ${money.format(c.aporte_fijo)}</td>
    <td>$ ${money.format(c.estacionamiento_fijo)}</td>
    <td>${c.cable_fijo > 0 && c.cable_desde ? `$ ${money.format(c.cable_fijo)}/día · ${c.cable_dias} días desde ${c.cable_desde.split('-').reverse().join('/')}` : '—'}</td>
    <td>${c.descuento_tarjeta_credito}%</td>
    <td>${estado}</td>
    <td>
      <button class="btn light" onclick="openCerrajero(${c.id})">Editar</button>
      <button class="btn light" onclick="toggleCerrajeroActivo(${c.id}, ${c.activo})">${c.activo ? 'Desactivar' : 'Activar'}</button>
    </td>
  `;
  return tr;
}

async function openCerrajero(id) {
  cerrajeroEditId = id || null;
  document.getElementById('cerrajeroTitulo').textContent = id ? 'Editar cerrajero' : 'Nuevo cerrajero';
  document.getElementById('cerActivoWrap').style.display = id ? 'block' : 'none';
  if (id) {
    const cerrajeros = await (await fetch('/api/cerrajeros?todos=1')).json();
    const c = cerrajeros.find((x) => x.id === id);
    document.getElementById('cerNombre').value = c.nombre;
    document.getElementById('cerPorcentaje').value = c.porcentaje_rendicion;
    document.getElementById('cerPorcentajeUrgencia').value = c.porcentaje_urgencia;
    document.getElementById('cerAporte').value = c.aporte_fijo;
    document.getElementById('cerEstacionamiento').value = c.estacionamiento_fijo;
    document.getElementById('cerCable').value = c.cable_fijo || 0;
    document.getElementById('cerCableDesde').value = c.cable_desde || '';
    document.getElementById('cerCableDias').value = c.cable_dias || 20;
    document.getElementById('cerDescuentoTarjeta').value = c.descuento_tarjeta_credito;
    document.getElementById('cerPagoManual').checked = !!c.pago_manual;
    document.getElementById('cerValorHora').value = c.valor_hora || 0;
    document.getElementById('cerFirmantes').value = c.firmantes || '';
    document.getElementById('cerActivo').checked = !!c.activo;
  } else {
    document.getElementById('cerNombre').value = '';
    document.getElementById('cerPorcentaje').value = 30;
    document.getElementById('cerPorcentajeUrgencia').value = 0;
    document.getElementById('cerAporte').value = 0;
    document.getElementById('cerEstacionamiento').value = 0;
    document.getElementById('cerCable').value = 0;
    document.getElementById('cerCableDesde').value = '';
    document.getElementById('cerCableDias').value = 20;
    document.getElementById('cerDescuentoTarjeta').value = 0;
    document.getElementById('cerPagoManual').checked = false;
    document.getElementById('cerValorHora').value = 0;
    document.getElementById('cerFirmantes').value = '';
    document.getElementById('cerActivo').checked = true;
  }
  document.getElementById('cerrajeroModal').classList.add('open');
}

function closeCerrajero() {
  document.getElementById('cerrajeroModal').classList.remove('open');
  cerrajeroEditId = null;
}

async function guardarCerrajero() {
  const payload = {
    nombre: document.getElementById('cerNombre').value.trim(),
    porcentaje_rendicion: Number(document.getElementById('cerPorcentaje').value) || 0,
    porcentaje_urgencia: Number(document.getElementById('cerPorcentajeUrgencia').value) || 0,
    aporte_fijo: Number(document.getElementById('cerAporte').value) || 0,
    estacionamiento_fijo: Number(document.getElementById('cerEstacionamiento').value) || 0,
    cable_fijo: Number(document.getElementById('cerCable').value) || 0,
    cable_desde: document.getElementById('cerCableDesde').value || null,
    cable_dias: Number(document.getElementById('cerCableDias').value) || 0,
    descuento_tarjeta_credito: Number(document.getElementById('cerDescuentoTarjeta').value) || 0,
    pago_manual: document.getElementById('cerPagoManual').checked,
    valor_hora: Number(document.getElementById('cerValorHora').value) || 0,
    firmantes: document.getElementById('cerFirmantes').value,
    activo: document.getElementById('cerActivo').checked,
  };
  if (!payload.nombre) {
    alert('El nombre es obligatorio.');
    return;
  }
  if (payload.cable_fijo > 0 && (!payload.cable_desde || payload.cable_dias <= 0)) {
    alert('Para el cable cargá la fecha de arranque y la cantidad de días hábiles.');
    return;
  }
  const url = cerrajeroEditId ? `/api/cerrajeros/${cerrajeroEditId}` : '/api/cerrajeros';
  const method = cerrajeroEditId ? 'PUT' : 'POST';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  closeCerrajero();
  cargarCerrajerosAdmin();
  cargarCerrajerosGlobal();
}

async function toggleCerrajeroActivo(id, activo) {
  await fetch(`/api/cerrajeros/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ activo: !activo }),
  });
  cargarCerrajerosAdmin();
  cargarCerrajerosGlobal();
}

// ============================================================
// RENDICIÓN DE CERRAJEROS
// ============================================================
let rendicionPreviewActual = null; // { cerrajero_id, detalle, total_bruto, cerrajero }
let rendicionDescuentosExtra = [];
let rendicionFiltrosAcumulados = []; // [{ fecha_desde, fecha_hasta, tipo }, ...] — se van sumando con "+ Sumar al cálculo"

const TIPO_MOVIMIENTO_LABEL = { servicio: 'Servicio', duplicado: 'Duplicado', codificado: 'Codificado', horas: 'Horas' };
const TIPO_DESCUENTO_LABEL = { aporte: 'Aporte fijo', estacionamiento: 'Estacionamiento fijo', cable: 'Cable', repuesto: 'Repuesto', otro: 'Otro', adelanto: 'Adelanto' };

// Para cerrajeros con pago_manual (ej. uno que cobra un fijo por mes, no un
// % de lo que vende): en vez del cálculo automático por ventas, muestra un
// simple campo de monto para cargar directo cuánto se le paga. Y para quien
// cobra por hora (valor_hora > 0, ej. limpieza), la cantidad de horas.
function cambiarModoRendicion() {
  const cerrajero_id = Number(document.getElementById('rendCerrajero').value);
  const c = cerrajerosCache.find((x) => x.id === cerrajero_id);
  const porHora = !!(c && c.valor_hora > 0);
  const manual = !porHora && !!(c && c.pago_manual);
  document.getElementById('rendAutoWrap').style.display = manual || porHora ? 'none' : '';
  document.getElementById('rendManualWrap').style.display = manual ? 'block' : 'none';
  document.getElementById('rendHorasWrap').style.display = porHora ? 'block' : 'none';
  if (porHora) {
    document.getElementById('rendHoras').value = '';
    document.getElementById('rendValorHora').value = c.valor_hora;
    document.getElementById('rendHorasDescripcion').value = '';
    actualizarTotalHoras();
  }
  // Período que se le rinde: si no se eligió, arranca en el de arriba
  // (Desde/Hasta del cálculo por ventas) o en el día de hoy.
  if (manual || porHora) {
    const hoy = new Date();
    const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
    const prefijo = manual ? 'rendManual' : 'rendHoras';
    const desde = document.getElementById(prefijo + 'Desde');
    const hasta = document.getElementById(prefijo + 'Hasta');
    if (!desde.value) desde.value = document.getElementById('rendDesde').value || hoyStr;
    if (!hasta.value) hasta.value = document.getElementById('rendHasta').value || hoyStr;
  }
  if (manual || porHora) limpiarRendicionPreview();
}

function actualizarTotalHoras() {
  const horas = Number(document.getElementById('rendHoras').value) || 0;
  const valor = Number(document.getElementById('rendValorHora').value) || 0;
  document.getElementById('rendHorasTotal').textContent = '$ ' + money.format(Math.round(horas * valor));
}

async function generarRendicionPorHoras() {
  const cerrajero_id = document.getElementById('rendCerrajero').value;
  const horas = Number(document.getElementById('rendHoras').value) || 0;
  const valor_hora = Number(document.getElementById('rendValorHora').value) || 0;
  if (!cerrajero_id) return alert('Elegí a quién le rendís.');
  if (horas <= 0) return alert('Cargá la cantidad de horas.');
  if (valor_hora <= 0) return alert('Cargá el valor de la hora.');
  const res = await fetch('/api/rendiciones/horas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cerrajero_id,
      horas,
      valor_hora,
      descripcion: document.getElementById('rendHorasDescripcion').value.trim(),
      fecha_desde: document.getElementById('rendHorasDesde').value,
      fecha_hasta: document.getElementById('rendHorasHasta').value,
    }),
  });
  const data = await res.json();
  if (!res.ok) return alert('Error: ' + data.error);
  document.getElementById('rendHoras').value = '';
  document.getElementById('rendHorasDescripcion').value = '';
  actualizarTotalHoras();
  cargarRendiciones();
  // Directo al ticket, para imprimirlo y que firme.
  mostrarTicketRendicion(data.id);
}

async function generarRendicionManual() {
  const cerrajero_id = document.getElementById('rendCerrajero').value;
  if (!cerrajero_id) {
    alert('Elegí un cerrajero.');
    return;
  }
  const monto = Number(document.getElementById('rendManualMonto').value) || 0;
  if (monto <= 0) {
    alert('El monto tiene que ser mayor a 0.');
    return;
  }
  const descripcion = document.getElementById('rendManualDescripcion').value.trim();
  const res = await fetch('/api/rendiciones/manual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cerrajero_id,
      monto,
      descripcion,
      fecha_desde: document.getElementById('rendManualDesde').value,
      fecha_hasta: document.getElementById('rendManualHasta').value,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  document.getElementById('rendManualMonto').value = '';
  document.getElementById('rendManualDescripcion').value = '';
  cargarRendiciones();
}

// "+ Sumar al cálculo" agrega el rango/tipo actual del formulario a lo que
// ya se venía calculando (no lo reemplaza) — así se puede combinar, por
// ejemplo, los servicios de hoy con los duplicados acumulados de toda la
// semana en una sola rendición. Si se cambia de cerrajero a mitad de
// camino, se avisa y arranca de cero (no tiene sentido mezclar cerrajeros).
async function calcularRendicionPreview() {
  const cerrajero_id = document.getElementById('rendCerrajero').value;
  const fecha_desde = document.getElementById('rendDesde').value;
  const fecha_hasta = document.getElementById('rendHasta').value;
  const tipo = document.getElementById('rendTipo').value;
  if (!cerrajero_id || !fecha_desde || !fecha_hasta) {
    alert('Elegí cerrajero, fecha desde y fecha hasta.');
    return;
  }
  if (rendicionFiltrosAcumulados.length && rendicionPreviewActual && rendicionPreviewActual.cerrajero_id !== cerrajero_id) {
    if (!confirm('Ya tenías un cálculo armado para otro cerrajero. ¿Empezar de nuevo con este?')) return;
    rendicionFiltrosAcumulados = [];
  }
  rendicionFiltrosAcumulados.push({ fecha_desde, fecha_hasta, tipo: tipo || undefined });
  await recalcularRendicionPreview(cerrajero_id);
}

async function recalcularRendicionPreview(cerrajero_id) {
  const res = await fetch(
    `/api/rendiciones/preview?cerrajero_id=${cerrajero_id}&filtros=${encodeURIComponent(JSON.stringify(rendicionFiltrosAcumulados))}`
  );
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  rendicionPreviewActual = { cerrajero_id, ...data };

  renderRendicionFiltrosAcumulados();
  document.getElementById('rendPreviewVacio').style.display = data.detalle.length ? 'none' : 'block';
  document.getElementById('rendPreviewWrap').style.display = data.detalle.length ? 'block' : 'none';
  if (!data.detalle.length) return;

  const tbody = document.getElementById('rendPreviewBody');
  tbody.innerHTML = '';
  data.detalle.forEach((d) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${d.venta_numero}</td>
      <td>${new Date(d.cobrado_en).toLocaleDateString('es-AR')}</td>
      <td>${d.codigo || '—'}</td>
      <td>${d.descripcion}</td>
      <td>${TIPO_MOVIMIENTO_LABEL[d.tipo]}</td>
      <td>${d.cantidad}</td>
      <td>$ ${money.format(d.monto_base)}</td>
      <td>${d.porcentaje}%</td>
      <td>$ ${money.format(d.monto_rendido)}</td>
    `;
    tbody.appendChild(tr);
  });
  renderRendicionDescuentos();
}

const TIPO_FILTRO_RENDICION_LABEL = { servicio: 'Servicios', duplicado: 'Duplicados' };
function renderRendicionFiltrosAcumulados() {
  const cont = document.getElementById('rendFiltrosAcumulados');
  if (!rendicionFiltrosAcumulados.length) {
    cont.innerHTML = '';
    return;
  }
  cont.innerHTML = rendicionFiltrosAcumulados
    .map((f, i) => {
      const rango = f.fecha_desde === f.fecha_hasta ? f.fecha_desde : `${f.fecha_desde} a ${f.fecha_hasta}`;
      return `<span class="badge" style="margin:0 6px 6px 0;display:inline-flex;align-items:center;gap:6px">${TIPO_FILTRO_RENDICION_LABEL[f.tipo] || 'Todos'}: ${rango} <button class="btn light" style="padding:1px 7px" onclick="quitarRendicionFiltroAcumulado(${i})">✕</button></span>`;
    })
    .join('');
}

async function quitarRendicionFiltroAcumulado(i) {
  const cerrajero_id = rendicionPreviewActual.cerrajero_id;
  rendicionFiltrosAcumulados.splice(i, 1);
  if (!rendicionFiltrosAcumulados.length) {
    limpiarRendicionPreview();
    return;
  }
  await recalcularRendicionPreview(cerrajero_id);
}

function limpiarRendicionPreview() {
  rendicionFiltrosAcumulados = [];
  rendicionPreviewActual = null;
  rendicionDescuentosExtra = [];
  document.getElementById('rendFiltrosAcumulados').innerHTML = '';
  document.getElementById('rendPreviewVacio').style.display = 'none';
  document.getElementById('rendPreviewWrap').style.display = 'none';
}

// Cada gasto se confirma con "Guardar gasto" y pasa a la lista de abajo (ya
// cargado, con su ✕ para sacarlo); el formulario queda vacío y listo para
// cargar el siguiente sin perder los anteriores. Recién al final, "Generar
// rendición" manda todos los gastos ya cargados junto con el resto.
function renderRendicionDescuentos() {
  const cont = document.getElementById('rendDescuentosBody');
  cont.innerHTML = '';
  // El server decide si corresponde el aporte (los sábados no se descuenta).
  const aporteFijo = rendicionPreviewActual.cerrajero.aporte_fijo;
  const aporte = rendicionPreviewActual.aporte || 0;
  if (aporteFijo > 0) {
    const div = document.createElement('div');
    div.className = 'small';
    div.style.marginBottom = '4px';
    div.textContent = aporte > 0 ? `Aporte fijo: $ ${money.format(aporte)}` : 'Aporte fijo: no se descuenta (sábado).';
    cont.appendChild(div);
  }
  const estacionamiento = rendicionPreviewActual.cerrajero.estacionamiento_fijo;
  if (estacionamiento > 0) {
    const div = document.createElement('div');
    div.className = 'small';
    div.style.marginBottom = '4px';
    div.textContent = `Estacionamiento fijo: $ ${money.format(estacionamiento)}`;
    cont.appendChild(div);
  }
  // El cable lo calcula el server (días hábiles de los rangos elegidos que
  // todavía no se cobraron, hasta completar la tanda): acá solo se muestra.
  const cable = rendicionPreviewActual.cable;
  if (cable && cable.monto_dia > 0 && cable.desde) {
    const div = document.createElement('div');
    div.className = 'small';
    div.style.marginBottom = '4px';
    const quedan = cable.total_dias - cable.ya_cobrados - cable.dias.length;
    if (cable.dias.length) {
      const fechas = cable.dias.map((f) => f.split('-').reverse().slice(0, 2).join('/')).join(', ');
      div.textContent = `Cable: $ ${money.format(cable.monto_dia)} × ${cable.dias.length} día(s) hábil(es) (${fechas}) = $ ${money.format(cable.monto_dia * cable.dias.length)} — quedan ${quedan} de ${cable.total_dias}`;
    } else if (cable.ya_cobrados >= cable.total_dias) {
      div.textContent = `Cable: tanda terminada (${cable.total_dias} de ${cable.total_dias} días cobrados), no se descuenta.`;
    } else {
      div.textContent = `Cable: no hay días hábiles para cobrar en este período (van ${cable.ya_cobrados} de ${cable.total_dias}).`;
    }
    cont.appendChild(div);
  }
  if (!rendicionDescuentosExtra.length) {
    const div = document.createElement('div');
    div.className = 'small';
    div.style.marginBottom = '4px';
    div.textContent = 'Sin gastos cargados todavía.';
    cont.appendChild(div);
  }
  rendicionDescuentosExtra.forEach((d, i) => {
    const row = document.createElement('div');
    row.className = 'toolbar';
    row.style.marginBottom = '4px';
    row.innerHTML = `
      <span class="small" style="flex:1">${TIPO_DESCUENTO_LABEL[d.tipo]}${d.descripcion ? ' — ' + d.descripcion : ''}: <b>$ ${money.format(d.monto)}</b></span>
      <button class="btn light" onclick="rendicionDescuentosExtra.splice(${i},1); renderRendicionDescuentos()">✕</button>
    `;
    cont.appendChild(row);
  });
  actualizarTotalesRendicionPreview();
}

function guardarGastoExtraRendicion() {
  const tipo = document.getElementById('rendGastoTipo').value;
  const descripcion = document.getElementById('rendGastoDescripcion').value.trim();
  const monto = Number(document.getElementById('rendGastoMonto').value) || 0;
  if (monto <= 0) {
    alert('El monto tiene que ser mayor a 0.');
    return;
  }
  rendicionDescuentosExtra.push({ tipo, descripcion, monto });
  document.getElementById('rendGastoDescripcion').value = '';
  document.getElementById('rendGastoMonto').value = '';
  renderRendicionDescuentos();
}

// El aporte y el adelanto se descuentan a valor completo (el adelanto ya
// es plata entregada en mano al cerrajero, no una fracción). El
// estacionamiento fijo, el cable, el repuesto y el otro en cambio reducen la base
// ANTES de aplicar el % de rendición del cerrajero, así que se restan del
// bruto ya escalados a ese mismo % (ver nota en rendiciones.service.js
// calcularTotalDescuentos, misma cuenta en el server).
function actualizarTotalesRendicionPreview() {
  const total_bruto = rendicionPreviewActual.total_bruto;
  const pct = rendicionPreviewActual.cerrajero.porcentaje_rendicion;
  const aporte = rendicionPreviewActual.aporte || 0;
  const estacionamiento = rendicionPreviewActual.cerrajero.estacionamiento_fijo || 0;
  const cable = rendicionPreviewActual.cable ? rendicionPreviewActual.cable.monto_dia * rendicionPreviewActual.cable.dias.length : 0;
  const adelantos = rendicionDescuentosExtra
    .filter((d) => d.tipo === 'adelanto')
    .reduce((s, d) => s + (Number(d.monto) || 0), 0);
  const gastos = rendicionDescuentosExtra
    .filter((d) => d.tipo !== 'adelanto')
    .reduce((s, d) => s + (Number(d.monto) || 0), 0);
  const total_descuentos = aporte + adelantos + (estacionamiento + cable + gastos) * (pct / 100);
  const total_pagar = roundUpTo100(total_bruto - total_descuentos);
  document.getElementById('rendTotalBruto').textContent = '$ ' + money.format(total_bruto);
  document.getElementById('rendTotalDescuentos').textContent = '$ ' + money.format(total_descuentos);
  document.getElementById('rendTotalPagar').textContent = '$ ' + money.format(total_pagar);
}

async function generarRendicion() {
  if (!rendicionPreviewActual) return;
  const payload = {
    cerrajero_id: rendicionPreviewActual.cerrajero_id,
    filtros: rendicionFiltrosAcumulados,
    descuentos_extra: rendicionDescuentosExtra.filter((d) => d.monto > 0),
  };
  const res = await fetch('/api/rendiciones', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  limpiarRendicionPreview();
  cargarRendiciones();
  mostrarTicketRendicion(data.id);
}

async function cargarRendiciones() {
  const cerrajero_id = document.getElementById('rendHistCerrajero').value;
  const estado = document.getElementById('rendHistEstado').value;
  const params = new URLSearchParams();
  if (cerrajero_id) params.set('cerrajero_id', cerrajero_id);
  if (estado) params.set('estado', estado);
  const res = await fetch(`/api/rendiciones?${params}`);
  const rendiciones = await res.json();
  const tbody = document.getElementById('rendicionesBody');
  tbody.innerHTML = '';
  rendiciones.forEach((r) => tbody.appendChild(filaRendicion(r)));
}

function filaRendicion(r) {
  const tr = document.createElement('tr');
  const estado = r.estado === 'pagada' ? '<span class="status s-ok">Pagada</span>' : '<span class="status s-warn">Generada</span>';
  const acciones = [`<button class="btn light" onclick="verDetalleRendicion(${r.id})">Ver</button>`];
  if (r.estado === 'generada') {
    acciones.push(`<button class="btn light" onclick="marcarRendicionPagada(${r.id})">Marcar pagada</button>`);
    acciones.push(`<button class="btn light" onclick="anularRendicion(${r.id})">Anular</button>`);
  }
  acciones.push(`<button class="btn light" onclick="borrarRendicionDefinitivo(${r.id})">🗑️ Borrar</button>`);
  tr.innerHTML = `
    <td>${r.cerrajero_nombre}</td>
    <td>${r.fecha_desde} a ${r.fecha_hasta}</td>
    <td>$ ${money.format(r.total_bruto)}</td>
    <td>$ ${money.format(r.total_descuentos)}</td>
    <td>$ ${money.format(r.total_pagar)}</td>
    <td>${estado}</td>
    <td>${acciones.join(' ')}</td>
  `;
  return tr;
}

let rendicionDetalleActualId = null;
let rendicionDetalleActualCerrajeroId = null;

async function verDetalleRendicion(id) {
  const r = await (await fetch(`/api/rendiciones/${id}`)).json();
  rendicionDetalleActualId = id;
  rendicionDetalleActualCerrajeroId = r.cerrajero_id;
  document.getElementById('rendDetalleTitulo').textContent = `${r.cerrajero_nombre} — ${r.fecha_desde} a ${r.fecha_hasta}`;
  const editable = r.estado === 'generada';
  const filasDetalle = r.detalle
    .map(
      (d) => `<tr>
        <td>${d.venta_numero || '—'}</td><td>${d.codigo || '—'}</td><td>${d.descripcion}</td><td>${TIPO_MOVIMIENTO_LABEL[d.tipo]}</td>
        <td>${d.cantidad}</td><td>$ ${money.format(d.monto_base)}</td><td>${d.porcentaje}%</td><td>$ ${money.format(d.monto_rendido)}</td>
        <td>${editable ? `<button class="btn light" onclick="quitarLineaRendicion(${id}, ${d.id})">✕</button>` : ''}</td>
      </tr>`
    )
    .join('');
  const filasDescuentos = r.descuentos
    .map(
      (d) => `<tr>
        <td>${TIPO_DESCUENTO_LABEL[d.tipo]}</td><td>${d.descripcion || '—'}</td><td>$ ${money.format(d.monto)}</td>
        <td>${editable ? `<button class="btn light" onclick="quitarDescuentoRendicion(${id}, ${d.id})">✕</button>` : ''}</td>
      </tr>`
    )
    .join('');
  document.getElementById('rendDetalleContenido').innerHTML = `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Venta</th><th>Código</th><th>Descripción</th><th>Tipo</th><th>Cant.</th><th>Base</th><th>%</th><th>Rinde</th><th></th></tr></thead>
        <tbody>${filasDetalle}</tbody>
      </table>
    </div>
    ${
      editable
        ? `<div class="toolbar" style="margin-top:8px"><button class="btn light" onclick="mostrarFormAgregarLineaRendicion()">+ Agregar línea</button></div>
           <div id="rendAgregarLineaForm" style="display:none;margin-top:8px"></div>`
        : ''
    }
    <div class="table-wrap" style="margin-top:10px">
      <table>
        <thead><tr><th>Descuento</th><th>Descripción</th><th>Monto</th><th></th></tr></thead>
        <tbody>${filasDescuentos || '<tr><td colspan="4">Sin descuentos</td></tr>'}</tbody>
      </table>
    </div>
    ${
      editable
        ? `<div class="toolbar" style="margin-top:8px"><button class="btn light" onclick="mostrarFormAgregarDescuentoRendicion()">+ Agregar gasto</button></div>
           <div id="rendAgregarDescuentoForm" style="display:none;margin-top:8px"></div>`
        : ''
    }
    <div class="small" style="text-align:right;margin-top:10px">
      <div>Total bruto: <b>$ ${money.format(r.total_bruto)}</b></div>
      <div>Total descuentos: <b>$ ${money.format(r.total_descuentos)}</b></div>
      <div style="font-size:16px">Total a pagar: <b>$ ${money.format(r.total_pagar)}</b></div>
    </div>
  `;
  document.getElementById('rendicionDetalleModal').classList.add('open');
}

function mostrarFormAgregarDescuentoRendicion() {
  const cont = document.getElementById('rendAgregarDescuentoForm');
  cont.style.display = 'block';
  cont.innerHTML = `
    <div class="two-col-form">
      <div class="field"><label>Tipo</label>
        <select id="rdTipo">
          <option value="repuesto">Repuesto</option>
          <option value="adelanto">Adelanto</option>
          <option value="otro">Otro</option>
        </select>
      </div>
      <div class="field"><label>Descripción</label><input id="rdDescripcion"></div>
      <div class="field"><label>Monto</label><input id="rdMonto" type="number" step="any" value="0"></div>
    </div>
    <div class="toolbar" style="margin-top:8px">
      <button class="btn primary" onclick="confirmarAgregarDescuentoRendicion()">Agregar</button>
      <button class="btn outline" onclick="document.getElementById('rendAgregarDescuentoForm').style.display='none'">Cancelar</button>
    </div>
  `;
}

async function confirmarAgregarDescuentoRendicion() {
  const payload = {
    tipo: document.getElementById('rdTipo').value,
    descripcion: document.getElementById('rdDescripcion').value.trim(),
    monto: Number(document.getElementById('rdMonto').value) || 0,
  };
  if (payload.monto <= 0) {
    alert('El monto tiene que ser mayor a 0.');
    return;
  }
  const res = await fetch(`/api/rendiciones/${rendicionDetalleActualId}/descuentos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  verDetalleRendicion(rendicionDetalleActualId);
  cargarRendiciones();
}

async function quitarDescuentoRendicion(rendicionId, descuentoId) {
  const res = await fetch(`/api/rendiciones/${rendicionId}/descuentos/${descuentoId}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  verDetalleRendicion(rendicionId);
  cargarRendiciones();
}

function closeRendicionDetalle() {
  document.getElementById('rendicionDetalleModal').classList.remove('open');
  rendicionDetalleActualId = null;
  rendicionDetalleActualCerrajeroId = null;
}

// Lista de trabajos de codificados (autos): el cerrajero suele hacer estos
// trabajos sueltos, sin pasar por una venta de mostrador, y no es su área
// habitual — por eso se le rinde el precio completo de la lista (100%), no
// el % normal de la rendición. La lista vive en la base (trabajos_codificados)
// y se edita desde acá mismo con "✎ Editar lista".
let trabajosCodificadosCache = [];
async function cargarTrabajosCodificadosCache() {
  trabajosCodificadosCache = await (await fetch('/api/trabajos-codificados?activos=1')).json();
}

async function mostrarFormAgregarLineaRendicion() {
  await cargarTrabajosCodificadosCache();
  const cerrajero = cerrajerosCache.find((c) => c.id === rendicionDetalleActualCerrajeroId);
  const cont = document.getElementById('rendAgregarLineaForm');
  cont.style.display = 'block';
  const opcionesCodificados = trabajosCodificadosCache
    .map((t) => `<option value="${t.id}">${t.nombre} — $ ${money.format(t.precio)}</option>`)
    .join('');
  cont.innerHTML = `
    <div class="field" style="margin-bottom:8px">
      <label>Codificados (elegí para autocompletar, se rinde el 100% del precio) <a href="#" onclick="event.preventDefault();abrirTrabajosCodificados()">✎ Editar lista</a></label>
      <select id="rlCodificado" onchange="elegirCodificadoRendicion(this.value)">
        <option value="">— Elegir trabajo de codificados —</option>
        ${opcionesCodificados}
      </select>
    </div>
    <div class="two-col-form">
      <div class="field"><label>Tipo</label>
        <select id="rlTipo"><option value="servicio">Servicio</option><option value="duplicado">Duplicado</option><option value="codificado">Codificado</option></select>
      </div>
      <div class="field"><label>Código (opcional)</label><input id="rlCodigo" placeholder="Ej: 1001"></div>
      <div class="field"><label>Descripción</label><input id="rlDescripcion"></div>
      <div class="field"><label>Cantidad</label><input id="rlCantidad" type="number" step="any" value="1"></div>
      <div class="field"><label>Precio unitario (base)</label><input id="rlPrecioUnitario" type="number" step="any" value="0"></div>
      <div class="field"><label>% Rendición</label><input id="rlPorcentaje" type="number" step="any" value="${cerrajero ? cerrajero.porcentaje_rendicion : 30}"></div>
    </div>
    <div class="toolbar" style="margin-top:8px">
      <button class="btn primary" onclick="confirmarAgregarLineaRendicion()">Agregar</button>
      <button class="btn outline" onclick="document.getElementById('rendAgregarLineaForm').style.display='none'">Cancelar</button>
    </div>
  `;
}

function elegirCodificadoRendicion(id) {
  if (id === '') return;
  const item = trabajosCodificadosCache.find((t) => t.id === Number(id));
  if (!item) return;
  document.getElementById('rlTipo').value = 'codificado';
  document.getElementById('rlDescripcion').value = item.nombre;
  document.getElementById('rlPrecioUnitario').value = item.precio;
  document.getElementById('rlPorcentaje').value = 100;
  const cantidad = document.getElementById('rlCantidad');
  cantidad.focus();
  cantidad.select();
}

// ============================================================
// TRABAJOS CODIFICADOS — lista editable de precios fijos (autos)
// ============================================================
async function abrirTrabajosCodificados() {
  await cargarTrabajosCodificadosCache();
  renderTrabajosCodificados();
  document.getElementById('trabajosCodificadosForm').style.display = 'none';
  document.getElementById('trabajosCodificadosModal').classList.add('open');
}

function closeTrabajosCodificados() {
  document.getElementById('trabajosCodificadosModal').classList.remove('open');
  // La lista pudo haber cambiado: refresca el desplegable de "Codificados"
  // del formulario de agregar línea si está abierto.
  if (document.getElementById('rendAgregarLineaForm').style.display !== 'none') {
    mostrarFormAgregarLineaRendicion();
  }
}

function renderTrabajosCodificados() {
  const tbody = document.getElementById('trabajosCodificadosBody');
  tbody.innerHTML = trabajosCodificadosCache.length
    ? trabajosCodificadosCache
        .map(
          (t) => `
      <tr>
        <td>${t.nombre}</td>
        <td>$ ${money.format(t.precio)}</td>
        <td>
          <button class="btn light" onclick='mostrarFormTrabajoCodificado(${JSON.stringify(t)})'>✎</button>
          <button class="btn light" onclick="eliminarTrabajoCodificado(${t.id})">✕</button>
        </td>
      </tr>`
        )
        .join('')
    : '<tr><td colspan="3" class="small">Sin trabajos cargados.</td></tr>';
}

let trabajoCodificadoEditId = null;
function mostrarFormTrabajoCodificado(trabajo) {
  trabajoCodificadoEditId = trabajo ? trabajo.id : null;
  const cont = document.getElementById('trabajosCodificadosForm');
  cont.style.display = 'block';
  cont.innerHTML = `
    <div class="two-col-form">
      <div class="field"><label>Nombre</label><input id="tcNombre" value="${trabajo ? trabajo.nombre.replace(/"/g, '&quot;') : ''}"></div>
      <div class="field"><label>Precio</label><input id="tcPrecio" type="number" step="any" value="${trabajo ? trabajo.precio : 0}"></div>
    </div>
    <div class="toolbar" style="margin-top:8px">
      <button class="btn primary" onclick="guardarTrabajoCodificado()">Guardar</button>
      <button class="btn outline" onclick="document.getElementById('trabajosCodificadosForm').style.display='none'">Cancelar</button>
    </div>
  `;
  document.getElementById('tcNombre').focus();
}

async function guardarTrabajoCodificado() {
  const nombre = document.getElementById('tcNombre').value.trim();
  const precio = Number(document.getElementById('tcPrecio').value) || 0;
  if (!nombre) {
    alert('El nombre es obligatorio.');
    return;
  }
  const url = trabajoCodificadoEditId ? `/api/trabajos-codificados/${trabajoCodificadoEditId}` : '/api/trabajos-codificados';
  const method = trabajoCodificadoEditId ? 'PUT' : 'POST';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre, precio }) });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  document.getElementById('trabajosCodificadosForm').style.display = 'none';
  await cargarTrabajosCodificadosCache();
  renderTrabajosCodificados();
}

async function eliminarTrabajoCodificado(id) {
  if (!confirm('¿Borrar este trabajo de la lista?')) return;
  await fetch(`/api/trabajos-codificados/${id}`, { method: 'DELETE' });
  await cargarTrabajosCodificadosCache();
  renderTrabajosCodificados();
}

async function confirmarAgregarLineaRendicion() {
  const payload = {
    tipo: document.getElementById('rlTipo').value,
    codigo: document.getElementById('rlCodigo').value.trim(),
    descripcion: document.getElementById('rlDescripcion').value.trim(),
    cantidad: Number(document.getElementById('rlCantidad').value) || 1,
    precio_unitario: Number(document.getElementById('rlPrecioUnitario').value) || 0,
    porcentaje: Number(document.getElementById('rlPorcentaje').value) || 0,
  };
  if (!payload.descripcion) {
    alert('La descripción es obligatoria.');
    return;
  }
  const res = await fetch(`/api/rendiciones/${rendicionDetalleActualId}/detalle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  verDetalleRendicion(rendicionDetalleActualId);
  cargarRendiciones();
}

async function quitarLineaRendicion(rendicionId, detalleId) {
  const res = await fetch(`/api/rendiciones/${rendicionId}/detalle/${detalleId}`, { method: 'DELETE' });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  verDetalleRendicion(rendicionId);
  cargarRendiciones();
}

async function imprimirRendicionActual() {
  if (!rendicionDetalleActualId) return;
  await mostrarTicketRendicion(rendicionDetalleActualId);
  closeRendicionDetalle();
}

function editarRendicionDesdeTicket() {
  if (!ultimoDocumentoParaTicket || ultimoDocumentoParaTicket.tipo !== 'rendicion') return;
  const id = ultimoDocumentoParaTicket.data.id;
  showScreen('rendicion');
  verDetalleRendicion(id);
}

// La rendición tiene tablas con bastantes columnas (código, base, %, rinde);
// en el ticket térmico angosto (80mm) se desbordaba y perdía los márgenes,
// así que siempre se muestra en formato A4 (como una hoja de comprobante),
// nunca como ticket térmico.
// La cuenta de la rendición paso a paso, como la hace el dueño: suma de los
// trabajos − descuentos (repuesto, estacionamiento, cable, otro) = resta; el
// % del cerrajero sobre esa resta; y a eso se le sacan el aporte y los
// adelantos, que van completos. Da lo mismo que calcularTotalDescuentos en
// rendiciones.service.js, solo que mostrado en otro orden: los importes salen
// de los totales ya guardados, así la hoja siempre termina en total_pagar.
// El % de los descuentos se deduce de esos totales y no de la ficha del
// cerrajero, que pudo cambiar después.
function cuentaRendicion(r) {
  const plata = (n) => `${n < 0 ? '-' : ''}$${money.format(Math.abs(n))}`;
  const suma = (lista) => lista.reduce((a, d) => a + Number(d.monto), 0);
  const dosDecimales = (n) => Math.round(n * 100) / 100;
  const esAporte = (d) => d.tipo === 'aporte' || d.tipo === 'adelanto';
  const nombre = (d) => {
    const tipo = TIPO_DESCUENTO_LABEL[d.tipo] || d.tipo;
    const desc = String(d.descripcion || '').trim();
    // Sin repetir: "Aporte fijo / Aporte fijo", "Repuesto / repuestos",
    // "Cable / Cable 28/12 (día 3 de 10)".
    const repetida = desc.toLowerCase().replace(/s$/, '') === tipo.toLowerCase().replace(/s$/, '');
    return !desc || repetida ? tipo : desc.toLowerCase().startsWith(tipo.toLowerCase()) ? desc : `${tipo}: ${desc}`;
  };

  const aportes = r.descuentos.filter(esAporte);
  const gastos = r.descuentos.filter((d) => !esAporte(d));
  const totalGastos = suma(gastos);
  const gastosAplicados = Number(r.total_descuentos) - suma(aportes);
  const pctGastos = totalGastos ? dosDecimales((gastosAplicados / totalGastos) * 100) : null;

  // Trabajos juntos por %: lo normal es uno solo, pero las urgencias o una
  // línea agregada a mano pueden rendir otro. En las horas monto_base es el
  // valor de una hora, por eso se toma lo rendido (van al 100%).
  const grupos = new Map();
  r.detalle.forEach((d) => {
    const pct = dosDecimales(Number(d.porcentaje));
    if (!grupos.has(pct)) grupos.set(pct, { pct, base: 0, rinde: 0 });
    const g = grupos.get(pct);
    g.base += Number(d.tipo === 'horas' ? d.monto_rendido : d.monto_base);
    g.rinde += Number(d.monto_rendido);
  });
  const lista = [...grupos.values()].sort((a, b) => b.base - a.base);
  // Los descuentos se restan de los trabajos que van a su mismo %.
  const principal = totalGastos ? lista.find((g) => g.pct === pctGastos) : lista[0];

  const pasos = [];
  const paso = (texto, monto, fuerte = false) => pasos.push({ texto, monto, fuerte });
  if (principal) {
    paso(lista.length > 1 ? `Suma de los trabajos al ${money.format(principal.pct)}%` : 'Suma total de los trabajos', principal.base, true);
    gastos.forEach((d) => paso(nombre(d), -Number(d.monto)));
    const resta = principal.base - totalGastos;
    if (gastos.length) paso('Trabajos menos descuentos', resta, true);
    if (principal.pct !== 100) paso(`${money.format(principal.pct)}% de ${plata(resta)}`, principal.rinde - gastosAplicados, true);
  }
  const otros = lista.filter((g) => g !== principal);
  otros.forEach((g) => paso(`${money.format(g.pct)}% de ${principal ? 'otros trabajos: ' : ''}${plata(g.base)}`, g.rinde, true));
  // Descuentos a un % que no tiene ningún trabajo (ej. todas urgencias).
  if (!principal) gastos.forEach((d) => paso(`${nombre(d)}: ${money.format(pctGastos)}% de ${plata(Number(d.monto))}`, -(Number(d.monto) * gastosAplicados) / totalGastos));
  if (otros.length && (principal || otros.length > 1 || gastos.length)) paso('Subtotal', Number(r.total_bruto) - gastosAplicados, true);
  aportes.forEach((d) => paso(nombre(d), -Number(d.monto)));
  // Si hay trabajos a distinto %, los que no van al principal se marcan en la
  // lista de la hoja (que no tiene columna de %).
  return { pasos, pctAparte: lista.length > 1 ? otros.map((g) => g.pct) : [] };
}

function construirRendicionA4Html(r) {
  const cfg = configCache || {};
  const logo = cfg.logo_url || '/img/logo-badge.png';
  const nombreNegocio = cfg.nombre_negocio || 'CERRAJERÍA EL GALLO';
  // En 24 h: con el formato por defecto las 20:54 pueden salir como "08:54".
  const fecha = new Date(r.creado_en).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  const periodo =
    r.fecha_desde === r.fecha_hasta ? fechaCortaAR(r.fecha_desde) : `${fechaCortaAR(r.fecha_desde)} al ${fechaCortaAR(r.fecha_hasta)}`;
  const plata = (n) => `${n < 0 ? '-' : ''}$${money.format(Math.abs(n))}`;
  const num = (valor, clase = '') => `<td class="a4-num ${clase}">${valor}</td>`;
  const deTipo = (tipo) => r.detalle.filter((d) => d.tipo === tipo);
  const { pasos, pctAparte } = cuentaRendicion(r);
  const descripcion = (d) =>
    escapeHtml(d.descripcion) + (pctAparte.includes(Math.round(Number(d.porcentaje) * 100) / 100) ? ` <b>(al ${money.format(d.porcentaje)}%)</b>` : '');

  // Agrupa varias líneas iguales (ej. "K Sevillana" cargado 2 veces) en una
  // sola fila con la cantidad sumada, tanto para duplicados como codificados.
  // La columna Base (en todas las tablas) es lo que suma "Suma total de los
  // trabajos" en la cuenta de abajo.
  const agrupar = (lineas) => {
    const grupos = {};
    lineas.forEach((d) => {
      const clave = `${d.porcentaje}|${d.descripcion}`;
      if (!grupos[clave]) grupos[clave] = { descripcion: d.descripcion, porcentaje: d.porcentaje, cantidad: 0, monto_base: 0 };
      grupos[clave].cantidad += Number(d.cantidad) || 0;
      grupos[clave].monto_base += d.monto_base;
    });
    return Object.values(grupos)
      .map((g) => `<tr><td>${descripcion(g)}</td>${num(g.cantidad)}${num(plata(g.monto_base), 'fuerte')}</tr>`)
      .join('');
  };
  const filasServicios = deTipo('servicio')
    .map((d) => `<tr><td>${escapeHtml(d.codigo || '')}</td><td>${descripcion(d)}</td>${num(d.cantidad)}${num(plata(d.monto_base), 'fuerte')}</tr>`);
  const filasHoras = deTipo('horas')
    .map((d) => `<tr><td>${escapeHtml(d.descripcion)}</td>${num(money.format(d.cantidad))}${num(plata(d.monto_base))}${num(plata(d.monto_rendido), 'fuerte')}</tr>`)
    .join('');
  const filasCuenta = pasos
    .map((p) => `<div class="${p.fuerte ? 'fuerte' : ''}"><span>${escapeHtml(p.texto)}</span><span>${plata(p.monto)}</span></div>`)
    .join('');

  // columnas: la que empieza con ">" va alineada a la derecha, como sus números.
  const soloTabla = (columnas, filas) => `
    <table class="a4-tabla">
      <thead><tr>${columnas.map((c) => (c[0] === '>' ? `<th class="a4-num">${c.slice(1)}</th>` : `<th>${c}</th>`)).join('')}</tr></thead>
      <tbody>${filas}</tbody>
    </table>`;
  const tabla = (titulo, columnas, filas) => (filas ? `<h3>${titulo}</h3>${soloTabla(columnas, filas)}` : '');
  // Una lista larga se parte en dos columnas: la hoja es siempre una sola, y
  // así hay que achicar bastante menos la letra.
  const tablaServicios = () => {
    const columnas = ['Código', 'Descripción', '>Cant.', '>Base'];
    if (filasServicios.length <= 45) return tabla('Servicios', columnas, filasServicios.join(''));
    const mitad = Math.ceil(filasServicios.length / 2);
    return `<h3>Servicios</h3><div class="rend-dos-columnas">${soloTabla(columnas, filasServicios.slice(0, mitad).join(''))}${soloTabla(columnas, filasServicios.slice(mitad).join(''))}</div>`;
  };
  const redondeada = Math.abs(r.total_bruto - r.total_descuentos - r.total_pagar) >= 1;
  // Se cargan en la ficha del cerrajero, un nombre por renglón. Si hay, salen
  // en la hoja en lugar del nombre del cerrajero.
  const firmantes = String(r.firmantes || '').split('\n').map((n) => n.trim()).filter(Boolean);
  // Con muchos renglones se juntan primero las filas, para achicar menos la letra.
  const compacta = r.detalle.length > 25 ? ' compacta' : '';

  return `
    <div class="a4-rendicion${compacta}">
      <div class="a4-top">
        <div class="a4-empresa rend-empresa">
          <img src="${logo}" alt="">
          <div>
            <h2>${escapeHtml(nombreNegocio)}</h2>
            ${cfg.responsable_nombre ? `<div>${escapeHtml(cfg.responsable_nombre)}</div>` : ''}
            ${cfg.domicilio_negocio ? `<div>${escapeHtml(cfg.domicilio_negocio)}</div>` : ''}
          </div>
        </div>
        <div class="a4-doc-info">
          <div class="a4-doc-numero">Rendición N° ${r.id}</div>
          <div>${fecha} · <b>${r.estado === 'pagada' ? 'PAGADA' : 'GENERADA'}</b></div>
        </div>
      </div>
      <div class="rend-datos">
        <div><span>${filasHoras ? 'Nombre' : firmantes.length > 1 ? 'Cerrajeros' : 'Cerrajero'}</span>${(firmantes.length ? firmantes : [r.cerrajero_nombre]).map(escapeHtml).join('<br>')}</div>
        <div><span>Período que se rinde</span>${periodo}</div>
      </div>
      ${tabla('Duplicados', ['Descripción', '>Cant.', '>Base'], agrupar(deTipo('duplicado')))}
      ${tabla('Codificados', ['Descripción', '>Cant.', '>Base'], agrupar(deTipo('codificado')))}
      ${tablaServicios()}
      ${tabla('Horas trabajadas', ['Descripción', '>Horas', '>Valor hora', '>Total'], filasHoras)}
      <div class="a4-abajo">
        <div class="a4-observaciones a4-recuadro-firma">
          <div>Observaciones / ${firmantes.length > 1 ? 'Recibimos' : 'Recibí'} conforme la suma acordada</div>
          <div class="a4-firmas">${(firmantes.length ? firmantes.map((n) => `Firma ${escapeHtml(n)}`) : ['Firma', 'Aclaración'])
            .map((texto) => `<div class="a4-firma">${texto}</div>`)
            .join('')}</div>
        </div>
        <div class="rend-cuenta">
          ${filasCuenta}
          <div class="rend-a-cobrar"><span>TOTAL A COBRAR${redondeada ? '<small>redondeado a $100</small>' : ''}</span><b>${plata(r.total_pagar)}</b></div>
        </div>
      </div>
    </div>
  `;
}

async function mostrarTicketRendicion(id) {
  await cargarConfiguracionGlobal();
  const r = await (await fetch(`/api/rendiciones/${id}`)).json();
  ultimoDocumentoParaTicket = { tipo: 'rendicion', data: r };
  document.getElementById('btnEnviarImagenWhatsapp').style.display = 'none';
  document.getElementById('btnEnviarImagenA4Whatsapp').style.display = '';
  document.getElementById('btnDescargarPdfA4').style.display = '';
  document.getElementById('btnImprimirA4').style.display = 'none';
  document.getElementById('btnEditarTicketRendicion').style.display = r.estado === 'generada' ? '' : 'none';
  document.getElementById('btnEditarTicketCierre').style.display = 'none';
  document.getElementById('btnTicketCajaFuerte').style.display = 'none';
  document.getElementById('btnTicketRendicion').style.display = '';
  aplicarVistaRendicion();
  showScreen('ticket-screen');
}

// La rendición se puede ver en hoja A4 o en tamaño ticket (térmica). Se
// recuerda la última elección en esta PC, así quien siempre la imprime en la
// térmica no tiene que cambiarla cada vez.
let vistaRendicion = (() => {
  try {
    return localStorage.getItem('gallo.vistaRendicion') === 'ticket' ? 'ticket' : 'a4';
  } catch {
    return 'a4';
  }
})();

function aplicarVistaRendicion() {
  if (!ultimoDocumentoParaTicket || ultimoDocumentoParaTicket.tipo !== 'rendicion') return;
  const r = ultimoDocumentoParaTicket.data;
  const enTicket = vistaRendicion === 'ticket';
  if (enTicket) {
    mostrarTicketComoTermico(construirTicketRendicionHtml(r));
  } else {
    mostrarTicketComoA4(construirRendicionA4Html(r));
  }
  document.getElementById('btnTicketRendicion').innerHTML = enTicket
    ? '📄 Ver en hoja A4 <span class="key key-dark">F4</span>'
    : '🧾 Ver en tamaño ticket <span class="key key-dark">F4</span>';
  // PDF e imagen A4 toman la hoja A4 que está en pantalla.
  document.getElementById('btnDescargarPdfA4').style.display = enTicket ? 'none' : '';
  document.getElementById('btnEnviarImagenA4Whatsapp').style.display = enTicket ? 'none' : '';
}

function alternarVistaRendicion() {
  vistaRendicion = vistaRendicion === 'ticket' ? 'a4' : 'ticket';
  try {
    localStorage.setItem('gallo.vistaRendicion', vistaRendicion);
  } catch {
    // Sin localStorage se cambia igual, solo que no se recuerda al recargar.
  }
  aplicarVistaRendicion();
}

const fechaCortaAR = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

function construirTicketRendicionHtml(r) {
  const fila = (izq, der) => `<div class="tk-fila"><span>${izq}</span><span>${der}</span></div>`;
  // Cada sección arranca con la línea punteada del ticket, y cada ítem va
  // separado del siguiente con una línea de puntitos.
  const item = (html) => `<div class="tk-item">${html}</div>`;
  const seccion = (titulo, items) => (items ? `<hr><div class="tk-seccion">${titulo}</div><div class="tk-items">${items}</div>` : '');

  // Igual que en la hoja A4: líneas iguales se agrupan con la cantidad sumada.
  const agrupar = (lineas) => {
    const grupos = {};
    lineas.forEach((d) => {
      if (!grupos[d.descripcion]) grupos[d.descripcion] = { descripcion: d.descripcion, cantidad: 0, monto_rendido: 0 };
      grupos[d.descripcion].cantidad += Number(d.cantidad) || 0;
      grupos[d.descripcion].monto_rendido += d.monto_rendido;
    });
    return Object.values(grupos)
      .map((g) => item(fila(`${g.cantidad} x ${escapeHtml(g.descripcion)}`, `$${money.format(g.monto_rendido)}`)))
      .join('');
  };
  const duplicados = agrupar(r.detalle.filter((d) => d.tipo === 'duplicado'));
  const codificados = agrupar(r.detalle.filter((d) => d.tipo === 'codificado'));
  const servicios = r.detalle
    .filter((d) => d.tipo === 'servicio')
    .map(
      (d) =>
        item(
          `<div>${d.cantidad > 1 ? d.cantidad + ' x ' : ''}${escapeHtml(d.descripcion)}</div>` +
            fila(`&nbsp;&nbsp;$${money.format(d.monto_base)} × ${d.porcentaje}%`, `$${money.format(d.monto_rendido)}`)
        )
    )
    .join('');
  const horasTrabajadas = r.detalle
    .filter((d) => d.tipo === 'horas')
    .map((d) =>
      item(`<div>${escapeHtml(d.descripcion)}</div>` + fila(`&nbsp;&nbsp;${money.format(d.cantidad)} h × $${money.format(d.monto_base)}`, `$${money.format(d.monto_rendido)}`))
    )
    .join('');
  const descuentos = r.descuentos
    .map((d) => {
      const tipo = TIPO_DESCUENTO_LABEL[d.tipo] || d.tipo;
      // El aporte/estacionamiento fijo traen como descripción el mismo nombre del tipo.
      const desc = d.descripcion && d.descripcion.toLowerCase() !== tipo.toLowerCase() ? ' ' + escapeHtml(d.descripcion) : '';
      return item(fila(tipo + desc, `-$${money.format(d.monto)}`));
    })
    .join('');

  return `
    ${ticketEncabezadoHtml()}
    <hr><div class="center">${horasTrabajadas ? 'RENDICIÓN DE HORAS' : 'RENDICIÓN DE CERRAJERO'}</div><hr>
    Fecha: ${new Date(r.creado_en).toLocaleString('es-AR')}<br>
    N°: ${r.id} · ${r.estado === 'pagada' ? 'Pagada' : 'Generada'}<br>
    <div>${horasTrabajadas ? 'Nombre' : 'Cerrajero'}: ${escapeHtml(r.cerrajero_nombre || '')}</div>
    <div>Período: ${fechaCortaAR(r.fecha_desde)} al ${fechaCortaAR(r.fecha_hasta)}</div>
    ${seccion('DUPLICADOS', duplicados)}
    ${seccion('CODIFICADOS', codificados)}
    ${seccion('SERVICIOS', servicios)}
    ${seccion('HORAS TRABAJADAS', horasTrabajadas)}
    ${seccion('DESCUENTOS', descuentos)}
    <hr>
    ${fila('Total bruto', `$${money.format(r.total_bruto)}`)}
    ${fila('Descuentos', `${r.total_descuentos ? '-' : ''}$${money.format(r.total_descuentos)}`)}
    <div class="ticket-total"><span>A PAGAR:</span><span>$${money.format(r.total_pagar)}</span></div>
    <div class="tk-firma">
      Recibí conforme la suma acordada
      <div class="tk-linea-firma">Firma</div>
      <div class="tk-linea-firma">Aclaración</div>
    </div>
  `;
}

async function marcarRendicionPagada(id) {
  const res = await fetch(`/api/rendiciones/${id}/pagar`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ terminal: session.rol, usuario_id: session.id }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  cargarRendiciones();
}

async function anularRendicion(id) {
  const res = await fetch(`/api/rendiciones/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json();
    alert('Error: ' + data.error);
    return;
  }
  cargarRendiciones();
}

async function borrarRendicionDefinitivo(id) {
  if (!confirm('¿Borrar esta rendición para siempre (esté pagada o no)? No se puede deshacer.')) return;
  const res = await fetch(`/api/rendiciones/${id}/definitivo`, { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json();
    alert('Error: ' + data.error);
    return;
  }
  cargarRendiciones();
}

// ============================================================
// AGENDA DE DIRECCIONES — adónde va cada cerrajero, qué día y en qué turno
// (mañana 8 a 12:30hs, tarde 16 a 20:30hs), con hora puntual opcional.
// Avisa con un cartel 30 y 15 minutos antes de la hora, o al empezar el
// turno si no tiene hora. De acá se pasa a venta o se marca hecha.
// ============================================================
let direccionesCache = [];

const TURNO_LABEL_DIRECCION = { manana: 'Mañana (8 a 12:30)', tarde: 'Tarde (16 a 20:30)' };
// Franja de cada turno en minutos desde las 00:00; la hora se elige cada 15
// minutos dentro de ella (8:00, 8:15, 8:30 ... 12:30).
const FRANJA_POR_TURNO_DIRECCION = { manana: [8 * 60, 12 * 60 + 30], tarde: [16 * 60, 20 * 60 + 30] };

function opcionesHorario15(desde, hasta) {
  const ops = [];
  for (let t = desde; t <= hasta; t += 15) {
    const hhmm = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    ops.push(`<option value="${hhmm}">${hhmm} hs</option>`);
  }
  return ops.join('');
}

function actualizarHorariosDireccion() {
  const turno = document.getElementById('direccionInputTurno').value;
  document.getElementById('direccionInputHorario').innerHTML =
    '<option value="">Sin hora puntual</option>' + opcionesHorario15(...FRANJA_POR_TURNO_DIRECCION[turno]);
}

// El formulario arranca en hoy y en el turno de ahora (a la tarde, tarde).
function prepararFormularioDireccion() {
  document.getElementById('direccionInputFecha').value = fechaLocalHoy();
  document.getElementById('direccionInputTurno').value = new Date().getHours() < 14 ? 'manana' : 'tarde';
  actualizarHorariosDireccion();
}
prepararFormularioDireccion();

const minutosDeHorario = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const fechaDireccionTexto = (d) => (d.fecha ? d.fecha.split('-').reverse().join('/') : '—');

async function cargarDirecciones() {
  const buscar = document.getElementById('direccionesBuscar').value.trim();
  const estadoSelect = document.getElementById('direccionesEstado');
  let url;
  if (buscar) {
    // Un reclamo puede ser sobre un trabajo ya facturado hace tiempo: la
    // búsqueda ignora el filtro de estado a propósito, para no tener que
    // acordarse en qué lista quedó.
    estadoSelect.value = '';
    url = `/api/direcciones?q=${encodeURIComponent(buscar)}`;
  } else {
    const estado = estadoSelect.value;
    url = estado ? `/api/direcciones?estado=${estado}` : '/api/direcciones';
  }
  const filas = await (await fetch(url)).json();
  direccionesCache = filas;
  const tbody = document.getElementById('direccionesBody');
  tbody.innerHTML = '';
  if (!filas.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="small">No hay direcciones cargadas.</td></tr>';
    return;
  }
  const hoy = fechaLocalHoy();
  filas.forEach((d) => {
    let acciones;
    if (d.estado === 'pendiente') {
      acciones = `<button class="btn primary" onclick="pasarDireccionAVenta(${d.id})">Pasar a venta</button>
           <button class="btn light" onclick="marcarDireccionHecha(${d.id})" title="Trabajo hecho sin pasarlo a venta">✓ Hecho</button>
           <button class="btn light" onclick="eliminarDireccion(${d.id})">🗑</button>`;
    } else if (d.estado === 'hecha') {
      acciones = '<span class="status s-ok">Hecha</span>';
    } else if (d.venta_estado === 'cobrada') {
      acciones = `<button class="btn green" disabled>✓ Facturado</button>`;
    } else {
      acciones = '<span class="status s-blue">Convertida</span>';
    }
    const verVenta = d.venta_id ? `<button class="btn light" onclick="verDetalleVenta(${d.venta_id})">Ver venta</button>` : '';
    const esHoy = d.fecha === hoy;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="white-space:nowrap">${fechaDireccionTexto(d)}${esHoy ? ' <span class="status s-warn">Hoy</span>' : ''}</td>
      <td>${TURNO_LABEL_DIRECCION[d.turno] || '—'}</td>
      <td>${d.horario ? d.horario : '—'}</td>
      <td>${escapeHtml(d.direccion)}</td>
      <td>${escapeHtml(d.trabajo)}</td>
      <td>${escapeHtml(d.telefono || '—')}</td>
      <td>${escapeHtml(d.cerrajero_nombre || '—')}</td>
      <td style="white-space:nowrap"><button class="btn light" onclick="copiarDireccion(${d.id})" title="Copiar como texto para mandarle al cerrajero por WhatsApp">📋 Copiar</button> ${verVenta} ${acciones}</td>
    `;
    tbody.appendChild(tr);
  });
}

// Texto para mandarle al cerrajero: el día, el turno y la hora arriba, para
// que sepa cuándo tiene que ir.
function textoDireccionParaCopiar(d) {
  const turno = d.turno === 'manana' ? 'Mañana' : d.turno === 'tarde' ? 'Tarde' : '';
  const cuando = [fechaDireccionTexto(d), turno ? `— ${turno}` : '', d.horario ? `, ${d.horario} hs` : ''].join(' ').replace(' ,', ',');
  const lineas = [`Fecha: ${cuando.trim()}`, `Dirección: ${d.direccion}`, `Trabajo: ${d.trabajo}`];
  if (d.telefono) lineas.push(`Teléfono: ${d.telefono}`);
  if (d.cerrajero_nombre) lineas.push(`Cerrajero: ${d.cerrajero_nombre}`);
  return lineas.join('\n');
}

async function copiarDireccion(id) {
  const d = direccionesCache.find((x) => x.id === id);
  if (!d) return;
  const texto = textoDireccionParaCopiar(d);
  const ok = await copiarTextoAlPortapapeles(texto);
  if (ok) {
    alert('Se copió al portapapeles. Pegalo (Ctrl+V) en el chat de WhatsApp del cerrajero.');
  } else {
    alert('No se pudo copiar automáticamente. Copiá este texto a mano:\n\n' + texto);
  }
}

// Copia texto plano al portapapeles. navigator.clipboard solo funciona en
// "contexto seguro" (HTTPS o localhost); si alguna terminal entra por LAN
// con http:// plano, se usa el método viejo (textarea + execCommand) como
// respaldo, que sí funciona ahí.
async function copiarTextoAlPortapapeles(texto) {
  if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch (err) {
      // sigue al método de respaldo
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = texto;
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (err) {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

async function agregarDireccion() {
  const direccion = document.getElementById('direccionInputDireccion').value.trim();
  const trabajo = document.getElementById('direccionInputTrabajo').value.trim();
  const telefono = document.getElementById('direccionInputTelefono').value.trim();
  const cerrajero_id = document.getElementById('direccionCerrajero').value || null;
  const fecha = document.getElementById('direccionInputFecha').value;
  const turno = document.getElementById('direccionInputTurno').value;
  const horario = document.getElementById('direccionInputHorario').value || null;
  if (!direccion || !trabajo || !fecha) {
    alert('Completá dirección, trabajo y fecha.');
    return;
  }
  const res = await fetch('/api/direcciones', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ direccion, trabajo, telefono, cerrajero_id, fecha, turno, horario }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  document.getElementById('direccionInputDireccion').value = '';
  document.getElementById('direccionInputTrabajo').value = '';
  document.getElementById('direccionInputTelefono').value = '';
  document.getElementById('direccionCerrajero').value = '';
  prepararFormularioDireccion();
  cargarDirecciones();
}

async function marcarDireccionHecha(id) {
  const res = await fetch(`/api/direcciones/${id}/hecha`, { method: 'POST' });
  if (!res.ok) {
    const data = await res.json();
    alert('Error: ' + data.error);
  }
  cargarDirecciones();
}

async function eliminarDireccion(id) {
  if (!confirm('¿Eliminar esta dirección?')) return;
  await fetch(`/api/direcciones/${id}`, { method: 'DELETE' });
  cargarDirecciones();
}

// ---- Avisos ----
// Mañana: 8:00 a 12:30. Tarde: 16:00 a 20:30. Fuera de esas franjas no hay
// aviso por turno.
function turnoAgendaActual() {
  const ahora = new Date();
  const minutos = ahora.getHours() * 60 + ahora.getMinutes();
  if (minutos >= 8 * 60 && minutos < 12 * 60 + 30) return 'manana';
  if (minutos >= 16 * 60 && minutos < 20 * 60 + 30) return 'tarde';
  return null;
}

// Un cartel por dirección (si tiene hora) o por día+turno (si no la tiene)
// alcanza — no hace falta insistir cada minuto; si se recarga la página
// estando todavía dentro de esa ventana, vuelve a avisar, justo el caso de
// "se me pasó, recién entro al sistema".
const agendaAvisoYaMostrado = new Set();

function mostrarAvisoAgenda(texto, filas) {
  document.getElementById('agendaAvisoTexto').textContent = texto;
  document.getElementById('agendaAvisoLista').innerHTML = filas
    .map(
      (d) => `
      <div style="margin-bottom:8px;padding:8px 10px;background:var(--tint);border-radius:8px">
        <b>${escapeHtml(d.direccion)}</b>${d.horario ? ` — ${d.horario} hs` : ''}${d.faltan != null ? ` <b style="color:var(--red)">(en ${d.faltan} min)</b>` : ''}<br>${escapeHtml(d.trabajo)}${d.telefono ? ' — ' + escapeHtml(d.telefono) : ''}${d.cerrajero_nombre ? `<br><span class="small">Cerrajero: ${escapeHtml(d.cerrajero_nombre)}</span>` : ''}
      </div>`
    )
    .join('');
  document.getElementById('agendaAvisoModal').classList.add('open');
}

async function chequearAgendaAviso() {
  if (!session) return;
  const hoy = fechaLocalHoy();
  const ahora = new Date();
  const minutosAhora = ahora.getHours() * 60 + ahora.getMinutes();
  const filas = await (await fetch(`/api/direcciones?fecha=${hoy}&estado=pendiente`)).json();

  // Con hora puntual: dos avisos por dirección, uno 30 minutos antes y otro
  // 15 minutos antes. Las ventanas no se pisan (30→15 y 15→0), así que si el
  // sistema se abre cuando faltan menos de 15, sale directo el segundo.
  const paraAvisarPorHora = [];
  filas.forEach((d) => {
    if (!d.horario) return;
    const faltan = minutosDeHorario(d.horario) - minutosAhora;
    const aviso = faltan > 15 && faltan <= 30 ? 'h30' : faltan > 0 && faltan <= 15 ? 'h15' : null;
    if (!aviso || agendaAvisoYaMostrado.has(aviso + d.id)) return;
    agendaAvisoYaMostrado.add(aviso + d.id);
    paraAvisarPorHora.push({ ...d, faltan });
  });
  if (paraAvisarPorHora.length) {
    const texto =
      paraAvisarPorHora.length > 1
        ? 'Tiene direcciones agendadas en breve:'
        : `Tiene una dirección agendada en ${paraAvisarPorHora[0].faltan} minutos:`;
    mostrarAvisoAgenda(texto, paraAvisarPorHora);
    return;
  }

  // Sin hora puntual: un aviso por día+turno al entrar la franja. No avisa
  // las que se cargaron una vez empezado ese mismo turno: esas se acaban
  // de anotar, no hay nada que recordar.
  const turno = turnoAgendaActual();
  if (!turno) return;
  const clave = `${hoy}|${turno}`;
  if (agendaAvisoYaMostrado.has(clave)) return;
  const inicioTurno = FRANJA_POR_TURNO_DIRECCION[turno][0];
  const inicioTurnoTexto = `${hoy} ${String(Math.floor(inicioTurno / 60)).padStart(2, '0')}:${String(inicioTurno % 60).padStart(2, '0')}:00`;
  const sinHoraDelTurno = filas.filter((d) => !d.horario && d.turno === turno && d.creado_en < inicioTurnoTexto);
  if (!sinHoraDelTurno.length) return;
  agendaAvisoYaMostrado.add(clave);
  mostrarAvisoAgenda(
    `Tiene ${sinHoraDelTurno.length > 1 ? 'direcciones agendadas' : 'una dirección agendada'} para esta ${turno === 'manana' ? 'mañana' : 'tarde'}:`,
    sinHoraDelTurno
  );
}
function cerrarAgendaAviso() {
  document.getElementById('agendaAvisoModal').classList.remove('open');
}
setInterval(chequearAgendaAviso, 60000);

// Pasa la dirección a la pantalla de Venta y arranca un carrito nuevo —
// igual que "Convertir en venta" desde Presupuestos. La dirección recién
// queda "convertida" (y el botón se pone verde "Facturado") cuando la
// venta se guarda de verdad y se cobra — no acá, así un clic sin llegar a
// guardar no la deja marcada como si ya se hubiera facturado.
let direccionOrigenId = null;
async function pasarDireccionAVenta(id) {
  const direccion = direccionesCache.find((d) => d.id === id);
  if (!direccion) return;
  limpiarCarrito();
  direccionOrigenId = id;
  if (direccion.cerrajero_id) {
    document.getElementById('ventaCerrajeroDefault').value = direccion.cerrajero_id;
  }
  await agregarLineaDesdeDireccion(direccion);
  const partes = [`Dirección: ${direccion.direccion}`];
  if (direccion.telefono) partes.push(`Tel: ${direccion.telefono}`);
  document.getElementById('direccionOrigenAviso').textContent = partes.join(' — ') + '. Revisá precio y mano de obra antes de cobrar.';
  showScreen('venta');
}

// Toda dirección se carga siempre bajo este mismo código de servicio del
// catálogo (precio y mano de obra salen de ahí), pero con la descripción
// real que se anotó en "Trabajo a realizar" en vez del nombre genérico del
// catálogo — así la factura muestra qué se hizo de verdad.
const CODIGO_SERVICIO_DIRECCIONES = '1001';

async function agregarLineaDesdeDireccion(direccion) {
  try {
    const productos = await (await fetch('/api/productos?q=' + encodeURIComponent(CODIGO_SERVICIO_DIRECCIONES))).json();
    const producto = productos.find((p) => p.codigo === CODIGO_SERVICIO_DIRECCIONES);
    if (producto) {
      agregarProductoACarritoInterno(producto, undefined, null);
      const linea = carritoVenta[carritoVenta.length - 1];
      linea.descripcion = direccion.trabajo;
      renderVenta();
      return;
    }
  } catch (err) {
    // sigue a la línea manual
  }
  // Si todavía no existe el código 1001 en el catálogo (Productos), se
  // agrega igual como línea manual sin precio, para no bloquear la venta.
  carritoVenta.push({
    producto_id: null,
    descripcion: direccion.trabajo,
    cantidad: 1,
    es_servicio: false,
    precios: { final: 0, debito: 0, efectivo: 0 },
    precio_unitario: 0,
    tipo_precio: 'manual',
    descuento_pct: 0,
    cerrajero_id: direccion.cerrajero_id || null,
  });
  renderVenta();
}

// ============================================================
// MENSAJES INTERNOS — chat entre puestos (ADMIN/CAJA/VENTA/STOCK)
// ============================================================
const ROLES_MENSAJES = ['ADMIN', 'CAJA', 'VENTA', 'STOCK'];
let mensajesConversacionActual = null;
let mensajesNoLeidos = {};

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function actualizarBadgeMensajes() {
  if (!session) return;
  mensajesNoLeidos = await (await fetch(`/api/mensajes/no-leidos?rol=${session.rol}`)).json();
  const total = Object.values(mensajesNoLeidos).reduce((a, b) => a + b, 0);
  const badge = document.getElementById('mensajesBadge');
  badge.textContent = total > 9 ? '9+' : String(total);
  badge.classList.toggle('visible', total > 0);
}

function renderRolesMensajes() {
  const cont = document.getElementById('mensajesRolesLista');
  cont.innerHTML = '';
  ROLES_MENSAJES.filter((r) => r !== session.rol).forEach((r) => {
    const noLeidos = mensajesNoLeidos[r] || 0;
    const btn = document.createElement('button');
    btn.className = 'btn mensajes-rol-btn ' + (mensajesConversacionActual === r ? 'primary' : 'light');
    btn.innerHTML = `<span>${r}</span>${noLeidos ? `<span class="mensajes-badge visible" style="position:static">${noLeidos > 9 ? '9+' : noLeidos}</span>` : ''}`;
    btn.onclick = () => abrirConversacion(r);
    cont.appendChild(btn);
  });
}

async function abrirMensajes() {
  document.getElementById('mensajesModal').classList.add('open');
  await actualizarBadgeMensajes();
  const primerRol = ROLES_MENSAJES.filter((r) => r !== session.rol)[0];
  await abrirConversacion(mensajesConversacionActual || primerRol);
}

function cerrarMensajes() {
  document.getElementById('mensajesModal').classList.remove('open');
  document.getElementById('emojiPicker').style.display = 'none';
}

async function abrirConversacion(rol) {
  mensajesConversacionActual = rol;
  renderRolesMensajes();
  const mensajes = await (await fetch(`/api/mensajes/conversacion?rol=${session.rol}&con=${rol}`)).json();
  renderHiloMensajes(mensajes);
  await fetch('/api/mensajes/leidos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rol: session.rol, con: rol }),
  });
  await actualizarBadgeMensajes();
  renderRolesMensajes();
}

function renderHiloMensajes(mensajes) {
  const cont = document.getElementById('mensajesHilo');
  cont.innerHTML = '';
  if (!mensajes.length) {
    cont.innerHTML = '<p class="small">Todavía no hay mensajes.</p>';
    return;
  }
  mensajes.forEach((m) => {
    const propio = m.de_rol === session.rol;
    const hora = new Date(m.creado_en).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const div = document.createElement('div');
    div.className = 'mensaje-burbuja ' + (propio ? 'propio' : 'ajeno');
    div.innerHTML = `${escapeHtml(m.texto)}<div class="hora">${hora}${propio ? ` <span class="borrar-mensaje" title="Borrar" onclick="borrarMensajeInterno(${m.id})">🗑</span>` : ''}</div>`;
    cont.appendChild(div);
  });
  cont.scrollTop = cont.scrollHeight;
}

async function enviarMensajeInterno() {
  const input = document.getElementById('mensajeTextoInput');
  const texto = input.value.trim();
  if (!texto || !mensajesConversacionActual) return;
  const res = await fetch('/api/mensajes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ de_rol: session.rol, para_rol: mensajesConversacionActual, texto }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  input.value = '';
  document.getElementById('emojiPicker').style.display = 'none';
  await abrirConversacion(mensajesConversacionActual);
}

async function borrarMensajeInterno(id) {
  if (!confirm('¿Borrar este mensaje?')) return;
  const res = await fetch(`/api/mensajes/${id}?rol=${session.rol}`, { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json();
    alert('Error: ' + data.error);
    return;
  }
  await abrirConversacion(mensajesConversacionActual);
}

// Emojis a mano (sin depender de ninguna librería externa): alcanza con
// unicode normal, cualquier sistema operativo moderno ya los sabe dibujar.
const EMOJIS_MENSAJES = [
  '😀', '😂', '😊', '😉', '😍', '🥳', '😎', '🤔',
  '😅', '😢', '😡', '😱', '🙏', '👍', '👎', '👏',
  '🙌', '💪', '🤝', '✌️', '🔥', '⭐', '✅', '❌',
  '⚠️', '❗', '❓', '💬', '📌', '📦', '💰', '💵',
  '🔧', '🔑', '🚗', '🕒', '📅', '📞', '❤️', '🎉',
];
function toggleEmojiPicker() {
  const picker = document.getElementById('emojiPicker');
  if (picker.style.display === 'none') {
    picker.innerHTML = EMOJIS_MENSAJES.map((e) => `<button type="button" onclick="insertarEmoji('${e}')">${e}</button>`).join('');
    picker.style.display = 'grid';
  } else {
    picker.style.display = 'none';
  }
}
function insertarEmoji(emoji) {
  const input = document.getElementById('mensajeTextoInput');
  const inicio = input.selectionStart || input.value.length;
  const fin = input.selectionEnd || input.value.length;
  input.value = input.value.slice(0, inicio) + emoji + input.value.slice(fin);
  input.focus();
  input.selectionStart = input.selectionEnd = inicio + emoji.length;
}
document.addEventListener('click', (e) => {
  const picker = document.getElementById('emojiPicker');
  if (!picker || picker.style.display === 'none') return;
  if (e.target.closest('#emojiPicker') || e.target.closest('[onclick="toggleEmojiPicker()"]')) return;
  picker.style.display = 'none';
});

socket.on('mensaje:borrado', (mensaje) => {
  if (!session) return;
  const modalAbierto = document.getElementById('mensajesModal').classList.contains('open');
  const otroRol = mensaje.de_rol === session.rol ? mensaje.para_rol : mensaje.de_rol;
  if (modalAbierto && mensajesConversacionActual === otroRol) {
    abrirConversacion(mensajesConversacionActual);
  }
});

// ============================================================
// VENTA — carrito
// ============================================================
let carritoVenta = [];
let tipoPrecioGlobal = 'final';
let clienteVentaActual = null; // null = Consumidor Final
let ventaPendienteIdEnCurso = null;
// Venta Eventual ya cobrada que se está pasando a factura con cambios: la
// venta nueva se crea con reemplaza_venta_id y, al cobrarla, el server
// anula esta sola. { id, numero } o null.
let ventaReemplazoOrigen = null;

async function buscarProductoVenta() {
  const q = document.getElementById('ventaBuscar').value.trim();
  const cont = document.getElementById('ventaBuscarResultados');
  if (!q) {
    cont.style.display = 'none';
    return;
  }
  const res = await fetch('/api/productos?q=' + encodeURIComponent(q));
  const rows = await res.json();
  if (!rows.length) {
    cont.innerHTML = '<div class="small">Sin resultados.</div>';
    cont.style.display = 'block';
    return;
  }
  cont.innerHTML = '';
  const cerrar = () => {
    document.getElementById('ventaBuscar').value = '';
    cont.style.display = 'none';
  };
  rows.forEach((p) => {
    const div = document.createElement('div');
    div.className = 'search-result-item';
    if (p.usa_mano_obra) {
      div.innerHTML = `<div><b>${p.codigo}</b> — ${p.descripcion} <span class="small">(mano de obra + recargos)</span></div>`;
      div.onclick = () => {
        agregarProductoACarrito(p);
        cerrar();
      };
    } else {
      const stockTxt = `<span class="status ${filaStockClase(p)}">Stock: ${money.format(p.stock_actual)}</span>`;
      const otrosPrecios = p.usa_precio_rendicion
        ? ''
        : `<span>Déb/Transf: $ ${money.format(p.precio_debito)}</span><span>Efectivo: $ ${money.format(p.precio_efectivo)}</span>`;
      div.innerHTML = `
        <div><b>${p.codigo}</b> — ${p.descripcion} — <b>$ ${money.format(p.precio_final)}</b></div>
        <div class="sr-legend">${otrosPrecios}${stockTxt}</div>`;
      div.onclick = () => {
        agregarProductoACarrito(p, 'final');
        cerrar();
      };
    }
    cont.appendChild(div);
  });
  inicializarItemsBuscador('ventaBuscarResultados');
  cont.style.display = 'block';
}
// Navegación por teclado (↑/↓) y mouse en las listas de resultados de búsqueda:
// buscadorIndices guarda, por cada contenedor de resultados, cuál está resaltado.
const buscadorIndices = {};

function resaltarBuscadorItem(contenedorId, indice) {
  const items = [...document.getElementById(contenedorId).querySelectorAll('.search-result-item')];
  items.forEach((el) => el.classList.remove('activo'));
  const i = Math.max(items.length ? 0 : -1, Math.min(indice, items.length - 1));
  buscadorIndices[contenedorId] = i;
  if (i >= 0) {
    items[i].classList.add('activo');
    items[i].scrollIntoView({ block: 'nearest' });
  }
}

// Llamar después de armar los resultados: engancha el hover del mouse para que
// sincronice con el resaltado de teclado, y deja resaltado el primero (así Enter
// directo, sin tocar nada más, ya selecciona algo).
function inicializarItemsBuscador(contenedorId) {
  const items = [...document.getElementById(contenedorId).querySelectorAll('.search-result-item')];
  items.forEach((el, i) => el.addEventListener('mouseenter', () => resaltarBuscadorItem(contenedorId, i)));
  resaltarBuscadorItem(contenedorId, 0);
}

function moverBuscadorIndice(contenedorId, delta) {
  resaltarBuscadorItem(contenedorId, (buscadorIndices[contenedorId] ?? -1) + delta);
}

function elegirResultadoConEnter(contenedorId) {
  const items = [...document.getElementById(contenedorId).querySelectorAll('.search-result-item')];
  items[buscadorIndices[contenedorId]]?.click();
}

document.getElementById('ventaBuscar').addEventListener('input', buscarProductoVenta);
document.getElementById('ventaBuscar').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.getElementById('ventaBuscarResultados').style.display = 'none';
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    moverBuscadorIndice('ventaBuscarResultados', 1);
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    moverBuscadorIndice('ventaBuscarResultados', -1);
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    elegirResultadoConEnter('ventaBuscarResultados');
  }
});
document.addEventListener('click', (e) => {
  const cont = document.getElementById('ventaBuscarResultados');
  if (cont && !e.target.closest('.search-big')) cont.style.display = 'none';
});

let botoneraCache = [];
let botoneraFamiliaActiva = 'todas';

async function cargarBotoneraVenta() {
  botoneraCache = await (await fetch('/api/productos?favorito=true')).json();
  const familias = [...new Set(botoneraCache.map((p) => p.familia))];
  if (botoneraFamiliaActiva !== 'todas' && !familias.includes(botoneraFamiliaActiva)) {
    botoneraFamiliaActiva = 'todas';
  }
  renderBotoneraTabs(familias);
  renderBotoneraVenta();
}

function renderBotoneraTabs(familias) {
  const cont = document.getElementById('ventaBotoneraTabs');
  if (!cont) return;
  if (familias.length <= 1) {
    cont.innerHTML = '';
    return;
  }
  const tabs = ['todas', ...familias];
  cont.innerHTML = tabs
    .map(
      (f) =>
        `<button class="${botoneraFamiliaActiva === f ? 'active' : ''}" onclick="cambiarBotoneraFamilia(this.dataset.f)" data-f="${f.replace(/"/g, '&quot;')}">${f === 'todas' ? 'Todas' : f}</button>`
    )
    .join('');
}

function cambiarBotoneraFamilia(f) {
  botoneraFamiliaActiva = f;
  renderBotoneraTabs([...new Set(botoneraCache.map((p) => p.familia))]);
  renderBotoneraVenta();
}

let botoneraOrdenando = false;

function toggleOrdenarBotonera() {
  botoneraOrdenando = !botoneraOrdenando;
  botoneraSeleccionado = null;
  document.getElementById('btnOrdenarBotonera').classList.toggle('active-ordenar', botoneraOrdenando);
  document.getElementById('btnOrdenarBotonera').textContent = botoneraOrdenando ? '✔ Listo' : '✎ Ordenar';
  renderBotoneraVenta();
}

// En modo "Ordenar": click derecho elige un botón (se marca), y click
// izquierdo sobre otro botón los intercambia de lugar — más rápido que
// mover de a un paso con flechas cuando hay que llevar un botón lejos.
let botoneraSeleccionado = null;

function renderBotoneraVenta() {
  const cont = document.getElementById('ventaBotonera');
  if (!cont) return;
  const rows = botoneraFamiliaActiva === 'todas' ? botoneraCache : botoneraCache.filter((p) => p.familia === botoneraFamiliaActiva);
  cont.innerHTML = '';
  if (!rows.length) {
    cont.innerHTML = '<p class="small">Marcá productos como favoritos (⭐) desde Productos para que aparezcan acá.</p>';
    return;
  }
  rows.forEach((p) => {
    const div = document.createElement('div');
    const precioTxt = p.usa_mano_obra ? 'Servicio' : '$ ' + money.format(p.precio_final);
    div.innerHTML = `<b>${p.codigo}</b><span>${p.descripcion}</span><small>${precioTxt}</small>`;
    if (botoneraOrdenando) {
      div.className = 'botonera-btn' + (p.id === botoneraSeleccionado ? ' seleccionado' : '');
      div.title = 'Click derecho: elegir este botón. Click izquierdo sobre otro: intercambiar lugares.';
      div.oncontextmenu = (e) => {
        e.preventDefault();
        seleccionarBotoneraOrden(p.id);
      };
      div.onclick = () => intercambiarBotoneraOrden(p.id);
    } else {
      div.className = 'botonera-btn';
      div.onclick = () => agregarProductoACarrito(p);
    }
    cont.appendChild(div);
  });
}

function seleccionarBotoneraOrden(id) {
  botoneraSeleccionado = botoneraSeleccionado === id ? null : id;
  renderBotoneraVenta();
}

async function intercambiarBotoneraOrden(id) {
  if (!botoneraSeleccionado || botoneraSeleccionado === id) {
    botoneraSeleccionado = null;
    renderBotoneraVenta();
    return;
  }
  const rows = botoneraFamiliaActiva === 'todas' ? botoneraCache : botoneraCache.filter((p) => p.familia === botoneraFamiliaActiva);
  const idxA = rows.findIndex((p) => p.id === botoneraSeleccionado);
  const idxB = rows.findIndex((p) => p.id === id);
  botoneraSeleccionado = null;
  if (idxA === -1 || idxB === -1) {
    renderBotoneraVenta();
    return;
  }
  [rows[idxA], rows[idxB]] = [rows[idxB], rows[idxA]];
  if (botoneraFamiliaActiva !== 'todas') {
    // Reinserta el subconjunto reordenado en su lugar dentro de la lista completa.
    const otras = botoneraCache.filter((p) => p.familia !== botoneraFamiliaActiva);
    botoneraCache = [...otras, ...rows];
  } else {
    botoneraCache = rows;
  }
  renderBotoneraVenta();
  await fetch('/api/productos/orden-botonera', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orden: rows.map((p) => p.id) }),
  });
}

// Familias como CODIFICADOS tienen pregunta_pila=1: antes de agregarlos al
// carrito se pregunta si se usó una pila (para descontarla del stock aparte,
// sin cobrarla). Los productos que son ellos mismos una pila (es_pila=1)
// quedan afuera de la pregunta — no tiene sentido preguntarle a una pila si
// usa pila.
let pilaDialogoPendiente = null;

function agregarProductoACarrito(p, tipoElegido) {
  if (p.pregunta_pila && !p.es_pila) {
    mostrarDialogoPila(p, tipoElegido);
    return;
  }
  agregarProductoACarritoInterno(p, tipoElegido, null);
}

function mostrarDialogoPila(p, tipoElegido) {
  pilaDialogoPendiente = { p, tipoElegido };
  document.getElementById('pilaModalProducto').textContent = p.descripcion;
  document.getElementById('pilaModalPreguntaWrap').style.display = 'flex';
  document.getElementById('pilaModalSeleccionWrap').style.display = 'none';
  document.getElementById('pilaModal').classList.add('open');
}

function cancelarDialogoPila() {
  pilaDialogoPendiente = null;
  document.getElementById('pilaModal').classList.remove('open');
}

function responderUsaPila(usa) {
  if (!pilaDialogoPendiente) return;
  if (!usa) {
    const { p, tipoElegido } = pilaDialogoPendiente;
    pilaDialogoPendiente = null;
    document.getElementById('pilaModal').classList.remove('open');
    agregarProductoACarritoInterno(p, tipoElegido, null);
    return;
  }
  cargarSelectPilas();
  document.getElementById('pilaModalPreguntaWrap').style.display = 'none';
  document.getElementById('pilaModalSeleccionWrap').style.display = 'block';
}

let pilasCacheDialogo = [];

async function cargarSelectPilas() {
  const sel = document.getElementById('pilaModalSelect');
  sel.innerHTML = '<option value="">Cargando…</option>';
  pilasCacheDialogo = await (await fetch('/api/productos?es_pila=true')).json();
  if (!pilasCacheDialogo.length) {
    sel.innerHTML = '<option value="">No hay ningún producto marcado como "Es una pila" — cargalo en Productos</option>';
    return;
  }
  sel.innerHTML = pilasCacheDialogo
    .map((pila) => `<option value="${pila.id}">${pila.descripcion} — $ ${money.format(pila.precio_final)} (stock: ${pila.stock_actual})</option>`)
    .join('');
}

function confirmarPilaSeleccionada() {
  if (!pilaDialogoPendiente) return;
  const pilaId = Number(document.getElementById('pilaModalSelect').value);
  if (!pilaId) {
    alert('Elegí qué pila se usó.');
    return;
  }
  const pila = pilasCacheDialogo.find((x) => x.id === pilaId);
  const { p, tipoElegido } = pilaDialogoPendiente;
  pilaDialogoPendiente = null;
  document.getElementById('pilaModal').classList.remove('open');
  agregarProductoACarritoInterno(p, tipoElegido, pila);
}

// pila: producto completo (con sus 3 precios) elegido en el diálogo, o null
// si no usó pila. Su precio se SUMA al del producto en la misma línea (no
// aparece como ítem aparte en el carrito ni en el ticket) y su stock se
// descuenta al cobrar — ver cobrarTx en ventas.service.js.
function agregarProductoACarritoInterno(p, tipoElegido, pila) {
  const cerrajeroDefault = document.getElementById('ventaCerrajeroDefault').value || null;
  const pilaProductoId = pila ? pila.id : null;
  const pilaFinal = pila ? Number(pila.precio_final) || 0 : 0;
  const pilaDebito = pila ? Number(pila.precio_debito) || 0 : 0;
  const pilaEfectivo = pila ? Number(pila.precio_efectivo) || 0 : 0;
  if (p.usa_mano_obra) {
    carritoVenta.push({
      producto_id: p.id,
      descripcion: p.descripcion,
      cantidad: 1,
      es_servicio: true,
      codigo: p.codigo,
      recargos_mano_obra: p.recargos_mano_obra || '',
      descuento_debito_servicio: Number(p.descuento_debito) || 0,
      monto_mano_obra: 0,
      precio_unitario: 0,
      descuento_pct: 0,
      tipo_precio: tipoElegido || 'final',
      cerrajero_id: cerrajeroDefault,
      pila_producto_id: pilaProductoId,
    });
  } else if (p.usa_precio_rendicion) {
    const precioConPila = (Number(p.precio_final) || 0) + pilaFinal;
    carritoVenta.push({
      producto_id: p.id,
      descripcion: p.descripcion,
      cantidad: 1,
      es_servicio: false,
      precio_unico: true,
      precios: { final: precioConPila, debito: precioConPila, efectivo: precioConPila },
      precio_unitario: precioConPila,
      tipo_precio: 'final',
      descuento_pct: 0,
      cerrajero_id: cerrajeroDefault,
      pila_producto_id: pilaProductoId,
    });
  } else {
    const tipo = tipoElegido || tipoPrecioGlobal;
    const base = p.precios || { final: p.precio_final, debito: p.precio_debito, efectivo: p.precio_efectivo };
    const precios = {
      final: (Number(base.final) || 0) + pilaFinal,
      debito: (Number(base.debito) || 0) + pilaDebito,
      efectivo: (Number(base.efectivo) || 0) + pilaEfectivo,
    };
    carritoVenta.push({
      producto_id: p.id,
      descripcion: p.descripcion,
      cantidad: 1,
      es_servicio: false,
      precios,
      precio_unitario: precios[tipo],
      tipo_precio: tipo,
      descuento_pct: 0,
      cerrajero_id: cerrajeroDefault,
      pila_producto_id: pilaProductoId,
      // % de descuento débito/efectivo de la familia del producto, para
      // poder recalcular los otros 2 precios si se edita este a mano (ver
      // cambiarPrecioLinea).
      descuento_debito_pct: Number(p.descuento_debito) || 0,
      descuento_efectivo_pct: Number(p.descuento_efectivo) || 0,
    });
  }
  renderVenta();
}

function calcularPrecioServicio(item) {
  const recargos = (item.recargos_mano_obra || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n !== 0);
  const factor = recargos.reduce((acc, pct) => acc * (1 + pct / 100), 1);
  return roundUpTo100((Number(item.monto_mano_obra) || 0) * factor);
}

// Los servicios (código 1001-1009) solo tienen precio Final y Efectivo —
// Débito/Transferencia es el mismo precio que Final, salvo el código 1003
// (codificados), que sí tiene un precio de Débito propio con descuento.
// Mismo criterio que ya usa esCodigo1003Presupuesto() en Presupuestos.
function calcularPreciosServicio(item) {
  const final = calcularPrecioServicio(item);
  const debitoPct = Math.min(100, Math.max(0, Number(item.descuento_debito_servicio) || 0));
  const debito = item.codigo === '1003' ? roundUpTo100(final * (1 - debitoPct / 100)) : final;
  const efectivo = roundUpTo100(Number(item.monto_mano_obra) || 0);
  return { final, debito, efectivo };
}

function calcularSubtotalLinea(it) {
  const bruto = it.precio_unitario * it.cantidad;
  const descPct = Math.min(100, Math.max(0, Number(it.descuento_pct) || 0));
  return bruto - bruto * (descPct / 100);
}

function renderVenta() {
  const tbody = document.getElementById('ventaBody');
  tbody.innerHTML = '';
  carritoVenta.forEach((it, i) => {
    if (it.es_servicio && it.tipo_precio !== 'manual') {
      it.precio_unitario = calcularPreciosServicio(it)[it.tipo_precio];
    }
    const subtotal = calcularSubtotalLinea(it);
    const tr = document.createElement('tr');
    // Editable en todas las líneas: cambia solo lo que sale en el ticket de
    // esta venta (se guarda en venta_items), nunca la descripción del producto.
    const descripcionCell = `<input value="${escapeHtml(it.descripcion)}" style="width:170px${it.es_servicio ? '' : ';font-weight:700'}" title="Podés cambiar el texto para esta venta; el producto no se modifica" oninput="cambiarDescripcionLinea(${i}, this.value)">`;
    const precioCell = it.es_servicio
      ? `<div class="line-price-choice">
           <button class="${it.tipo_precio === 'final' ? 'active' : ''}" onclick="elegirPrecioServicioLinea(${i},'final')">F</button>
           <button class="${it.tipo_precio === 'debito' ? 'active' : ''}" onclick="elegirPrecioServicioLinea(${i},'debito')">D</button>
           <button class="${it.tipo_precio === 'efectivo' ? 'active' : ''}" onclick="elegirPrecioServicioLinea(${i},'efectivo')">E</button>
         </div>
         <input type="number" step="any" value="${it.precio_unitario}" style="width:70px" oninput="cambiarPrecioServicioLinea(${i}, this.value)">
         ${it.tipo_precio === 'manual' ? `<button class="btn light btn-reset-precio" style="padding:2px 5px;font-size:10px;margin-top:3px" title="Recalcular desde mano de obra" onclick="resetPrecioServicioLinea(${i})">↺ auto</button>` : ''}`
      : it.precio_unico
      ? `<input type="number" step="any" value="${it.precio_unitario}" style="width:70px" oninput="cambiarPrecioLinea(${i}, this.value)">`
      : `<div class="line-price-choice">
           <button class="${it.tipo_precio === 'final' ? 'active' : ''}" onclick="elegirPrecioLinea(${i},'final')">F</button>
           <button class="${it.tipo_precio === 'debito' ? 'active' : ''}" onclick="elegirPrecioLinea(${i},'debito')">D</button>
           <button class="${it.tipo_precio === 'efectivo' ? 'active' : ''}" onclick="elegirPrecioLinea(${i},'efectivo')">E</button>
         </div>
         <input type="number" step="any" value="${it.precio_unitario}" style="width:70px" oninput="cambiarPrecioLinea(${i}, this.value)">`;
    tr.innerHTML = `
      <td><input type="number" min="1" value="${it.cantidad}" style="width:38px" oninput="cambiarCantidadLinea(${i}, this.value)"></td>
      <td data-col="descripcion">${descripcionCell}${it.es_servicio ? ' <span class="status s-blue">servicio</span>' : ''}</td>
      <td><select onchange="cambiarCerrajeroLineaVenta(${i}, this.value)">${opcionesCerrajero(it.cerrajero_id)}</select></td>
      <td data-col="precio">${precioCell}</td>
      <td><input type="number" min="0" max="100" step="any" value="${it.descuento_pct || 0}" style="width:38px" title="Descuento sobre esta línea" oninput="cambiarDescuentoLineaPct(${i}, this.value)"></td>
      <td>${it.es_servicio ? `<input type="number" step="any" value="${it.monto_mano_obra}" style="width:70px" oninput="cambiarManoObraLinea(${i}, this.value)">` : '—'}</td>
      <td data-col="subtotal"><b>$ ${money.format(subtotal)}</b></td>
      <td><button class="btn light" onclick="quitarLineaVenta(${i})">🗑</button></td>
    `;
    tbody.appendChild(tr);
  });
  actualizarTotalVenta();
}
function actualizarTotalVenta() {
  const subtotal = carritoVenta.reduce((acc, it) => acc + calcularSubtotalLinea(it), 0);
  const descGeneralPct = Math.min(100, Math.max(0, Number(document.getElementById('ventaDescuentoGeneral').value) || 0));
  const total = subtotal - subtotal * (descGeneralPct / 100);
  document.getElementById('ventaTotal').textContent = money.format(Math.max(0, total));
}
function calcularDescuentoGeneralMonto() {
  const subtotal = carritoVenta.reduce((acc, it) => acc + calcularSubtotalLinea(it), 0);
  const descGeneralPct = Math.min(100, Math.max(0, Number(document.getElementById('ventaDescuentoGeneral').value) || 0));
  return subtotal * (descGeneralPct / 100);
}
function actualizarFilaEnVivoVenta(i) {
  const it = carritoVenta[i];
  if (it.es_servicio && it.tipo_precio !== 'manual') {
    it.precio_unitario = calcularPreciosServicio(it)[it.tipo_precio];
  }
  const tr = document.getElementById('ventaBody').children[i];
  if (tr) {
    if (it.es_servicio) {
      const precioCell = tr.querySelector('[data-col="precio"]');
      precioCell.querySelector('input').value = it.precio_unitario;
      let resetBtn = precioCell.querySelector('.btn-reset-precio');
      if (it.tipo_precio === 'manual' && !resetBtn) {
        resetBtn = document.createElement('button');
        resetBtn.className = 'btn light btn-reset-precio';
        resetBtn.style.cssText = 'padding:2px 5px;font-size:10px;margin-top:3px';
        resetBtn.title = 'Recalcular desde mano de obra';
        resetBtn.textContent = '↺ auto';
        resetBtn.onclick = () => resetPrecioServicioLinea(i);
        precioCell.appendChild(resetBtn);
      } else if (it.tipo_precio !== 'manual' && resetBtn) {
        resetBtn.remove();
      }
    }
    tr.querySelector('[data-col="subtotal"]').innerHTML = `<b>$ ${money.format(calcularSubtotalLinea(it))}</b>`;
  }
  actualizarTotalVenta();
}
function opcionesCerrajero(actualId) {
  return (
    '<option value="">Sin asignar</option>' +
    cerrajerosCache.map((c) => `<option value="${c.id}" ${String(c.id) === String(actualId) ? 'selected' : ''}>${c.nombre}</option>`).join('')
  );
}
function cambiarCantidadLinea(i, v) {
  carritoVenta[i].cantidad = Math.max(1, Number(v) || 1);
  actualizarFilaEnVivoVenta(i);
}
// Al editar a mano el precio de un producto normal (no pila, no servicio),
// se recalculan los otros 2 precios usando el % de descuento débito/efectivo
// de la familia, tomando como base la forma de pago que estaba tildada (F,
// D o E) — así "Final $77.900" también actualiza Débito y Efectivo en vez de
// congelar un solo número (que era lo que pasaba antes).
function cambiarPrecioLinea(i, v) {
  const it = carritoVenta[i];
  const nuevo = Number(v) || 0;
  if (it.es_servicio || it.precio_unico || !it.precios) {
    it.precio_unitario = nuevo;
    it.tipo_precio = 'manual';
    actualizarFilaEnVivoVenta(i);
    return;
  }
  const tipoBase = ['final', 'debito', 'efectivo'].includes(it.tipo_precio) ? it.tipo_precio : 'final';
  const dDebito = Math.min(99, Math.max(0, Number(it.descuento_debito_pct) || 0));
  const dEfectivo = Math.min(99, Math.max(0, Number(it.descuento_efectivo_pct) || 0));
  let final;
  if (tipoBase === 'final') {
    final = nuevo;
  } else if (tipoBase === 'debito') {
    final = nuevo / (1 - dDebito / 100);
  } else {
    final = nuevo / (1 - dEfectivo / 100);
  }
  // Igual que el redondeo del catálogo (roundUpTo100): solo se redondean
  // las 2 formas de pago que se derivan, la que el cajero tipeó se respeta
  // tal cual la escribió.
  it.precios = {
    final: tipoBase === 'final' ? final : roundUpTo100(final),
    debito: tipoBase === 'debito' ? nuevo : roundUpTo100(final * (1 - dDebito / 100)),
    efectivo: tipoBase === 'efectivo' ? nuevo : roundUpTo100(final * (1 - dEfectivo / 100)),
  };
  it.precio_unitario = nuevo;
  it.tipo_precio = tipoBase;
  actualizarFilaEnVivoVenta(i);
}
function cambiarDescuentoLineaPct(i, v) {
  carritoVenta[i].descuento_pct = Math.min(100, Math.max(0, Number(v) || 0));
  actualizarFilaEnVivoVenta(i);
}
function elegirPrecioLinea(i, tipo) {
  const it = carritoVenta[i];
  it.tipo_precio = tipo;
  it.precio_unitario = it.precios[tipo];
  renderVenta();
}
function elegirPrecioServicioLinea(i, tipo) {
  const it = carritoVenta[i];
  it.tipo_precio = tipo;
  it.precio_unitario = calcularPreciosServicio(it)[tipo];
  renderVenta();
}
function cambiarDescripcionLinea(i, v) {
  carritoVenta[i].descripcion = v;
}
function cambiarPrecioServicioLinea(i, v) {
  carritoVenta[i].precio_unitario = Number(v) || 0;
  carritoVenta[i].tipo_precio = 'manual';
  actualizarFilaEnVivoVenta(i);
}
function resetPrecioServicioLinea(i) {
  carritoVenta[i].tipo_precio = 'final';
  renderVenta();
}
function cambiarManoObraLinea(i, v) {
  carritoVenta[i].monto_mano_obra = Number(v) || 0;
  actualizarFilaEnVivoVenta(i);
}
function cambiarCerrajeroLineaVenta(i, v) {
  carritoVenta[i].cerrajero_id = v || null;
}
function aplicarCerrajeroATodas() {
  if (!carritoVenta.length) return;
  const cerrajeroId = document.getElementById('ventaCerrajeroDefault').value || null;
  carritoVenta.forEach((it) => {
    it.cerrajero_id = cerrajeroId;
  });
  renderVenta();
}
function quitarLineaVenta(i) {
  carritoVenta.splice(i, 1);
  renderVenta();
}
function datosClienteVentaTexto(c) {
  if (!c) return '';
  const doc = c.cuit ? `CUIT ${c.cuit}` : c.documento ? `DNI ${c.documento}` : null;
  return [doc, c.direccion, c.condicion_iva].filter(Boolean).join(' · ');
}
function actualizarDatosClienteVenta() {
  const el = document.getElementById('ventaClienteDatos');
  if (el) el.textContent = datosClienteVentaTexto(clienteVentaActual);
  const btnEditar = document.getElementById('btnEditarClienteVenta');
  if (btnEditar) btnEditar.style.display = clienteVentaActual ? '' : 'none';
}

// Comprobante automático según la situación fiscal del cliente: Responsable
// Inscripto y Monotributista facturan A, Consumidor Final y Exento facturan
// B. Sin cliente elegido (o con una situación que no matchea ninguna regla)
// queda "No fiscal", igual que antes.
function comprobanteAutomaticoSegunCliente(cliente) {
  const situacion = ((cliente && cliente.condicion_iva) || '').toLowerCase();
  if (situacion.includes('responsable inscripto') || situacion.includes('monotributista')) return 'Factura A';
  if (situacion.includes('consumidor final') || situacion.includes('exento')) return 'Factura B';
  return 'Eventual';
}

// La Cuenta Corriente como condición de venta solo se puede elegir si el
// cliente tiene esa opción habilitada en su ficha.
function actualizarComprobanteYCondicionSegunCliente() {
  document.getElementById('ventaTipoComprobante').value = comprobanteAutomaticoSegunCliente(clienteVentaActual);
  const habilitado = !!(clienteVentaActual && clienteVentaActual.venta_a_credito);
  const opcionCtaCte = document.getElementById('ventaCondicionCtaCte');
  opcionCtaCte.disabled = !habilitado;
  if (!habilitado) document.getElementById('ventaCondicionVenta').value = 'Contado';
}

async function elegirClienteParaVenta(id) {
  const cliente = await (await fetch(`/api/clientes/${id}`)).json();
  clienteVentaActual = cliente;
  document.getElementById('ventaClienteNombre').textContent = cliente.nombre;
  actualizarDatosClienteVenta();
  actualizarComprobanteYCondicionSegunCliente();
  showScreen('venta');
}

function elegirClienteEnVenta(cliente) {
  clienteVentaActual = cliente;
  actualizarComprobanteYCondicionSegunCliente();
  document.getElementById('ventaClienteNombre').textContent = cliente.nombre;
  actualizarDatosClienteVenta();
  const cont = document.getElementById('ventaClienteResultados');
  cont.style.display = 'none';
  document.getElementById('ventaClienteBuscar').value = '';
}

async function buscarClienteVenta() {
  const q = document.getElementById('ventaClienteBuscar').value.trim();
  const cont = document.getElementById('ventaClienteResultados');
  if (!q) {
    cont.style.display = 'none';
    return;
  }
  const res = await fetch('/api/clientes?q=' + encodeURIComponent(q));
  const rows = (await res.json()).slice(0, 20);
  cont.innerHTML = rows.length
    ? rows
        .map((c) => {
          const doc = c.cuit ? `CUIT ${c.cuit}` : c.documento ? `DNI ${c.documento}` : null;
          const datos = [c.codigo ? 'N° ' + c.codigo : null, doc, c.direccion].filter(Boolean).join(' · ');
          return `<div class="search-result-item" data-id="${c.id}"><b>${c.nombre}</b>${datos ? `<div class="small">${datos}</div>` : ''}</div>`;
        })
        .join('')
    : '<div class="small" style="padding:8px 12px">Sin resultados. Podés cargarlo con "+ Nuevo cliente".</div>';
  cont.querySelectorAll('.search-result-item').forEach((el) => {
    const cliente = rows.find((c) => String(c.id) === el.dataset.id);
    el.onclick = () => elegirClienteEnVenta(cliente);
  });
  inicializarItemsBuscador('ventaClienteResultados');
  cont.style.display = 'block';
}
document.getElementById('ventaClienteBuscar').addEventListener('input', buscarClienteVenta);
document.getElementById('ventaClienteBuscar').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.getElementById('ventaClienteResultados').style.display = 'none';
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    moverBuscadorIndice('ventaClienteResultados', 1);
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    moverBuscadorIndice('ventaClienteResultados', -1);
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    elegirResultadoConEnter('ventaClienteResultados');
  }
});
document.addEventListener('click', (e) => {
  const cont = document.getElementById('ventaClienteResultados');
  if (cont && !e.target.closest('#ventaClienteBuscar') && !e.target.closest('#ventaClienteResultados')) {
    cont.style.display = 'none';
  }
});

let clienteModalOrigenVenta = false;
function nuevoClienteDesdeVenta() {
  document.getElementById('ventaClienteResultados').style.display = 'none';
  document.getElementById('ventaClienteBuscar').value = '';
  clienteModalOrigenVenta = true;
  openCliente();
}

// Editar el cliente ya elegido en esta venta sin salir a la pantalla de
// Clientes: mismo modal de siempre, y al guardar (ver guardarCliente) se
// refresca acá mismo lo que se ve en el encabezado de la venta.
function editarClienteDesdeVenta() {
  if (!clienteVentaActual) return;
  clienteModalOrigenVenta = true;
  openCliente(clienteVentaActual.id);
}

function limpiarCarrito() {
  carritoVenta = [];
  clienteVentaActual = null;
  ventaPendienteIdEnCurso = null;
  ventaReemplazoOrigen = null;
  presupuestoOrigenId = null;
  direccionOrigenId = null;
  document.getElementById('ventaClienteNombre').textContent = 'Consumidor Final';
  document.getElementById('ventaDescuentoGeneral').value = 0;
  document.getElementById('presupuestoOrigenAviso').textContent = '';
  document.getElementById('direccionOrigenAviso').textContent = '';
  actualizarComprobanteYCondicionSegunCliente();
  actualizarDatosClienteVenta();
  renderVenta();
}
function cancelarVenta() {
  if (carritoVenta.length && !confirm('¿Cancelar esta venta? Se pierde lo cargado.')) return;
  limpiarCarrito();
}

function itemsParaApi() {
  return carritoVenta.map((it) => {
    const bruto = it.precio_unitario * it.cantidad;
    const descPct = Math.min(100, Math.max(0, Number(it.descuento_pct) || 0));
    return {
      producto_id: it.producto_id,
      descripcion: it.descripcion,
      cantidad: it.cantidad,
      precio_unitario: it.precio_unitario,
      tipo_precio: it.tipo_precio,
      descuento: bruto * (descPct / 100),
      monto_mano_obra: it.es_servicio ? it.monto_mano_obra : null,
      cerrajero_id: it.cerrajero_id || null,
      pila_producto_id: it.pila_producto_id || null,
      // Desglose F/D/E de la línea (incluye pila y/o precio editado a mano
      // ya recalculado) — se guarda en el presupuesto para no depender de
      // volver a mirar el catálogo. No aplica a servicios (se calculan
      // siempre desde la mano de obra) ni a líneas sin producto vinculado.
      precio_final: !it.es_servicio && it.precios ? it.precios.final : null,
      precio_debito: !it.es_servicio && it.precios ? it.precios.debito : null,
      precio_efectivo: !it.es_servicio && it.precios ? it.precios.efectivo : null,
    };
  });
}

async function guardarPendiente() {
  if (!carritoVenta.length) {
    alert('Agregá al menos un producto.');
    return;
  }
  const payload = {
    cliente_id: clienteVentaActual ? clienteVentaActual.id : null,
    descuento_general: calcularDescuentoGeneralMonto(),
    items: itemsParaApi(),
  };
  let res;
  if (ventaPendienteIdEnCurso) {
    res = await fetch(`/api/ventas/${ventaPendienteIdEnCurso}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } else {
    payload.terminal_origen = session.rol;
    payload.usuario_id = session.id;
    payload.estado = 'pendiente';
    payload.presupuesto_id = presupuestoOrigenId;
    payload.direccion_id = direccionOrigenId;
    payload.reemplaza_venta_id = ventaReemplazoOrigen ? ventaReemplazoOrigen.id : null;
    res = await fetch('/api/ventas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  }
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  alert('Venta guardada en Pendientes.');
  limpiarCarrito();
}

async function cobrarOEnviar() {
  if (!carritoVenta.length) {
    alert('Agregá al menos un producto.');
    return;
  }
  if (ventaPendienteIdEnCurso) {
    const payload = {
      cliente_id: clienteVentaActual ? clienteVentaActual.id : null,
      descuento_general: calcularDescuentoGeneralMonto(),
      items: itemsParaApi(),
    };
    const res = await fetch(`/api/ventas/${ventaPendienteIdEnCurso}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      alert('Error: ' + data.error);
      return;
    }
    abrirCobro(data.id, data.total);
    return;
  }
  const payload = {
    cliente_id: clienteVentaActual ? clienteVentaActual.id : null,
    terminal_origen: session.rol,
    usuario_id: session.id,
    estado: session.rol === 'VENTA' ? 'enviada_caja' : 'pendiente',
    descuento_general: calcularDescuentoGeneralMonto(),
    items: itemsParaApi(),
    presupuesto_id: presupuestoOrigenId,
    direccion_id: direccionOrigenId,
    reemplaza_venta_id: ventaReemplazoOrigen ? ventaReemplazoOrigen.id : null,
  };
  const res = await fetch('/api/ventas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  if (session.rol === 'VENTA') {
    alert('Venta enviada a Caja por LAN.');
    limpiarCarrito();
    return;
  }
  abrirCobro(data.id, data.total);
}

// ============================================================
// COBRO
// ============================================================
let ventaEnCobroId = null;
let ventaEnCobroTotal = 0;
let modoEventual = false;
let qrBilleteraElegida = null;
let filasCombinado = [];

const MARCAS_DEBITO = ['Visa Débito', 'Mastercard Débito', 'Cabal Débito', 'Maestro', 'Naranja Débito', 'Otra'];
const MARCAS_CREDITO = ['Visa Crédito', 'Mastercard Crédito', 'Cabal Crédito', 'American Express', 'Naranja', 'Otra'];
const BILLETERAS_QR = ['Mercado Pago', 'MODO', 'Cuenta DNI', 'Naranja X', 'Personal Pay', 'Otro QR'];

function abrirCobro(ventaId, total) {
  ventaEnCobroId = ventaId;
  ventaEnCobroTotal = total;
  modoEventual = false;
  document.getElementById('eventualHint').classList.remove('active');
  document.getElementById('cobroTotal').textContent = money.format(total);
  volverAMetodos();
  document.getElementById('cobroModal').classList.add('open');
  // Si en la pantalla de Venta ya se eligió "Cuenta Corriente" como
  // condición, se salta directo a esa confirmación en vez de mostrar los
  // botones de forma de pago — ya se sabe que no se cobra en el momento.
  if (document.getElementById('ventaCondicionVenta').value === 'Cuenta Corriente') {
    elegirFormaPago('Cuenta Corriente');
  }
}
function closeCobro() {
  detenerPollingMp();
  document.getElementById('cobroModal').classList.remove('open');
  ventaEnCobroId = null;
}
function volverAMetodos() {
  detenerPollingMp();
  ['cobroPasoMetodos', 'cobroPasoEfectivo', 'cobroPasoSimple', 'cobroPasoMarca', 'cobroPasoQr', 'cobroPasoCombinado'].forEach((id) => {
    document.getElementById(id).style.display = id === 'cobroPasoMetodos' ? 'block' : 'none';
  });
}

// Cobro con QR de Mercado Pago: si está activo y configurado en Configuración,
// genera un QR real y sondea el estado del pago cada 3s hasta que Mercado
// Pago lo confirme — recién ahí se cierra la venta sola. Para las demás
// billeteras (o si Mercado Pago no está configurado) se mantiene el flujo
// simulado de siempre, con confirmación manual.
let mpPollInterval = null;

async function seleccionarBilleteraQr(billetera) {
  qrBilleteraElegida = billetera;
  detenerPollingMp();
  const qrBox = document.getElementById('qrBox');
  const textoEl = document.getElementById('qrMontoTexto');
  const btnConfirmar = document.getElementById('btnConfirmarQr');
  qrBox.style.display = 'flex';
  qrBox.innerHTML = '';

  if (billetera === 'Mercado Pago' && configCache.mp_activo && configCache.mp_access_token) {
    textoEl.innerHTML = `<b>$ ${money.format(ventaEnCobroTotal)}</b><br>Generando QR de Mercado Pago…`;
    btnConfirmar.style.display = 'none';
    try {
      const res = await fetch('/api/mercadopago/qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ venta_id: ventaEnCobroId, monto: ventaEnCobroTotal, descripcion: 'Venta El Gallo POS' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo generar el QR');
      if (data.qr_fijo) {
        // El monto ya se le mandó al QR fijo del mostrador: no hace falta mostrar ninguna imagen nueva.
        qrBox.style.display = 'none';
        textoEl.innerHTML = `<b>$ ${money.format(ventaEnCobroTotal)}</b><br>Monto enviado al QR fijo del mostrador — esperando que el cliente pague…`;
      } else {
        const img = document.createElement('img');
        img.src = data.qr;
        img.style.width = '100%';
        img.style.height = '100%';
        qrBox.appendChild(img);
        textoEl.innerHTML = `<b>$ ${money.format(ventaEnCobroTotal)}</b><br>Mercado Pago — esperando que el cliente pague…`;
      }
      iniciarPollingMp(data.external_reference);
    } catch (err) {
      textoEl.innerHTML = `<b>$ ${money.format(ventaEnCobroTotal)}</b><br><span style="color:#c0392b">No se pudo generar el QR: ${err.message}</span>`;
      btnConfirmar.style.display = 'inline-block';
    }
  } else {
    textoEl.innerHTML = `<b>$ ${money.format(ventaEnCobroTotal)}</b><br>${billetera} <span class="small">(simulado, sin integración real)</span>`;
    btnConfirmar.style.display = 'inline-block';
  }
}

function iniciarPollingMp(externalReference) {
  mpPollInterval = setInterval(async () => {
    try {
      const res = await fetch(`/api/mercadopago/estado/${externalReference}`);
      const data = await res.json();
      if (data.estado === 'aprobado') {
        detenerPollingMp();
        document.getElementById('qrMontoTexto').innerHTML = `<b>$ ${money.format(ventaEnCobroTotal)}</b><br>✅ Pago aprobado por Mercado Pago`;
        await finalizarCobro([{ forma_pago: 'QR', marca: 'Mercado Pago', monto: ventaEnCobroTotal }]);
      } else if (data.estado === 'rechazado') {
        detenerPollingMp();
        document.getElementById('qrMontoTexto').innerHTML = `<b>$ ${money.format(ventaEnCobroTotal)}</b><br>❌ Pago rechazado. Generá el QR de nuevo o probá otro medio.`;
        document.getElementById('btnConfirmarQr').style.display = 'inline-block';
      }
    } catch (err) {
      // Falla momentánea de red al consultar: no corta el sondeo, reintenta en el próximo ciclo.
    }
  }, 3000);
}

function detenerPollingMp() {
  if (mpPollInterval) {
    clearInterval(mpPollInterval);
    mpPollInterval = null;
  }
}

function elegirFormaPago(forma) {
  if (forma === 'Efectivo') {
    document.getElementById('cobroPasoMetodos').style.display = 'none';
    document.getElementById('cobroPasoEfectivo').style.display = 'block';
    document.getElementById('efectivoRecibido').value = ventaEnCobroTotal;
    calcularVuelto();
    document.getElementById('efectivoRecibido').focus();
    document.getElementById('efectivoRecibido').select();
  } else if (forma === 'Débito' || forma === 'Crédito') {
    document.getElementById('cobroPasoMetodos').style.display = 'none';
    document.getElementById('cobroPasoMarca').style.display = 'block';
    const grid = document.getElementById('marcasGrid');
    grid.innerHTML = '';
    (forma === 'Débito' ? MARCAS_DEBITO : MARCAS_CREDITO).forEach((marca) => {
      const btn = document.createElement('div');
      btn.className = 'brand-btn';
      btn.textContent = marca;
      btn.onclick = () => confirmarPagoSimple(forma, marca);
      grid.appendChild(btn);
    });
  } else if (forma === 'QR') {
    document.getElementById('cobroPasoMetodos').style.display = 'none';
    document.getElementById('cobroPasoQr').style.display = 'block';
    qrBilleteraElegida = null;
    document.getElementById('qrBox').style.display = 'none';
    document.getElementById('qrMontoTexto').textContent = '';
    document.getElementById('btnConfirmarQr').style.display = 'none';
    const grid = document.getElementById('qrGrid');
    grid.innerHTML = '';
    BILLETERAS_QR.forEach((billetera) => {
      const btn = document.createElement('div');
      btn.className = 'brand-btn';
      btn.textContent = billetera;
      btn.onclick = () => seleccionarBilleteraQr(billetera);
      grid.appendChild(btn);
    });
  } else if (forma === 'Pago Combinado') {
    document.getElementById('cobroPasoMetodos').style.display = 'none';
    document.getElementById('cobroPasoCombinado').style.display = 'block';
    filasCombinado = [
      { forma_pago: 'Efectivo', marca: '', monto: ventaEnCobroTotal },
      { forma_pago: 'Débito', marca: '', monto: 0 },
    ];
    renderCombinado();
  } else {
    // Transferencia | Transferencia Urgencia | Cheque | Canje | Cuenta Corriente
    document.getElementById('cobroPasoMetodos').style.display = 'none';
    document.getElementById('cobroPasoSimple').style.display = 'block';
    const btnConfirmar = document.getElementById('btnConfirmarSimple');
    const btnIrAClientes = document.getElementById('btnIrAClientesCtaCte');
    btnConfirmar.style.display = '';
    btnIrAClientes.style.display = 'none';
    let texto = `Confirmar ${forma} por $ ${money.format(ventaEnCobroTotal)}.`;
    if (forma === 'Canje') {
      texto = `Confirmar Canje por $ ${money.format(ventaEnCobroTotal)} — no entra dinero real (se paga con mercadería/trabajo): no suma en la caja, ni en el cierre, ni en el total de ventas. El stock se descuenta y el cerrajero cobra su parte igual que una venta normal.`;
    }
    if (forma === 'Cuenta Corriente') {
      if (!clienteVentaActual || !clienteVentaActual.venta_a_credito) {
        // Sin el cliente habilitado no se puede facturar a Cuenta Corriente
        // bajo ningún concepto — no hay botón de "igual continuar".
        texto = clienteVentaActual
          ? `${clienteVentaActual.nombre} no tiene la Cuenta Corriente habilitada. Andá a Clientes y habilitala antes de facturar así.`
          : 'No hay cliente seleccionado. La Cuenta Corriente requiere un cliente habilitado.';
        btnConfirmar.style.display = 'none';
        btnIrAClientes.style.display = clienteVentaActual ? '' : 'none';
      } else if (ventaEnCobroTotal > clienteVentaActual.limite_credito) {
        texto = `⚠ Esta venta ($ ${money.format(ventaEnCobroTotal)}) supera el límite de crédito de ${clienteVentaActual.nombre} ($ ${money.format(clienteVentaActual.limite_credito)}).`;
      } else {
        texto = `Cuenta Corriente de ${clienteVentaActual.nombre} — $ ${money.format(ventaEnCobroTotal)}. Límite: $ ${money.format(clienteVentaActual.limite_credito)}.`;
      }
    }
    document.getElementById('cobroSimpleTexto').textContent = texto;
    btnConfirmar.onclick = () => confirmarPagoSimple(forma);
  }
}

function irAHabilitarCtaCte() {
  if (!clienteVentaActual) return;
  const clienteId = clienteVentaActual.id;
  closeCobro();
  showScreen('clientes');
  openCliente(clienteId);
}

function calcularVuelto() {
  const recibido = Number(document.getElementById('efectivoRecibido').value) || 0;
  document.getElementById('efectivoVuelto').value = Math.max(0, recibido - ventaEnCobroTotal);
}
document.getElementById('efectivoRecibido').addEventListener('input', calcularVuelto);

async function confirmarPagoSimple(forma, marca) {
  await finalizarCobro([{ forma_pago: forma, marca: marca || null, monto: ventaEnCobroTotal }]);
}

function renderCombinado() {
  const cont = document.getElementById('combinadoFilas');
  cont.innerHTML = '';
  filasCombinado.forEach((f, i) => {
    const row = document.createElement('div');
    row.className = 'combinado-row';
    row.innerHTML = `
      <div class="field"><label>Forma</label>
        <select onchange="filasCombinado[${i}].forma_pago=this.value">
          ${['Efectivo', 'Débito', 'Crédito', 'Transferencia', 'Transferencia Urgencia', 'QR', 'Cheque', 'Canje', 'Cuenta Corriente']
            .map((fp) => `<option value="${fp}" ${fp === f.forma_pago ? 'selected' : ''}>${fp}</option>`)
            .join('')}
        </select>
      </div>
      <div class="field"><label>Marca (opcional)</label><input value="${f.marca || ''}" onchange="filasCombinado[${i}].marca=this.value"></div>
      <div class="field"><label>Monto</label><input type="number" step="any" value="${f.monto}" onchange="filasCombinado[${i}].monto=Number(this.value)||0;renderCombinadoRestante()"></div>
      <button class="btn light" onclick="quitarFilaCombinado(${i})">🗑</button>
    `;
    cont.appendChild(row);
  });
  renderCombinadoRestante();
}
function renderCombinadoRestante() {
  const asignado = filasCombinado.reduce((a, f) => a + (Number(f.monto) || 0), 0);
  document.getElementById('combinadoRestante').textContent = money.format(ventaEnCobroTotal - asignado);
}
function agregarFilaCombinado() {
  filasCombinado.push({ forma_pago: 'Efectivo', marca: '', monto: 0 });
  renderCombinado();
}
function quitarFilaCombinado(i) {
  filasCombinado.splice(i, 1);
  renderCombinado();
}
async function confirmarPagoCombinado() {
  const asignado = filasCombinado.reduce((a, f) => a + (Number(f.monto) || 0), 0);
  if (Math.abs(asignado - ventaEnCobroTotal) > 1) {
    alert('La suma de los pagos no coincide con el total.');
    return;
  }
  await finalizarCobro(filasCombinado.map((f) => ({ forma_pago: f.forma_pago, marca: f.marca || null, monto: f.monto })));
}

async function finalizarCobro(pagos) {
  const tipoComprobante = modoEventual ? 'Eventual' : document.getElementById('ventaTipoComprobante').value;
  const res = await fetch(`/api/ventas/${ventaEnCobroId}/cobrar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pagos, tipo_comprobante: tipoComprobante, usuario_id: session.id, terminal: session.rol }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  closeCobro();
  limpiarCarrito();
  if (data.arca_error) {
    alert(
      `Error CAE: no se pudo facturar electrónicamente esta venta, quedó como Eventual.\n` +
        `Detalle: ${data.arca_error}\n\n` +
        `La podés facturar más tarde desde Ventas → botón "Facturar" cuando vuelva la conexión con ARCA.`
    );
  }
  mostrarTicket(data);
}

document.addEventListener('keydown', (e) => {
  const modalAbierto = document.getElementById('cobroModal').classList.contains('open');
  if (modalAbierto) {
    if (e.ctrlKey && e.key === 'F10') {
      e.preventDefault();
      modoEventual = !modoEventual;
      document.getElementById('eventualHint').classList.toggle('active', modoEventual);
      return;
    }
    if (document.getElementById('cobroPasoMetodos').style.display !== 'none') {
      const teclas = { F1: 'Efectivo', F2: 'Débito', F3: 'Transferencia', F4: 'Crédito', F5: 'QR', F6: 'Cuenta Corriente', F7: 'Pago Combinado', F8: 'Cheque', F9: 'Canje' };
      if (teclas[e.key]) {
        e.preventDefault();
        elegirFormaPago(teclas[e.key]);
        return;
      }
      // Con la letra U y no con F10: F10 es la que abre el cobro, y apretada
      // dos veces la elegiría sin querer.
      if (e.key.toLowerCase() === 'u' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        elegirFormaPago('Transferencia Urgencia');
        return;
      }
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      closeCobro();
      return;
    }
    if (e.key === 'Enter') {
      if (document.getElementById('cobroPasoEfectivo').style.display !== 'none') {
        e.preventDefault();
        confirmarPagoSimple('Efectivo');
      } else if (document.getElementById('cobroPasoSimple').style.display !== 'none') {
        e.preventDefault();
        document.getElementById('btnConfirmarSimple').click();
      }
    }
    return;
  }
  if (document.getElementById('venta').classList.contains('active')) {
    const atajosVenta = {
      F10: cobrarOEnviar,
      F9: guardarComoPresupuesto,
      F8: guardarPendiente,
      F6: cancelarVenta,
      F2: nuevoClienteDesdeVenta,
    };
    if (atajosVenta[e.key]) {
      e.preventDefault();
      atajosVenta[e.key]();
    }
    return;
  }
  // Pantalla del ticket (después de cobrar/generar un presupuesto/rendición/
  // cierre): un solo atajo por tecla, "cliquea" el botón correspondiente si
  // está visible en ese momento — así no hace falta duplicar acá qué botón
  // corresponde a cada tipo de documento, eso ya lo decide mostrarTicket*().
  if (document.getElementById('ticket-screen').classList.contains('active')) {
    const botonesTicket = {
      F10: 'window.print()',
      F9: 'btnImprimirA4',
      F3: 'btnDescargarPdfA4',
      F8: 'btnEnviarImagenWhatsapp',
      F7: 'btnEnviarImagenA4Whatsapp',
      F6: 'copiarImagenTicket()',
      F5: document.getElementById('btnEditarTicketRendicion').style.display !== 'none' ? 'btnEditarTicketRendicion' : 'btnEditarTicketCierre',
      F4: document.getElementById('btnTicketRendicion').style.display !== 'none' ? 'btnTicketRendicion' : 'btnTicketCajaFuerte',
    };
    if (e.key === 'Escape') {
      e.preventDefault();
      showScreen(ultimaPantallaAntesDelTicket || 'venta');
      return;
    }
    const objetivo = botonesTicket[e.key];
    if (!objetivo) return;
    if (objetivo === 'window.print()') {
      e.preventDefault();
      window.print();
      return;
    }
    if (objetivo === 'copiarImagenTicket()') {
      e.preventDefault();
      copiarImagenTicket();
      return;
    }
    const btn = document.getElementById(objetivo);
    if (btn && btn.style.display !== 'none') {
      e.preventDefault();
      btn.click();
    }
  }
});

// ============================================================
// TICKET + WHATSAPP
// ============================================================
let ultimoDocumentoParaTicket = null; // { tipo: 'venta'|'presupuesto', data }

// Desglose de precios por línea/total de un presupuesto: un producto tiene
// los 3 tipos de precio (Final / Débito o Transferencia / Efectivo), un
// servicio solo tiene 2 (Final / Efectivo, éste aclarando que es sin factura
// y solo efectivo), salvo el código 1003 que también tiene los 3. El precio
// "Débito o Transferencia" de un servicio sin ese tercer precio se toma
// igual al Final (no tiene descuento por tarjeta/transferencia), para que el
// TOTAL de esa columna siga sumando el presupuesto completo.
function esCodigo1003Presupuesto(it) {
  return it.producto_codigo === '1003';
}
function calcularPreciosPresupuestoItem(it) {
  const esServicio = !!it.usa_mano_obra;
  const bruto = Number(it.precio_unitario) * Number(it.cantidad);
  const descPct = bruto > 0 ? (Number(it.descuento || 0) / bruto) * 100 : 0;
  const factor = Number(it.cantidad) * (1 - descPct / 100);

  if (!esServicio && it.precio_final != null && it.precio_debito != null && it.precio_efectivo != null) {
    // La línea ya trae el desglose F/D/E calculado y guardado en el
    // carrito al armar el presupuesto (incluye pila si correspondía, y si
    // el precio se editó a mano, las otras 2 formas de pago recalculadas
    // por el % de la familia) — se usa directo, sin volver a mirar el
    // catálogo actual ni "aplanar" las 3 columnas a un solo número.
    return {
      esServicio: false,
      tieneDebito: true,
      final: Number(it.precio_final) * factor,
      debito: Number(it.precio_debito) * factor,
      efectivo: Number(it.precio_efectivo) * factor,
    };
  }

  // Precio tocado a mano en una línea vieja (sin el desglose de arriba
  // guardado): no hay forma de saber cómo se dividía por forma de pago, así
  // que se respeta ese precio igual en las 3 columnas.
  if (it.tipo_precio === 'manual') {
    const unico = (Number(it.precio_unitario) || 0) * factor;
    return { esServicio, tieneDebito: false, final: unico, debito: unico, efectivo: unico };
  }

  if (!esServicio) {
    // Sin producto de catálogo vinculado (línea manual/vieja sin producto_id,
    // o el producto ya no existe) no hay forma de saber el desglose por
    // forma de pago: se usa el precio guardado en la línea como único
    // precio, en vez de mostrar $NaN o un $0 falso.
    const sinDatosCatalogo = it.producto_precio_final == null || it.producto_precio_debito == null || it.producto_precio_efectivo == null;
    if (sinDatosCatalogo) {
      const unico = (Number(it.precio_unitario) || 0) * factor;
      return { esServicio: false, tieneDebito: false, final: unico, debito: unico, efectivo: unico };
    }
    // Presupuesto viejo sin el desglose guardado: si la línea llevó pila
    // (ej. codificados), su precio se suma al del producto en cada columna
    // de forma de pago, leyendo el catálogo actual como mejor esfuerzo.
    const pilaFinal = Number(it.pila_precio_final) || 0;
    const pilaDebito = Number(it.pila_precio_debito) || 0;
    const pilaEfectivo = Number(it.pila_precio_efectivo) || 0;
    return {
      esServicio: false,
      tieneDebito: true,
      final: (Number(it.producto_precio_final) + pilaFinal) * factor,
      debito: (Number(it.producto_precio_debito) + pilaDebito) * factor,
      efectivo: (Number(it.producto_precio_efectivo) + pilaEfectivo) * factor,
    };
  }

  const base = calcularPreciosServicio({
    codigo: it.producto_codigo,
    recargos_mano_obra: it.recargos_mano_obra || '',
    monto_mano_obra: it.monto_mano_obra || 0,
    descuento_debito_servicio: Number(it.familia_descuento_debito) || 0,
  });
  return {
    esServicio: true,
    tieneDebito: esCodigo1003Presupuesto(it),
    final: base.final * factor,
    debito: base.debito * factor,
    efectivo: base.efectivo * factor,
  };
}
// El precio no se repite por línea (productos y servicios tienen distinta
// cantidad de tipos de precio, y ya queda todo en el total): cada línea es
// solo cantidad + descripción, y el desglose por forma de pago va únicamente
// en el total combinado de abajo.
function calcularDesglosePresupuesto(presupuesto) {
  const lineas = presupuesto.items.map((it) => ({ ...it, ...calcularPreciosPresupuestoItem(it) }));
  const totales = lineas.reduce(
    (acc, l) => {
      acc.final += l.final;
      acc.debito += l.tieneDebito ? l.debito : l.final;
      acc.efectivo += l.efectivo;
      return acc;
    },
    { final: 0, debito: 0, efectivo: 0 }
  );
  return {
    lineas,
    totales,
    hayDebito: lineas.some((l) => l.tieneDebito),
    modo_precio: presupuesto.modo_precio || 'todos',
    mostrarPrecioUnitario: !!presupuesto.mostrar_precio_unitario,
    // Suma real de precio_unitario×cantidad-descuento tal cual quedó cargada la
    // línea (incluye precios tocados a mano, que no siguen la lista F/D/E del
    // producto). Se usa cuando el presupuesto pide mostrar un solo precio: ese
    // precio tiene que ser el que se cargó, no el recalculado desde el catálogo.
    totalReal: presupuesto.total,
  };
}
// El precio unitario de una línea sigue el mismo criterio que ya usa el
// total: en modo 'todos' (F/D/E) se muestra el Final como precio principal
// de esa línea (las otras dos formas de pago quedan solo en el total de
// abajo, igual que siempre); en un modo puntual, el de esa forma de pago.
function precioUnitarioLinea(l, modo) {
  const cantidad = Number(l.cantidad) || 1;
  let monto = l.final;
  if (modo === 'efectivo') monto = l.efectivo;
  else if (modo === 'debito') monto = l.tieneDebito ? l.debito : l.final;
  return monto / cantidad;
}
// El presupuesto puede pedir mostrar los 3 precios (Final/Débito/Efectivo) o
// uno solo puntual (ej. cuando se le puso un precio efectivo a mano que no
// sigue el % de descuento automático, y mostrar los otros dos confundiría).
function totalesAMostrarPresupuesto(desglose) {
  const t = desglose.totales;
  const modo = desglose.modo_precio;
  if (modo === 'final') return [{ label: 'TOTAL Final', monto: desglose.totalReal }];
  if (modo === 'debito') return [{ label: 'TOTAL Débito o Transferencia', monto: desglose.totalReal }];
  if (modo === 'efectivo') return [{ label: 'TOTAL Efectivo (sin factura, solo efectivo)', monto: desglose.totalReal }];
  const todos = [{ label: 'TOTAL Final', monto: t.final }];
  if (desglose.hayDebito) todos.push({ label: 'TOTAL Débito o Transferencia', monto: t.debito });
  todos.push({ label: 'TOTAL Efectivo (sin factura, solo efectivo)', monto: t.efectivo });
  return todos;
}
// Los totales van en una tabla (label a la izquierda, monto a la derecha)
// para que los montos queden alineados entre sí aunque las etiquetas tengan
// distinto largo ("TOTAL Final" vs "TOTAL Efectivo (sin factura...)").
function totalesPresupuestoHtml(desglose) {
  const [principal, ...resto] = totalesAMostrarPresupuesto(desglose);
  let html = `<div class="ticket-total"><span>${principal.label}</span><span>$${money.format(principal.monto)}</span></div>`;
  if (resto.length) {
    html += '<table class="ticket-totales-tabla">';
    resto.forEach((tt) => {
      html += `<tr><td>${tt.label}</td><td class="ticket-total-sub">$${money.format(tt.monto)}</td></tr>`;
    });
    html += '</table>';
  }
  return html;
}

// Un comprobante es "fiscal" solo si es Factura A o B; los presupuestos
// nunca lo son (son solo un presupuesto, no una venta facturada). Los datos
// fiscales del CLIENTE (CUIT, situación) se muestran siempre, sea o no
// fiscal el comprobante; los del NEGOCIO (CUIT, Ingresos Brutos, Inicio de
// Actividades) solo cuando sí lo es — tanto en el ticket térmico como en A4.
function esFacturaFiscal(tipo, doc) {
  return tipo === 'venta' && (doc.tipo_comprobante === 'Factura A' || doc.tipo_comprobante === 'Factura B');
}

// En una venta ya cobrada, la condición real es la forma de pago que
// efectivamente se usó (si fue "Cuenta Corriente", quedó a cuenta; cualquier
// otra forma es contado). Un presupuesto todavía no tiene pagos, así que se
// estima según si el cliente tiene la Cuenta Corriente habilitada.
function condicionVentaTexto(tipo, doc) {
  if (tipo === 'venta') {
    return doc.pagos && doc.pagos.some((p) => p.forma_pago === 'Cuenta Corriente') ? 'CUENTA CORRIENTE' : 'CONTADO';
  }
  return doc.cliente && doc.cliente.venta_a_credito ? 'CUENTA CORRIENTE' : 'CONTADO';
}

function datosFiscalesClienteHtmlTicket(tipo, doc) {
  const cliente = doc.cliente;
  let html = `Situación: ${(cliente && cliente.condicion_iva) || 'Consumidor Final'}<br>`;
  if (cliente && cliente.cuit) html += `CUIT: ${cliente.cuit}<br>`;
  if (cliente && cliente.direccion) html += `Domicilio: ${cliente.direccion}<br>`;
  html += `Cond. Venta: ${condicionVentaTexto(tipo, doc)}<br>`;
  return html;
}

function datosFiscalesNegocioHtmlTicket(esFiscal) {
  const cfg = configCache || {};
  if (!esFiscal) return 'No válido como factura<br>';
  let html = '';
  if (cfg.responsable_nombre) html += `${cfg.responsable_nombre}<br>`;
  if (cfg.domicilio_negocio) html += `${cfg.domicilio_negocio}<br>`;
  if (cfg.condicion_fiscal_negocio) html += `${cfg.condicion_fiscal_negocio}<br>`;
  html += `CUIT: ${cfg.cuit_negocio || '--'}<br>Ingresos Brutos: ${cfg.ingresos_brutos || '--'}<br>Inicio de Actividades: ${cfg.inicio_actividades || '--'}<br>`;
  return html;
}

async function mostrarTicket(venta) {
  await cargarConfiguracionGlobal();
  ultimoDocumentoParaTicket = { tipo: 'venta', data: venta };
  // Se pide ya, para que el A4 por WhatsApp (que no puede esperar: abre la
  // ventana en el mismo clic) también salga con el QR de ARCA.
  cargarQrArcaSiCorresponde('venta', venta);
  document.getElementById('btnEnviarImagenWhatsapp').style.display = '';
  document.getElementById('btnEnviarImagenA4Whatsapp').style.display = '';
  document.getElementById('btnDescargarPdfA4').style.display = '';
  document.getElementById('btnImprimirA4').style.display = '';
  document.getElementById('btnEditarTicketRendicion').style.display = 'none';
  document.getElementById('btnEditarTicketCierre').style.display = 'none';
  document.getElementById('btnTicketCajaFuerte').style.display = 'none';
  document.getElementById('btnTicketRendicion').style.display = 'none';
  const esFiscal = esFacturaFiscal('venta', venta);
  const fecha = new Date(venta.cobrado_en || venta.creado_en).toLocaleString('es-AR');
  const lineasHtml = venta.items
    .map((it) => {
      const descLinea =
        it.descuento > 0 ? `<br><span class="ticket-descuento">&nbsp;&nbsp;Descuento: -$${money.format(it.descuento)}</span>` : '';
      return `${it.cantidad} x ${it.descripcion}&nbsp;&nbsp;$${money.format(it.precio_unitario * it.cantidad - (it.descuento || 0))}${descLinea}${it.cerrajero_nombre ? '<br><span style="font-size:11px">&nbsp;&nbsp;Cerrajero: ' + it.cerrajero_nombre + '</span>' : ''}<br>`;
    })
    .join('');
  const descuentoGeneralHtml =
    venta.descuento_general > 0 ? `Descuento general: -$${money.format(venta.descuento_general)}<br>` : '';
  // "Canje" no es plata real (se paga con mercadería/trabajo, no afecta la
  // caja) — no tiene sentido mostrarlo en el ticket como si fuera una forma
  // de pago cobrada.
  const pagosHtml = venta.pagos
    .filter((p) => p.forma_pago !== 'Canje')
    .map((p) => `${p.forma_pago}${p.marca ? ' (' + p.marca + ')' : ''}: $${money.format(p.monto)}<br>`)
    .join('');
  const caeHtml = venta.cae
    ? `<hr>Comprobante N°: ${venta.numero_comprobante}<br>CAE: ${venta.cae}<br>Vto. CAE: ${formatFechaAfip(venta.cae_vencimiento)}<br>` +
      (venta.nc_cae
        ? `<b>COMPENSADA POR NOTA DE CRÉDITO</b><br>N°: ${venta.nc_numero_comprobante}<br>CAE NC: ${venta.nc_cae}<br>`
        : '')
    : '';
  // Factura A tiene que discriminar el IVA (a diferencia de la B, que va a
  // Consumidor Final y solo necesita el total).
  const ivaHtml =
    venta.tipo_comprobante === 'Factura A' && venta.iva_neto != null
      ? `Neto: $${money.format(venta.iva_neto)}<br>IVA 21%: $${money.format(venta.iva_monto)}<br>`
      : '';
  // Régimen de Transparencia Fiscal al Consumidor (RG 5329): en toda
  // factura a consumidor final hay que declarar cuánto IVA y otros
  // impuestos nacionales indirectos están contenidos en el total, aunque
  // el comprobante no los discrimine línea por línea (como sí lo hace la
  // Factura A con Neto/IVA arriba). El negocio no cobra otros impuestos
  // nacionales indirectos aparte del IVA, por eso ese renglón es siempre $0.
  const transparenciaFiscalHtml =
    esFiscal && venta.iva_monto != null
      ? `<div class="center" style="font-size:10px;margin-top:4px">REG. TRANSPARENCIA FISCAL AL CONSUMIDOR</div>
         IVA CONTENIDO: $${money.format(venta.iva_monto)}<br>
         OTROS IMP. NAC. INDIRECTOS: $${money.format(0)}<br>`
      : '';
  // El tipo de comprobante (Factura A/B) se destaca en un recuadro aparte,
  // más grande, para que salte a la vista de una — y los datos fiscales del
  // negocio van en letra chica y separados con líneas, para no alargar el
  // ticket (es una tira angosta, no una hoja).
  const tipoBoxHtml = esFiscal ? `<div class="center"><span class="ticket-tipo-box">${venta.tipo_comprobante.toUpperCase()}</span></div>` : '';
  mostrarTicketComoTermico(`
    ${ticketEncabezadoHtml()}
    ${tipoBoxHtml}
    <hr><span class="ticket-negocio-chico">${datosFiscalesNegocioHtmlTicket(esFiscal)}</span><hr>
    Fecha: ${fecha}<br>N°: ${venta.numero}${esFiscal ? '' : ' · ' + venta.tipo_comprobante}<br>
    Cliente: ${venta.cliente ? venta.cliente.nombre : 'Consumidor Final'}<br>
    ${datosFiscalesClienteHtmlTicket('venta', venta)}<hr>
    ${lineasHtml}<hr>
    ${ivaHtml}
    ${descuentoGeneralHtml}
    <div class="ticket-total">TOTAL: $${money.format(venta.total)}</div>
    ${pagosHtml}
    ${transparenciaFiscalHtml}
    ${caeHtml}<hr>
    <div class="center">¡Gracias por su compra!</div>
    ${ticketPieHtml()}
  `);
  showScreen('ticket-screen');
}

async function mostrarTicketPresupuesto(presupuesto) {
  await cargarConfiguracionGlobal();
  ultimoDocumentoParaTicket = { tipo: 'presupuesto', data: presupuesto };
  document.getElementById('btnEnviarImagenWhatsapp').style.display = '';
  document.getElementById('btnEnviarImagenA4Whatsapp').style.display = '';
  document.getElementById('btnDescargarPdfA4').style.display = '';
  document.getElementById('btnImprimirA4').style.display = '';
  document.getElementById('btnEditarTicketRendicion').style.display = 'none';
  document.getElementById('btnEditarTicketCierre').style.display = 'none';
  document.getElementById('btnTicketCajaFuerte').style.display = 'none';
  document.getElementById('btnTicketRendicion').style.display = 'none';
  const fecha = new Date(presupuesto.creado_en).toLocaleString('es-AR');
  const desglose = calcularDesglosePresupuesto(presupuesto);
  const lineasHtml = desglose.lineas
    .map((l) => {
      const precioHtml = desglose.mostrarPrecioUnitario
        ? `&nbsp;&nbsp;$${money.format(precioUnitarioLinea(l, desglose.modo_precio))} c/u`
        : '';
      return `${l.cantidad} x ${l.descripcion}${precioHtml}<br>`;
    })
    .join('');
  mostrarTicketComoTermico(`
    ${ticketEncabezadoHtml()}
    ${datosFiscalesNegocioHtmlTicket(false)}
    <div class="center">PRESUPUESTO</div><hr>
    Fecha: ${fecha}<br>N°: ${presupuesto.numero}<br>Válido por ${presupuesto.vigencia_dias} días<br>
    Cliente: ${presupuesto.cliente ? presupuesto.cliente.nombre : 'Consumidor Final'}<br>
    ${datosFiscalesClienteHtmlTicket('presupuesto', presupuesto)}<hr>
    ${lineasHtml}<hr>
    ${totalesPresupuestoHtml(desglose)}
    <hr>
    <div class="center">Presupuesto sujeto a modificaciones.</div>
    ${ticketPieHtml()}
  `);
  showScreen('ticket-screen');
}

// Por default el presupuesto no repite el precio en cada línea (queda solo
// en el total de abajo, que ya lo desglosa por forma de pago): la tabla es
// únicamente código/cantidad/descripción. Si el presupuesto pidió mostrar
// precio unitario (checkbox al armarlo en Venta), se le suman las columnas
// Precio U. y Subtotal, igual que ya tiene una venta normal.
function tablaPresupuestoA4Html(desglose) {
  const conPrecio = desglose.mostrarPrecioUnitario;
  const filas = desglose.lineas
    .map((l) => {
      const precioUnitario = conPrecio ? precioUnitarioLinea(l, desglose.modo_precio) : 0;
      const columnasPrecio = conPrecio
        ? `<td class="a4-num">$${money.format(precioUnitario)}</td><td class="a4-num">$${money.format(precioUnitario * l.cantidad)}</td>`
        : '';
      return `
      <tr>
        <td>${l.producto_codigo || ''}</td>
        <td class="a4-num">${l.cantidad}</td>
        <td>${l.descripcion}${l.cerrajero_nombre ? `<br><span class="a4-muted">Cerrajero: ${l.cerrajero_nombre}</span>` : ''}</td>
        ${columnasPrecio}
      </tr>`;
    })
    .join('');
  const encabezadoPrecio = conPrecio ? '<th>Precio U.</th><th>Subtotal</th>' : '';
  return `
    <table class="a4-tabla">
      <thead><tr><th>Código</th><th>Cant.</th><th>Descripción</th>${encabezadoPrecio}</tr></thead>
      <tbody>${filas}</tbody>
    </table>`;
}
function totalesPresupuestoA4Html(desglose) {
  const modo = desglose.modo_precio;
  if (modo !== 'todos') {
    const titulo = { final: 'TOTAL FINAL', debito: 'TOTAL DÉBITO O TRANSFERENCIA', efectivo: 'TOTAL EFECTIVO' }[modo];
    const sinFactura = modo === 'efectivo' ? '<br><span class="a4-muted" style="font-size:11px">(sin factura, solo efectivo)</span>' : '';
    return `<div class="a4-total">${titulo}<br>$${money.format(desglose.totalReal)}${sinFactura}</div>`;
  }
  const t = desglose.totales;
  let html = `<div class="a4-total">TOTAL FINAL<br>$${money.format(t.final)}</div>`;
  if (desglose.hayDebito) html += `<div class="a4-total">TOTAL DÉBITO O TRANSFERENCIA<br>$${money.format(t.debito)}</div>`;
  html += `<div class="a4-total">TOTAL EFECTIVO<br>$${money.format(t.efectivo)}<br><span class="a4-muted" style="font-size:11px">(sin factura, solo efectivo)</span></div>`;
  return html;
}

// Formato de página completa (A4), pensado para imprimir en una impresora
// común de oficina en vez de la comandera térmica de 80mm: mismo contenido
// que el ticket, pero con una tabla prolija y letra normal (no monoespaciada
// ni forzada a negrita, que en A4 no hace falta para que se vea nítido).
function construirDocumentoA4Html(tipo, doc) {
  const cfg = configCache || {};
  const logo = cfg.logo_url || '/img/logo-badge.png';
  const nombreNegocio = cfg.nombre_negocio || 'CERRAJERÍA EL GALLO';
  const esPresupuesto = tipo === 'presupuesto';
  // Los datos fiscales (CUIT, Ingresos Brutos, etc.) solo se muestran cuando
  // el comprobante es una Factura A o B real; un presupuesto o una venta no
  // fiscal (Eventual) nunca deben llevarlos, para no confundirlos con una
  // factura válida cuando en realidad no lo son.
  const esFiscal = esFacturaFiscal(tipo, doc);
  const letraTipo = esPresupuesto ? 'P' : esFiscal ? doc.tipo_comprobante.slice(-1) : 'V';
  const cliente = doc.cliente;
  const fecha = new Date(doc.creado_en || doc.cobrado_en).toLocaleString('es-AR');
  const condVenta = condicionVentaTexto(tipo, doc);
  const cuartaFila = esPresupuesto
    ? `<p><b>Vigencia:</b> ${doc.vigencia_dias} días</p>`
    : `<p><b>Comprobante:</b> ${doc.tipo_comprobante}</p>`;
  const desglose = esPresupuesto ? calcularDesglosePresupuesto(doc) : null;
  const tablaHtml = esPresupuesto
    ? tablaPresupuestoA4Html(desglose)
    : `
    <table class="a4-tabla">
      <thead><tr><th>Código</th><th>Cant.</th><th>Descripción</th><th>Precio U.</th><th>Descuento</th><th>SubTotal</th></tr></thead>
      <tbody>${doc.items
        .map(
          (it) => `
      <tr>
        <td>${it.producto_codigo || ''}</td>
        <td class="a4-num">${it.cantidad}</td>
        <td>${it.descripcion}${it.cerrajero_nombre ? `<br><span class="a4-muted">Cerrajero: ${it.cerrajero_nombre}</span>` : ''}</td>
        <td class="a4-num">$${money.format(it.precio_unitario)}</td>
        <td class="a4-num">$${money.format(it.descuento || 0)}</td>
        <td class="a4-num">$${money.format(it.precio_unitario * it.cantidad - (it.descuento || 0))}</td>
      </tr>`
        )
        .join('')}</tbody>
    </table>`;
  const ivaBloqueA4Html =
    !esPresupuesto && doc.tipo_comprobante === 'Factura A' && doc.iva_neto != null
      ? `<div class="a4-total">NETO<br>$${money.format(doc.iva_neto)}</div><div class="a4-total">IVA 21%<br>$${money.format(doc.iva_monto)}</div>`
      : '';
  const totalBloqueHtml = esPresupuesto
    ? totalesPresupuestoA4Html(desglose)
    : `${ivaBloqueA4Html}<div class="a4-total">TOTAL<br>$${money.format(doc.total)}</div>`;
  // Régimen de Transparencia Fiscal al Consumidor (RG 5329), igual que en
  // el ticket térmico: obligatorio en toda factura a consumidor final,
  // discrimine o no el IVA línea por línea.
  const transparenciaFiscalA4Html =
    !esPresupuesto && esFiscal && doc.iva_monto != null
      ? `<p class="a4-muted"><b>REG. TRANSPARENCIA FISCAL AL CONSUMIDOR</b><br>IVA CONTENIDO: $${money.format(doc.iva_monto)} · OTROS IMP. NAC. INDIRECTOS: $${money.format(0)}</p>`
      : '';
  return `
    <div class="a4-top">
      <div class="a4-empresa">
        <h2>${nombreNegocio}</h2>
        ${cfg.responsable_nombre ? `<div>${cfg.responsable_nombre}</div>` : ''}
        ${cfg.domicilio_negocio ? `<div>Domicilio: ${cfg.domicilio_negocio}</div>` : ''}
        ${cfg.condicion_fiscal_negocio ? `<div>${cfg.condicion_fiscal_negocio}</div>` : ''}
        <img src="${logo}" alt="${nombreNegocio}">
      </div>
      <div class="a4-tipo-box">${letraTipo}</div>
      <div class="a4-doc-info">
        ${esFiscal ? '' : '<div class="a4-muted">No válido como factura</div>'}
        <div class="a4-doc-numero">N° ${esFiscal && doc.numero_comprobante ? doc.numero_comprobante : doc.numero}</div>
        <div>Fecha: ${fecha}</div>
        ${esFiscal ? `
          <div>Inicio de Actividades: ${cfg.inicio_actividades || '--'}</div>
          <div>CUIT: ${cfg.cuit_negocio || '--'} / Ingresos Brutos: ${cfg.ingresos_brutos || '--'}</div>
          ${doc.cae ? `<div>CAE: ${doc.cae}</div><div>Vto. CAE: ${formatFechaAfip(doc.cae_vencimiento)}</div>` : ''}
          ${doc.nc_cae ? `<div style="margin-top:6px;font-weight:800;color:#c00">COMPENSADA POR NOTA DE CRÉDITO N° ${doc.nc_numero_comprobante}</div><div style="color:#c00">CAE NC: ${doc.nc_cae}</div>` : ''}
        ` : ''}
      </div>
    </div>
    <div class="a4-datos">
      <p><b>Cliente:</b> ${cliente ? cliente.nombre : 'Consumidor Final'}</p>
      <p><b>CUIT:</b> ${(cliente && cliente.cuit) || ''}</p>
      <p><b>Localidad:</b> ${(cliente && cliente.localidad) || ''}</p>
      <p><b>DNI:</b> ${(cliente && cliente.documento) || ''}</p>
      <p><b>Situación:</b> ${(cliente && cliente.condicion_iva) || 'Consumidor Final'}</p>
      <p><b>Cond. Venta:</b> ${condVenta}</p>
      <p><b>Domicilio:</b> ${(cliente && cliente.direccion) || ''}</p>
      ${cuartaFila}
    </div>
    ${tablaHtml}
    <div class="a4-abajo">
      <div class="a4-observaciones">Observaciones / Firma${
        esPresupuesto
          ? '<br><span class="a4-muted">Precio Final: puede abonarse en 3, 6 u 8 pagos según la tarjeta de crédito.</span>'
          : ''
      }</div>
      <div style="display:flex;flex-direction:column;gap:6px">${totalBloqueHtml}</div>
    </div>
    ${transparenciaFiscalA4Html}
    ${
      !esPresupuesto && doc.qrArca
        ? `<div class="a4-qr-arca"><img src="${doc.qrArca.imagen}" alt="QR ARCA"><div><b>Comprobante Autorizado</b><br>CAE: ${doc.cae} · Vto. CAE: ${formatFechaAfip(doc.cae_vencimiento)}<br><span class="a4-muted">Verificable en ARCA escaneando el código QR.</span></div></div>`
        : ''
    }
    ${esPresupuesto ? '<p class="a4-muted">Presupuesto sujeto a modificaciones.</p>' : ''}
    ${cfg.ticket_pie ? `<p class="a4-muted">${cfg.ticket_pie.replace(/\n/g, '<br>')}</p>` : ''}
  `;
}

let volverAlModoTicketNormal = null;
// Una factura con CAE lleva el QR de ARCA (RG 4892); se pide al server una
// sola vez por venta y queda guardado en el mismo objeto (doc.qrArca) para
// las siguientes impresiones / PDF.
async function cargarQrArcaSiCorresponde(tipo, doc) {
  if (tipo !== 'venta' || !doc.cae || doc.qrArca !== undefined) return;
  try {
    const res = await fetch(`/api/ventas/${doc.id}/qr-arca`);
    doc.qrArca = res.ok ? await res.json() : null;
  } catch (err) {
    doc.qrArca = null;
  }
}

// Al imprimir un documento A4 (venta, presupuesto, rendición, cierre,
// resúmenes):
//  - la página va sin márgenes del navegador (@page margin 0, solo
//    mientras se imprime una A4): así Chrome no agrega arriba la fecha y
//    hora de impresión ni abajo la dirección y el número de página, y el
//    margen lo pone la hoja misma (12 mm de relleno);
//  - si no entra en una hoja se achica lo justo para que entre entera, en
//    vez de cortarse y salir en dos. zoom (no transform) porque cambia el
//    tamaño real con el que el navegador arma las páginas; el ancho se
//    agranda en la misma proporción para que, achicada, siga ocupando todo
//    el ancho de la hoja. Al ser más ancha, los textos que iban en dos
//    renglones pasan a uno y la hoja se acorta: por eso no alcanza con una
//    regla de tres (achicaba de más), se prueba hasta dar con la letra más
//    grande que entra.
// Medidas en px de una A4 (a 96 por pulgada), con un pequeño margen de
// seguridad en el alto.
const A4_MARGEN_MM = 12;
const A4_ANCHO_PX = Math.floor((210 * 96) / 25.4);
const A4_ALTO_PX = Math.floor(((297 - 4) * 96) / 25.4);
let a4AjustadoParaImprimir = false;
function ajustarA4AUnaHoja() {
  const el = document.getElementById('ticketA4Contenido');
  if (!el || !el.innerHTML.trim()) return;
  const visible = el.style.display === 'block' || document.body.classList.contains('modo-impresion-a4');
  if (!visible) return;
  let estiloPagina = document.getElementById('estiloPaginaA4');
  if (!estiloPagina) {
    estiloPagina = document.createElement('style');
    estiloPagina.id = 'estiloPaginaA4';
    document.head.appendChild(estiloPagina);
  }
  estiloPagina.textContent = `@page { size: A4; margin: 0; } @media print { .ticket-a4 { padding: ${A4_MARGEN_MM}mm !important; } }`;
  const displayAntes = el.style.display;
  el.style.display = 'block';
  el.style.zoom = '';
  el.style.maxWidth = 'none';
  el.style.padding = `${A4_MARGEN_MM}mm`;
  // Se mide ya achicada: las líneas de las tablas no bajan de 1 px, así que
  // calcular "alto × escala" daba de menos y a veces salía una segunda hoja.
  const entra = (escala) => {
    el.style.width = Math.floor(A4_ANCHO_PX / escala) + 'px';
    el.style.zoom = escala === 1 ? '' : String(escala);
    return el.getBoundingClientRect().height <= A4_ALTO_PX;
  };
  if (!entra(1)) {
    // La rendición sale siempre en una hoja, tenga los renglones que tenga.
    let chica = el.querySelector('.a4-rendicion') ? 0.1 : 0.4;
    let grande = 1;
    for (let i = 0; i < 8; i++) {
      const media = (chica + grande) / 2;
      if (entra(media)) chica = media;
      else grande = media;
    }
    entra(chica); // deja puestos el ancho y la escala que sirven
  }
  el.style.display = displayAntes;
  a4AjustadoParaImprimir = true;
}
function restaurarA4DespuesDeImprimir() {
  if (!a4AjustadoParaImprimir) return;
  const el = document.getElementById('ticketA4Contenido');
  ['zoom', 'maxWidth', 'padding', 'width'].forEach((prop) => {
    el.style[prop] = '';
  });
  const estiloPagina = document.getElementById('estiloPaginaA4');
  if (estiloPagina) estiloPagina.textContent = '';
  a4AjustadoParaImprimir = false;
}
window.addEventListener('beforeprint', ajustarA4AUnaHoja);
window.addEventListener('afterprint', restaurarA4DespuesDeImprimir);

async function imprimirEnA4() {
  if (!ultimoDocumentoParaTicket) return;
  const { tipo, data } = ultimoDocumentoParaTicket;
  if (tipo !== 'venta' && tipo !== 'presupuesto') return;
  await cargarQrArcaSiCorresponde(tipo, data);
  document.getElementById('ticketA4Contenido').innerHTML = construirDocumentoA4Html(tipo, data);
  document.body.classList.add('modo-impresion-a4');
  volverAlModoTicketNormal = () => {
    document.body.classList.remove('modo-impresion-a4');
    window.removeEventListener('afterprint', volverAlModoTicketNormal);
    volverAlModoTicketNormal = null;
  };
  window.addEventListener('afterprint', volverAlModoTicketNormal);
  window.print();
}

// Si el cliente tiene teléfono guardado, se abre su chat directo. Si no,
// en vez de pedirlo en un cuadro propio (paso extra e inútil: al final hay
// que elegir el contacto a mano en WhatsApp igual), se abre WhatsApp sin
// destinatario — ahí adentro se elige el contacto y el mensaje ya viene
// escrito, listo para mandar.
function enviarImagenWhatsapp() {
  if (!ultimoDocumentoParaTicket) return;
  enviarImagenPorWhatsapp('ticketContenido', 'ticket');
}
const PREFIJO_ARCHIVO_A4 = { rendicion: 'rendicion-a4', cierre: 'cierre-caja-a4' };

// El A4 normalmente solo se arma al imprimir; acá se genera igual pero sin
// disparar el diálogo de impresión, para poder capturarlo como imagen.
function enviarImagenA4Whatsapp() {
  if (!ultimoDocumentoParaTicket) return;
  const { tipo, data } = ultimoDocumentoParaTicket;
  // La rendición y el cierre de caja ya se muestran siempre en A4
  // (mostrarTicketComoA4), así que el contenido a capturar ya está armado;
  // venta/presupuesto en cambio muestran el ticket térmico por defecto, así
  // que hay que generar el A4 recién en este momento (no se arma de entrada).
  if (tipo === 'venta' || tipo === 'presupuesto') {
    document.getElementById('ticketA4Contenido').innerHTML = construirDocumentoA4Html(tipo, data);
  }
  enviarImagenPorWhatsapp('ticketA4Contenido', PREFIJO_ARCHIVO_A4[tipo] || 'presupuesto-a4');
}

// Descarga el comprobante A4 como archivo PDF (para mandarlo por mail,
// guardarlo o imprimirlo después). Se arma igual que la imagen A4: captura
// del A4 con html2canvas, pegada en una hoja A4 de jsPDF con margen de 10mm.
// Si el contenido es más largo que una hoja (muchas líneas), se corta en
// varias páginas.
async function descargarPdfA4() {
  if (!ultimoDocumentoParaTicket) return;
  const { tipo, data } = ultimoDocumentoParaTicket;
  await descargarPdfDocumentoA4(tipo, data);
}

function nombreArchivoPdfA4(tipo, doc) {
  if (tipo === 'venta') {
    if (doc.cae && doc.numero_comprobante) return `${doc.tipo_comprobante.replace(' ', '-')}-${doc.numero_comprobante}.pdf`;
    return `Venta-${doc.numero}.pdf`;
  }
  if (tipo === 'presupuesto') return `Presupuesto-${doc.numero}.pdf`;
  return `${PREFIJO_ARCHIVO_A4[tipo] || tipo}-${new Date().toISOString().slice(0, 10)}.pdf`;
}

async function descargarPdfDocumentoA4(tipo, doc) {
  if (!window.jspdf) {
    alert('No se pudo cargar el generador de PDF. Recargá la página (Ctrl+F5) y probá de nuevo.');
    return;
  }
  // Se arma en un contenedor aparte, fuera de la vista: #ticketA4Contenido
  // está dentro de la pantalla del ticket, que puede estar oculta (ej. al
  // bajarlo desde el detalle de venta) y html2canvas no captura nada oculto.
  // Venta/presupuesto se arman en A4 recién ahora; rendición y cierre ya se
  // muestran en A4, así que se copia lo que ya está.
  const el = document.createElement('div');
  el.id = 'pdfA4Temporal';
  el.className = 'ticket-a4';
  el.style.cssText = 'display:block;position:fixed;left:-9999px;top:0;width:800px;max-width:none';
  if (tipo === 'venta' || tipo === 'presupuesto') {
    await cargarConfiguracionGlobal();
    await cargarQrArcaSiCorresponde(tipo, doc);
    el.innerHTML = construirDocumentoA4Html(tipo, doc);
  } else {
    el.innerHTML = document.getElementById('ticketA4Contenido').innerHTML;
  }
  document.body.appendChild(el);
  try {
    await Promise.all(
      [...el.querySelectorAll('img')].map((img) => (img.complete ? null : new Promise((r) => (img.onload = img.onerror = r))))
    );
    const margen = 10;
    const anchoUtil = 210 - margen * 2;
    const altoUtil = 297 - margen * 2;
    // La rendición va siempre en una sola hoja: si es muy larga se arma más
    // ancha, hasta que tenga la proporción de la A4 (al pasarla a la hoja
    // queda todo más chico). Las demás se siguen cortando en páginas.
    let ancho = 800;
    if (tipo === 'rendicion') {
      while (el.offsetHeight / ancho > altoUtil / anchoUtil && ancho < 8000) {
        ancho += 20;
        el.style.width = ancho + 'px';
      }
    }
    const canvas = await html2canvas(el, { backgroundColor: '#ffffff', scale: Math.min(2, 2800 / ancho) });
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const pxPorMm = canvas.width / anchoUtil;
    const altoPaginaPx = Math.floor(altoUtil * pxPorMm);
    for (let y = 0, pagina = 0; y < canvas.height; y += altoPaginaPx, pagina++) {
      const alto = Math.min(altoPaginaPx, canvas.height - y);
      const trozo = document.createElement('canvas');
      trozo.width = canvas.width;
      trozo.height = alto;
      trozo.getContext('2d').drawImage(canvas, 0, y, canvas.width, alto, 0, 0, canvas.width, alto);
      if (pagina > 0) pdf.addPage();
      pdf.addImage(trozo.toDataURL('image/jpeg', 0.92), 'JPEG', margen, margen, anchoUtil, alto / pxPorMm);
    }
    pdf.save(nombreArchivoPdfA4(tipo, doc));
  } catch (err) {
    alert('No se pudo generar el PDF: ' + err.message);
  } finally {
    el.remove();
  }
}

function telefonoWhatsappCompleto(telefono) {
  const soloNumeros = telefono.replace(/\D/g, '');
  return soloNumeros.startsWith('54') ? soloNumeros : '549' + soloNumeros;
}

// El A4 (igual que la rendición/cierre) normalmente está oculto (display:none,
// solo se muestra al imprimir); para poder capturarlo con html2canvas hay que
// mostrarlo un instante, pero fuera de la vista (position:fixed a la
// izquierda de la pantalla) para que no se note el flash en el ticket visible.
async function generarCanvasElemento(elId) {
  const el = document.getElementById(elId);
  const estabaOculto = getComputedStyle(el).display === 'none';
  if (estabaOculto) {
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    el.style.top = '0';
    el.style.display = 'block';
  }
  try {
    return await html2canvas(el, { backgroundColor: '#ffffff', scale: 2 });
  } finally {
    if (estabaOculto) {
      el.style.position = '';
      el.style.left = '';
      el.style.top = '';
      el.style.display = '';
    }
  }
}

// WhatsApp no deja adjuntar una imagen por link (wa.me solo permite texto
// precargado); es una limitación de WhatsApp, no de esta app. Por eso hay 3
// niveles, de mejor a peor, según lo que permita el navegador:
// 1) navigator.share con archivos (típico en celulares): se abre el selector
//    nativo con la imagen ya lista para elegir WhatsApp.
// 2) Clipboard API (requiere HTTPS): se copia la imagen al portapapeles y se
//    abre el chat, para pegarla con Ctrl+V directo en el cuadro de mensaje.
// 3) Descarga + adjuntar a mano (único camino posible sin HTTPS).
//
// La ventana de WhatsApp se abre ACÁ, de entrada, en el mismo instante del
// clic: generar la imagen (html2canvas + toBlob) tarda un poco, y si se
// llama a window.open() recién después de esa espera, el navegador ya no lo
// considera un gesto directo del usuario y lo bloquea como popup (pasaba
// siempre en algunas PC, nunca en otras, según qué tan estricto sea cada
// Chrome). Abriendo la ventana ya mismo y rellenándola después evita el
// bloqueo en cualquier navegador.
function generarBlobJpeg(elId) {
  return generarCanvasElemento(elId).then(
    (canvas) =>
      new Promise((resolve, reject) => {
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No se pudo generar la imagen.'))), 'image/jpeg', 0.92);
      })
  );
}

// No abre ni redirige a ninguna ventana/pestaña de WhatsApp: al llamar acá
// a window.open() sin especificar tamaño de ventana, Chrome no arma un
// popup aparte, sino que mete la pestaña nueva en la ventana normal de
// Chrome del usuario (la de sus pestañas de siempre) y le saca el foco a
// esa ventana — quedaba pareciendo que "salía del sistema". Se copia (o
// descarga) la imagen nomás; ya con WhatsApp abierto de antes alcanza con
// pegarla (Ctrl+V) o adjuntarla a mano.
async function enviarImagenPorWhatsapp(elId, prefijoArchivo) {
  // canvas.toBlob() y el html2canvas de atrás tardan un poco, y si recién
  // ahí (con la imagen ya lista) se llama a clipboard.write(), el
  // navegador ya no lo cuenta como respuesta directa al clic del usuario y
  // lo rechaza en silencio (siempre terminaba en la descarga). Por eso acá
  // se le pasa a ClipboardItem la PROMESA de la imagen en vez de la imagen
  // ya resuelta: el llamado a write() queda hecho ya mismo, todavía dentro
  // del gesto del usuario, y el contenido se completa después.
  const jpegBlobPromise = generarBlobJpeg(elId);

  let copiadoAlPortapapeles = false;
  if (window.isSecureContext && navigator.clipboard && window.ClipboardItem) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': jpegBlobPromise.then((blob) => convertirAPng(blob)) }),
      ]);
      copiadoAlPortapapeles = true;
    } catch (err) {
      copiadoAlPortapapeles = false;
    }
  }

  let blob;
  try {
    blob = await jpegBlobPromise;
  } catch (err) {
    alert('No se pudo generar la imagen: ' + err.message);
    return;
  }

  if (copiadoAlPortapapeles) {
    alert('Se copió la imagen al portapapeles. Pegala (Ctrl+V) en el chat de WhatsApp donde la quieras mandar.');
    return;
  }

  const archivo = new File([blob], `${prefijoArchivo}-${Date.now()}.jpg`, { type: 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: 'Ticket', text: 'Te envío el ticket.' });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // el usuario canceló el selector, no hacer nada más
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = archivo.name;
  a.click();
  URL.revokeObjectURL(url);
  alert('Se descargó la imagen. Adjuntala a mano en WhatsApp (clip 📎 → Galería/Archivo → elegí el archivo recién descargado).');
}

// El portapapeles del navegador solo acepta PNG, y el ticket se genera en JPEG
// para que pese menos al descargarlo; esta función convierte on-the-fly.
function convertirAPng(blobJpeg) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      canvas.getContext('2d').drawImage(img, 0, 0);
      canvas.toBlob((blobPng) => (blobPng ? resolve(blobPng) : reject(new Error('No se pudo convertir a PNG'))), 'image/png');
    };
    img.onerror = () => reject(new Error('No se pudo cargar la imagen del ticket'));
    img.src = URL.createObjectURL(blobJpeg);
  });
}

// Copia al portapapeles lo que se esté mostrando en pantalla (térmico o A4),
// sin pasar por WhatsApp — para pegarlo con Ctrl+V donde se necesite (Word,
// mail, etc.). Si el navegador no permite portapapeles (sin HTTPS), descarga
// la imagen como último recurso.
async function copiarImagenTicket() {
  const elA4 = document.getElementById('ticketA4Contenido');
  const elId = elA4 && elA4.style.display !== 'none' && elA4.innerHTML ? 'ticketA4Contenido' : 'ticketContenido';

  // Mismo truco que en enviarImagenPorWhatsapp: se le pasa a ClipboardItem
  // la promesa de la imagen (no la imagen ya resuelta), para que
  // clipboard.write() quede llamado ya mismo, todavía dentro del gesto del
  // usuario, y no lo rechace el navegador por haber tardado en generarla.
  const jpegBlobPromise = generarBlobJpeg(elId);

  let copiado = false;
  if (window.isSecureContext && navigator.clipboard && window.ClipboardItem) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': jpegBlobPromise.then((blob) => convertirAPng(blob)) }),
      ]);
      copiado = true;
    } catch (err) {
      copiado = false;
    }
  }

  let blob;
  try {
    blob = await jpegBlobPromise;
  } catch (err) {
    alert('No se pudo generar la imagen: ' + err.message);
    return;
  }

  if (copiado) {
    alert('Imagen copiada. Pegala donde quieras con Ctrl+V.');
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ticket-${Date.now()}.jpg`;
  a.click();
  URL.revokeObjectURL(url);
  alert('No se pudo copiar la imagen al portapapeles. Se descargó en su lugar.');
}

// ============================================================
// PENDIENTES
// ============================================================
async function cargarPendientes() {
  const [pendientes, enviadas] = await Promise.all([
    fetch('/api/ventas?estado=pendiente').then((r) => r.json()),
    fetch('/api/ventas?estado=enviada_caja').then((r) => r.json()),
  ]);
  const rows = [...enviadas, ...pendientes];
  const tbody = document.getElementById('pendientesBody');
  tbody.innerHTML = '';
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="small">No hay ventas pendientes.</td></tr>';
    return;
  }
  rows.forEach((v) => {
    const tr = document.createElement('tr');
    const hora = new Date(v.creado_en).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    const estado =
      v.estado === 'enviada_caja'
        ? '<span class="status s-warn">Esperando caja</span>'
        : '<span class="status s-blue">Guardada</span>';
    const acciones =
      session.rol === 'VENTA'
        ? `<button class="btn primary" onclick="verPendiente(${v.id})">Ver</button>`
        : `<button class="btn light" onclick="abrirPendienteParaEditar(${v.id})">Abrir</button>
           <button class="btn primary" onclick="facturarPendiente(${v.id})">Facturar</button>`;
    tr.innerHTML = `
      <td>${v.numero}</td>
      <td>${v.estado === 'enviada_caja' ? 'Recibida por LAN' : 'Guardada local'}</td>
      <td>${v.terminal_origen}</td>
      <td>${hora}</td>
      <td>${v.cliente_nombre || 'Consumidor Final'}</td>
      <td>$ ${money.format(v.total)}</td>
      <td>${estado}</td>
      <td>${acciones}</td>
    `;
    tbody.appendChild(tr);
  });
}
async function verPendiente(id) {
  const venta = await (await fetch(`/api/ventas/${id}`)).json();
  alert(`Venta N° ${venta.numero} — $ ${money.format(venta.total)} — ${venta.estado === 'enviada_caja' ? 'esperando que Caja la cobre.' : 'guardada.'}`);
}
async function facturarPendiente(id) {
  const venta = await (await fetch(`/api/ventas/${id}`)).json();
  abrirCobro(venta.id, venta.total);
}
async function abrirPendienteParaEditar(id) {
  const venta = await (await fetch(`/api/ventas/${id}`)).json();
  limpiarCarrito();
  ventaPendienteIdEnCurso = id;
  if (venta.cliente) {
    clienteVentaActual = venta.cliente;
    document.getElementById('ventaClienteNombre').textContent = venta.cliente.nombre;
    actualizarComprobanteYCondicionSegunCliente();
  }
  actualizarDatosClienteVenta();
  await cargarLineasVentaEnCarrito(venta);
  renderVenta();
  document.getElementById('presupuestoOrigenAviso').textContent =
    `Editando la venta N° ${venta.numero}${venta.estado === 'enviada_caja' ? ' (enviada por LAN)' : ''}. Los cambios se guardan sobre la misma venta.`;
  showScreen('venta');
}

// Pone en el carrito las líneas de una venta guardada (y su descuento
// general) tal como quedaron, para poder modificarlas.
async function cargarLineasVentaEnCarrito(venta) {
  for (const it of venta.items) {
    if (it.producto_id) {
      const producto = await (await fetch(`/api/productos/${it.producto_id}`)).json();
      // Se restaura tal cual quedó guardada la línea (incluida la pila
      // elegida, si la había) sin volver a preguntar — la pregunta es solo
      // al agregar el producto por primera vez.
      agregarProductoACarritoInterno(producto, undefined, null);
      const linea = carritoVenta[carritoVenta.length - 1];
      linea.descripcion = it.descripcion;
      linea.cantidad = it.cantidad;
      linea.cerrajero_id = it.cerrajero_id || null;
      linea.pila_producto_id = it.pila_producto_id || null;
      const bruto = it.precio_unitario * it.cantidad;
      linea.descuento_pct = bruto > 0 && it.descuento ? (Number(it.descuento) / bruto) * 100 : 0;
      if (linea.es_servicio) {
        linea.monto_mano_obra = it.monto_mano_obra || 0;
        linea.tipo_precio = ['final', 'debito', 'efectivo'].includes(it.tipo_precio) ? it.tipo_precio : 'manual';
        linea.precio_unitario = it.precio_unitario;
      } else if (linea.precio_unico) {
        linea.precio_unitario = it.precio_unitario;
        linea.precios = { final: it.precio_unitario, debito: it.precio_unitario, efectivo: it.precio_unitario };
        linea.tipo_precio = 'final';
      } else {
        // Reconstruye los 3 precios (con la pila ya sumada, si la línea
        // llevó una) para que los botones F/D/E sigan andando bien.
        const pilaFinal = Number(it.pila_precio_final) || 0;
        const pilaDebito = Number(it.pila_precio_debito) || 0;
        const pilaEfectivo = Number(it.pila_precio_efectivo) || 0;
        linea.precios = {
          final: (Number(producto.precio_final) || 0) + pilaFinal,
          debito: (Number(producto.precio_debito) || 0) + pilaDebito,
          efectivo: (Number(producto.precio_efectivo) || 0) + pilaEfectivo,
        };
        linea.precio_unitario = it.precio_unitario;
        linea.tipo_precio = it.tipo_precio || 'manual';
        linea.descuento_debito_pct = Number(producto.descuento_debito) || 0;
        linea.descuento_efectivo_pct = Number(producto.descuento_efectivo) || 0;
      }
    } else {
      carritoVenta.push({
        producto_id: null,
        descripcion: it.descripcion,
        cantidad: it.cantidad,
        es_servicio: false,
        precios: { final: it.precio_unitario, debito: it.precio_unitario, efectivo: it.precio_unitario },
        precio_unitario: it.precio_unitario,
        tipo_precio: 'manual',
        descuento_pct: 0,
        cerrajero_id: it.cerrajero_id || null,
      });
    }
  }
  const pctGeneral = venta.subtotal > 0 ? (Number(venta.descuento_general) / venta.subtotal) * 100 : 0;
  document.getElementById('ventaDescuentoGeneral').value = Math.round(pctGeneral * 100) / 100;
}

// ============================================================
// VENTAS — historial
// ============================================================
// Se busca a medida que se escribe: si la respuesta de una búsqueda vieja
// llega después que la última, se descarta.
let ventasPedidoActual = 0;
async function cargarVentasHistorial() {
  const pedido = ++ventasPedidoActual;
  const params = new URLSearchParams();
  const desde = document.getElementById('ventasDesde').value;
  const hasta = document.getElementById('ventasHasta').value;
  const numero = document.getElementById('ventasNumero').value.trim();
  const cliente = document.getElementById('ventasCliente').value.trim();
  const cerrajero_id = document.getElementById('ventasCerrajero').value;
  const patente = document.getElementById('ventasPatente').value.trim();
  const dni = document.getElementById('ventasDni').value.trim();
  const codigo = document.getElementById('ventasCodigo').value.trim();
  if (desde) params.set('fecha_desde', desde);
  if (hasta) params.set('fecha_hasta', hasta);
  if (numero) params.set('numero', numero);
  if (cliente) params.set('cliente', cliente);
  if (cerrajero_id) params.set('cerrajero_id', cerrajero_id);
  if (patente) params.set('patente', patente);
  if (dni) params.set('dni', dni);
  if (codigo) params.set('codigo', codigo);
  if (configCache.mostrar_anuladas_ventas) params.set('incluir_anuladas', '1');

  const [rows, totales] = await Promise.all([
    fetch('/api/ventas?' + params.toString()).then((r) => r.json()),
    fetch('/api/ventas/total?' + params.toString()).then((r) => r.json()),
  ]);
  if (pedido !== ventasPedidoActual) return;
  renderResumenCodigoVentas(codigo, totales.codigo, rows.length);
  document.getElementById('ventasTotalFacturado').textContent =
    `Total facturado: $ ${money.format(totales.total)} (${totales.cantidad} venta${totales.cantidad === 1 ? '' : 's'})`;

  const tbody = document.getElementById('ventasBody');
  tbody.innerHTML = '';
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="small">Sin resultados.</td></tr>';
    return;
  }
  rows.forEach((v) => tbody.appendChild(filaVentaHistorial(v)));
}
// Buscando por código: cuánto se vendió de ese código, aparte del total de
// los tickets (que puede incluir otras cosas).
function renderResumenCodigoVentas(codigo, r, listadas) {
  const caja = document.getElementById('ventasCodigoResumen');
  document.getElementById('ventasThTotal').textContent = codigo ? 'Total del ticket' : 'Total';
  document.getElementById('ventasTotalFacturado').style.display = codigo ? 'none' : 'inline-block';
  caja.style.display = codigo ? '' : 'none';
  if (!codigo || !r) return;
  if (!r.producto) {
    caja.innerHTML = `No hay ningún producto con el código <b>${escapeHtml(codigo)}</b>.`;
    return;
  }
  const unidades = Number(r.unidades).toLocaleString('es-AR', { maximumFractionDigits: 2 });
  caja.innerHTML =
    `Con el código <b>${escapeHtml(r.producto.codigo)}</b> (${escapeHtml(r.producto.descripcion)}) se vendió ` +
    `<b>${moneyStr(r.importe)}</b>: ${unidades} ${Number(r.unidades) === 1 ? 'unidad' : 'unidades'} en ${r.ventas} ${r.ventas === 1 ? 'venta' : 'ventas'}.` +
    (listadas >= 300 ? ' Abajo se ven las últimas 300: para verlas todas, elegí fechas o descargá el Excel.' : '');
}
function filaVentaHistorial(v) {
  // El puesto VENTA solo puede consultar el historial (buscar un ticket),
  // no facturar, anular ni borrar ventas — eso queda para CAJA/ADMIN.
  const esSoloConsulta = session.rol === 'VENTA';
  const tr = document.createElement('tr');
  // Muestra la hora en que se COBRÓ, no en que se creó el registro (puede
  // haber quedado como pendiente/enviada a caja mucho antes) — si todavía
  // no se cobró (sin cobrado_en), se muestra la de creación como mejor dato.
  const hora = new Date(v.cobrado_en || v.creado_en).toLocaleString('es-AR');
  const estadoCls = v.estado === 'cobrada' ? 's-ok' : v.estado === 'anulada' ? 's-bad' : 's-warn';
  const puedeFacturar = v.estado === 'cobrada' && v.tipo_comprobante === 'Eventual';
  const botonFacturar = puedeFacturar && !esSoloConsulta
    ? `<button class="btn green" onclick='abrirFacturarVenta(${v.id}, ${JSON.stringify(v.cliente_nombre || null)}, ${v.cliente_id || 'null'})'>Facturar</button>`
    : '';
  // Igual que en posBerry: una venta a Cuenta Corriente se marca en rojo
  // mientras el cliente no la termine de pagar, y en verde una vez saldada.
  let formaPagoCelda = v.forma_pago || '—';
  if (v.estado === 'cobrada' && v.forma_pago === 'Cuenta Corriente') {
    const saldada = Number(v.cta_cte_saldo_pendiente) <= 0;
    formaPagoCelda = `<span class="status ${saldada ? 's-ok' : 's-bad'}" title="${saldada ? 'Cta. Cte. saldada' : 'Cta. Cte. pendiente de cobro'}">Cta. Cte. ${saldada ? '✓' : `($ ${money.format(v.cta_cte_saldo_pendiente)})`}</span>`;
  }
  const botonBorrar = v.estado === 'anulada' && !esSoloConsulta
    ? `<button class="btn light" onclick="borrarVentaDefinitivo(${v.id})">🗑️ Borrar</button>`
    : '';
  const botonDeshacerAnulacion = v.estado === 'anulada' && !v.nc_cae && !esSoloConsulta
    ? `<button class="btn light" onclick="desanularVenta(${v.id})">↩️ Deshacer anulación</button>`
    : '';
  // Solo si la venta tiene una factura electrónica real (CAE) y todavía no
  // se le emitió la nota de crédito. Es independiente de anular.
  const botonNotaCredito = v.cae && !v.nc_cae && !esSoloConsulta
    ? `<button class="btn light" onclick="notaCreditoVenta(${v.id})" title="Emite en ARCA la nota de crédito que compensa esta factura">🧾 Nota de crédito</button>`
    : '';
  // Abreviada con "..." y puntos suspensivos por CSS (celda angosta), con el
  // texto completo en el title para verlo pasando el mouse por encima.
  // Buscando por código se ve entero, y solo lo que salió con ese código.
  const descripcionCelda = v.lineas_codigo
    ? v.lineas_codigo
        .map((l) => `<div>${escapeHtml(l.descripcion)} <span class="small">× ${Number(l.cantidad).toLocaleString('es-AR')}</span> — <b>${moneyStr(l.importe)}</b></div>`)
        .join('')
    : v.descripcion_items
    ? `<span class="celda-abreviada" title="${escapeHtml(v.descripcion_items)}">${escapeHtml(v.descripcion_items)}</span>`
    : '—';
  tr.innerHTML = `
    <td>${v.numero}</td><td>${hora}</td><td>${v.cliente_nombre || 'Consumidor Final'}</td>
    <td>${descripcionCelda}</td>
    <td>${v.tipo_comprobante}</td><td>${formaPagoCelda}</td><td>$ ${money.format(v.total)}</td>
    <td><span class="status ${estadoCls}">${v.estado}</span></td>
    <td><button class="btn light" onclick="verDetalleVenta(${v.id})">Ver detalle</button> ${botonFacturar} ${botonNotaCredito} ${botonDeshacerAnulacion} ${botonBorrar}</td>
  `;
  return tr;
}

// ============================================================
// FACTURAR UNA VENTA "EVENTUAL" YA COBRADA (si ARCA falló en el momento del
// cobro, o si directamente se cobró sin facturar y después se decide hacerlo)
// ============================================================
let facturarClienteElegidoId = null;

function abrirFacturarVenta(id, clienteNombreActual, clienteIdActual) {
  document.getElementById('facturarVentaId').value = id;
  document.getElementById('facturarTipoComprobante').value = 'Factura B';
  document.getElementById('facturarClienteBuscar').value = '';
  document.getElementById('facturarClienteResultados').style.display = 'none';
  facturarClienteElegidoId = clienteIdActual || null;
  document.getElementById('facturarClienteElegido').textContent = clienteNombreActual
    ? `Cliente: ${clienteNombreActual}`
    : 'Sin cliente asignado — se factura a Consumidor Final, o buscá uno abajo.';
  document.getElementById('facturarVentaModal').classList.add('open');
}

function closeFacturarVenta() {
  document.getElementById('facturarVentaModal').classList.remove('open');
}

async function buscarClienteFacturar() {
  const q = document.getElementById('facturarClienteBuscar').value.trim();
  const cont = document.getElementById('facturarClienteResultados');
  if (!q) {
    cont.style.display = 'none';
    return;
  }
  const res = await fetch('/api/clientes?q=' + encodeURIComponent(q));
  const rows = await res.json();
  cont.innerHTML =
    rows
      .slice(0, 15)
      .map(
        (c) =>
          `<div class="search-result-item" onclick='elegirClienteFacturar(${c.id}, ${JSON.stringify(c.nombre)})'>${c.nombre}${c.cuit ? ' — CUIT ' + c.cuit : ''}</div>`
      )
      .join('') || '<div class="search-result-item">Sin resultados.</div>';
  cont.style.display = 'block';
}

function elegirClienteFacturar(id, nombre) {
  facturarClienteElegidoId = id;
  document.getElementById('facturarClienteElegido').textContent = `Cliente: ${nombre}`;
  document.getElementById('facturarClienteResultados').style.display = 'none';
  document.getElementById('facturarClienteBuscar').value = '';
}

// Abre la venta Eventual en la pantalla de Venta para cambiarle precios o
// productos antes de facturarla. Se cobra como una venta nueva (con el
// comprobante y el cliente elegidos acá); al cobrarla, el server anula la
// original sola (devuelve el stock, saca de la caja lo cobrado y revierte
// la cuenta corriente), así la caja queda con la diferencia nomás.
async function pasarAFacturaConCambios() {
  const id = Number(document.getElementById('facturarVentaId').value);
  const tipo = document.getElementById('facturarTipoComprobante').value;
  const venta = await (await fetch(`/api/ventas/${id}`)).json();
  const clienteId = facturarClienteElegidoId || venta.cliente_id;
  const cliente = clienteId ? await (await fetch(`/api/clientes/${clienteId}`)).json() : null;
  closeFacturarVenta();
  limpiarCarrito();
  ventaReemplazoOrigen = { id: venta.id, numero: venta.numero };
  if (cliente && cliente.id) {
    clienteVentaActual = cliente;
    document.getElementById('ventaClienteNombre').textContent = cliente.nombre;
    actualizarComprobanteYCondicionSegunCliente();
  }
  actualizarDatosClienteVenta();
  await cargarLineasVentaEnCarrito(venta);
  document.getElementById('ventaTipoComprobante').value = tipo;
  renderVenta();
  document.getElementById('presupuestoOrigenAviso').textContent =
    `Pasando a ${tipo} la venta N° ${venta.numero}: cambiá lo que necesites y cobrala por el total nuevo, como si fuera una venta normal. ` +
    `Al cobrarla, la venta N° ${venta.numero} se anula sola (vuelve el stock y se saca de la caja lo que se había cobrado), así en la caja queda solo la diferencia.`;
  showScreen('venta');
}

// Corregir una venta ya cobrada: se abre en la pantalla de Venta con todo lo
// que tenía (cliente, comprobante, líneas) para cambiar lo que haga falta, y
// se cobra de nuevo por el total nuevo. Al cobrarla, el server anula la
// original sola y la venta corregida queda con la fecha de la original. Si
// era una factura, se queda con la misma factura: por eso el total, el tipo
// y el cliente no pueden cambiar (ARCA solo conoce eso, no los productos).
// Devuelve true si se abrió la venta para corregir (false si se canceló).
async function modificarVentaCobrada(id) {
  const venta = await (await fetch(`/api/ventas/${id}`)).json();
  if (venta.estado !== 'cobrada') {
    alert('Solo se puede modificar una venta cobrada.');
    return false;
  }
  const esFactura = !!venta.cae;
  const aviso = esFactura
    ? `La venta N° ${venta.numero} es la ${venta.tipo_comprobante} ${venta.numero_comprobante}.\n\n` +
      `Se pueden corregir códigos, descripciones o cerrajeros, pero el TOTAL ($ ${money.format(venta.total)}) y el cliente tienen que quedar iguales: ` +
      'ARCA ya tiene esa factura con ese total. Para cambiar el total hay que hacerle una Nota de Crédito.\n\n¿Abrirla para corregir?'
    : `Se abre la venta N° ${venta.numero} en la pantalla de Venta para que la corrijas.\n\n` +
      'Cuando la cobres de nuevo (por el total nuevo, como una venta normal), la original se anula sola: vuelve el stock y se saca de la caja lo que se había cobrado.\n\n¿Seguir?';
  if (!confirm(aviso)) return false;
  if (carritoVenta.length && !confirm('Hay una venta cargada en la pantalla de Venta. Si seguís, se pierde. ¿Seguir?')) return false;
  limpiarCarrito();
  ventaReemplazoOrigen = { id: venta.id, numero: venta.numero };
  if (venta.cliente) {
    clienteVentaActual = venta.cliente;
    document.getElementById('ventaClienteNombre').textContent = venta.cliente.nombre;
    actualizarComprobanteYCondicionSegunCliente();
  }
  actualizarDatosClienteVenta();
  await cargarLineasVentaEnCarrito(venta);
  document.getElementById('ventaTipoComprobante').value = venta.tipo_comprobante;
  renderVenta();
  document.getElementById('presupuestoOrigenAviso').textContent = esFactura
    ? `Corrigiendo la venta N° ${venta.numero} (${venta.tipo_comprobante} ${venta.numero_comprobante}): cambiá códigos, descripciones o cerrajeros y cobrala de nuevo. ` +
      `El total tiene que seguir siendo $ ${money.format(venta.total)} y la factura queda la misma. La original se anula sola al cobrar.`
    : `Corrigiendo la venta N° ${venta.numero}: cambiá lo que necesites y cobrala de nuevo por el total nuevo, como una venta normal. ` +
      `Al cobrarla, la venta N° ${venta.numero} se anula sola (vuelve el stock y se saca de la caja lo que se había cobrado), así en la caja queda solo la diferencia.`;
  showScreen('venta');
  return true;
}

// Botón "Modificar" dentro de "Ver detalle": cierra el detalle solo si se
// abrió la venta para corregir.
async function modificarVentaDesdeDetalle() {
  if (!ventaDetalleActual) return;
  if (await modificarVentaCobrada(ventaDetalleActual.id)) {
    document.getElementById('detalleVentaModal').classList.remove('open');
  }
}

async function confirmarFacturarVenta() {
  const id = document.getElementById('facturarVentaId').value;
  const tipo_comprobante = document.getElementById('facturarTipoComprobante').value;
  const res = await fetch(`/api/ventas/${id}/facturar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tipo_comprobante, cliente_id: facturarClienteElegidoId }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error CAE: no se pudo facturar. ' + data.error);
    return;
  }
  closeFacturarVenta();
  cargarVentasHistorial();
  alert(`Factura emitida: ${data.numero_comprobante} — CAE ${data.cae}`);
}
document.getElementById('facturarClienteBuscar').addEventListener('input', buscarClienteFacturar);
document.getElementById('btnBuscarVentas').addEventListener('click', cargarVentasHistorial);
['ventasDesde', 'ventasHasta', 'ventasCerrajero'].forEach((id) =>
  document.getElementById(id).addEventListener('change', cargarVentasHistorial)
);
['ventasNumero', 'ventasCodigo', 'ventasCliente', 'ventasPatente'].forEach((id) =>
  document.getElementById(id).addEventListener('input', cargarVentasHistorial)
);

function descargarExcelVentas() {
  const desde = document.getElementById('ventasDesde').value;
  const hasta = document.getElementById('ventasHasta').value;
  const cerrajero_id = document.getElementById('ventasCerrajero').value;
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  if (cerrajero_id) params.set('cerrajero_id', cerrajero_id);
  const codigo = document.getElementById('ventasCodigo').value.trim();
  if (codigo) params.set('codigo', codigo);
  window.open('/api/ventas/exportar?' + params.toString(), '_blank');
}

let ventaDetalleActual = null;
async function verDetalleVenta(id) {
  const venta = await (await fetch(`/api/ventas/${id}`)).json();
  ventaDetalleActual = venta;
  const esSoloConsulta = session.rol === 'VENTA';
  document.getElementById('detalleVentaTitulo').textContent = `Venta N° ${venta.numero}`;
  const filasItems = venta.items
    .map((it) => {
      const cerrajeroCelda =
        (esSoloConsulta
          ? it.cerrajero_nombre || (cerrajerosCache.find((c) => c.id === it.cerrajero_id) || {}).nombre || 'Sin asignar'
          : `<select onchange="cambiarCerrajeroItemDetalle(${it.id}, this.value)">${opcionesCerrajero(it.cerrajero_id)}</select>`) +
        textoModificado(it.cerrajero_modificado_en, it.cerrajero_anterior);
      return `
    <tr>
      <td>${it.producto_codigo || '—'}</td><td>${it.cantidad}</td><td>${it.descripcion}</td>
      <td>${cerrajeroCelda}</td>
      <td>$ ${money.format(it.precio_unitario)}</td><td>$ ${money.format(it.precio_unitario * it.cantidad - (it.descuento || 0))}</td>
    </tr>`;
    })
    .join('');
  const pagosTxt = venta.pagos.map((p) => `${p.forma_pago}${p.marca ? ' (' + p.marca + ')' : ''}: $ ${money.format(p.monto)}`).join(', ') || '—';
  const motivoAnulacionHtml =
    venta.estado === 'anulada'
      ? `<p class="text-red"><b>Motivo de anulación:</b> ${venta.motivo_anulacion || '(sin motivo cargado)'}</p>`
      : '';
  const facturaHtml =
    (venta.cae ? `<p><b>Factura:</b> ${venta.numero_comprobante} &nbsp; <b>CAE:</b> ${venta.cae}</p>` : '') +
    (venta.reemplaza_venta_numero ? `<p><b>Reemplaza a la venta N° ${venta.reemplaza_venta_numero}</b> (se corrigió o se pasó a factura; esa quedó anulada).</p>` : '');
  const notaCreditoHtml = venta.nc_cae
    ? `<p class="text-red"><b>Nota de crédito emitida:</b> ${venta.nc_numero_comprobante} &nbsp; <b>CAE:</b> ${venta.nc_cae} &nbsp; (${new Date(venta.nc_emitida_en).toLocaleDateString('es-AR')}) — esta factura quedó compensada ante ARCA.</p>`
    : '';
  // La forma de pago se corrige en Eventual y en Factura A/B. En las
  // facturas el cambio es solo interno (caja): ARCA no recibe la forma de
  // pago, así que no hay nada que informar.
  const puedeCambiarPago = !esSoloConsulta && venta.estado === 'cobrada' && !venta.nc_cae;
  document.getElementById('detalleVentaContenido').innerHTML = `
    <p><b>Cliente:</b> ${venta.cliente ? venta.cliente.nombre : 'Consumidor Final'} &nbsp; <b>Estado:</b> ${venta.estado} &nbsp; <b>Comprobante:</b> ${venta.tipo_comprobante}</p>
    ${facturaHtml}
    ${notaCreditoHtml}
    ${motivoAnulacionHtml}
    <div class="table-wrap"><table class="tabla-venta-detalle"><thead><tr><th>Código</th><th>Cant.</th><th>Descripción</th><th>Cerrajero</th><th>Precio</th><th>Subtotal</th></tr></thead><tbody>${filasItems}</tbody></table></div>
    <p style="margin-top:10px"><b>Pagos:</b> ${pagosTxt}</p>
    ${puedeCambiarPago ? '<div id="detPagoEditor"></div>' : ''}
    <p><b>Total: $ ${money.format(venta.total)}</b></p>
  `;
  if (puedeCambiarPago) {
    detPagoFilas = venta.pagos.map((p) => ({ forma_pago: p.forma_pago, marca: p.marca || '', monto: p.monto }));
    renderDetPagoEditor();
  }
  document.getElementById('btnModificarVenta').style.display = venta.estado === 'cobrada' && !esSoloConsulta ? 'inline-block' : 'none';
  document.getElementById('btnAnularVenta').style.display = venta.estado === 'anulada' || esSoloConsulta ? 'none' : 'inline-block';
  document.getElementById('btnDesanularVenta').style.display = venta.estado === 'anulada' && !venta.nc_cae && !esSoloConsulta ? 'inline-block' : 'none';
  document.getElementById('btnNotaCreditoVenta').style.display = venta.cae && !venta.nc_cae && !esSoloConsulta ? 'inline-block' : 'none';
  document.getElementById('detalleVentaModal').classList.add('open');
}
function closeDetalleVenta() {
  document.getElementById('detalleVentaModal').classList.remove('open');
  cargarVentasHistorial();
}
// "modificado el 21/12/2026 10:35 (antes: RAMON)" debajo del cerrajero de
// una línea, si se cambió en "Ver detalle".
function textoModificado(fecha, antes) {
  if (!fecha) return '';
  const cuando = new Date(String(fecha).replace(' ', 'T')).toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `<div class="small" style="color:var(--muted);margin-top:2px">modificado el ${escapeHtml(cuando)}${antes ? ` (antes: ${escapeHtml(antes)})` : ''}</div>`;
}

async function cambiarCerrajeroItemDetalle(itemId, cerrajeroId) {
  const res = await fetch(`/api/ventas/items/${itemId}/cerrajero`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cerrajero_id: cerrajeroId || null }),
  });
  if (!res.ok) {
    alert('No se pudo cambiar el cerrajero.');
    return;
  }
  // Se vuelve a mostrar el detalle para que se vea "modificado el ...".
  if (ventaDetalleActual) verDetalleVenta(ventaDetalleActual.id);
}
// Editor de forma de pago dentro del detalle de venta (solo Eventual).
// Variables propias (detPago*) para no pisar las del cobro en curso
// (filasCombinado, ventaEnCobroTotal).
const FORMAS_PAGO_DETALLE = ['Efectivo', 'Débito', 'Crédito', 'Transferencia', 'Transferencia Urgencia', 'QR', 'Cheque', 'Canje', 'Cuenta Corriente'];
let detPagoFilas = [];
function renderDetPagoEditor() {
  const cont = document.getElementById('detPagoEditor');
  if (!cont) return;
  const filasHtml = detPagoFilas
    .map(
      (f, i) => `
      <div class="combinado-row">
        <div class="field"><label>Forma</label>
          <select onchange="detPagoFilas[${i}].forma_pago=this.value">
            ${FORMAS_PAGO_DETALLE.map((fp) => `<option value="${fp}" ${fp === f.forma_pago ? 'selected' : ''}>${fp}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Marca (opcional)</label><input value="${escapeHtml(f.marca || '')}" onchange="detPagoFilas[${i}].marca=this.value"></div>
        <div class="field"><label>Monto</label><input type="number" step="any" value="${f.monto}" oninput="detPagoFilas[${i}].monto=Number(this.value)||0;renderDetPagoRestante()"></div>
        ${detPagoFilas.length > 1 ? `<button class="btn light" onclick="quitarFilaDetPago(${i})">🗑</button>` : ''}
      </div>`
    )
    .join('');
  cont.innerHTML = `
    <details style="margin:6px 0 10px">
      <summary style="cursor:pointer"><b>Cambiar forma de pago</b></summary>
      <div style="margin-top:8px">
        ${filasHtml}
        ${ventaDetalleActual && ventaDetalleActual.cae ? '<div class="notice" style="margin-bottom:8px">Es una factura: el cambio queda solo en el sistema (caja). En ARCA la factura no cambia.</div>' : ''}
        <button class="btn light" onclick="agregarFilaDetPago()">+ Agregar forma de pago</button>
        <div class="notice" style="margin-top:8px">Restante a asignar: $ <b id="detPagoRestante">0</b></div>
        <button class="btn primary" style="margin-top:8px" onclick="guardarFormaPagoDetalle()">Guardar forma de pago</button>
      </div>
    </details>`;
  renderDetPagoRestante();
}
function renderDetPagoRestante() {
  const el = document.getElementById('detPagoRestante');
  if (!el || !ventaDetalleActual) return;
  const asignado = detPagoFilas.reduce((a, f) => a + (Number(f.monto) || 0), 0);
  el.textContent = money.format(ventaDetalleActual.total - asignado);
}
function agregarFilaDetPago() {
  const asignado = detPagoFilas.reduce((a, f) => a + (Number(f.monto) || 0), 0);
  detPagoFilas.push({ forma_pago: 'Efectivo', marca: '', monto: Math.max(0, ventaDetalleActual.total - asignado) });
  renderDetPagoEditor();
  document.querySelector('#detPagoEditor details').open = true;
}
function quitarFilaDetPago(i) {
  detPagoFilas.splice(i, 1);
  renderDetPagoEditor();
  document.querySelector('#detPagoEditor details').open = true;
}
async function guardarFormaPagoDetalle() {
  if (!ventaDetalleActual) return;
  const resumen = detPagoFilas.map((f) => `${f.forma_pago}: $ ${money.format(f.monto)}`).join(', ');
  if (!confirm(`¿Cambiar la forma de pago de la venta N° ${ventaDetalleActual.numero} a: ${resumen}?\n\nEn la caja se descuenta lo cobrado antes y se ingresa con la forma nueva.${ventaDetalleActual.cae ? '\n\nEs una factura: el cambio queda solo en el sistema, en ARCA no se modifica.' : ''}`)) return;
  const res = await fetch(`/api/ventas/${ventaDetalleActual.id}/pagos`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pagos: detPagoFilas, usuario_id: session.id, terminal: session.rol }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  alert('Listo, se cambió la forma de pago.');
  verDetalleVenta(ventaDetalleActual.id);
}

async function anularVentaUI() {
  if (!ventaDetalleActual) return;
  const motivo = prompt('Motivo de la anulación (opcional):') || '';
  const res = await fetch(`/api/ventas/${ventaDetalleActual.id}/anular`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ motivo, usuario_id: session.id, terminal: session.rol }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  alert('Venta anulada. El stock se repuso automáticamente.');
  closeDetalleVenta();
}

// Deshace una anulación hecha por error: si la venta ya estaba cobrada
// antes de anularla, vuelve a descontar el stock, vuelve a generar el
// ingreso en caja y, si tenía pago por Cuenta Corriente, vuelve a sumar
// esa deuda — como si nunca se hubiera anulado. Si nunca llegó a
// cobrarse, simplemente vuelve a quedar pendiente.
async function desanularVenta(id) {
  if (!confirm('¿Deshacer la anulación de esta venta? Si estaba cobrada, se vuelve a descontar el stock, se vuelve a generar el ingreso en caja y, si tenía Cuenta Corriente, se vuelve a sumar esa deuda.')) return;
  const res = await fetch(`/api/ventas/${id}/desanular`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario_id: session.id, terminal: session.rol }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  alert('Listo, se deshizo la anulación.');
  cargarVentasHistorial();
}
async function desanularVentaUI() {
  if (!ventaDetalleActual) return;
  await desanularVenta(ventaDetalleActual.id);
  closeDetalleVenta();
}
// Nota de crédito electrónica que compensa la factura A/B de una venta, y
// además la anula (stock, caja por forma de pago y cuenta corriente) si
// todavía no estaba anulada. Emite un comprobante real e irreversible, por
// eso la confirmación es explícita.
async function notaCreditoVenta(id) {
  if (
    !confirm(
      '¿Emitir la NOTA DE CRÉDITO en ARCA para esta factura?\n\n' +
        'Es un comprobante fiscal REAL e irreversible, por el total de la factura.\n\n' +
        'Además la venta queda anulada: vuelve el stock, se descuenta de la caja lo cobrado con la misma forma de pago (efectivo, transferencia, etc.) y, si fue a cuenta corriente, se le baja la deuda al cliente. Si la venta ya estaba anulada, eso ya se hizo y solo se emite el comprobante.'
    )
  )
    return;
  const res = await fetch(`/api/ventas/${id}/nota-credito`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario_id: session.id, terminal: session.rol }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  alert(`Nota de crédito emitida: ${data.nc_numero_comprobante} — CAE ${data.nc_cae}\nLa venta quedó anulada (stock, caja y cuenta corriente al día).`);
  cargarVentasHistorial();
}
async function notaCreditoVentaUI() {
  if (!ventaDetalleActual) return;
  await notaCreditoVenta(ventaDetalleActual.id);
  verDetalleVenta(ventaDetalleActual.id);
}
async function borrarVentaDefinitivo(id) {
  if (!confirm('¿Borrar esta venta anulada para siempre? No se puede deshacer.')) return;
  const res = await fetch(`/api/ventas/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json();
    alert('Error: ' + data.error);
    return;
  }
  cargarVentasHistorial();
}
function imprimirVentaDesdeDetalle() {
  if (ventaDetalleActual) mostrarTicket(ventaDetalleActual);
}
function descargarPdfVentaDesdeDetalle() {
  if (ventaDetalleActual) descargarPdfDocumentoA4('venta', ventaDetalleActual);
}
function whatsappVentaDesdeDetalle() {
  if (ventaDetalleActual) enviarPorWhatsapp('venta', ventaDetalleActual);
}

// ============================================================
// PRESUPUESTOS
// ============================================================
async function guardarComoPresupuesto() {
  if (!carritoVenta.length) {
    alert('Agregá al menos un producto.');
    return;
  }
  const payload = {
    cliente_id: clienteVentaActual ? clienteVentaActual.id : null,
    vigencia_dias: Number(document.getElementById('presupuestoVigencia').value) || 15,
    modo_precio: document.getElementById('presupuestoModoPrecio').value || 'todos',
    mostrar_precio_unitario: document.getElementById('presupuestoMostrarPrecioUnitario').value === '1',
    usuario_id: session.id,
    items: itemsParaApi(),
  };
  const res = await fetch('/api/presupuestos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (!res.ok) {
    alert('Error: ' + data.error);
    return;
  }
  limpiarCarrito();
  mostrarTicketPresupuesto(data);
}

async function cargarPresupuestos() {
  document.getElementById('presupuestoDetalleCard').style.display = 'none';
  const estado = document.getElementById('presupuestosEstado').value;
  const cliente = document.getElementById('presupuestosCliente').value.trim();
  const dni = document.getElementById('presupuestosDni').value.trim();
  const codigo_cliente = document.getElementById('presupuestosCodigoCliente').value.trim();
  const params = new URLSearchParams();
  if (estado) params.set('estado', estado);
  if (cliente) params.set('cliente', cliente);
  if (dni) params.set('dni', dni);
  if (codigo_cliente) params.set('codigo_cliente', codigo_cliente);
  const res = await fetch('/api/presupuestos' + (params.toString() ? '?' + params.toString() : ''));
  const rows = await res.json();
  const tbody = document.getElementById('presupuestosBody');
  tbody.innerHTML = '';
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="small">No hay presupuestos para mostrar.</td></tr>';
    return;
  }
  rows.forEach((p) => tbody.appendChild(filaPresupuesto(p)));
}
function filaPresupuesto(p) {
  const tr = document.createElement('tr');
  tr.className = 'row-selectable';
  tr.dataset.id = p.id;
  const fecha = new Date(p.creado_en).toLocaleDateString('es-AR');
  const estadoCls = p.estado === 'vigente' ? 's-warn' : p.estado === 'convertido' ? 's-ok' : 's-bad';
  const accionesVigente =
    p.estado === 'vigente'
      ? `<button class="btn green" onclick="event.stopPropagation();convertirPresupuestoEnVenta(${p.id})">Convertir en venta</button>
         <button class="btn light" onclick="event.stopPropagation();cerrarPresupuestoUI(${p.id})">Cerrar</button>`
      : '';
  tr.innerHTML = `
    <td>${p.numero}</td><td>${p.cliente_nombre || 'Consumidor Final'}</td><td>${fecha}</td>
    <td>$ ${money.format(p.total)}</td><td><span class="status ${estadoCls}">${p.estado}</span></td>
    <td><button class="btn light" onclick="event.stopPropagation();verPresupuesto(${p.id})">Ver</button> ${accionesVigente}</td>
  `;
  tr.onclick = () => seleccionarPresupuesto(p.id);
  return tr;
}

async function seleccionarPresupuesto(id) {
  document.querySelectorAll('#presupuestosBody tr').forEach((tr) => tr.classList.toggle('selected', Number(tr.dataset.id) === id));

  const p = await (await fetch(`/api/presupuestos/${id}`)).json();
  document.getElementById('presupuestoDetalleCard').style.display = 'block';
  document.getElementById('presupuestoDetalleNumero').textContent = p.numero;
  const fecha = new Date(p.creado_en).toLocaleString('es-AR');
  document.getElementById('presupuestoDetalleInfo').innerHTML =
    `Cliente: <b>${p.cliente_nombre || (p.cliente && p.cliente.nombre) || 'Consumidor Final'}</b> · ` +
    `Fecha: <b>${fecha}</b> · Estado: <b>${p.estado}</b> · Total: <b>$ ${money.format(p.total)}</b>`;
  const body = document.getElementById('presupuestoDetalleBody');
  body.innerHTML = p.items.length
    ? p.items.map((it) => `
        <tr>
          <td>${it.producto_codigo || '—'}</td>
          <td>${it.descripcion}</td>
          <td>${it.cantidad}</td>
          <td>$ ${money.format(it.precio_unitario)}</td>
          <td>$ ${money.format(it.precio_unitario * it.cantidad - (it.descuento || 0))}</td>
        </tr>
      `).join('')
    : '<tr><td colspan="5" class="small">Sin productos.</td></tr>';
}
async function verPresupuesto(id) {
  const presupuesto = await (await fetch(`/api/presupuestos/${id}`)).json();
  mostrarTicketPresupuesto(presupuesto);
}

async function cerrarPresupuestoUI(id) {
  if (!confirm('¿Cerrar este presupuesto sin convertirlo en venta?')) return;
  await fetch(`/api/presupuestos/${id}/cerrar`, { method: 'POST' });
  cargarPresupuestos();
}

async function borrarTodosLosPresupuestos() {
  if (!confirm('¿Borrar TODOS los presupuestos (vigentes, convertidos y cerrados) para siempre? No se puede deshacer. Las ventas que ya se hicieron a partir de alguno no se tocan.')) return;
  await fetch('/api/presupuestos', { method: 'DELETE' });
  cargarPresupuestos();
}

let presupuestoOrigenId = null;
async function convertirPresupuestoEnVenta(id) {
  const presupuesto = await (await fetch(`/api/presupuestos/${id}`)).json();
  limpiarCarrito();
  presupuestoOrigenId = id;
  if (presupuesto.cliente) {
    clienteVentaActual = presupuesto.cliente;
    document.getElementById('ventaClienteNombre').textContent = presupuesto.cliente.nombre;
    actualizarComprobanteYCondicionSegunCliente();
  }
  actualizarDatosClienteVenta();
  for (const it of presupuesto.items) {
    const bruto = it.precio_unitario * it.cantidad;
    const descuentoPctGuardado = bruto > 0 && it.descuento ? (Number(it.descuento) / bruto) * 100 : 0;
    if (it.producto_id) {
      const producto = await (await fetch(`/api/productos/${it.producto_id}`)).json();
      // Se reconstruye la línea sin volver a preguntar por la pila (los
      // presupuestos no tienen ese dato guardado, ya que no descuentan stock).
      agregarProductoACarritoInterno(producto, undefined, null);
      const linea = carritoVenta[carritoVenta.length - 1];
      linea.descripcion = it.descripcion;
      linea.cantidad = it.cantidad;
      linea.descuento_pct = descuentoPctGuardado;
      linea.pila_producto_id = it.pila_producto_id || null;
      if (linea.es_servicio) {
        linea.monto_mano_obra = it.monto_mano_obra || 0;
        const precios = calcularPreciosServicio(linea);
        const tipoDetectado = Object.keys(precios).find((k) => Math.abs(precios[k] - it.precio_unitario) < 0.01);
        linea.tipo_precio = tipoDetectado || 'manual';
        linea.precio_unitario = it.precio_unitario;
      } else if (linea.precio_unico) {
        linea.precio_unitario = it.precio_unitario;
        linea.precios = { final: it.precio_unitario, debito: it.precio_unitario, efectivo: it.precio_unitario };
        linea.tipo_precio = 'final';
      } else if (it.precio_final != null && it.precio_debito != null && it.precio_efectivo != null) {
        // El presupuesto ya trae el desglose F/D/E congelado tal como se
        // cotizó (incluye pila y/o un precio editado a mano con las otras
        // formas de pago recalculadas) — se usa directo, sin volver a mirar
        // el catálogo (que puede haber cambiado desde que se cotizó).
        linea.precios = { final: Number(it.precio_final), debito: Number(it.precio_debito), efectivo: Number(it.precio_efectivo) };
        linea.precio_unitario = it.precio_unitario;
        linea.tipo_precio = ['final', 'debito', 'efectivo'].includes(it.tipo_precio) ? it.tipo_precio : 'manual';
        linea.descuento_debito_pct = Number(producto.descuento_debito) || 0;
        linea.descuento_efectivo_pct = Number(producto.descuento_efectivo) || 0;
      } else {
        // Presupuesto viejo, sin el desglose guardado: se reconstruye desde
        // el catálogo actual + la pila, como antes.
        const pilaFinal = Number(it.pila_precio_final) || 0;
        const pilaDebito = Number(it.pila_precio_debito) || 0;
        const pilaEfectivo = Number(it.pila_precio_efectivo) || 0;
        linea.precios = {
          final: (Number(producto.precio_final) || 0) + pilaFinal,
          debito: (Number(producto.precio_debito) || 0) + pilaDebito,
          efectivo: (Number(producto.precio_efectivo) || 0) + pilaEfectivo,
        };
        linea.precio_unitario = it.precio_unitario;
        linea.tipo_precio = ['final', 'debito', 'efectivo'].includes(it.tipo_precio) ? it.tipo_precio : 'manual';
        linea.descuento_debito_pct = Number(producto.descuento_debito) || 0;
        linea.descuento_efectivo_pct = Number(producto.descuento_efectivo) || 0;
      }
    } else {
      carritoVenta.push({
        producto_id: null,
        descripcion: it.descripcion,
        cantidad: it.cantidad,
        es_servicio: false,
        precios: { final: it.precio_unitario, debito: it.precio_unitario, efectivo: it.precio_unitario },
        precio_unitario: it.precio_unitario,
        tipo_precio: 'manual',
        descuento_pct: descuentoPctGuardado,
        cerrajero_id: null,
      });
    }
  }
  renderVenta();
  document.getElementById('presupuestoOrigenAviso').textContent = `Convirtiendo el presupuesto ${presupuesto.numero}. Revisá cerrajero y mano de obra antes de cobrar.`;
  showScreen('venta');
}

// ============================================================
// RESUMEN (Ventas / Rendiciones / Gastos, por rango de fechas)
// ============================================================
// ---- Resumen: Productos / Servicios ----
// Ids de las familias que el servidor agrupa como "servicios" (ver
// productosVsServicios en reportes.service.js); los usan también los
// atajos "Solo productos / Solo servicios" de Por familias.
let resFamIdsServicio = null;
const COLORES_PRODSERV = {
  productos: { top: '#2f86d6', lado: '#15548f' },
  servicios: { top: '#f0a72a', lado: '#b26f00' },
  sinFamilia: { top: '#a3a3a3', lado: '#6b6b6b' },
};
async function cargarProductosVsServicios(params) {
  const cont = document.getElementById('resProdServ');
  const r = await (await fetch('/api/reportes/productos-vs-servicios?' + params.toString())).json();
  resFamIdsServicio = new Set(r.familiasServicio.map((f) => f.id));
  renderResFamLista();
  const grupos = [
    { clave: 'productos', nombre: 'Productos' },
    { clave: 'servicios', nombre: 'Servicios' },
    ...(r.sinFamilia.total ? [{ clave: 'sinFamilia', nombre: 'Sin familia' }] : []),
  ].map((g) => ({ ...g, ...r[g.clave], ...COLORES_PRODSERV[g.clave] }));
  const grafico = r.total
    ? svgTorta3D(
        grupos.map((g) => ({ nombre: g.nombre, total: g.total, top: g.top, lado: g.lado, detalle: `${money.format(g.cantidad)} unidades` })),
        { titulo: 'Productos y servicios' }
      )
    : '<p class="small" style="padding:30px 0;text-align:center">Sin ventas en el período.</p>';
  const filas = grupos
    .map(
      (g) => `<div class="comp-fila">
        <i style="background:linear-gradient(135deg, ${g.top}, ${g.lado})"></i>
        <span class="comp-tipo">${g.nombre}</span>
        <b class="comp-monto">$ ${money.format(g.total)}</b>
        <span class="comp-pct">${r.total ? pctComprobante((g.total / r.total) * 100) : '—'}</span>
      </div>`
    )
    .join('');
  const nombresServicio = r.familiasServicio.map((f) => escapeHtml(f.nombre)).join(', ') || '—';
  cont.innerHTML = `${grafico}
    <div class="comp-leyenda">${filas}
      <div class="comp-fila comp-total"><i></i><span class="comp-tipo">Total</span><b class="comp-monto">$ ${money.format(r.total)}</b><span class="comp-pct"></span></div>
    </div>
    <p class="small" style="margin:8px 0 0">Servicios: ${nombresServicio}. Productos: todas las demás familias.</p>`;
}

// ---- Resumen de ventas por familias ----
let resFamSeleccion = new Set();
const COLORES_FAMILIAS = [
  { top: '#2f86d6', lado: '#15548f' },
  { top: '#f0a72a', lado: '#b26f00' },
  { top: '#8b5cf6', lado: '#5b2bb8' },
  { top: '#22b07d', lado: '#11714d' },
  { top: '#ef5466', lado: '#a8202f' },
  { top: '#14b8c4', lado: '#0b7b84' },
  { top: '#e46fc0', lado: '#a03583' },
  { top: '#9bc23a', lado: '#5f7d1a' },
];
const COLOR_OTRAS = { top: '#a3a3a3', lado: '#6b6b6b' };
const MAX_PORCIONES_FAMILIAS = COLORES_FAMILIAS.length;

function renderResFamLista() {
  const cont = document.getElementById('resFamLista');
  if (!familiasCache.length) {
    cont.innerHTML = '<span class="small">Cargando familias...</span>';
    return;
  }
  cont.innerHTML = familiasCache
    .map(
      (f) => `<label class="res-fam-chip ${resFamSeleccion.has(f.id) ? 'on' : ''}">
        <input type="checkbox" ${resFamSeleccion.has(f.id) ? 'checked' : ''} onchange="resFamCambiar(${f.id}, this)">
        ${escapeHtml(f.nombre)}${(resFamIdsServicio ? resFamIdsServicio.has(f.id) : f.usa_mano_obra) ? ' <span class="tag">servicio</span>' : ''}
      </label>`
    )
    .join('');
}
function resFamCambiar(id, input) {
  if (input.checked) resFamSeleccion.add(id);
  else resFamSeleccion.delete(id);
  input.closest('.res-fam-chip').classList.toggle('on', input.checked);
}
function resFamTildar(modo) {
  const esServicio = (f) => (resFamIdsServicio ? resFamIdsServicio.has(f.id) : !!f.usa_mano_obra);
  const filtro = {
    productos: (f) => !esServicio(f),
    servicios: esServicio,
    todas: () => true,
    ninguna: () => false,
  }[modo];
  resFamSeleccion = new Set(familiasCache.filter(filtro).map((f) => f.id));
  renderResFamLista();
}

async function cargarVentasPorFamilia() {
  const cont = document.getElementById('resFamResultado');
  if (!resFamSeleccion.size) {
    cont.innerHTML = '<p class="small">Tildá al menos una familia.</p>';
    return;
  }
  const params = new URLSearchParams();
  const desde = document.getElementById('resVentasDesde').value;
  const hasta = document.getElementById('resVentasHasta').value;
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  params.set('familias', [...resFamSeleccion].join(','));
  const r = await (await fetch('/api/reportes/ventas-por-familia?' + params.toString())).json();

  // Las que vendieron algo, de mayor a menor (ya vienen ordenadas): las
  // primeras llevan su color; si son muchas, el resto va junto en "Otras"
  // para que la torta se siga pudiendo leer.
  const conVentas = r.familias.filter((f) => f.importe > 0);
  const colorDe = new Map();
  const items = [];
  conVentas.forEach((f, i) => {
    if (conVentas.length <= MAX_PORCIONES_FAMILIAS || i < MAX_PORCIONES_FAMILIAS - 1) {
      colorDe.set(f.familia_id, COLORES_FAMILIAS[i]);
      items.push({ nombre: f.nombre, total: f.importe, ...COLORES_FAMILIAS[i], detalle: `${f.cantidad} unidades` });
    } else {
      colorDe.set(f.familia_id, COLOR_OTRAS);
    }
  });
  const otras = conVentas.filter((f) => colorDe.get(f.familia_id) === COLOR_OTRAS);
  if (otras.length) {
    items.push({ nombre: `Otras (${otras.length})`, total: otras.reduce((a, f) => a + f.importe, 0), ...COLOR_OTRAS });
  }

  const pctSel = (n) => (r.total ? pctComprobante((n / r.total) * 100) : '—');
  const filas = r.familias
    .map((f) => {
      const c = colorDe.get(f.familia_id);
      return `<tr>
        <td><i style="display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:6px;vertical-align:-1px;background:${c ? `linear-gradient(135deg, ${c.top}, ${c.lado})` : 'transparent'};border:${c ? '0' : '1px solid var(--line)'}"></i>${escapeHtml(f.nombre)}${f.es_servicio ? ' <span class="small">(servicio)</span>' : ''}</td>
        <td class="a4-num">${f.ventas}</td>
        <td class="a4-num">${money.format(f.cantidad)}</td>
        <td class="a4-num"><b>$ ${money.format(f.importe)}</b></td>
        <td class="a4-num">${pctSel(f.importe)}</td>
      </tr>`;
    })
    .join('');
  const pctDelTotal = r.totalPeriodo ? pctComprobante((r.total / r.totalPeriodo) * 100) : '—';
  cont.innerHTML = `
    <p>Vendido en las <b>${r.familias.length}</b> familia(s) elegida(s): <b>$ ${money.format(r.total)}</b>
      <span class="small">— ${pctDelTotal} del total facturado del período ($ ${money.format(r.totalPeriodo)})</span></p>
    <div class="res-fam-grid">
      <div>${r.total ? svgTorta3D(items, { titulo: 'Ventas por familia' }) : '<p class="small" style="padding:30px 0;text-align:center">Sin ventas de estas familias en el período.</p>'}</div>
      <div class="table-wrap"><table>
        <thead><tr><th>Familia</th><th>Ventas</th><th>Unidades</th><th>Importe</th><th>%</th></tr></thead>
        <tbody>${filas}</tbody>
        <tfoot><tr><td><b>Total</b></td><td></td><td></td><td class="a4-num"><b>$ ${money.format(r.total)}</b></td><td></td></tr></tfoot>
      </table></div>
    </div>
    <p class="small" style="margin-top:8px">Ventas cobradas, sin lo pagado con Canje. A cada producto se le descuenta su parte del descuento general de la venta, así la suma de todas las familias da igual al total facturado.</p>`;
}

// --- Cerrajeros que entran en los resúmenes de rendiciones y de servicios ---
// Se guarda a quiénes se EXCLUYE (no a quiénes se incluye): así un
// cerrajero nuevo entra solo. La elección es la misma para las dos
// tarjetas y queda guardada en esta PC (si el navegador no deja guardar,
// simplemente arranca con todos). 0 = líneas de venta sin cerrajero.
const CLAVE_CERR_EXCLUIDOS = 'gallo_resumen_cerrajeros_excluidos';
const resCerrExcluidos = new Set();
let resCerrLista = [];
try {
  (JSON.parse(localStorage.getItem(CLAVE_CERR_EXCLUIDOS) || '[]') || []).forEach((id) => resCerrExcluidos.add(Number(id)));
} catch {
  // sin almacenamiento local: arranca con todos
}
function guardarCerrExcluidos() {
  try {
    localStorage.setItem(CLAVE_CERR_EXCLUIDOS, JSON.stringify([...resCerrExcluidos]));
  } catch {
    // no se pudo guardar: vale igual para esta sesión
  }
}
const paramExcluirCerrajeros = () => [...resCerrExcluidos].join(',');
function nombresCerrExcluidos(conSinAsignar) {
  const items = resCerrLista.map((c) => ({ id: c.id, nombre: c.nombre }));
  if (conSinAsignar) items.push({ id: 0, nombre: 'Sin cerrajero asignado' });
  return items.filter((i) => resCerrExcluidos.has(i.id)).map((i) => i.nombre);
}
async function cargarListaCerrajerosResumen() {
  try {
    resCerrLista = await (await fetch('/api/cerrajeros?todos=1')).json();
  } catch {
    resCerrLista = [];
  }
  renderFiltroCerrajerosResumen();
}
function renderFiltroCerrajerosResumen() {
  const html = (conSinAsignar) => {
    const items = resCerrLista.map((c) => ({ id: c.id, nombre: c.nombre + (c.activo ? '' : ' (inactivo)') }));
    if (conSinAsignar) items.push({ id: 0, nombre: 'Sin cerrajero asignado' });
    const fuera = nombresCerrExcluidos(conSinAsignar);
    return `
      <div class="res-cerr-titulo"><b>Cerrajeros:</b> ${fuera.length ? `todos menos ${escapeHtml(fuera.join(', '))}` : 'todos'}
        ${fuera.length ? '<button class="btn light" onclick="resCerrTodos()">Incluir a todos</button>' : ''}</div>
      <div class="res-fam-lista">${items
        .map((i) => {
          const incluido = !resCerrExcluidos.has(i.id);
          return `<label class="res-fam-chip ${incluido ? 'on' : ''}"><input type="checkbox" ${incluido ? 'checked' : ''} onchange="resCerrCambiar(${i.id}, this.checked)"> ${escapeHtml(i.nombre)}</label>`;
        })
        .join('')}</div>`;
  };
  const rend = document.getElementById('resRendCerrajeros');
  if (rend) rend.innerHTML = html(false);
  const ser = document.getElementById('resSerCerrajeros');
  if (ser) ser.innerHTML = html(true);
}
function resCerrCambiar(id, incluido) {
  if (incluido) resCerrExcluidos.delete(id);
  else resCerrExcluidos.add(id);
  guardarCerrExcluidos();
  renderFiltroCerrajerosResumen();
  cargarResumenRendiciones();
  cargarServiciosPorMes();
}
function resCerrTodos() {
  resCerrExcluidos.clear();
  guardarCerrExcluidos();
  renderFiltroCerrajerosResumen();
  cargarResumenRendiciones();
  cargarServiciosPorMes();
}

function inicializarResumen() {
  renderResFamLista();
  cargarListaCerrajerosResumen();
  cargarVentasPorMes();
  if (document.getElementById('resVentasDesde').value) return; // ya se inicializó antes, no pisar lo que eligió el usuario
  const hoy = new Date();
  const primerDiaMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1).toISOString().slice(0, 10);
  const hoyStr = hoy.toISOString().slice(0, 10);
  ['resVentas', 'resRend', 'resGastos'].forEach((prefijo) => {
    document.getElementById(`${prefijo}Desde`).value = primerDiaMes;
    document.getElementById(`${prefijo}Hasta`).value = hoyStr;
  });
  cargarResumenVentas();
  cargarResumenRendiciones();
  cargarResumenGastos();
  cargarServiciosPorMes();
}

// --- Ventas por mes: ¿subimos o bajamos? ---
let ventasPorMesActual = null; // última respuesta del server; las pestañas solo la redibujan
let ventasPorMesVer = 'todo';
const VENTAS_POR_MES = {
  todo: { color: '#7d4fc9', que: 'las ventas' },
  productos: { color: '#257de0', que: 'las ventas de productos' },
  servicios: { color: '#b8650a', que: 'las ventas de servicios' },
};

async function cargarVentasPorMes() {
  const meses = document.getElementById('resMesMeses').value;
  try {
    const res = await fetch('/api/reportes/ventas-por-mes?meses=' + encodeURIComponent(meses));
    if (!res.ok) throw new Error();
    ventasPorMesActual = await res.json();
  } catch {
    document.getElementById('resMesResultado').innerHTML = '<p class="small">No se pudo cargar.</p>';
    return;
  }
  renderVentasPorMes();
}

function verVentasPorMes(ver) {
  ventasPorMesVer = ver;
  document.querySelectorAll('#resMesTabs button').forEach((b) => b.classList.toggle('active', b.dataset.ver === ver));
  renderVentasPorMes();
}

// Importes cortos para el gráfico ("12,3 M", "850 mil"), todos en la misma
// unidad según el más grande: mezclar millones con miles confunde.
function formatoCorto(maximo) {
  if (maximo >= 1e6) return { sufijo: ' M', nombre: 'millones de pesos', numero: (n) => (n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 }) };
  return { sufijo: ' mil', nombre: 'miles de pesos', numero: (n) => (n / 1000).toLocaleString('es-AR', { maximumFractionDigits: maximo >= 10000 ? 0 : 1 }) };
}

// Una barra por mes. El mes en curso va más claro porque todavía no terminó.
// Pasando el mouse por la columna se ve el detalle; los números exactos están
// en la tabla de abajo.
function graficoVentasPorMes(meses, ver) {
  // En el celular se dibuja más angosto, para que la letra no quede diminuta.
  const W = window.innerWidth <= 760 ? 380 : 640;
  const H = 250, izq = 54, der = 6, arriba = 22, abajo = 38;
  const maximo = Math.max(1000, ...meses.map((m) => m[ver].total));
  const corto = formatoCorto(maximo);
  // Escala con saltos redondos (1, 2, 2,5 o 5 por una potencia de 10).
  const bruto = maximo / 4;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map((x) => x * potencia).find((x) => x >= bruto);
  const saltos = Math.ceil(maximo / paso);
  const tope = paso * saltos;
  const base = H - abajo;
  const y = (v) => base - (v / tope) * (base - arriba);
  const anchoMes = (W - izq - der) / meses.length;
  const anchoBarra = Math.min(56, anchoMes * 0.62);
  let grilla = '';
  for (let i = 0; i <= saltos; i++) {
    const v = paso * i;
    grilla += `<line class="grilla" x1="${izq}" x2="${W - der}" y1="${y(v)}" y2="${y(v)}"/><text class="eje" x="${izq - 6}" y="${y(v) + 4}" text-anchor="end">${v ? '$' + corto.numero(v) + corto.sufijo : '$0'}</text>`;
  }
  const barras = meses
    .map((m, i) => {
      const centro = izq + anchoMes * i + anchoMes / 2;
      const x = centro - anchoBarra / 2;
      const { total, cantidad } = m[ver];
      const yv = y(Math.max(0, total));
      const r = Math.min(4, base - yv);
      const barra = total > 0
        ? `<path d="M${x},${base} V${yv + r} Q${x},${yv} ${x + r},${yv} H${x + anchoBarra - r} Q${x + anchoBarra},${yv} ${x + anchoBarra},${yv + r} V${base} Z" style="fill:${VENTAS_POR_MES[ver].color};fill-opacity:${m.en_curso ? 0.5 : 1}"/>`
        : '';
      const aclaracion = aclaracionMes(m);
      return `<g><title>${nombreMes(m.mes, true)} ${m.mes.slice(0, 4)}${aclaracion ? ` (${aclaracion})` : ''}: ${moneyStr(total)} — ${money.format(cantidad)} unidades</title>
        <rect x="${izq + anchoMes * i}" y="${arriba}" width="${anchoMes}" height="${H - arriba}" fill="transparent"/>${barra}
        <text class="valor" x="${centro}" y="${yv - 5}" text-anchor="middle">${meses.length <= 6 ? '$' + corto.numero(total) + corto.sufijo : corto.numero(total)}</text>
        <text class="eje" x="${centro}" y="${base + 15}" text-anchor="middle">${nombreMes(m.mes)}${meses.length <= 6 ? ' ' + m.mes.slice(2, 4) : ''}</text>
        ${aclaracion ? `<text class="eje" x="${centro}" y="${base + 29}" text-anchor="middle">(${aclaracion})</text>` : ''}</g>`;
    })
    .join('');
  return `<svg class="ser-mes-grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="Ventas por mes">${grilla}${barras}</svg>`;
}

// El mes en curso llega hasta hoy; y el primero, si se empezó a usar el
// sistema ya arrancado el mes, tampoco está entero.
function aclaracionMes(m) {
  if (m.en_curso) return `al ${diaDe(m.hasta)}`;
  return m.completo ? '' : `desde el ${diaDe(ventasPorMesActual.primera_venta)}`;
}

function renderVentasPorMes() {
  const r = ventasPorMesActual;
  if (!r) return;
  const cont = document.getElementById('resMesResultado');
  if (!r.primera_venta) {
    cont.innerHTML = '<p class="small">Todavía no hay ventas cobradas.</p>';
    return;
  }
  const ver = ventasPorMesVer;
  const { que } = VENTAS_POR_MES[ver];
  const lista = r.meses;
  const actual = lista[lista.length - 1];
  const previo = r.mismoPeriodoAnterior;
  const corta = (f) => f.split('-').reverse().slice(0, 2).join('/');
  const pct = (a, b) => Math.round(((a - b) / b) * 100);

  // La respuesta en una frase: últimas 13 semanas contra las 13 anteriores.
  // Hasta 3% para arriba o para abajo se considera parejo.
  const hayTendencia = r.anteriores.completo && r.anteriores[ver].total > 0;
  let frase = `<b>Todavía no se puede decir si ${que} suben o bajan:</b> hacen falta 6 meses de ventas cargadas y la primera es del ${fechaCortaAR(r.primera_venta)}. Mientras tanto, mirá la comparación con el mes pasado.`;
  let clase = '';
  if (hayTendencia) {
    const dif = pct(r.ultimos[ver].total, r.anteriores[ver].total);
    const difUnidades = r.anteriores[ver].cantidad ? pct(r.ultimos[ver].cantidad, r.anteriores[ver].cantidad) : null;
    const compara = 'que en los 3 anteriores';
    if (dif > 3) {
      clase = 'sube';
      frase = `<b>▲ ${que[0].toUpperCase() + que.slice(1)} vienen en ascenso:</b> en los últimos 3 meses se vendió <b>${dif}% más</b> ${compara}.`;
      if (difUnidades !== null && difUnidades <= 0) frase += ` Ojo: en unidades ${difUnidades < 0 ? `se vendió ${Math.abs(difUnidades)}% menos` : 'se vendió lo mismo'}, o sea que se vendió más caro, no más cantidad.`;
    } else if (dif < -3) {
      clase = 'baja';
      frase = `<b>▼ ${que[0].toUpperCase() + que.slice(1)} vienen en caída:</b> en los últimos 3 meses se vendió <b>${Math.abs(dif)}% menos</b> ${compara}.`;
    } else {
      frase = `<b>= ${que[0].toUpperCase() + que.slice(1)} vienen parejas:</b> en los últimos 3 meses se vendió casi la misma plata ${compara}.`;
      if (difUnidades !== null && difUnidades < -3) {
        clase = 'baja';
        frase += ` Ojo: en unidades se vendió ${Math.abs(difUnidades)}% menos, y eso lo tapa que se vende más caro.`;
      }
    }
  }

  const sinDatos = '<span class="var-igual">—</span>';
  const dato = (titulo, valor, variacion, detalle) => `
    <div class="ser-mes-dato">
      <div class="small">${titulo}</div>
      <div class="ser-mes-num">${valor} ${variacion}</div>
      <div class="small">${detalle}</div>
    </div>`;
  const rangoUltimos = `${corta(r.ultimos.desde)} al ${corta(r.ultimos.hasta)}`;
  const rangoAnteriores = `${corta(r.anteriores.desde)} al ${corta(r.anteriores.hasta)}`;
  const mesPrevio = nombreMes(previo.desde.slice(0, 7), true);
  const datos = [
    dato(
      `En lo que va de ${nombreMes(actual.mes, true)} (al ${diaDe(actual.hasta)})`,
      moneyStr(actual[ver].total),
      previo.completo ? variacionHtml(actual[ver].total, previo[ver].total) : sinDatos,
      previo.completo ? `${mesPrevio}, del 1 al ${diaDe(previo.hasta)}: ${moneyStr(previo[ver].total)}` : 'sin el mes anterior completo para comparar'
    ),
    ...(hayTendencia
      ? [
          dato(`Últimos 3 meses (${rangoUltimos})`, moneyStr(r.ultimos[ver].total), variacionHtml(r.ultimos[ver].total, r.anteriores[ver].total), `los 3 anteriores (${rangoAnteriores}): ${moneyStr(r.anteriores[ver].total)}`),
          dato(`Unidades, últimos 3 meses`, money.format(r.ultimos[ver].cantidad), variacionHtml(r.ultimos[ver].cantidad, r.anteriores[ver].cantidad), `los 3 anteriores: ${money.format(r.anteriores[ver].cantidad)} · no cambia por los aumentos`),
        ]
      : []),
  ].join('');

  // Cada mes contra el anterior; el que está en curso, contra los mismos días
  // del mes pasado (si no, siempre parecería que baja).
  const filas = lista
    .map((m, i) => {
      let variacion = sinDatos;
      if (m.en_curso) {
        if (previo.completo) variacion = `${variacionHtml(m[ver].total, previo[ver].total)} <span class="small">vs ${mesPrevio} del 1 al ${diaDe(previo.hasta)}</span>`;
      } else if (i > 0 && lista[i - 1].completo) variacion = variacionHtml(m[ver].total, lista[i - 1][ver].total);
      const aclaracion = aclaracionMes(m);
      const nombre = nombreMes(m.mes, true);
      return `<tr>
        <td>${nombre[0].toUpperCase() + nombre.slice(1)} ${m.mes.slice(0, 4)}${aclaracion ? ` <span class="small">(${aclaracion})</span>` : ''}</td>
        <td class="a4-num"><b>${moneyStr(m[ver].total)}</b></td>
        <td class="a4-num">${money.format(m[ver].cantidad)}</td>
        <td>${variacion}</td>
      </tr>`;
    })
    .reverse()
    .join('');
  cont.innerHTML = `
    <div class="ser-mes">
      <p class="res-mes-frase ${clase}">${frase}</p>
      <div class="ser-mes-comparacion">${datos}</div>
      ${graficoVentasPorMes(lista, ver)}
      <p class="small" style="margin:4px 0 0">El mes en curso va más claro porque todavía no terminó.${lista.length > 6 ? ` Los números sobre las barras están en ${formatoCorto(Math.max(...lista.map((m) => m[ver].total))).nombre}.` : ''}</p>
      <div class="table-wrap" style="margin-top:12px"><table>
        <thead><tr><th>Mes</th><th>Vendido</th><th>Unidades</th><th>Contra el mes anterior</th></tr></thead>
        <tbody>${filas}</tbody>
      </table></div>
      <p class="small" style="margin-top:8px">Ventas cobradas, sin las anuladas ni lo pagado con Canje. Servicios incluye codificados y duplicados, igual que en el gráfico Productos / Servicios.</p>
    </div>`;
}

// --- Servicios (1001) y urgencias (1009) por mes ---
const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (aaaaMm, largo) => (largo ? MESES_LARGOS : MESES_CORTOS)[Number(aaaaMm.slice(5, 7)) - 1];
const diaDe = (fecha) => Number(fecha.slice(8, 10));

// "▲ +15%" / "▼ −8%" / "= 0%" contra el valor anterior (texto + flecha,
// no solo color). Sin valor anterior no hay porcentaje que calcular.
function variacionHtml(actual, anterior) {
  if (!anterior) return actual ? '<span class="var-sube">▲ nuevo</span>' : '<span class="var-igual">—</span>';
  const pct = Math.round(((actual - anterior) / anterior) * 100);
  if (pct > 0) return `<span class="var-sube">▲ +${pct}%</span>`;
  if (pct < 0) return `<span class="var-baja">▼ −${Math.abs(pct)}%</span>`;
  return '<span class="var-igual">= 0%</span>';
}

// Barras agrupadas por mes (cantidad): servicios y urgencias. El mes en
// curso va más claro porque todavía no terminó. Pasando el mouse por cada
// barra se ve el detalle; los números exactos están en la tabla de abajo.
function graficoServiciosPorMes(meses) {
  const W = 640, H = 230, izq = 34, der = 6, arriba = 20, abajo = 36;
  const maximo = Math.max(1, ...meses.flatMap((m) => [m.servicios.cantidad, m.urgencias.cantidad]));
  const paso = Math.max(1, Math.ceil(maximo / 4));
  const tope = paso * 4;
  const altoUtil = H - arriba - abajo;
  const y = (v) => arriba + altoUtil - (v / tope) * altoUtil;
  const anchoGrupo = (W - izq - der) / meses.length;
  const anchoBarra = Math.min(34, anchoGrupo * 0.32);
  const conValores = meses.length <= 6;
  const barra = (x, valor, color, opacidad, titulo) => {
    const yv = y(valor), alto = H - abajo - yv;
    if (alto <= 0) return '';
    const r = Math.min(4, alto, anchoBarra / 2);
    const d = `M${x},${H - abajo} V${yv + r} Q${x},${yv} ${x + r},${yv} H${x + anchoBarra - r} Q${x + anchoBarra},${yv} ${x + anchoBarra},${yv + r} V${H - abajo} Z`;
    return `<path d="${d}" style="fill:${color};fill-opacity:${opacidad}"><title>${escapeHtml(titulo)}</title></path>` +
      (conValores ? `<text class="valor" x="${x + anchoBarra / 2}" y="${yv - 4}" text-anchor="middle">${valor}</text>` : '');
  };
  let grilla = '';
  for (let i = 0; i <= 4; i++) {
    const v = paso * i;
    grilla += `<line class="grilla" x1="${izq}" x2="${W - der}" y1="${y(v)}" y2="${y(v)}"/><text class="eje" x="${izq - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  }
  const grupos = meses
    .map((m, i) => {
      const centro = izq + anchoGrupo * i + anchoGrupo / 2;
      const opacidad = m.en_curso ? 0.5 : 1;
      const etiquetaMes = `${nombreMes(m.mes, true)} ${m.mes.slice(0, 4)}${m.en_curso ? ` (al ${diaDe(m.hasta)})` : ''}`;
      return (
        barra(centro - anchoBarra - 1, m.servicios.cantidad, 'var(--ser-servicio)', opacidad, `${etiquetaMes}: ${m.servicios.cantidad} servicios — ${moneyStr(m.servicios.importe)}`) +
        barra(centro + 1, m.urgencias.cantidad, 'var(--ser-urgencia)', opacidad, `${etiquetaMes}: ${m.urgencias.cantidad} urgencias — ${moneyStr(m.urgencias.importe)}`) +
        `<text class="eje" x="${centro}" y="${H - abajo + 15}" text-anchor="middle">${nombreMes(m.mes)}${meses.length <= 6 ? ' ' + m.mes.slice(2, 4) : ''}</text>` +
        (m.en_curso ? `<text class="eje" x="${centro}" y="${H - abajo + 28}" text-anchor="middle">(al ${diaDe(m.hasta)})</text>` : '')
      );
    })
    .join('');
  return `<svg class="ser-mes-grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="Servicios y urgencias por mes">${grilla}${grupos}</svg>`;
}

async function cargarServiciosPorMes() {
  const meses = document.getElementById('resSerMeses').value;
  const cont = document.getElementById('resSerResultado');
  let r;
  try {
    const excluir = resCerrExcluidos.size ? '&excluir=' + encodeURIComponent(paramExcluirCerrajeros()) : '';
    r = await (await fetch('/api/reportes/servicios-por-mes?meses=' + encodeURIComponent(meses) + excluir)).json();
  } catch {
    cont.innerHTML = '<p class="small">No se pudo cargar.</p>';
    return;
  }
  const lista = r.meses;
  const actual = lista[lista.length - 1];
  const ant = r.mismoPeriodoAnterior;
  const mesActual = nombreMes(actual.mes, true);
  const mesAnterior = nombreMes(ant.desde.slice(0, 7), true);
  const rangoActual = `del 1 al ${diaDe(actual.hasta)}`;
  const rangoAnterior = `del 1 al ${diaDe(ant.hasta)}`;
  const dato = (titulo, cant, cantAnt, imp, impAnt) => `
    <div class="ser-mes-dato">
      <div class="small">${titulo}</div>
      <div class="ser-mes-num">${cant} ${variacionHtml(cant, cantAnt)}</div>
      <div class="small">${moneyStr(imp)} facturado · ${mesAnterior} ${rangoAnterior}: ${cantAnt} (${moneyStr(impAnt)})</div>
    </div>`;
  const comparacion = `
    <p style="margin:0 0 8px"><b>En lo que va de ${mesActual}</b> (${rangoActual}) comparado con <b>${mesAnterior} ${rangoAnterior}</b>:</p>
    <div class="ser-mes-comparacion">
      ${dato(`Servicios (${r.codigos.servicio})`, actual.servicios.cantidad, ant.servicios.cantidad, actual.servicios.importe, ant.servicios.importe)}
      ${dato(`Urgencias (${r.codigos.urgencia})`, actual.urgencias.cantidad, ant.urgencias.cantidad, actual.urgencias.importe, ant.urgencias.importe)}
      ${dato('Total', actual.servicios.cantidad + actual.urgencias.cantidad, ant.servicios.cantidad + ant.urgencias.cantidad, actual.servicios.importe + actual.urgencias.importe, ant.servicios.importe + ant.urgencias.importe)}
    </div>`;
  // Tabla: cada mes contra el mes anterior completo; el mes en curso, contra
  // los mismos días del mes anterior (si no, siempre parecería que baja).
  const filas = lista
    .map((m, i) => {
      const total = m.servicios.cantidad + m.urgencias.cantidad;
      let variacion = '<span class="var-igual">—</span>';
      if (m.en_curso) {
        variacion = `${variacionHtml(total, ant.servicios.cantidad + ant.urgencias.cantidad)} <span class="small">vs ${MESES_CORTOS[Number(ant.desde.slice(5, 7)) - 1].toLowerCase()} ${rangoAnterior}</span>`;
      } else if (i > 0) {
        const p = lista[i - 1];
        variacion = variacionHtml(total, p.servicios.cantidad + p.urgencias.cantidad);
      }
      return `<tr>
        <td>${nombreMes(m.mes, true)[0].toUpperCase() + nombreMes(m.mes, true).slice(1)} ${m.mes.slice(0, 4)}${m.en_curso ? ` <span class="small">(al ${diaDe(m.hasta)})</span>` : ''}</td>
        <td class="a4-num">${m.servicios.cantidad}</td><td class="a4-num">${moneyStr(m.servicios.importe)}</td>
        <td class="a4-num">${m.urgencias.cantidad}</td><td class="a4-num">${moneyStr(m.urgencias.importe)}</td>
        <td class="a4-num"><b>${total}</b></td><td class="a4-num"><b>${moneyStr(m.servicios.importe + m.urgencias.importe)}</b></td>
        <td>${variacion}</td>
      </tr>`;
    })
    .join('');
  cont.innerHTML = `
    <div class="ser-mes">
      ${comparacion}
      <div class="ser-mes-leyenda"><span style="--c:var(--ser-servicio)">Servicios (${r.codigos.servicio})</span><span style="--c:var(--ser-urgencia)">Urgencias (${r.codigos.urgencia})</span><span class="small" style="color:var(--muted)">el mes en curso va más claro</span></div>
      ${graficoServiciosPorMes(lista)}
      <div class="table-wrap" style="margin-top:12px"><table>
        <thead><tr><th>Mes</th><th>Servicios</th><th>Facturado servicios</th><th>Urgencias</th><th>Facturado urgencias</th><th>Total</th><th>Total facturado</th><th>vs mes anterior</th></tr></thead>
        <tbody>${filas}</tbody>
      </table></div>
      <p class="small" style="margin-top:8px">Cantidad de ${r.codigos.servicio} y ${r.codigos.urgencia} en ventas cobradas (sin anuladas). Facturado: lo que pagó el cliente por esas líneas, con su parte del descuento general y sin lo pagado con Canje.</p>
    </div>`;
}

function resumenA4Header(titulo, desde, hasta) {
  const cfg = configCache || {};
  const logo = cfg.logo_url || '/img/logo-badge.png';
  const nombreNegocio = cfg.nombre_negocio || 'CERRAJERÍA EL GALLO';
  return `
    <div class="a4-top">
      <div class="a4-empresa">
        <h2>${nombreNegocio}</h2>
        ${cfg.responsable_nombre ? `<div>${cfg.responsable_nombre}</div>` : ''}
        <img src="${logo}" alt="${nombreNegocio}">
      </div>
      <div class="a4-tipo-box">R</div>
      <div class="a4-doc-info">
        <div class="a4-doc-numero">${titulo}</div>
        <div>Período: ${desde || 'inicio'} a ${hasta || 'hoy'}</div>
      </div>
    </div>
  `;
}

// --- Ventas ---
async function cargarResumenVentas() {
  const desde = document.getElementById('resVentasDesde').value;
  const hasta = document.getElementById('resVentasHasta').value;
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  cargarProductosVsServicios(params);
  const r = await (await fetch('/api/reportes/resumen-ventas?' + params.toString())).json();
  ultimoResumenVentas = r;
  const filas = r.porFormaPago.map((f) => `<tr><td>${f.forma_pago}</td><td class="a4-num">$ ${money.format(f.total)}</td></tr>`).join('');
  document.getElementById('resVentasResultado').innerHTML = `
    <p><b>${r.cantidadVentas}</b> venta(s) — Total facturado: <b>$ ${money.format(r.total)}</b></p>
    <div class="table-wrap"><table><thead><tr><th>Forma de pago</th><th>Monto</th></tr></thead><tbody>${filas || '<tr><td colspan="2">Sin ventas en el período.</td></tr>'}</tbody></table></div>
    <p class="small" style="margin-top:8px">Efectivo: $ ${money.format(r.efectivo)} — Medios electrónicos: $ ${money.format(r.pagoElectronico)} — Cuenta corriente: $ ${money.format(r.cuentaCorriente)} — A caja fuerte: $ ${money.format(r.cajaFuerte)}</p>
  `;
}
let ultimoResumenVentas = null;
function descargarExcelResumenVentas() {
  const desde = document.getElementById('resVentasDesde').value;
  const hasta = document.getElementById('resVentasHasta').value;
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  window.open('/api/ventas/exportar?' + params.toString(), '_blank');
}
// Cada producto vendido entre las fechas elegidas, con unidades e importe.
function descargarExcelProductosVendidos() {
  const desde = document.getElementById('resVentasDesde').value;
  const hasta = document.getElementById('resVentasHasta').value;
  if (desde && hasta && desde > hasta) {
    alert('La fecha "Desde" es posterior a la fecha "Hasta".');
    return;
  }
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  window.open('/api/reportes/exportar-productos-vendidos?' + params.toString(), '_blank');
}
async function verResumenVentasA4() {
  if (!ultimoResumenVentas) await cargarResumenVentas();
  const r = ultimoResumenVentas;
  const filas = r.porFormaPago.map((f) => `<tr><td>${f.forma_pago}</td><td class="a4-num">$ ${money.format(f.total)}</td></tr>`).join('');
  const html = `
    ${resumenA4Header('Resumen de Ventas', r.desde, r.hasta)}
    <p><b>Cantidad de ventas:</b> ${r.cantidadVentas}</p>
    <table class="a4-tabla">
      <thead><tr><th>Forma de pago</th><th>Monto</th></tr></thead>
      <tbody>${filas}</tbody>
    </table>
    <p class="a4-muted">Efectivo: $ ${money.format(r.efectivo)} — Medios electrónicos: $ ${money.format(r.pagoElectronico)} — Cuenta corriente: $ ${money.format(r.cuentaCorriente)} — Enviado a caja fuerte: $ ${money.format(r.cajaFuerte)}</p>
    <div class="a4-total">TOTAL FACTURADO: $ ${money.format(r.total)}</div>
  `;
  ultimoDocumentoParaTicket = { tipo: 'resumen', data: r };
  document.getElementById('btnEnviarImagenWhatsapp').style.display = 'none';
  document.getElementById('btnEnviarImagenA4Whatsapp').style.display = 'none';
  document.getElementById('btnDescargarPdfA4').style.display = 'none';
  document.getElementById('btnImprimirA4').style.display = 'none';
  document.getElementById('btnEditarTicketRendicion').style.display = 'none';
  document.getElementById('btnEditarTicketCierre').style.display = 'none';
  document.getElementById('btnTicketCajaFuerte').style.display = 'none';
  document.getElementById('btnTicketRendicion').style.display = 'none';
  mostrarTicketComoA4(html);
  showScreen('ticket-screen');
}

// --- Rendiciones ---
let ultimoResumenRendiciones = null;
async function cargarResumenRendiciones() {
  const desde = document.getElementById('resRendDesde').value;
  const hasta = document.getElementById('resRendHasta').value;
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  if (resCerrExcluidos.size) params.set('excluir', paramExcluirCerrajeros());
  const r = await (await fetch('/api/rendiciones/resumen?' + params.toString())).json();
  ultimoResumenRendiciones = r;
  const filas = r.porCerrajero
    .map((c) => `<tr><td>${escapeHtml(c.cerrajero_nombre)}</td><td class="a4-num">${c.cantidad}</td><td class="a4-num">${money.format(c.servicios || 0)}</td><td class="a4-num">${money.format(c.urgencias || 0)}</td><td class="a4-num">$ ${money.format(c.total_pagar)}</td><td class="a4-num">$ ${money.format(c.mano_obra || 0)}</td></tr>`)
    .join('');
  document.getElementById('resRendResultado').innerHTML = `
    <p>Total pagado a cerrajeros: <b>$ ${money.format(r.totalGeneral)}</b> — Mano de obra facturada: <b>$ ${money.format(r.totalManoObra || 0)}</b> — Servicios: <b>${money.format(r.totalServicios || 0)}</b> — Urgencias: <b>${money.format(r.totalUrgencias || 0)}</b></p>
    <div class="table-wrap"><table><thead><tr><th>Cerrajero</th><th>Rendiciones</th><th title="Cantidad de 1001 en ventas cobradas del período">Servicios</th><th title="Cantidad de 1009 en ventas cobradas del período">Urgencias</th><th>Total pagado</th><th>Mano de obra facturada</th></tr></thead><tbody>${filas || '<tr><td colspan="6">Sin rendiciones en el período.</td></tr>'}</tbody></table></div>
  `;
}
function descargarExcelResumenRendiciones() {
  const desde = document.getElementById('resRendDesde').value;
  const hasta = document.getElementById('resRendHasta').value;
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  if (resCerrExcluidos.size) params.set('excluir', paramExcluirCerrajeros());
  window.open('/api/rendiciones/exportar?' + params.toString(), '_blank');
}
async function verResumenRendicionesA4() {
  if (!ultimoResumenRendiciones) await cargarResumenRendiciones();
  const r = ultimoResumenRendiciones;
  const filas = r.porCerrajero
    .map((c) => `<tr><td>${escapeHtml(c.cerrajero_nombre)}</td><td class="a4-num">${c.cantidad}</td><td class="a4-num">${money.format(c.servicios || 0)}</td><td class="a4-num">${money.format(c.urgencias || 0)}</td><td class="a4-num">$ ${money.format(c.total_pagar)}</td><td class="a4-num">$ ${money.format(c.mano_obra || 0)}</td></tr>`)
    .join('');
  const html = `
    ${resumenA4Header('Resumen de Rendiciones de cerrajeros', r.desde, r.hasta)}
    <table class="a4-tabla">
      <thead><tr><th>Cerrajero</th><th>Rendiciones</th><th>Servicios</th><th>Urgencias</th><th>Total pagado</th><th>Mano de obra facturada</th></tr></thead>
      <tbody>${filas}</tbody>
    </table>
    ${nombresCerrExcluidos(false).length ? `<p class="a4-muted">No incluye a: ${escapeHtml(nombresCerrExcluidos(false).join(', '))}.</p>` : ''}
    <p class="a4-muted">Servicios y urgencias: cantidad de 1001 y de 1009 que hizo cada cerrajero (total servicios: ${money.format(r.totalServicios || 0)}, total urgencias: ${money.format(r.totalUrgencias || 0)}). Mano de obra facturada: la de los servicios de cada cerrajero más el monto de rendición de los duplicados de llaves. Todo en ventas cobradas dentro del período.</p>
    <div class="a4-total">TOTAL PAGADO: $ ${money.format(r.totalGeneral)} — MANO DE OBRA FACTURADA: $ ${money.format(r.totalManoObra || 0)}</div>
  `;
  ultimoDocumentoParaTicket = { tipo: 'resumen', data: r };
  document.getElementById('btnEnviarImagenWhatsapp').style.display = 'none';
  document.getElementById('btnEnviarImagenA4Whatsapp').style.display = 'none';
  document.getElementById('btnDescargarPdfA4').style.display = 'none';
  document.getElementById('btnImprimirA4').style.display = 'none';
  document.getElementById('btnEditarTicketRendicion').style.display = 'none';
  document.getElementById('btnEditarTicketCierre').style.display = 'none';
  document.getElementById('btnTicketCajaFuerte').style.display = 'none';
  document.getElementById('btnTicketRendicion').style.display = 'none';
  mostrarTicketComoA4(html);
  showScreen('ticket-screen');
}

// --- Gastos ---
let ultimoResumenGastos = null;
async function cargarResumenGastos() {
  const desde = document.getElementById('resGastosDesde').value;
  const hasta = document.getElementById('resGastosHasta').value;
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  const r = await (await fetch('/api/reportes/resumen-gastos?' + params.toString())).json();
  ultimoResumenGastos = r;
  const filas = r.porTipo
    .map(
      (t, i) => `<tr class="res-gasto-fila" onclick="verGastosDeCategoria(${i})">
        <td><button type="button" class="res-gasto-boton" aria-expanded="false" id="resGastoBoton${i}"><span class="res-gasto-flecha">▸</span> ${escapeHtml(t.etiqueta)}</button></td>
        <td>${t.cantidad}</td><td><b>${moneyStr(t.total)}</b></td></tr>
      <tr id="resGastoDetalle${i}" class="res-gasto-detalle" style="display:none"><td colspan="3"></td></tr>`
    )
    .join('');
  document.getElementById('resGastosResultado').innerHTML = `
    <p>Total de gastos: <b>${moneyStr(r.total)}</b></p>
    ${filas ? '<p class="small">Tocá una categoría para ver cada gasto.</p>' : ''}
    <div class="table-wrap"><table><thead><tr><th>Categoría</th><th>Cantidad</th><th>Monto</th></tr></thead><tbody>${filas || '<tr><td colspan="3">Sin gastos en el período.</td></tr>'}</tbody></table></div>
  `;
}

// Abre (o cierra) debajo de la categoría la lista de sus gastos. Usa las
// fechas del resumen que está en pantalla, no las que se estén escribiendo.
async function verGastosDeCategoria(i) {
  const r = ultimoResumenGastos;
  const fila = document.getElementById(`resGastoDetalle${i}`);
  const boton = document.getElementById(`resGastoBoton${i}`);
  const abrir = fila.style.display === 'none';
  fila.style.display = abrir ? '' : 'none';
  boton.setAttribute('aria-expanded', String(abrir));
  boton.querySelector('.res-gasto-flecha').textContent = abrir ? '▾' : '▸';
  if (!abrir) return;
  const celda = fila.firstElementChild;
  celda.textContent = 'Cargando...';
  const params = new URLSearchParams({ tipo: r.porTipo[i].etiqueta });
  if (r.desde) params.set('desde', r.desde);
  if (r.hasta) params.set('hasta', r.hasta);
  try {
    const res = await fetch('/api/reportes/gastos-de-categoria?' + params.toString());
    if (!res.ok) throw new Error('Error del servidor');
    const gastos = await res.json();
    celda.innerHTML = `<table><thead><tr><th>Fecha</th><th>Concepto</th><th>Forma de pago</th><th>Monto</th></tr></thead><tbody>${gastos
      .map((g) => `<tr><td>${fechaCortaAR(g.fecha)}</td><td>${escapeHtml(g.concepto || '—')}</td><td>${escapeHtml(g.forma_pago || '—')}</td><td>${moneyStr(g.monto)}</td></tr>`)
      .join('')}</tbody></table>`;
  } catch (err) {
    celda.textContent = 'No se pudieron traer los gastos. Cerrá la categoría y volvé a tocarla.';
  }
}
function descargarExcelResumenGastos() {
  const desde = document.getElementById('resGastosDesde').value;
  const hasta = document.getElementById('resGastosHasta').value;
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  window.open('/api/reportes/exportar-gastos?' + params.toString(), '_blank');
}
async function verResumenGastosA4() {
  if (!ultimoResumenGastos) await cargarResumenGastos();
  const r = ultimoResumenGastos;
  const filas = r.porTipo.map((t) => `<tr><td>${t.etiqueta}</td><td class="a4-num">$ ${money.format(t.total)}</td></tr>`).join('');
  const html = `
    ${resumenA4Header('Resumen de Gastos', r.desde, r.hasta)}
    <table class="a4-tabla">
      <thead><tr><th>Tipo</th><th>Monto</th></tr></thead>
      <tbody>${filas}</tbody>
    </table>
    <div class="a4-total">TOTAL DE GASTOS: $ ${money.format(r.total)}</div>
  `;
  ultimoDocumentoParaTicket = { tipo: 'resumen', data: r };
  document.getElementById('btnEnviarImagenWhatsapp').style.display = 'none';
  document.getElementById('btnEnviarImagenA4Whatsapp').style.display = 'none';
  document.getElementById('btnDescargarPdfA4').style.display = 'none';
  document.getElementById('btnImprimirA4').style.display = 'none';
  document.getElementById('btnEditarTicketRendicion').style.display = 'none';
  document.getElementById('btnEditarTicketCierre').style.display = 'none';
  document.getElementById('btnTicketCajaFuerte').style.display = 'none';
  document.getElementById('btnTicketRendicion').style.display = 'none';
  mostrarTicketComoA4(html);
  showScreen('ticket-screen');
}

// ============================================================
// Arranque
// ============================================================
cargarSesion();
if (session) aplicarSesion();

cargarFamiliasGlobal().then(cargarStock);
cargarProveedoresGlobal();
cargarCerrajerosGlobal();
cargarConfiguracionGlobal();
