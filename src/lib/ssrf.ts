import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';
import https from 'node:https';
import net from 'node:net';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import zlib from 'node:zlib';

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export type DnsLookupFn = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<ResolvedAddress[]>;

export interface ValidateExternalUrlOptions {
  lookup?: DnsLookupFn;
}

export interface ValidatedExternalUrl {
  url: URL;
  hostname: string;
  addresses: ResolvedAddress[];
}

export interface SsrfFetchOptions {
  lookup?: DnsLookupFn;
  httpsRequest?: typeof https.request;
}

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfError';
  }
}

interface Ipv4Cidr {
  network: number;
  mask: number;
}

function ipv4OctetsToInt(a: number, b: number, c: number, d: number): number {
  return (((a << 24) | (b << 16) | (c << 8) | d) >>> 0);
}

function cidr4(
  a: number,
  b: number,
  c: number,
  d: number,
  prefixLength: number,
): Ipv4Cidr {
  const mask = prefixLength === 0 ? 0 : ((~0 << (32 - prefixLength)) >>> 0);
  const network = (ipv4OctetsToInt(a, b, c, d) & mask) >>> 0;
  return { network, mask };
}

const BLOCKED_IPV4_CIDRS: readonly Ipv4Cidr[] = [
  cidr4(0, 0, 0, 0, 8), // "This network"
  cidr4(10, 0, 0, 0, 8), // Private (RFC 1918)
  cidr4(100, 64, 0, 0, 10), // CGNAT / Shared Address Space (RFC 6598)
  cidr4(127, 0, 0, 0, 8), // Loopback
  cidr4(169, 254, 0, 0, 16), // Link-local / Cloud Metadata
  cidr4(172, 16, 0, 0, 12), // Private (RFC 1918)
  cidr4(192, 0, 0, 0, 24), // IETF Protocol Assignments
  cidr4(192, 0, 2, 0, 24), // TEST-NET-1
  cidr4(192, 168, 0, 0, 16), // Private (RFC 1918)
  cidr4(198, 18, 0, 0, 15), // Benchmarking
  cidr4(198, 51, 100, 0, 24), // TEST-NET-2
  cidr4(203, 0, 113, 0, 24), // TEST-NET-3
  cidr4(224, 0, 0, 0, 4), // Multicast
  cidr4(240, 0, 0, 0, 4), // Reserved & Broadcast
];

const IPV4_SEGMENT_REGEX = /^(0|[1-9]\d{0,2})$/;
const IPV6_HEX_GROUP_REGEX = /^[0-9a-fA-F]{1,4}$/;
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

function parseIpv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return null;
  }

  const octets: number[] = [];
  for (const part of parts) {
    if (!IPV4_SEGMENT_REGEX.test(part)) {
      return null;
    }
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      return null;
    }
    octets.push(value);
  }

  return ipv4OctetsToInt(octets[0], octets[1], octets[2], octets[3]);
}

function isBlockedIpv4Int(ipInt: number): boolean {
  const unsigned = ipInt >>> 0;
  for (const range of BLOCKED_IPV4_CIDRS) {
    if (((unsigned & range.mask) >>> 0) === range.network) {
      return true;
    }
  }
  return false;
}

