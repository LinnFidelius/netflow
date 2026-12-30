// Notfall-Zugang: docker exec -it netflow node server/konto.js passwort Linn
//                 docker exec -it netflow node server/konto.js liste
const readline = require('readline');
const { db } = require('./db');
const { setPassword } = require('./auth');

const [cmd, name] = process.argv.slice(2);
if (cmd === 'liste') {
  for (const u of db.prepare('SELECT name, role, locked, pw IS NOT NULL hat_pw FROM users').all())
    console.log(`${u.name}  (${u.role})${u.locked ? '  gesperrt' : ''}${u.hat_pw ? '' : '  ohne Passwort'}`);
  process.exit(0);
}
if (cmd !== 'passwort' || !name) {
  console.log('Aufruf: node server/konto.js passwort <Name>  |  node server/konto.js liste');
  process.exit(1);
}
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question(`Neues Passwort für ${name} (mind. 8 Zeichen): `, pw => {
  rl.close();
  if (!pw || pw.length < 8) { console.log('Zu kurz – nichts geändert.'); process.exit(1); }
  setPassword(name, pw);
  console.log(`Passwort für ${name} gesetzt, Konto entsperrt, alle Geräte abgemeldet.`);
  process.exit(0);
});
