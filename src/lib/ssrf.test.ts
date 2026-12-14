import type https from 'node:https';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { PassThrough } from 'node:stream';
import zlib from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  SsrfError,
  assertSafeExternalUrl,
  createPinnedLookup,
  createSsrfSafeFetch,
  isBlockedIp,
  validateExternalUrl,
  type DnsLookupFn,
} from './ssrf';

function createMockHttpsRequest(
  handler: (
    options: https.RequestOptions,
    callback: (res: IncomingMessage) => void,
    req: PassThrough,
  ) => void,
): typeof https.request {
  return ((
    options: https.RequestOptions,
    callback?: (res: IncomingMessage) => void,
  ) => {
    const req = new PassThrough();
    queueMicrotask(() => {
      if (callback) {
        handler(options, callback, req);
      }
    });
    return req as unknown as ClientRequest;
  }) as unknown as typeof https.request;
}

describe('isBlockedIp', () => {
  it('blocks private, loopback, link-local, CGNAT, documentation, multicast, and reserved IPv4 addresses', () => {
    const blockedIpv4 = [
      '0.0.0.0',
      '0.255.255.255',
      '10.0.0.1',
      '10.255.255.254',
      '100.64.0.1',
      '100.127.255.254',
      '127.0.0.1',
      '127.12.34.56',
      '169.254.0.1',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.254',
      '192.0.0.1',
      '192.0.2.1',
      '192.168.0.1',
      '192.168.255.254',
      '198.18.0.1',
      '198.19.255.254',
      '198.51.100.1',
      '203.0.113.1',
      '224.0.0.1',
      '239.255.255.255',
      '240.0.0.1',
      '255.255.255.255',
    ];

    for (const ip of blockedIpv4) {
      expect(isBlockedIp(ip), `expected ${ip} to be blocked`).toBe(true);
    }
  });

  it('allows public IPv4 addresses including boundaries adjacent to blocked ranges', () => {
    const publicIpv4 = [
      '1.1.1.1',
      '8.8.8.8',
      '93.184.216.34',
      '100.63.255.255',
      '100.128.0.1',
      '172.15.255.255',
      '172.32.0.1',
      '192.167.255.255',
      '192.169.0.1',
      '198.17.255.255',
      '198.20.0.1',
    ];

    for (const ip of publicIpv4) {
      expect(isBlockedIp(ip), `expected ${ip} to be allowed`).toBe(false);
    }
  });

  it('blocks loopback, unique-local, link-local, multicast, doc, NAT64, IPv4-mapped (dotted & hex), and IPv4-compatible IPv6 addresses', () => {
    const blockedIpv6 = [
      '::',
      '::1',
      '[::1]',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      'febf::1',
      'fe80::1%eth0',
      'ff00::1',
      'ff02::1',
      '2001:db8::1',
      '100::1',
      '64:ff9b::1.1.1.1',
      '64:ff9b::7f00:1',
      '64:ff9b:1::1',
      // IPv4-mapped IPv6 (dotted)
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.1',
      '::ffff:172.16.0.1',
      '::ffff:192.168.1.1',
      '::ffff:0.0.0.0',
      // IPv4-mapped IPv6 (hex)
      '::ffff:7f00:1',
      '::ffff:a9fe:a9fe',
      '::ffff:0a00:0001',
      '::ffff:ac10:0001',
      '::ffff:c0a8:0101',
      // IPv4-compatible IPv6 (dotted & hex)
      '::127.0.0.1',
      '::7f00:1',
      '::10.0.0.1',
      '::169.254.169.254',
      // 6to4 embedding private IPv4
      '2002:7f00:0001::1',
      '2002:a9fe:a9fe::1',
    ];

    for (const ip of blockedIpv6) {
      expect(isBlockedIp(ip), `expected ${ip} to be blocked`).toBe(true);
    }
  });

  it('allows public IPv6 addresses and fails closed on invalid inputs', () => {
    expect(isBlockedIp('2606:4700:4700::1111')).toBe(false);
    expect(isBlockedIp('2001:4860:4860::8888')).toBe(false);

    expect(isBlockedIp('')).toBe(true);
    expect(isBlockedIp('not-an-ip')).toBe(true);
    expect(isBlockedIp('999.1.1.1')).toBe(true);
    expect(isBlockedIp('2001::db8::1')).toBe(true);
  });
});