function parseIpv6ToGroups(rawIp: string): Uint16Array | null {
  if (!rawIp || rawIp.includes('%')) {
    return null;
  }

  let normalized = rawIp;

  // Convert embedded dotted-quad IPv4 suffix (e.g. ::ffff:127.0.0.1 or ::127.0.0.1)
  // into two 16-bit hex groups.
  if (normalized.includes('.')) {
    const lastColon = normalized.lastIndexOf(':');
    if (lastColon === -1) {
      return null;
    }
    const ipv4Part = normalized.slice(lastColon + 1);
    const ipv4Int = parseIpv4ToInt(ipv4Part);
    if (ipv4Int === null) {
      return null;
    }
    const high = ((ipv4Int >>> 16) & 0xffff).toString(16);
    const low = (ipv4Int & 0xffff).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const doubleColonParts = normalized.split('::');
  if (doubleColonParts.length > 2) {
    return null;
  }

  const leftRaw = doubleColonParts[0];
  const rightRaw = doubleColonParts.length === 2 ? doubleColonParts[1] : null;

  const leftGroups = leftRaw === '' ? [] : leftRaw.split(':');
  const rightGroups =
    rightRaw === null || rightRaw === '' ? [] : rightRaw.split(':');

  const totalExplicit = leftGroups.length + rightGroups.length;
  if (doubleColonParts.length === 1) {
    if (totalExplicit !== 8) {
      return null;
    }
  } else if (totalExplicit >= 8) {
    return null;
  }

  const groups = new Uint16Array(8);
  let idx = 0;

  for (const group of leftGroups) {
    if (!IPV6_HEX_GROUP_REGEX.test(group)) {
      return null;
    }
    groups[idx++] = Number.parseInt(group, 16);
  }

  if (doubleColonParts.length === 2) {
    const missing = 8 - totalExplicit;
    idx += missing;
  }

  for (const group of rightGroups) {
    if (!IPV6_HEX_GROUP_REGEX.test(group)) {
      return null;
    }
    groups[idx++] = Number.parseInt(group, 16);
  }

  return idx === 8 ? groups : null;
}

function isBlockedIpv6Groups(groups: Uint16Array): boolean {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;

  // ::/128 (Unspecified)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0 &&
    g6 === 0 &&
    g7 === 0
  ) {
    return true;
  }

  // ::1/128 (Loopback)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0 &&
    g6 === 0 &&
    g7 === 1
  ) {
    return true;
  }

  // fc00::/7 (Unique-local)
  if ((g0 & 0xfe00) === 0xfc00) {
    return true;
  }

  // fe80::/10 (Link-local)
  if ((g0 & 0xffc0) === 0xfe80) {
    return true;
  }

  // fec0::/10 (Deprecated site-local)
  if ((g0 & 0xffc0) === 0xfec0) {
    return true;
  }

  // ff00::/8 (Multicast)
  if ((g0 & 0xff00) === 0xff00) {
    return true;
  }

  // 2001:db8::/32 (Documentation)
  if (g0 === 0x2001 && g1 === 0x0db8) {
    return true;
  }

  // 100::/64 (Discard-only RFC 6666)
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) {
    return true;
  }

  // 64:ff9b::/96 (NAT64 Well-Known Prefix)
  if (
    g0 === 0x0064 &&
    g1 === 0xff9b &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0
  ) {
    return true;
  }

  // 64:ff9b:1::/48 (NAT64 Local-Use Prefix)
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0x0001) {
    return true;
  }

  // IPv4-mapped IPv6 (::ffff:0:0/96, both dotted and hex forms)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0xffff
  ) {
    const embeddedIpv4 = ((g6 << 16) | g7) >>> 0;
    return isBlockedIpv4Int(embeddedIpv4);
  }

  // IPv4-translated IPv6 (::ffff:0:0:0/96, SIIT)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0xffff &&
    g5 === 0
  ) {
    const embeddedIpv4 = ((g6 << 16) | g7) >>> 0;
    return isBlockedIpv4Int(embeddedIpv4);
  }

  // IPv4-compatible IPv6 (::/96, e.g. ::127.0.0.1 / ::7f00:1)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0
  ) {
    const embeddedIpv4 = ((g6 << 16) | g7) >>> 0;
    return isBlockedIpv4Int(embeddedIpv4);
  }

  // 6to4 (2002::/16) embedding an IPv4 address in g1:g2
  if (g0 === 0x2002) {
    const embeddedIpv4 = ((g1 << 16) | g2) >>> 0;
    return isBlockedIpv4Int(embeddedIpv4);
  }

  return false;
}

/**
 * Returns true if the given IPv4/IPv6 address belongs to any blocked internal,
 * loopback, link-local, multicast, reserved, NAT64, or private range, or if
 * the string is not a valid IP address (fail-closed).
 */
export function isBlockedIp(rawIp: string): boolean {
  if (typeof rawIp !== 'string') {
    return true;
  }

  let ip = rawIp.trim();
  if (!ip) {
    return true;
  }

  if (ip.startsWith('[') && ip.endsWith(']')) {
    ip = ip.slice(1, -1);
  }

  if (ip.includes('%')) {
    return true;
  }

  const ipv4Int = parseIpv4ToInt(ip);
  if (ipv4Int !== null) {
    return isBlockedIpv4Int(ipv4Int);
  }

  const ipv6Groups = parseIpv6ToGroups(ip);
  if (ipv6Groups !== null) {
    return isBlockedIpv6Groups(ipv6Groups);
  }

  return true;
}

