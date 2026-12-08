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

  it('HTTP errors, runtime errors and parse errors carry no key, even when the upstream echoes it', async () => {
    const invalid = () => new Response(`<Error><Message>Invalid Key ${KEY}</Message></Error>`, { status: 400 });
    const refused = async (u: RequestInfo | URL) => Promise.reject(new TypeError(`fetch failed: ${String(u)}`));
    const msgs = [
      await msgOf(fx(invalid)(API)),
      await msgOf(createFetchx({ fetchImpl: refused })(API)),
      await msgOf(fx(() => new Response(`{"echo": ${KEY}}`))(API, { body: 'json' })),
    ];
    expect(msgs[0]).toMatch(/^HttpError: HTTP 400 .*key=\*\*\*/);
    expect(msgs[1]).toMatch(/^TypeError: fetch failed: .*key=\*\*\*/);
    expect(msgs[2]).toMatch(/^SyntaxError/);
    for (const m of msgs) expect(m).not.toContain(KEY);
  });

  it('redact masks key=, an encoded key%3D and a remembered key value anywhere', async () => {
    await fx(() => new Response('[]'))(API);
    const wrapped = `https://web.archive.org/x?u=${encodeURIComponent(API)}`;
    expect(redact(wrapped)).not.toContain(KEY);
    expect(redact(wrapped)).toContain('key%3D***%26format');
    expect(redact(`Invalid Key "${KEY}"`)).toBe('Invalid Key "***"');
  });
});
