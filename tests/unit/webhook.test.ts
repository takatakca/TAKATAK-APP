import { describe, expect, it } from 'vitest';
import { parseWebhook, webhookAuthorized } from '@/lib/clover/webhook';

describe('parseWebhook', () => {
  it('reconnaît le code de vérification', () => {
    expect(parseWebhook({ verificationCode: 'abc-123' })).toEqual({ kind: 'verification', code: 'abc-123' });
  });
  it('analyse les événements par marchand et préfixe', () => {
    const r = parseWebhook({
      appId: 'F4TMP23FM7K5M',
      merchants: { MERCH12345: [{ objectId: 'O:ORDER1', type: 'update', ts: 1700000000000 }, { objectId: 'I:ITEM9', type: 'DELETE', ts: 5 }] },
    });
    expect(r.kind).toBe('events');
    if (r.kind !== 'events') return;
    expect(r.appId).toBe('F4TMP23FM7K5M');
    expect(r.events).toEqual([
      { merchantId: 'MERCH12345', objectId: 'O:ORDER1', type: 'UPDATE', ts: 1700000000000, prefix: 'O', id: 'ORDER1' },
      { merchantId: 'MERCH12345', objectId: 'I:ITEM9', type: 'DELETE', ts: 5, prefix: 'I', id: 'ITEM9' },
    ]);
  });
  it('ignore les identifiants invalides et refuse les corps invalides', () => {
    const r = parseWebhook({ merchants: { 'bad id!': [{ objectId: 'O:1', type: 'CREATE', ts: 1 }], GOOD123: [{ objectId: 'O:../x', type: 'CREATE' }] } });
    expect(r).toEqual({ kind: 'events', appId: null, events: [] });
    expect(parseWebhook(null).kind).toBe('invalid');
    expect(parseWebhook([]).kind).toBe('invalid');
    expect(parseWebhook({ foo: 1 }).kind).toBe('invalid');
  });
  it('compare l’en-tête X-Clover-Auth à temps constant', () => {
    expect(webhookAuthorized('secret', 'secret')).toBe(true);
    expect(webhookAuthorized('secreT', 'secret')).toBe(false);
    expect(webhookAuthorized(null, 'secret')).toBe(false);
    expect(webhookAuthorized('x', '')).toBe(false);
  });
});