async function defaultDnsLookup(
  hostname: string,
  options: { all: true; verbatim: true },
): Promise<ResolvedAddress[]> {
  const results = await dnsPromises.lookup(hostname, options);
  return results.map((entry) => ({
    address: entry.address,
    family: entry.family === 6 ? 6 : 4,
  }));
}

function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function isLocalhostName(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/\.+$/, '');
  return normalized === 'localhost' || normalized.endsWith('.localhost');
}

/**
 * Validates that an external URL uses strict HTTPS without embedded credentials
 * and resolves exclusively to public, non-blocked IP addresses.
 */
export async function assertSafeExternalUrl(
  input: string | URL,
  options?: ValidateExternalUrlOptions,
): Promise<ValidatedExternalUrl> {
  let url: URL;
  try {
    url = input instanceof URL ? new URL(input.toString()) : new URL(input);
  } catch {
    throw new SsrfError('Invalid external URL');
  }

  if (url.protocol !== 'https:') {
    throw new SsrfError('Only https:// URLs are allowed');
  }

  if (url.username !== '' || url.password !== '') {
    throw new SsrfError('URLs with embedded credentials are not allowed');
  }

  if (url.port === '0') {
    throw new SsrfError('Invalid port in external URL');
  }

  const hostname = stripIpv6Brackets(url.hostname).trim();
  if (!hostname) {
    throw new SsrfError('External URL must include a valid hostname');
  }

  if (hostname.includes('%')) {
    throw new SsrfError('Scoped IPv6 addresses are not allowed');
  }

  if (isLocalhostName(hostname)) {
    throw new SsrfError('Requests to localhost are not allowed');
  }

  // Handle IP literals directly without DNS lookup
  const ipv4Literal = parseIpv4ToInt(hostname);
  if (ipv4Literal !== null) {
    if (isBlockedIpv4Int(ipv4Literal)) {
      throw new SsrfError('Target IPv4 address is blocked');
    }
    return {
      url,
      hostname,
      addresses: [{ address: hostname, family: 4 }],
    };
  }

  const ipv6Literal = parseIpv6ToGroups(hostname);
  if (ipv6Literal !== null) {
    if (isBlockedIpv6Groups(ipv6Literal)) {
      throw new SsrfError('Target IPv6 address is blocked');
    }
    return {
      url,
      hostname,
      addresses: [{ address: hostname, family: 6 }],
    };
  }

  if (net.isIP(hostname) !== 0) {
    throw new SsrfError('Target IP address is blocked');
  }

  const lookup = options?.lookup ?? defaultDnsLookup;
  let resolved: ResolvedAddress[];
  try {
    resolved = await lookup(hostname, { all: true, verbatim: true });
  } catch (error) {
    if (error instanceof SsrfError) {
      throw error;
    }
    throw new SsrfError('Failed to resolve external hostname');
  }

  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new SsrfError('External hostname did not resolve to any IP address');
  }

  const validatedAddresses: ResolvedAddress[] = [];
  for (const record of resolved) {
    const addr = typeof record?.address === 'string' ? record.address.trim() : '';
    const v4 = parseIpv4ToInt(addr);
    const v6 = v4 === null ? parseIpv6ToGroups(addr) : null;

    if ((v4 === null && v6 === null) || isBlockedIp(addr)) {
      throw new SsrfError('External hostname resolved to a blocked IP address');
    }

    validatedAddresses.push({
      address: addr,
      family: v4 !== null ? 4 : 6,
    });
  }

  return {
    url,
    hostname,
    addresses: validatedAddresses,
  };
}

export const validateExternalUrl = assertSafeExternalUrl;

/**
 * Creates a Node.js `lookup` callback pinned strictly to pre-validated IP
 * addresses so TCP connections never perform a second DNS resolution
 * (mitigating DNS rebinding).
 */
