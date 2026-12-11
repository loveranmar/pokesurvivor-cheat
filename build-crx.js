const fs = require('fs');
const path = require('path');
const CRX = require('crx');

const keyPath = path.join(__dirname, 'keys', 'key.pem');
let key;
if (fs.existsSync(keyPath)) {
  key = fs.readFileSync(keyPath);
} else {
  const crypto = require('crypto');
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  fs.mkdirSync(path.dirname(keyPath), { recursive: true });
  fs.writeFileSync(keyPath, privateKey);
  key = privateKey;
}

new CRX({ privateKey: key })
  .load(path.join(__dirname, 'extension'))
  .then(arch => arch.pack())
  .then(buf => {
    fs.writeFileSync(path.join(__dirname, 'pokesurvivor-cheats.crx'), buf);
    console.log('built pokesurvivor-cheats.crx (' + buf.length + ' bytes)');
  })
  .catch(e => { console.error(e); process.exit(1); });
