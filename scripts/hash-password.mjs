// Usage : npm run hash-password -- 'mot de passe'  → valeur pour ADMIN_PASSWORD_HASH.
import { randomBytes, scryptSync } from 'node:crypto';
const pw = process.argv[2];
if (!pw || pw.length < 12) { console.error('Mot de passe de 12 caractères minimum requis.'); process.exit(1); }
const N = 32768, r = 8, p = 1;
const salt = randomBytes(16);
const hash = scryptSync(pw, salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 });
console.log(`scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${hash.toString('base64url')}`);
