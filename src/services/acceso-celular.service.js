// Con qué dirección se entra al sistema desde un celular, y su código QR
// (Configuración → "Usar en el celular"). Se leen las placas de red de esta
// PC: la de Tailscale (100.64.0.0/10) sirve en cualquier lado, y las del
// router (192.168.x, 10.x, 172.16-31.x) solo con el WiFi del local.
const os = require('node:os');
const QRCode = require('qrcode');

// Placas virtuales (máquinas virtuales, WSL, Docker): desde un celular no se
// llega por ahí, confundirían.
const PLACA_VIRTUAL = /virtual|vmware|vbox|hyper-v|vethernet|wsl|docker|loopback|bluetooth|^br-|^veth/i;

function tipoDeIp(ip) {
  const [a, b] = ip.split('.').map(Number);
  if (a === 100 && b >= 64 && b <= 127) return 'tailscale';
  if ((a === 192 && b === 168) || a === 10 || (a === 172 && b >= 16 && b <= 31)) return 'wifi';
  return null;
}

async function direcciones(puerto, placas = os.networkInterfaces()) {
  const vistas = new Set();
  const lista = [];
  for (const [nombre, ips] of Object.entries(placas)) {
    if (PLACA_VIRTUAL.test(nombre)) continue;
    for (const { family, address, internal } of ips || []) {
      if (internal || (family !== 'IPv4' && family !== 4) || vistas.has(address)) continue;
      const tipo = tipoDeIp(address);
      if (!tipo) continue;
      vistas.add(address);
      const url = `http://${address}:${puerto}/celular/`;
      lista.push({ tipo, url, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
    }
  }
  return lista.sort((x, y) => (x.tipo === 'tailscale' ? 0 : 1) - (y.tipo === 'tailscale' ? 0 : 1));
}

module.exports = { direcciones };
