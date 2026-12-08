import { describe, expect, it } from 'vitest';
import { BlockedError, createFetchx, redact } from './fetchx.ts';

const FEED = 'https://mtnpowder.com/feed?resortId=65';
const fx = (res: () => Response) => createFetchx({ fetchImpl: async () => res() });

describe('fetchx block detection', () => {
  it('passes a 200 whose only Imperva traces are its cookies and CDN headers', async () => {
    const headers = new Headers([
      ['content-type', 'application/json'],
      ['set-cookie', 'incap_ses_1234_2271506=abc; path=/; Domain=.mtnpowder.com'],
      ['set-cookie', 'visid_incap_2271506=def; expires=Wed, 13 Oct 2027 01:55:00 GMT'],
      ['x-cdn', 'Incapsula'],
      ['x-iinfo', '7-1234-0 0CNN RT(1760320555)'],
    ]);
    const res = await fx(() => new Response('{"Name":"Solitude"}', { headers }))(FEED);
    expect(res).toMatchObject({ status: 200, blocked: false, data: '{"Name":"Solitude"}' });
  });

  it('throws BlockedError on Imperva challenge and block pages', async () => {
    const challenge = '<html><head><META NAME="ROBOTS"></head><iframe src="/_Incapsula_Resource?x=1"></iframe></html>';
    await expect(fx(() => new Response(challenge))(FEED)).rejects.toBeInstanceOf(BlockedError);
    const block = 'Request unsuccessful. Incapsula incident ID: 1';
    await expect(fx(() => new Response(block, { status: 403 }))(FEED)).rejects.toBeInstanceOf(BlockedError);
    const cf = () => new Response('<title>Just a moment...</title>', { status: 403, headers: { 'cf-mitigated': '1' } });
    expect(await fx(cf)(FEED, { allowBlocked: true, allowStatus: true })).toMatchObject({ status: 403, blocked: true });
  });
});

describe('fetchx never leaks a key', () => {
  const KEY = 'K3yd3adb33f0123456789abcdefABCDE'; // a fake 32-char key
  const API = `https://www.udottraffic.utah.gov/api/v2/get/messagesigns?key=${KEY}&format=json`;
  const msgOf = (p: Promise<unknown>) =>
    p.then(
      () => '',
      (e: unknown) => String(e),
    );

  it('HTTP, runtime and JSON errors carry no key, also one the upstream echoes whole or cut', async () => {
    const invalid = () => new Response(`<Error><Message>Invalid Key ${KEY}</Message></Error>`, { status: 400 });
    // Only rememberSecret (fetchx learning the key it sent) can mask these: no 'key=' marks them.
    const echo = async () => Promise.reject(new TypeError(`bad credential ${KEY} (${KEY.slice(0, 16)}…)`));
    const msgs = [
      await msgOf(fx(invalid)(API)),
      await msgOf(createFetchx({ fetchImpl: echo })(API)),
      await msgOf(fx(() => new Response(KEY))(API, { body: 'json' })), // V8 would quote its first 10 characters
    ];
    expect(msgs).toEqual([
      expect.stringMatching(/^HttpError: HTTP 400 .*key=\*\*\*&format=json$/),
      'TypeError: bad credential *** (***…)',
      'SyntaxError: invalid JSON (32 bytes)',
    ]);
  });

  it('redact masks key= and key%3D, also after an encoded ? or &, without a remembered key', () => {
    const k = 'Zz9unrememberedSecretValue000000';
    const api = `https://x.test/get?key=${k}&format=json`;
    for (const s of [
      api,
      encodeURIComponent(api),
      `x?u=${encodeURIComponent(`https://a/b?format=json&key=${k}`)}`,
      api.replace('?', '%3F'),
      `see key%3D${k}`,
    ]) {
      expect(redact(s), s).not.toContain(k.slice(0, 8));
    }
    expect(redact(encodeURIComponent(api))).toContain('%3Fkey%3D***%26format');
  });
});