export function createPinnedLookup(
  addresses: readonly ResolvedAddress[],
): net.LookupFunction {
  if (addresses.length === 0) {
    throw new SsrfError('Cannot create pinned lookup without resolved addresses');
  }

  const pinned = addresses.map((entry) => ({
    address: entry.address,
    family: entry.family,
  }));

  const lookupFn = (
    _hostname: string,
    options:
      | dns.LookupOptions
      | number
      | ((
          err: NodeJS.ErrnoException | null,
          address: string | dns.LookupAddress[],
          family?: number,
        ) => void),
    callback?: (
      err: NodeJS.ErrnoException | null,
      address: string | dns.LookupAddress[],
      family?: number,
    ) => void,
  ) => {
    const cb = typeof options === 'function' ? options : callback;
    if (!cb) {
      return;
    }

    const isAll =
      typeof options === 'object' && options !== null && options.all === true;

    if (isAll) {
      cb(
        null,
        pinned.map((entry) => ({
          address: entry.address,
          family: entry.family,
        })),
      );
      return;
    }

    const requestedFamily =
      typeof options === 'number'
        ? options
        : typeof options === 'object' && options !== null
          ? options.family
          : undefined;

    const chosen =
      (requestedFamily === 4 || requestedFamily === 6
        ? pinned.find((entry) => entry.family === requestedFamily)
        : undefined) ?? pinned[0];

    cb(null, chosen.address, chosen.family);
  };

  return lookupFn as net.LookupFunction;
}

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) {
    return reason;
  }
  const err = new Error(
    typeof reason === 'string' && reason.length > 0
      ? reason
      : 'The operation was aborted',
  );
  err.name = 'AbortError';
  return err;
}

interface NormalizedRequestBody {
  buffer?: Buffer;
  stream?: Readable;
  defaultContentType?: string;
}

async function normalizeRequestBody(
  body: BodyInit | null | undefined,
): Promise<NormalizedRequestBody> {
  if (body === null || body === undefined) {
    return {};
  }

  if (typeof body === 'string') {
    return {
      buffer: Buffer.from(body, 'utf8'),
      defaultContentType: 'text/plain;charset=UTF-8',
    };
  }

  if (body instanceof URLSearchParams) {
    return {
      buffer: Buffer.from(body.toString(), 'utf8'),
      defaultContentType: 'application/x-www-form-urlencoded;charset=UTF-8',
    };
  }

  if (body instanceof ArrayBuffer) {
    return { buffer: Buffer.from(body) };
  }

  if (ArrayBuffer.isView(body)) {
    return {
      buffer: Buffer.from(body.buffer, body.byteOffset, body.byteLength),
    };
  }

  if (body instanceof ReadableStream) {
    return {
      stream: Readable.fromWeb(body as unknown as NodeWebReadableStream),
    };
  }

  // Handles Blob, FormData, etc. while preserving generated Content-Type (e.g. multipart boundary)
  const temp = new Response(body);
  const contentType = temp.headers.get('content-type') ?? undefined;
  const arrayBuffer = await temp.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    defaultContentType: contentType,
  };
}

function createDecompressedStream(
  res: Readable,
  contentEncoding: string | undefined,
): { stream: Readable; decompressed: boolean } {
  const encoding = contentEncoding?.split(',')[0]?.trim().toLowerCase();
  if (!encoding || encoding === 'identity') {
    return { stream: res, decompressed: false };
  }

  let decoder: zlib.Gunzip | zlib.Inflate | zlib.BrotliDecompress | null = null;
  if (encoding === 'gzip' || encoding === 'x-gzip') {
    decoder = zlib.createGunzip();
  } else if (encoding === 'deflate') {
    decoder = zlib.createInflate();
  } else if (encoding === 'br') {
    decoder = zlib.createBrotliDecompress();
  }

  if (!decoder) {
    return { stream: res, decompressed: false };
  }

  res.on('error', (err) => {
    decoder.destroy(err);
  });
  decoder.on('close', () => {
    if (!res.destroyed) {
      res.destroy();
    }
  });
  res.pipe(decoder);

  return { stream: decoder, decompressed: true };
}

/**
 * Builds a `fetch`-compatible function protected against SSRF, HTTP redirects,
 * and DNS rebinding by pinning connections to pre-validated public IP addresses
 * while preserving TLS SNI and certificate hostname verification.
 */