describe('assertSafeExternalUrl / validateExternalUrl', () => {
  it('rejects non-https schemes, embedded credentials, malformed URLs, and localhost', async () => {
    const rejectedUrls = [
      'http://llm.pylex.my.id/v1',
      'file:///etc/passwd',
      'data:text/plain;base64,SGVsbG8=',
      'ftp://example.com/file',
      'javascript:alert(1)',
      'https://user:pass@llm.pylex.my.id/v1',
      'https://user@llm.pylex.my.id/v1',
      'https://:pass@llm.pylex.my.id/v1',
      'https://localhost/v1',
      'https://api.localhost/v1',
      'https://localhost./v1',
      'https://example.com:0/v1',
      'not-a-url',
    ];

    for (const url of rejectedUrls) {
      await expect(assertSafeExternalUrl(url)).rejects.toThrow(SsrfError);
    }
  });

  it('rejects blocked IP literals including non-canonical IPv4 and IPv4-mapped IPv6 forms', async () => {
    const blockedLiteralUrls = [
      'https://127.0.0.1/v1',
      'https://2130706433/v1', // decimal 127.0.0.1
      'https://0x7f000001/v1', // hex 127.0.0.1
      'https://0177.0.0.1/v1', // octal 127.0.0.1
      'https://127.1/v1', // shorthand 127.0.0.1
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.1/v1',
      'https://192.168.1.1/v1',
      'https://[::1]/v1',
      'https://[::]/v1',
      'https://[fc00::1]/v1',
      'https://[fe80::1]/v1',
      'https://[::ffff:127.0.0.1]/v1',
      'https://[::ffff:7f00:1]/v1',
      'https://[::ffff:169.254.169.254]/v1',
      'https://[::ffff:a9fe:a9fe]/v1',
      'https://[::127.0.0.1]/v1',
      'https://[64:ff9b::7f00:1]/v1',
    ];

    for (const url of blockedLiteralUrls) {
      await expect(validateExternalUrl(url)).rejects.toThrow(SsrfError);
    }
  });

  it('accepts valid public IP literals without invoking DNS lookup', async () => {
    const lookup = vi.fn<DnsLookupFn>();

    const v4 = await assertSafeExternalUrl('https://93.184.216.34/v1', {
      lookup,
    });
    expect(v4.addresses).toEqual([{ address: '93.184.216.34', family: 4 }]);

    const v6 = await assertSafeExternalUrl(
      'https://[2606:4700:4700::1111]/v1',
      { lookup },
    );
    expect(v6.addresses).toEqual([
      { address: '2606:4700:4700::1111', family: 6 },
    ]);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('rejects when DNS returns empty, fails, or contains even one blocked IP alongside public IPs', async () => {
    await expect(
      assertSafeExternalUrl('https://empty.example.com/v1', {
        lookup: async () => [],
      }),
    ).rejects.toThrow(SsrfError);

    await expect(
      assertSafeExternalUrl('https://nxdomain.example.com/v1', {
        lookup: async () => {
          throw new Error('ENOTFOUND');
        },
      }),
    ).rejects.toThrow(SsrfError);

    await expect(
      assertSafeExternalUrl('https://mixed-v4.example.com/v1', {
        lookup: async () => [
          { address: '93.184.216.34', family: 4 },
          { address: '10.0.0.5', family: 4 },
        ],
      }),
    ).rejects.toThrow(SsrfError);

    await expect(
      assertSafeExternalUrl('https://mixed-v6.example.com/v1', {
        lookup: async () => [
          { address: '2606:4700:4700::1111', family: 6 },
          { address: '::ffff:169.254.169.254', family: 6 },
        ],
      }),
    ).rejects.toThrow(SsrfError);
  });

  it('accepts hostnames whose DNS records all resolve to public IPs', async () => {
    const lookup = vi.fn<DnsLookupFn>(async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:4700:4700::1111', family: 6 },
    ]);

    const validated = await assertSafeExternalUrl(
      'https://llm.pylex.my.id/v1/models',
      { lookup },
    );

    expect(lookup).toHaveBeenCalledWith('llm.pylex.my.id', {
      all: true,
      verbatim: true,
    });
    expect(validated.hostname).toBe('llm.pylex.my.id');
    expect(validated.addresses).toEqual([
      { address: '93.184.216.34', family: 4 },
      { address: '2606:4700:4700::1111', family: 6 },
    ]);
  });
});

describe('createPinnedLookup and createSsrfSafeFetch', () => {
  it('pins TCP lookup strictly to pre-validated addresses for both all and single-record callers', async () => {
    const pinned = createPinnedLookup([
      { address: '93.184.216.34', family: 4 },
      { address: '2606:4700:4700::1111', family: 6 },
    ]);

    const allResult = await new Promise<unknown>((resolve, reject) => {
      pinned('evil-rebind.example.com', { all: true }, (err, addresses) => {
        if (err) reject(err);
        else resolve(addresses);
      });
    });
    expect(allResult).toEqual([
      { address: '93.184.216.34', family: 4 },
      { address: '2606:4700:4700::1111', family: 6 },
    ]);

    const singleV6 = await new Promise<{ address: unknown; family: unknown }>(
      (resolve, reject) => {
        pinned('evil-rebind.example.com', { family: 6 }, (err, address, family) => {
          if (err) reject(err);
          else resolve({ address, family });
        });
      },
    );
    expect(singleV6).toEqual({ address: '2606:4700:4700::1111', family: 6 });
  });

  it('prevents DNS rebinding by resolving DNS once and pinning the validated IP with original TLS servername', async () => {
    let lookupCalls = 0;
    const rebindingLookup: DnsLookupFn = async () => {
      lookupCalls += 1;
      // First call returns public IP; any subsequent DNS query would return loopback
      if (lookupCalls === 1) {
        return [{ address: '93.184.216.34', family: 4 }];
      }
      return [{ address: '127.0.0.1', family: 4 }];
    };

    let capturedOptions: https.RequestOptions | undefined;
    const safeFetch = createSsrfSafeFetch({
      lookup: rebindingLookup,
      httpsRequest: createMockHttpsRequest((opts, cb) => {
        capturedOptions = opts;
        const res = new PassThrough() as unknown as IncomingMessage;
        res.statusCode = 200;
        res.statusMessage = 'OK';
        res.headers = { 'content-type': 'application/json' };
        cb(res);
        (res as unknown as PassThrough).end(JSON.stringify({ data: [] }));
      }),
    });

    const response = await safeFetch('https://rebind.example.com/v1/models', {
      headers: {
        Authorization: 'Bearer sk-test',
        Host: 'spoofed.internal',
      },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [] });
    expect(lookupCalls).toBe(1);
    expect(capturedOptions?.servername).toBe('rebind.example.com');
    expect(capturedOptions?.agent).toBe(false);
    expect((capturedOptions?.headers as Record<string, string>)?.host).toBeUndefined();

    // Invoking the lookup passed to https.request must still return the pinned public IP
    const pinnedAddrs = await new Promise<unknown>((resolve, reject) => {
      capturedOptions?.lookup?.(
        'rebind.example.com',
        { all: true },
        (err, addrs) => {
          if (err) reject(err);
          else resolve(addrs);
        },
      );
    });
    expect(pinnedAddrs).toEqual([{ address: '93.184.216.34', family: 4 }]);
    expect(lookupCalls).toBe(1);
  });

  it('rejects all 3xx HTTP redirect responses even if caller requests redirect: follow', async () => {
    for (const status of [301, 302, 303, 307, 308]) {
      const safeFetch = createSsrfSafeFetch({
        lookup: async () => [{ address: '93.184.216.34', family: 4 }],
        httpsRequest: createMockHttpsRequest((_opts, cb) => {
          const res = new PassThrough() as unknown as IncomingMessage;
          res.statusCode = status;
          res.statusMessage = 'Redirect';
          res.headers = { location: 'https://169.254.169.254/latest/meta-data/' };
          cb(res);
        }),
      });

      await expect(
        safeFetch('https://redirect.example.com/v1/models', {
          redirect: 'follow',
        }),
      ).rejects.toThrow(SsrfError);
    }
  });

  it('decompresses gzip responses, supports POST bodies, and honors AbortSignal', async () => {
    const receivedChunks: Buffer[] = [];
    const safeFetch = createSsrfSafeFetch({
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
      httpsRequest: createMockHttpsRequest((_opts, cb, req) => {
        req.on('data', (chunk: Buffer) => receivedChunks.push(chunk));
        req.on('end', () => {
          const res = new PassThrough() as unknown as IncomingMessage;
          res.statusCode = 200;
          res.statusMessage = 'OK';
          res.headers = {
            'content-type': 'application/json',
            'content-encoding': 'gzip',
          };
          cb(res);
          (res as unknown as PassThrough).end(
            zlib.gzipSync(Buffer.from(JSON.stringify({ ok: true }))),
          );
        });
      }),
    });

    const response = await safeFetch('https://api.example.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4o-mini' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-encoding')).toBeNull();
    expect(await response.json()).toEqual({ ok: true });
    expect(Buffer.concat(receivedChunks).toString('utf8')).toBe(
      JSON.stringify({ model: 'gpt-4o-mini' }),
    );

    const controller = new AbortController();
    controller.abort();
    await expect(
      safeFetch('https://api.example.com/v1/models', {
        signal: controller.signal,
      }),
    ).rejects.toThrow();
  });
});
