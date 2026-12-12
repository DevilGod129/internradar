import { describe, expect, it } from 'vitest';
import { isSafePublicUrl } from '@/lib/urlSafety';

describe('isSafePublicUrl', () => {
  const allowed = [
    'https://example.com',
    'http://example.com/careers',
    'https://subdomain.example.com/path',
    'https://example.com:8080/careers',
    'https://example.com/?query=1',
    'https://fusemachines.applytojob.com/',
    'https://javra.com/careers',
    // Public IPs just outside private ranges
    'http://172.15.0.1/',
    'http://172.32.0.1/',
    'http://8.8.8.8/',
    // Documentation prefix IPv6 (2001:db8::/32 is reserved for docs, not private)
    'https://[2001:db8::1]/',
  ];

  const rejected = [
    // Localhost / single-label
    'http://localhost/',
    'http://localhost:3000/',
    'http://mysite/',
    // *.local / *.internal
    'http://site.local/',
    'http://sub.site.local/',
    'http://company.internal/',
    'http://api.internal/',
    // Private IPv4
    'http://10.0.0.1/',
    'http://10.255.255.255/',
    'http://172.16.0.1/',
    'http://172.31.255.255/',
    'http://192.168.0.1/',
    'http://192.168.255.255/',
    'http://127.0.0.1/',
    'http://127.255.255.255/',
    'http://169.254.0.1/',
    'http://169.254.255.255/',
    // Private IPv6
    'http://[::1]/',
    'http://[fc00::1]/',
    'http://[fdff:ffff::1]/',
    'http://[fe80::1]/',
    'http://[febf:ffff::1]/',
    // Embedded credentials
    'http://user:pass@example.com/',
    'https://user@example.com/',
    'http://:password@example.com/',
    // Non-standard schemes
    'ftp://example.com/',
    'ws://example.com/',
    'wss://example.com/',
    'file:///etc/passwd',
    // Unparseable
    'not-a-url',
    '',
  ];

  for (const url of allowed) {
    it(`allows ${url}`, () => {
      expect(isSafePublicUrl(url)).toBe(true);
    });
  }

  for (const url of rejected) {
    it(`rejects ${url}`, () => {
      expect(isSafePublicUrl(url)).toBe(false);
    });
  }
});
