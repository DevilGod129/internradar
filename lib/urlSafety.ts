/**
 * urlSafety.ts — public-URL guard for site URLs fetched by InternRadar.
 *
 * isSafePublicUrl(url) returns true only for plain http/https URLs that
 * resolve to a public, non-private host. It rejects localhost, *.local,
 * *.internal, single-label hosts, and literal private/loopback/link-local
 * IPv4/IPv6 addresses, plus URLs with embedded credentials or non-standard
 * schemes. This is a pure, dependency-free function (no fetch), so it is
 * safe to call in tests and server code before any network request.
 */

// IPv6 utility ----------------------------------------------------------------

function parseIPv6(host: string): { segments: number[]; zone?: string } | null {
  // Strip a trailing IPv6 zone id (e.g. eth0) — not a public routable address.
  let zone: string | undefined;
  const zoneIdx = host.lastIndexOf('%');
  if (zoneIdx !== -1) {
    zone = host.slice(zoneIdx + 1);
    host = host.slice(0, zoneIdx);
  }

  let address = host;
  const hasCompressed = address.includes('::');

  if (hasCompressed) {
    // Expand :: into the right number of zero segments.
    const [leftPart, rightPart] = address.split('::', 2);
    const left = leftPart ? leftPart.split(':').filter(Boolean) : [];
    const right = rightPart ? rightPart.split(':').filter(Boolean) : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 0) return null;
    address = [...left, ...Array(missing).fill('0'), ...right].join(':');
  }

  const parts = address.split(':');
  if (parts.length !== 8) return null;

  const segments: number[] = [];
  for (const part of parts) {
    const val = parseInt(part, 16);
    if (isNaN(val) || val < 0 || val > 0xffff) return null;
    segments.push(val);
  }
  return { segments, zone };
}

function isLoopbackIPv6(segments: number[]): boolean {
  // ::1
  return segments.every((s, i) => (i < 7 ? s === 0 : s === 1));
}

function isUniqueLocalIPv6(segments: number[]): boolean {
  // fc00::/7 — first 7 bits are 1 => first segment 0xfc00–0xfdff
  const first = segments[0];
  return (first & 0xfe00) === 0xfc00;
}

function isLinkLocalIPv6(segments: number[]): boolean {
  // fe80::/10 — first 10 bits are 1111111010 => first segment 0xfe80–0xfebf
  const first = segments[0];
  return (first & 0xffc0) === 0xfe80;
}

// IPv4 utility ----------------------------------------------------------------

function isPrivateIPv4(octets: number[]): boolean {
  const [a, b] = octets;
  // 10.0.0.0/8
  if (a === 10) return true;
  // 172.16.0.0/12
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16
  if (a === 192 && b === 168) return true;
  // 127.0.0.0/8 loopback
  if (a === 127) return true;
  // 169.254.0.0/16 link-local
  if (a === 169 && b === 254) return true;
  return false;
}

// Hostname checks -------------------------------------------------------------

function isSingleLabel(host: string): boolean {
  return !host.includes('.');
}

function isLocalOrInternal(host: string): boolean {
  const lower = host.toLowerCase();
  return (
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  );
}

/**
 * Returns true only when `url` is a public http/https address safe to fetch.
 */
export function isSafePublicUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  // Only standard web schemes.
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  // No embedded credentials.
  if (parsed.username !== '' || parsed.password !== '') {
    return false;
  }

  const host = parsed.hostname;
  if (!host) return false;

  // Literal IPv6 address (bracketed): [::1], [2001:db8::1], etc.
  // Check before single-label since bracketed IPv6 has no dots.
  if (host.startsWith('[') && host.endsWith(']')) {
    const ipv6Host = host.slice(1, -1);
    const v6 = parseIPv6(ipv6Host);
    if (v6) {
      const { segments } = v6;
      if (isLoopbackIPv6(segments)) return false;
      if (isUniqueLocalIPv6(segments)) return false;
      if (isLinkLocalIPv6(segments)) return false;
      return true;
    }
    return false;
  }

  // Single-label hosts (incl. localhost) are not public.
  if (isSingleLabel(host)) return false;
  if (isLocalOrInternal(host)) return false;

  // Literal IPv4 address.
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((p) => {
      const v = parseInt(p, 10);
      if (v < 0 || v > 255) return -1;
      return v;
    });
    if (octets.some((o) => o < 0 || o > 255)) return false;
    if (isPrivateIPv4(octets)) return false;
    return true;
  }

  // Otherwise a public domain name (has at least one dot).
  return true;
}
