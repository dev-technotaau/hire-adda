import { Prisma } from '@prisma/client';
import prisma from '../config/prisma';
import logger from '../config/logger';
import { notificationService } from './notification.service';
import { DEVICE_KEY_PREFIX } from '../utils/sign-in-checks';

interface GeoResult {
  country?: string;
  city?: string;
  lat?: number;
  lon?: number;
}

/** Loopback, private and link-local addresses: nothing to look up. */
function isPrivateIp(ip: string): boolean {
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (/^(10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(v4)) return true;
  const v6 = ip.toLowerCase();
  return v6 === '::1' || /^f[cd][0-9a-f]{2}:/.test(v6) || v6.startsWith('fe80:');
}

/**
 * Lookup geolocation from IP address using ip-api.com (free tier, 45 req/min).
 */
async function geolocateIp(ip: string): Promise<GeoResult> {
  // No address: an empty lookup would return the server's own location
  if (!ip) return {};
  // Skip private/local IPs
  if (isPrivateIp(ip)) {
    return { country: 'Local', city: 'Local' };
  }

  try {
    // eslint-disable-next-line n/no-unsupported-features/node-builtins
    const response = await fetch(`http://ip-api.com/json/${ip}?fields=status,country,city,lat,lon`);
    const data = await response.json();
    if (data.status === 'success') {
      return { country: data.country, city: data.city, lat: data.lat, lon: data.lon };
    }
  } catch (error) {
    logger.debug(`Geolocation lookup failed for IP ${ip}: ${error}`);
  }
  return {};
}

/**
 * Calculate distance in kilometers between two lat/lon points (Haversine formula).
 */
function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Check the sign-in's device key (utils/sign-in-checks) against the account's
 * known devices: a known one is touched; a new one is recorded and the owner
 * alerted. The first device on record (a new account, or the first sign-in
 * since devices were recorded this way) is remembered without an alert: there
 * is nothing to compare it with.
 */
async function checkDevice(
  userId: string,
  fingerprint: string,
  ip: string,
  userAgent: string,
  geo?: GeoResult
): Promise<void> {
  const existing = await prisma.knownDevice.findUnique({
    where: { userId_fingerprint: { userId, fingerprint } },
  });

  if (existing) {
    // Known device — update last used
    await prisma.knownDevice.update({
      where: { id: existing.id },
      data: { lastUsedAt: new Date(), ipAddress: ip },
    });
    return;
  }

  // Parse a simple device name from user agent
  const deviceName = parseDeviceName(userAgent);
  const place = geo ?? (await geolocateIp(ip));
  const location = [...new Set([place.city, place.country].filter(Boolean))].join(', ') || null;

  const known = await prisma.knownDevice.count({
    where: { userId, fingerprint: { startsWith: DEVICE_KEY_PREFIX } },
  });
  try {
    await prisma.knownDevice.create({
      data: { userId, fingerprint, name: deviceName, ipAddress: ip || null, location },
    });
  } catch (error) {
    // Two sign-ins from the same new device at once: the other one announces it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return;
    throw error;
  }
  if (known === 0) return;

  // Send new device login email alert
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, firstName: true },
  });
  if (user) {
    notificationService
      .sendNewDeviceAlert(
        userId,
        user.email,
        user.firstName || 'there',
        deviceName,
        location,
        ip || null
      )
      .catch((error) => logger.warn(`New device alert for user ${userId} failed: ${error}`));
  }
}

/**
 * Check login location for anomalies.
 * Flags logins from new countries or cities >500km from last known location.
 */
async function checkLocation(userId: string, ip: string, place?: GeoResult): Promise<void> {
  const geo = place ?? (await geolocateIp(ip));

  // Store login location
  await prisma.loginLocation.create({
    data: {
      userId,
      ipAddress: ip,
      country: geo.country,
      city: geo.city,
      latitude: geo.lat,
      longitude: geo.lon,
    },
  });

  // Check for anomaly — compare with last trusted/known location
  if (!geo.lat || !geo.lon) return;

  const lastLocation = await prisma.loginLocation.findFirst({
    where: { userId, id: { not: undefined } },
    orderBy: { createdAt: 'desc' },
    skip: 1, // Skip the one we just created
  });

  if (lastLocation?.latitude && lastLocation?.longitude) {
    const distance = haversineDistance(
      lastLocation.latitude,
      lastLocation.longitude,
      geo.lat,
      geo.lon
    );
    if (distance > 500) {
      logger.warn(
        `Geolocation anomaly: User ${userId} logged in from ${geo.city}, ${geo.country} — ${Math.round(distance)}km from last location`
      );
    }
  }
}

/**
 * Parse a human-readable device name from User-Agent string.
 */
function parseDeviceName(ua: string): string {
  return `${getBrowser(ua)} on ${getOS(ua)}`;
}

// Order matters: Edge, Opera and Samsung Internet also say "Chrome", Chrome
// also says "Safari", and iOS browsers say "CriOS"/"FxiOS".
function getBrowser(ua: string): string {
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/SamsungBrowser\//.test(ua)) return 'Samsung Internet';
  if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox';
  if (/Chrome\/|CriOS\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'Unknown browser';
}

// iPhones say "like Mac OS X" and Android says "Linux": check those first.
function getOS(ua: string): string {
  if (ua.includes('Windows')) return 'Windows';
  if (ua.includes('Android')) return 'Android';
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (ua.includes('CrOS')) return 'ChromeOS';
  if (ua.includes('Mac OS')) return 'macOS';
  if (ua.includes('Linux')) return 'Linux';
  return 'Unknown OS';
}

/**
 * Run all post-login security checks (fire-and-forget).
 * Call after successful authentication (utils/sign-in-checks does).
 */
export async function postLoginChecks(
  userId: string,
  ip: string,
  userAgent: string,
  fingerprint?: string
): Promise<void> {
  try {
    // One lookup serves both checks
    const geo = await geolocateIp(ip);
    await Promise.all([
      fingerprint ? checkDevice(userId, fingerprint, ip, userAgent, geo) : Promise.resolve(),
      checkLocation(userId, ip, geo),
    ]);
  } catch (error) {
    logger.error('Post-login security checks failed:', error);
  }
}

export const deviceSecurityService = {
  postLoginChecks,
  checkDevice,
  checkLocation,
  geolocateIp,
};
