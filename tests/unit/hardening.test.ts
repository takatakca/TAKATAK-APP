import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { retryDelayMs } from '@/lib/clover/api';
import { readBody, readText } from '@/lib/forms';
import { clientKey } from '@/lib/http';

const URL_X = 'https://takatak-app.test.invalid/api/x';
const req = (headers: Record<string, string>, body?: string) =>
  new NextRequest(URL_X, { method: body === undefined ? 'GET' : 'POST', headers, body });

describe('clé de limitation de débit', () => {
  it('suit l’adresse ajoutée par le mandataire, pas celles envoyées par le client', () => {
    const honest = clientKey(req({ 'x-forwarded-for': '203.0.113.7' }));
    expect(clientKey(req({ 'x-forwarded-for': '198.51.100.1, 203.0.113.7' }))).toBe(honest);
    expect(clientKey(req({ 'x-forwarded-for': '198.51.100.2, 203.0.113.7' }))).toBe(honest);
    expect(clientKey(req({ 'x-forwarded-for': '203.0.113.8' }))).not.toBe(honest);
  });
});

describe('taille des corps de requête', () => {
  it('lit un corps normal', async () => {
    const body = await readBody(req({ 'content-type': 'application/json' }, '{"email":"a@example.test","consent":true}'));
    expect(body).toEqual({ email: 'a@example.test', consent: 'true' });
  });
  it('refuse un corps trop gros', async () => {
    expect(await readBody(req({}, 'a='.padEnd(30_000, 'x')))).toBeNull();
  });
  it('arrête de lire un flux sans longueur annoncée dès que la limite est dépassée', async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(1024).fill(97));
        if (pulled > 1000) controller.close();
      },
    });
    const streamed = new Request(URL_X, { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
    expect(await readText(streamed, 4096)).toBeNull();
    expect(pulled).toBeLessThan(20);
  });
});

describe('attente avant un nouvel essai Clover', () => {
  it('suit Retry-After sans jamais dépasser une minute', () => {
    expect(retryDelayMs('2', 0)).toBe(2_000);
    expect(retryDelayMs('86400', 0)).toBe(60_000);
    expect(retryDelayMs(null, 0)).toBe(500);
    expect(retryDelayMs('pas-un-nombre', 3)).toBe(4_000);
    expect(retryDelayMs(null, 30)).toBe(60_000);
  });
});
