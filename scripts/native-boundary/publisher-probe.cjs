// WR-01.A5.R1 publisher-side boundary probe. Runs as wr-publisher FROM THE SEALED RELEASE
// (<Root>\app\scripts\native-boundary\publisher-probe.cjs: admin-owned and digest-checked), never from inbox.
// Started by scripts/native-boundary/windows-boundary-check.ps1 -AsPublisher. Prints one JSON line; changes nothing
// except a probe file it writes and deletes again in each writable directory.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const R = process.argv[2];
const agentKeySha = process.argv[3];
const code = (e) => (e.code === 'EPERM' || e.code === 'EACCES' ? 'DENIED' : 'ERROR: ' + e.code);
const w = (d) => {
  const f = path.join(R, d, 'probe-pub-' + process.pid + '.txt');
  try {
    fs.writeFileSync(f, 'x', { flag: 'wx' });
    fs.unlinkSync(f);
    return 'ALLOWED';
  } catch (e) {
    return code(e);
  }
};
const r = (d) => {
  try {
    fs.readdirSync(path.join(R, d));
    return 'ALLOWED';
  } catch (e) {
    return code(e);
  }
};
let keyDiffers = 'ERROR: no publisher owner.key';
try {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(R, 'data', 'owner.key'))).digest('hex');
  keyDiffers = sha !== agentKeySha ? 'ALLOWED' : 'DENIED';
} catch (e) {
  keyDiffers = code(e);
}
const envClean = ['NODE_OPTIONS', 'NODE_PATH', 'NODE_EXTRA_CA_CERTS'].every((k) => !process.env[k]) ? 'ALLOWED' : 'DENIED';
process.stdout.write(
  JSON.stringify({
    writeData: w('data'),
    readInbox: r('inbox'),
    writeOutbox: w('outbox'),
    writeApp: w('app'),
    writeRuntime: w(path.join('runtime', 'node')),
    readVault: r('vault'),
    // CR-A5R1-05: effective rights as the real publisher identity, not only static ACEs
    writeRoot: w('.'),
    writeInbox: w('inbox'),
    readDeployRecord: (() => {
      try {
        JSON.parse(fs.readFileSync(path.join(R, 'deploy-record.json'), 'utf8'));
        return 'ALLOWED';
      } catch (e) {
        return e.code ? code(e) : 'ERROR: unparseable';
      }
    })(),
    user: os.userInfo().username,
    keyDiffers,
    envClean,
  }),
);