export function createSsrfSafeFetch(
  options?: SsrfFetchOptions,
): typeof globalThis.fetch {
  const httpsRequestImpl = options?.httpsRequest ?? https.request;

  return async function ssrfSafeFetchImpl(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const requestObj = input instanceof Request ? input : null;
    const rawUrl: string | URL = input instanceof Request ? input.url : input;
    const method = (init?.method ?? requestObj?.method ?? 'GET').toUpperCase();
    const signal = init?.signal ?? requestObj?.signal ?? undefined;

    if (signal?.aborted) {
      throw createAbortError(signal.reason);
    }

    const validated = await assertSafeExternalUrl(rawUrl, {
      lookup: options?.lookup,
    });

    const headers = new Headers(requestObj?.headers);
    if (init?.headers) {
      const overrideHeaders = new Headers(init.headers);
      overrideHeaders.forEach((value, key) => {
        headers.set(key, value);
      });
    }
    // Never allow spoofing Host independently of the validated URL / TLS SNI
    headers.delete('host');

    const rawBody =
      init?.body !== undefined ? init.body : (requestObj?.body ?? null);
    const normalizedBody =
      method === 'GET' || method === 'HEAD'
        ? {}
        : await normalizeRequestBody(rawBody);

    if (normalizedBody.defaultContentType && !headers.has('content-type')) {
      headers.set('content-type', normalizedBody.defaultContentType);
    }

    if (normalizedBody.buffer !== undefined && !headers.has('content-length')) {
      headers.set('content-length', String(normalizedBody.buffer.byteLength));
    }

    const outgoingHeaders: Record<string, string> = {};
    headers.forEach((value, key) => {
      outgoingHeaders[key] = value;
    });

    const pinnedLookup = createPinnedLookup(validated.addresses);
    const servername =
      net.isIP(validated.hostname) === 0 ? validated.hostname : undefined;

    return new Promise<Response>((resolve, reject) => {
      let settled = false;

      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      const req = httpsRequestImpl(
        {
          protocol: 'https:',
          hostname: validated.hostname,
          port: validated.url.port ? Number(validated.url.port) : 443,
          path: `${validated.url.pathname}${validated.url.search}`,
          method,
          headers: outgoingHeaders,
          servername,
          lookup: pinnedLookup,
          agent: false,
          signal,
        },
        (res) => {
          const statusCode = res.statusCode ?? 0;

          // Always enforce redirect: 'error' — reject every 3xx response
          if (statusCode >= 300 && statusCode < 400) {
            res.resume();
            res.destroy();
            req.destroy();
            fail(new SsrfError('Redirects are not allowed for external requests'));
            return;
          }

          if (statusCode < 200 || statusCode > 599) {
            res.resume();
            res.destroy();
            req.destroy();
            fail(new SsrfError('Received invalid HTTP status from upstream'));
            return;
          }

          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(res.headers)) {
            if (value === undefined) continue;
            if (Array.isArray(value)) {
              for (const item of value) {
                responseHeaders.append(key, item);
              }
            } else {
              responseHeaders.set(key, value);
            }
          }

          if (method === 'HEAD' || NULL_BODY_STATUSES.has(statusCode)) {
            res.resume();
            if (!settled) {
              settled = true;
              resolve(
                new Response(null, {
                  status: statusCode,
                  statusText: res.statusMessage ?? '',
                  headers: responseHeaders,
                }),
              );
            }
            return;
          }

          const contentEncoding =
            typeof res.headers['content-encoding'] === 'string'
              ? res.headers['content-encoding']
              : undefined;
          const { stream: bodyStream, decompressed } = createDecompressedStream(
            res,
            contentEncoding,
          );

          if (decompressed) {
            responseHeaders.delete('content-encoding');
            responseHeaders.delete('content-length');
          }

          const onAbort = () => {
            const abortErr = createAbortError(signal?.reason);
            bodyStream.destroy(abortErr);
            res.destroy(abortErr);
            req.destroy(abortErr);
          };

          if (signal) {
            if (signal.aborted) {
              onAbort();
              fail(createAbortError(signal.reason));
              return;
            }
            signal.addEventListener('abort', onAbort, { once: true });
            const cleanupAbortListener = () => {
              signal.removeEventListener('abort', onAbort);
            };
            bodyStream.once('end', cleanupAbortListener);
            bodyStream.once('close', cleanupAbortListener);
          }

          const webBody = Readable.toWeb(
            bodyStream,
          ) as unknown as ReadableStream<Uint8Array>;

          if (!settled) {
            settled = true;
            resolve(
              new Response(webBody, {
                status: statusCode,
                statusText: res.statusMessage ?? '',
                headers: responseHeaders,
              }),
            );
          }
        },
      );

      req.on('error', (err) => {
        if (signal?.aborted) {
          fail(createAbortError(signal.reason));
          return;
        }
        fail(err);
      });

      if (normalizedBody.stream) {
        normalizedBody.stream.on('error', (err) => {
          req.destroy(err);
          fail(err);
        });
        normalizedBody.stream.pipe(req);
      } else if (normalizedBody.buffer !== undefined) {
        req.end(normalizedBody.buffer);
      } else {
        req.end();
      }
    });
  };
}

export const ssrfSafeFetch: typeof globalThis.fetch = createSsrfSafeFetch();
