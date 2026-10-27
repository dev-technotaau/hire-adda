/**
 * "Chrome 130 on Windows · desktop" from a User-Agent header, for help desk
 * tickets. Hand-rolled like utils/email-ua.ts; precise enough for an agent
 * trying to reproduce a problem.
 */

export interface UserAgentInfo {
  browser: string;
  browserVersion: string | null;
  os: string;
  device: 'mobile' | 'tablet' | 'desktop' | 'bot' | 'unknown';
  label: string;
}

// Order matters: Edge, Opera and Samsung Internet also say "Chrome", Chrome
// also says "Safari", and iOS browsers say "CriOS"/"FxiOS".
const BROWSERS: Array<{ name: string; re: RegExp }> = [
  { name: 'Edge', re: /Edg(?:e|A|iOS)?\/(\d+)/ },
  { name: 'Opera', re: /(?:OPR|Opera)\/(\d+)/ },
  { name: 'Samsung Internet', re: /SamsungBrowser\/(\d+)/ },
  { name: 'Firefox', re: /(?:Firefox|FxiOS)\/(\d+)/ },
  { name: 'Chrome', re: /(?:Chrome|CriOS)\/(\d+)/ },
  { name: 'Safari', re: /Version\/(\d+)[\d.]* .*Safari\// },
];

function osOf(ua: string): string {
  if (/Windows NT 10/.test(ua)) return 'Windows';
  if (ua.includes('Windows')) return 'Windows';
  if (/Android (\d+)/.test(ua)) return `Android ${ua.match(/Android (\d+)/)![1]}`;
  if (ua.includes('Android')) return 'Android';
  if (/(iPhone|iPad|iPod).* OS (\d+)/.test(ua)) return `iOS ${ua.match(/ OS (\d+)/)![1]}`;
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (ua.includes('CrOS')) return 'ChromeOS';
  if (ua.includes('Mac OS')) return 'macOS';
  if (ua.includes('Linux')) return 'Linux';
  return 'Unknown OS';
}

function deviceOf(ua: string): UserAgentInfo['device'] {
  if (/bot|crawler|spider|curl|wget|python-requests|okhttp|headless/i.test(ua)) return 'bot';
  if (/iPad|Tablet|Kindle|Silk/i.test(ua)) return 'tablet';
  if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) return 'mobile';
  if (/Windows|Macintosh|Linux|X11|CrOS/i.test(ua)) return 'desktop';
  return 'unknown';
}

export function describeUserAgent(ua: string | null | undefined): UserAgentInfo | null {
  if (!ua || !ua.trim()) return null;
  const value = ua.slice(0, 512);
  let browser = 'Unknown browser';
  let browserVersion: string | null = null;
  for (const b of BROWSERS) {
    const m = value.match(b.re);
    if (m) {
      browser = b.name;
      browserVersion = m[1] ?? null;
      break;
    }
  }
  const os = osOf(value);
  const device = deviceOf(value);
  const label = `${browser}${browserVersion ? ` ${browserVersion}` : ''} on ${os}`;
  return { browser, browserVersion, os, device, label };
}
