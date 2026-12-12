'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT) || 3080;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function getLanIPs() {
  const nets = os.networkInterfaces();
  const wifi = [];
  const other = [];
  for (const [name, list] of Object.entries(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) {
        if (/wi-?fi|wlan|wireless/i.test(name)) wifi.push(net.address);
        else other.push(net.address);
      }
    }
  }
  return [...wifi, ...other];
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/net') {
    const ips = getLanIPs();
    const primaryIp = ips[0] || 'localhost';
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({
      ok: true,
      port: PORT,
      localUrl: `http://localhost:${PORT}`,
      mobileUrl: `http://${primaryIp}:${PORT}`,
      lanIPs: ips,
      serverTime: Date.now()
    }));
  }

  if (urlPath === '/download') {
    const standalonePath = path.join(__dirname, 'Cashflow_App.html');
    return fs.readFile(standalonePath, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Cashflow_App.html not built yet');
      }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': 'attachment; filename="Cashflow_App.html"'
      });
      res.end(data);
    });
  }

  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC_DIR, rel);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || rel === 'sw.js' ? 'no-cache' : 'public, max-age=86400'
    });
    res.end(data);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIPs();
  console.log('\n==================================================');
  console.log('  Cashflow & Invest FX Mobile App (Zero-Config)');
  console.log('==================================================');
  console.log(`  Local (PC)     : http://localhost:${PORT}`);
  if (ips.length) {
    ips.forEach((ip) => console.log(`  Mobile (Wi-Fi) : http://${ip}:${PORT}`));
  }
  console.log('  Tip: Open Mobile URL on iOS Safari / Android Chrome');
  console.log('       -> Tap "Add to Home Screen" for 1-tap offline app!');
  console.log('==================================================\n');
});
