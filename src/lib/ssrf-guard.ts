import dns from 'dns';
import net from 'net';

// Approved storage and media domains for proxying
const DEFAULT_ALLOWED_DOMAINS: string[] = [
  'wasabisys.com',
  'amazonaws.com',
  'muejam.com',
  'csspicker.dev',
];

/**
 * Check if a hostname matches an approved base domain or is a subdomain of one.
 */
export function isApprovedDomain(hostname: string): boolean {
  const normalizedHost = hostname.toLowerCase().trim();

  // Load any runtime configured domains
  const envDomains = process.env.ALLOWED_MEDIA_DOMAINS
    ? process.env.ALLOWED_MEDIA_DOMAINS.split(',').map((d) => d.trim().toLowerCase())
    : [];
  const allowed = [...DEFAULT_ALLOWED_DOMAINS, ...envDomains].filter(Boolean);

  return allowed.some((domain) => {
    return normalizedHost === domain || normalizedHost.endsWith(`.${domain}`);
  });
}

/**
 * Check whether an IPv4 address is in a private, loopback, link-local, or reserved range.
 */
export function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
    return true; // Treat malformed IPs as unsafe
  }

  const [a, b] = parts;

  // 0.0.0.0/8 (Current network)
  if (a === 0) return true;
  // 10.0.0.0/8 (Private RFC 1918)
  if (a === 10) return true;
  // 100.64.0.0/10 (Shared address space / Carrier-grade NAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (Link-Local / Cloud Metadata: 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (Private RFC 1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF Protocol Assignments)
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  // 192.168.0.0/16 (Private RFC 1918)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (Benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && parts[2] === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  // 224.0.0.0/4 (Multicast)
  if (a >= 224 && a <= 239) return true;
  // 240.0.0.0/4 (Reserved / Future use)
  if (a >= 240) return true;

  return false;
}

/**
 * Check whether an IPv6 address is in a private, loopback, link-local, or reserved range.
 */
export function isPrivateOrReservedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();

  // IPv6 loopback
  if (normalized === '::1' || normalized === '0:0:0:0:0:0:0:1') return true;
  // IPv6 unspecified
  if (normalized === '::' || normalized === '0:0:0:0:0:0:0:0') return true;

  // IPv4-mapped IPv6 (::ffff:192.0.2.128 or ::ffff:c000:0280)
  if (normalized.startsWith('::ffff:')) {
    const v4Part = normalized.replace('::ffff:', '');
    if (net.isIPv4(v4Part)) {
      return isPrivateOrReservedIPv4(v4Part);
    }
  }

  // Unique local addresses (fc00::/7 -> fc00... or fd00...)
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;

  // Link-local unicast (fe80::/10 -> fe80... through febf...)
  if (
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb')
  ) {
    return true;
  }

  return false;
}

/**
 * Check if any IP (v4 or v6) is private or reserved.
 */
export function isPrivateOrReservedIP(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateOrReservedIPv4(ip);
  if (version === 6) return isPrivateOrReservedIPv6(ip);
  return true; // Not a valid IP, treat as reserved/unsafe
}

export interface SSRFValidationResult {
  valid: boolean;
  reason?: string;
  url?: URL;
}

/**
 * Validates a target URL against SSRF rules:
 * - Must be http: or https:
 * - No userinfo (user:pass@)
 * - Hostname must match approved storage domain
 * - DNS resolution must not resolve to any private/loopback/cloud metadata IP
 */
export async function validateUrlForSSRF(urlString: string): Promise<SSRFValidationResult> {
  if (!urlString || typeof urlString !== 'string') {
    return { valid: false, reason: 'Missing or invalid URL parameter' };
  }

  let parsed: URL;
  try {
    parsed = new URL(urlString.trim());
  } catch {
    return { valid: false, reason: 'Invalid URL format' };
  }

  // Protocol check
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Invalid URL protocol (only HTTP and HTTPS are allowed)' };
  }

  // Credentials check
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Embedded credentials are not allowed in URLs' };
  }

  const hostname = parsed.hostname.toLowerCase();

  // Hostname blacklist check
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal' ||
    hostname === 'instance-data'
  ) {
    return { valid: false, reason: 'Target hostname is not permitted' };
  }

  // Direct IP in URL check
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIP(hostname)) {
      return { valid: false, reason: 'Access to private or reserved IP addresses is forbidden' };
    }
    // Direct IPs are not in the approved storage domain list
    return { valid: false, reason: 'Direct IP connections are not permitted. Use approved storage domains.' };
  }

  // Domain allowlist check
  if (!isApprovedDomain(hostname)) {
    return { valid: false, reason: `Domain '${hostname}' is not in the approved proxy allowlist` };
  }

  // DNS resolution check (prevent DNS rebinding / private IP aliasing)
  try {
    const addresses = await dns.promises.lookup(hostname, { all: true });
    if (!addresses || addresses.length === 0) {
      return { valid: false, reason: 'Failed to resolve hostname' };
    }

    for (const addr of addresses) {
      if (isPrivateOrReservedIP(addr.address)) {
        return {
          valid: false,
          reason: `Resolved IP address ${addr.address} for host ${hostname} is private or restricted`,
        };
      }
    }
  } catch (dnsErr: any) {
    return { valid: false, reason: `DNS resolution failed: ${dnsErr?.message || dnsErr}` };
  }

  return { valid: true, url: parsed };
}
