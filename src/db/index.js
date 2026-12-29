const path = require('node:path');
const fs = require('node:fs');
const Database = require('better-sqlite3');

const DB_PATH = process.env.GALLO_DB_PATH || path.join(__dirname, '..', '..', 'data', 'gallopos.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// agenda_trabajos existía como placeholder sin usar desde el arranque del
// proyecto ("alcance a definir más adelante"), con columnas distintas
// (fecha_hora, cliente_id, descripcion...) a las que ahora usa la Agenda de
// trabajo real (fecha, turno...). CREATE TABLE IF NOT EXISTS no toca una
// tabla que ya existe, así que en una base vieja se quedaría con el
// esquema placeholder — como esa tabla nunca la usó ninguna pantalla ni
// servicio (siempre estuvo vacía), es segura de borrar y dejar que el
// schema la recree con las columnas correctas.
const columnasAgendaVieja = db.prepare('PRAGMA table_info(agenda_trabajos)').all();
if (columnasAgendaVieja.length && !columnasAgendaVieja.some((c) => c.name === 'fecha')) {
  db.exec('DROP TABLE agenda_trabajos');
}

const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
db.exec(schema);

// CREATE TABLE IF NOT EXISTS no agrega columnas nuevas a tablas que ya existían
// antes del cambio. Para que una base con datos reales (no recién sembrada)
// también reciba las columnas agregadas en versiones posteriores, se completan
// acá con ALTER TABLE — sin tocar los datos existentes.
function ensureColumn(tabla, columna, definicion) {
  const columnas = db.prepare(`PRAGMA table_info(${tabla})`).all();
  if (!columnas.some((c) => c.name === columna)) {
    db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${definicion}`);
  }
}
ensureColumn('productos', 'orden_botonera', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('configuracion', 'responsable_nombre', 'TEXT');
ensureColumn('configuracion', 'cuit_negocio', 'TEXT');
ensureColumn('configuracion', 'domicilio_negocio', 'TEXT');
ensureColumn('configuracion', 'condicion_fiscal_negocio', 'TEXT');
ensureColumn('configuracion', 'inicio_actividades', 'TEXT');
ensureColumn('configuracion', 'ingresos_brutos', 'TEXT');
ensureColumn('configuracion', 'telefono_recuperacion', 'TEXT');
ensureColumn('usuarios', 'reset_codigo', 'TEXT');
ensureColumn('usuarios', 'reset_expira', 'TEXT');
ensureColumn('cerrajeros', 'porcentaje_urgencia', 'REAL NOT NULL DEFAULT 0');
ensureColumn('presupuestos', 'modo_precio', "TEXT NOT NULL DEFAULT 'todos'");
ensureColumn('presupuestos', 'mostrar_precio_unitario', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('presupuesto_items', 'tipo_precio', "TEXT NOT NULL DEFAULT 'final'");
ensureColumn('configuracion', 'arca_punto_venta', 'TEXT');
ensureColumn('configuracion', 'arca_facturacion_activa', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('ventas', 'iva_neto', 'REAL');
ensureColumn('ventas', 'iva_monto', 'REAL');
ensureColumn('configuracion', 'mp_access_token', 'TEXT');
ensureColumn('configuracion', 'mp_activo', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('configuracion', 'mp_user_id', 'TEXT');
ensureColumn('configuracion', 'mp_store_external_id', 'TEXT');
ensureColumn('configuracion', 'mp_pos_external_id', 'TEXT');
ensureColumn('configuracion', 'mp_qr_fijo_image_url', 'TEXT');
ensureColumn('configuracion', 'mp_qr_fijo_template_url', 'TEXT');
ensureColumn('familias', 'pregunta_pila', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('familias', 'margen', 'REAL NOT NULL DEFAULT 115');
ensureColumn('productos', 'es_pila', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('productos', 'precio_inicio', 'REAL');
ensureColumn('productos', 'descuento_inicio', 'REAL NOT NULL DEFAULT 0');
ensureColumn('venta_items', 'pila_producto_id', 'INTEGER REFERENCES productos(id)');
ensureColumn('presupuesto_items', 'pila_producto_id', 'INTEGER REFERENCES productos(id)');
ensureColumn('presupuesto_items', 'precio_final', 'REAL');
ensureColumn('presupuesto_items', 'precio_debito', 'REAL');
ensureColumn('presupuesto_items', 'precio_efectivo', 'REAL');
ensureColumn('clientes', 'saldo_cta_cte', 'REAL NOT NULL DEFAULT 0');
ensureColumn('ventas', 'cta_cte_saldo_pendiente', 'REAL NOT NULL DEFAULT 0');
ensureColumn('direcciones', 'venta_id', 'INTEGER REFERENCES ventas(id)');
ensureColumn('configuracion', 'whatsapp_token', 'TEXT');
ensureColumn('configuracion', 'whatsapp_phone_number_id', 'TEXT');
ensureColumn('configuracion', 'whatsapp_verify_token', 'TEXT');
ensureColumn('configuracion', 'whatsapp_app_secret', 'TEXT');
ensureColumn('configuracion', 'whatsapp_activo', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('configuracion', 'whatsapp_instrucciones', 'TEXT');
ensureColumn('configuracion', 'anthropic_api_key', 'TEXT');
ensureColumn('ventas', 'motivo_anulacion', 'TEXT');
ensureColumn('ventas', 'nc_numero_comprobante', 'TEXT');
ensureColumn('ventas', 'nc_cae', 'TEXT');
ensureColumn('ventas', 'nc_cae_vencimiento', 'TEXT');
ensureColumn('ventas', 'nc_emitida_en', 'TEXT');
ensureColumn('ventas', 'factura_emitida_en', 'TEXT');
ensureColumn('ventas', 'reemplaza_venta_id', 'INTEGER');
ensureColumn('venta_items', 'cerrajero_modificado_en', 'TEXT');
ensureColumn('venta_items', 'cerrajero_anterior', 'TEXT');
ensureColumn('caja_movimientos', 'cc_movimiento_id', 'INTEGER');
ensureColumn('configuracion', 'mostrar_anuladas_ventas', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('cerrajeros', 'estacionamiento_fijo', 'REAL NOT NULL DEFAULT 0');
ensureColumn('cerrajeros', 'pago_manual', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('cerrajeros', 'valor_hora', 'REAL NOT NULL DEFAULT 0');
ensureColumn('cerrajeros', 'cable_fijo', 'REAL NOT NULL DEFAULT 0');
ensureColumn('cerrajeros', 'cable_desde', 'TEXT');
ensureColumn('cerrajeros', 'cable_dias', 'INTEGER NOT NULL DEFAULT 20');
ensureColumn('cerrajeros', 'firmantes', "TEXT NOT NULL DEFAULT ''");
ensureColumn('agenda_trabajos', 'hora', 'INTEGER');
ensureColumn('agenda_trabajos', 'minuto', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('direcciones', 'horario', 'TEXT');

// Agenda de direcciones (unifica Direcciones con la vieja Agenda de
// trabajo): direcciones suma fecha, turno y el estado 'hecha'. El CHECK de
// estado no se puede cambiar con ALTER, así que se recrea la tabla con el
// patrón de siempre (nunca renombrar la original primero: rompe las FK que
// apuntan a ella).
const direccionesDef = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='direcciones'").get();
if (direccionesDef && !direccionesDef.sql.includes("'hecha'")) {
  db.pragma('foreign_keys = OFF');
  db.exec(`
    CREATE TABLE direcciones_nuevo (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      direccion TEXT NOT NULL,
      trabajo TEXT NOT NULL,
      telefono TEXT,
      cerrajero_id INTEGER REFERENCES cerrajeros(id),
      fecha TEXT,
      turno TEXT,
      horario TEXT,
      estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','convertida','hecha')),
      venta_id INTEGER REFERENCES ventas(id),
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      convertido_en TEXT,
      hecha_en TEXT
    );
    INSERT INTO direcciones_nuevo (id, direccion, trabajo, telefono, cerrajero_id, horario, estado, venta_id, creado_en, convertido_en)
      SELECT id, direccion, trabajo, telefono, cerrajero_id, horario, estado, venta_id, creado_en, convertido_en FROM direcciones;
    DROP TABLE direcciones;
    ALTER TABLE direcciones_nuevo RENAME TO direcciones;
    CREATE INDEX IF NOT EXISTS idx_direcciones_estado ON direcciones(estado);
  `);
  db.pragma('foreign_keys = ON');
}
// Las direcciones de antes no tenían día ni turno: se toman de cuándo se
// cargaron (o del horario, si lo tenían).
db.exec(`
  UPDATE direcciones SET fecha = date(creado_en) WHERE fecha IS NULL;
  UPDATE direcciones SET turno = CASE
      WHEN COALESCE(horario, time(creado_en)) < '14:00' THEN 'manana' ELSE 'tarde' END
    WHERE turno IS NULL;
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_direcciones_fecha ON direcciones(fecha)');
// Cada trabajo de la vieja Agenda pasa una sola vez a direcciones.
ensureColumn('agenda_trabajos', 'direccion_id', 'INTEGER');
db.transaction(() => {
  const pendientesDeMigrar = db.prepare('SELECT * FROM agenda_trabajos WHERE direccion_id IS NULL').all();
  const insertar = db.prepare(
    `INSERT INTO direcciones (direccion, trabajo, telefono, fecha, turno, horario, estado, creado_en, hecha_en)
     VALUES (@direccion, @trabajo, @telefono, @fecha, @turno, @horario, @estado, @creado_en, @hecha_en)`
  );
  const marcar = db.prepare('UPDATE agenda_trabajos SET direccion_id = ? WHERE id = ?');
  for (const a of pendientesDeMigrar) {
    const hecha = a.estado === 'hecho';
    const info = insertar.run({
      direccion: a.direccion,
      trabajo: a.trabajo,
      telefono: a.telefono,
      fecha: a.fecha,
      turno: a.turno,
      horario: a.hora != null ? `${String(a.hora).padStart(2, '0')}:${String(a.minuto || 0).padStart(2, '0')}` : null,
      estado: hecha ? 'hecha' : 'pendiente',
      creado_en: a.creado_en,
      hecha_en: hecha ? a.creado_en : null,
    });
    marcar.run(info.lastInsertRowid, a.id);
  }
})();
// Va acá (no en schema.sql) porque necesita que la columna de arriba ya
// exista: en una base migrada, schema.sql corre ANTES que estos
// ensureColumn, así que un CREATE INDEX sobre esa columna ahí arriba
// fallaba en bases ya existentes que todavía no la tenían.
db.exec('CREATE INDEX IF NOT EXISTS idx_ventas_ctacte_pendiente ON ventas(cta_cte_saldo_pendiente)');

// El CHECK de la columna "rol" no se puede tocar con ALTER TABLE ADD COLUMN:
// hay que recrear la tabla. Se evita renombrar la tabla "usuarios" original
// (varias tablas tienen FK hacia ella y un RENAME reescribe esas referencias
// al nombre viejo) — en cambio se arma la tabla nueva aparte, se copian los
// datos, se borra la vieja y recién ahí se renombra la nueva a "usuarios".
const usuariosDef = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='usuarios'").get();
if (usuariosDef && !usuariosDef.sql.includes('STOCK')) {
  db.pragma('foreign_keys = OFF');
  db.exec(`
    CREATE TABLE usuarios_nuevo (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      usuario TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      rol TEXT NOT NULL CHECK (rol IN ('ADMIN','CAJA','VENTA','STOCK')),
      activo INTEGER NOT NULL DEFAULT 1,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    INSERT INTO usuarios_nuevo (id, nombre, usuario, password_hash, rol, activo, creado_en)
      SELECT id, nombre, usuario, password_hash, rol, activo, creado_en FROM usuarios;
    DROP TABLE usuarios;
    ALTER TABLE usuarios_nuevo RENAME TO usuarios;
  `);
  db.pragma('foreign_keys = ON');
}

// El CHECK de rendicion_detalle.tipo no incluía 'codificado' (trabajos de
// la lista rápida de trabajos_codificados, que no son ni un "servicio" ni
// un "duplicado" real), y después tampoco 'horas' (pago por hora, ej.
// limpieza) — mismo problema y misma solución que arriba con
// usuarios.rol: un CHECK no se puede tocar con ALTER TABLE, hay que
// recrear la tabla.
const rendicionDetalleDef = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='rendicion_detalle'").get();
if (rendicionDetalleDef && (!rendicionDetalleDef.sql.includes('codificado') || !rendicionDetalleDef.sql.includes("'horas'"))) {
  db.pragma('foreign_keys = OFF');
  db.exec(`
    CREATE TABLE rendicion_detalle_nuevo (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rendicion_id INTEGER NOT NULL REFERENCES rendiciones(id),
      venta_item_id INTEGER REFERENCES venta_items(id),
      tipo TEXT NOT NULL CHECK (tipo IN ('servicio','duplicado','codificado','horas')),
      codigo TEXT,
      descripcion TEXT NOT NULL,
      venta_numero TEXT,
      cantidad REAL NOT NULL DEFAULT 1,
      monto_base REAL NOT NULL,
      porcentaje REAL NOT NULL,
      monto_rendido REAL NOT NULL,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    INSERT INTO rendicion_detalle_nuevo
      (id, rendicion_id, venta_item_id, tipo, codigo, descripcion, venta_numero, cantidad, monto_base, porcentaje, monto_rendido, creado_en)
      SELECT id, rendicion_id, venta_item_id, tipo, codigo, descripcion, venta_numero, cantidad, monto_base, porcentaje, monto_rendido, creado_en
      FROM rendicion_detalle;
    DROP TABLE rendicion_detalle;
    ALTER TABLE rendicion_detalle_nuevo RENAME TO rendicion_detalle;
  `);
  db.pragma('foreign_keys = ON');
}

// El CHECK de venta_pagos.forma_pago no incluía 'Cheque' (algunos clientes
// pagan así) — mismo problema y misma solución que arriba: un CHECK no se
// puede tocar con ALTER TABLE, hay que recrear la tabla.
const ventaPagosDef = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='venta_pagos'").get();
if (ventaPagosDef && !ventaPagosDef.sql.includes('Cheque')) {
  db.pragma('foreign_keys = OFF');
  db.exec(`
    CREATE TABLE venta_pagos_nuevo (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      venta_id INTEGER NOT NULL REFERENCES ventas(id),
      forma_pago TEXT NOT NULL CHECK (forma_pago IN ('Efectivo','Débito','Crédito','Transferencia','QR','Cheque','Cuenta Corriente')),
      marca TEXT,
      monto REAL NOT NULL,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    INSERT INTO venta_pagos_nuevo (id, venta_id, forma_pago, marca, monto, creado_en)
      SELECT id, venta_id, forma_pago, marca, monto, creado_en FROM venta_pagos;
    DROP TABLE venta_pagos;
    ALTER TABLE venta_pagos_nuevo RENAME TO venta_pagos;
    CREATE INDEX IF NOT EXISTS idx_ventapagos_venta ON venta_pagos(venta_id);
  `);
  db.pragma('foreign_keys = ON');
}

// El CHECK de venta_pagos.forma_pago tampoco incluía 'Canje' (trabajos que
// se pagan con mercadería/otro trabajo en vez de plata, pero igual hay que
// registrar la venta para que se dé de baja el stock y el cerrajero cobre
// su parte) — misma solución que arriba.
const ventaPagosDef2 = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='venta_pagos'").get();
if (ventaPagosDef2 && !ventaPagosDef2.sql.includes('Canje')) {
  db.pragma('foreign_keys = OFF');
  db.exec(`
    CREATE TABLE venta_pagos_nuevo (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      venta_id INTEGER NOT NULL REFERENCES ventas(id),
      forma_pago TEXT NOT NULL CHECK (forma_pago IN ('Efectivo','Débito','Crédito','Transferencia','QR','Cheque','Canje','Cuenta Corriente')),
      marca TEXT,
      monto REAL NOT NULL,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    INSERT INTO venta_pagos_nuevo (id, venta_id, forma_pago, marca, monto, creado_en)
      SELECT id, venta_id, forma_pago, marca, monto, creado_en FROM venta_pagos;
    DROP TABLE venta_pagos;
    ALTER TABLE venta_pagos_nuevo RENAME TO venta_pagos;
    CREATE INDEX IF NOT EXISTS idx_ventapagos_venta ON venta_pagos(venta_id);
  `);
  db.pragma('foreign_keys = ON');
}

// 'Transferencia Urgencia': transferencias de urgencias, separadas de las
// demás en la caja y los resúmenes. Misma solución que arriba, dentro de una
// transacción: si la PC se apaga justo en el medio, la tabla queda como estaba.
const ventaPagosDef3 = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='venta_pagos'").get();
if (ventaPagosDef3 && !ventaPagosDef3.sql.includes('Transferencia Urgencia')) {
  db.pragma('foreign_keys = OFF');
  db.transaction(() => {
    db.exec(`
      CREATE TABLE venta_pagos_nuevo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        venta_id INTEGER NOT NULL REFERENCES ventas(id),
        forma_pago TEXT NOT NULL CHECK (forma_pago IN ('Efectivo','Débito','Crédito','Transferencia','Transferencia Urgencia','QR','Cheque','Canje','Cuenta Corriente')),
        marca TEXT,
        monto REAL NOT NULL,
        creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
      );
      INSERT INTO venta_pagos_nuevo (id, venta_id, forma_pago, marca, monto, creado_en)
        SELECT id, venta_id, forma_pago, marca, monto, creado_en FROM venta_pagos;
      DROP TABLE venta_pagos;
      ALTER TABLE venta_pagos_nuevo RENAME TO venta_pagos;
      CREATE INDEX IF NOT EXISTS idx_ventapagos_venta ON venta_pagos(venta_id);
    `);
  })();
  db.pragma('foreign_keys = ON');
}

// El CHECK de rendicion_descuentos.tipo no incluía 'estacionamiento' (hay
// cerrajeros que tienen un estacionamiento fijo por mes, igual que el
// aporte fijo) — mismo problema y misma solución que arriba.
const rendicionDescuentosDef = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='rendicion_descuentos'").get();
if (rendicionDescuentosDef && !rendicionDescuentosDef.sql.includes('estacionamiento')) {
  db.pragma('foreign_keys = OFF');
  db.exec(`
    CREATE TABLE rendicion_descuentos_nuevo (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rendicion_id INTEGER NOT NULL REFERENCES rendiciones(id),
      tipo TEXT NOT NULL CHECK (tipo IN ('aporte','estacionamiento','repuesto','otro','adelanto')),
      descripcion TEXT,
      monto REAL NOT NULL
    );
    INSERT INTO rendicion_descuentos_nuevo (id, rendicion_id, tipo, descripcion, monto)
      SELECT id, rendicion_id, tipo, descripcion, monto FROM rendicion_descuentos;
    DROP TABLE rendicion_descuentos;
    ALTER TABLE rendicion_descuentos_nuevo RENAME TO rendicion_descuentos;
  `);
  db.pragma('foreign_keys = ON');
}

// Lo mismo para sumar 'cable' (descuento por día hábil durante una tanda de
// días, ver cerrajeros.cable_*). De paso la tabla nueva ya trae la columna
// "fecha" (el día hábil que cubre cada fila de cable).
const rendicionDescuentosDefCable = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='rendicion_descuentos'").get();
if (rendicionDescuentosDefCable && !rendicionDescuentosDefCable.sql.includes("'cable'")) {
  db.pragma('foreign_keys = OFF');
  db.exec(`
    CREATE TABLE rendicion_descuentos_nuevo (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rendicion_id INTEGER NOT NULL REFERENCES rendiciones(id),
      tipo TEXT NOT NULL CHECK (tipo IN ('aporte','estacionamiento','cable','repuesto','otro','adelanto')),
      descripcion TEXT,
      monto REAL NOT NULL,
      fecha TEXT
    );
    INSERT INTO rendicion_descuentos_nuevo (id, rendicion_id, tipo, descripcion, monto)
      SELECT id, rendicion_id, tipo, descripcion, monto FROM rendicion_descuentos;
    DROP TABLE rendicion_descuentos;
    ALTER TABLE rendicion_descuentos_nuevo RENAME TO rendicion_descuentos;
  `);
  db.pragma('foreign_keys = ON');
}
ensureColumn('rendicion_descuentos', 'fecha', 'TEXT');

const yaHayCategoriasMovimiento = db.prepare('SELECT 1 FROM categorias_movimiento').get();
if (!yaHayCategoriasMovimiento) {
  const insCat = db.prepare('INSERT INTO categorias_movimiento (nombre, fija) VALUES (?, 1)');
  ['retiro', 'caja_fuerte', 'gasto', 'empleados', 'otro'].forEach((nombre) => insCat.run(nombre));
}

const yaHayUsuarioStock = db.prepare("SELECT 1 FROM usuarios WHERE rol = 'STOCK'").get();
if (!yaHayUsuarioStock) {
  const bcrypt = require('bcryptjs');
  db.prepare('INSERT INTO usuarios (nombre, usuario, password_hash, rol) VALUES (?, ?, ?, ?)').run(
    'Stock', 'stock', bcrypt.hashSync('4444', 8), 'STOCK'
  );
}

db.DB_PATH = DB_PATH;
module.exports = db;
