import { randomBytes, scryptSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, keyedHash, pkcePair, safeEqual, sha256, verifyPassword } from '@/lib/crypto';

describe('crypto', () => {
  it('chiffre et déchiffre (AES-256-GCM), refuse une altération', () => {
    const enc = encryptSecret('jeton-secret');
    expect(enc.startsWith('v1.')).toBe(true);
    expect(enc).not.toContain('jeton-secret');
    expect(decryptSecret(enc)).toBe('jeton-secret');
    expect(encryptSecret('x')).not.toBe(encryptSecret('x'));
    const bad = enc.slice(0, -2) + (enc.endsWith('A') ? 'BB' : 'AA');
    expect(() => decryptSecret(bad)).toThrow();
  });
  it('empreintes et comparaisons', () => {
    expect(sha256('a')).toHaveLength(64);
    expect(keyedHash('a')).not.toBe(sha256('a'));
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    const { verifier, challenge } = pkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it('vérifie un mot de passe au format scripts/hash-password.mjs', () => {
    const salt = randomBytes(16);
    const hash = scryptSync('mot-de-passe-long', salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    const stored = `scrypt$16384$8$1$${salt.toString('base64url')}$${hash.toString('base64url')}`;
    expect(verifyPassword('mot-de-passe-long', stored)).toBe(true);
    expect(verifyPassword('mauvais', stored)).toBe(false);
    expect(verifyPassword('x', 'bcrypt$abc')).toBe(false);
  });
});
