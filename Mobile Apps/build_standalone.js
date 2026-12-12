'use strict';
// Builds a 100% standalone, single-file Cashflow_App.html that works offline on Android/iOS/PC
// with ZERO server, ZERO Wi-Fi, and ZERO ES-module CORS/file:// restrictions.
const fs = require('fs');
const path = require('path');

const pub = path.join(__dirname, 'public');
const out = path.join(__dirname, 'Cashflow_App.html');

const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'app.css'), 'utf8');

function stripModuleSyntax(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/\bexport\s+(async\s+)?function\b/g, '$1function')
    .replace(/\bexport\s+(const|let|var)\b/g, '$1');
}

const jsBundle = [
  stripModuleSyntax(fs.readFileSync(path.join(pub, 'js', 'engine.js'), 'utf8')),
  stripModuleSyntax(fs.readFileSync(path.join(pub, 'js', 'store.js'), 'utf8')),
  stripModuleSyntax(fs.readFileSync(path.join(pub, 'js', 'qr.js'), 'utf8')),
  stripModuleSyntax(fs.readFileSync(path.join(pub, 'js', 'ui.js'), 'utf8'))
].join('\n\n');

const standalone = html
  .replace(/<link rel="manifest"[^>]*>\s*/i, '')
  .replace(/<link rel="stylesheet" href="\.\/app\.css">/i, () => `<style>\n${css}\n</style>`)
  .replace(/<script type="module" src="\.\/js\/ui\.js"><\/script>/i, () => `<script>\n(function(){\n'use strict';\n${jsBundle}\n})();\n</script>`);

fs.writeFileSync(out, standalone, 'utf8');
const assetDir = path.join(__dirname, 'android-apk', 'app', 'src', 'main', 'assets');
fs.mkdirSync(assetDir, { recursive: true });
fs.writeFileSync(path.join(assetDir, 'index.html'), standalone, 'utf8');
const iosDir = path.join(__dirname, 'ios-app');
fs.mkdirSync(iosDir, { recursive: true });
fs.writeFileSync(path.join(iosDir, 'index.html'), standalone, 'utf8');
console.log(`Built ${out}, android-apk & ios-app assets (${Buffer.byteLength(standalone, 'utf8')} bytes)`);
