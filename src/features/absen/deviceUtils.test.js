import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  DEVICE_BINDING_ENABLED,
  detectOS,
  getCurrentDeviceLabel,
  getInAppBrowserName,
  isInAppBrowser,
  getOrCreateDeviceId,
} from './deviceUtils.js';

const WHATSAPP_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 WhatsApp/2.24.3.77';
const INSTAGRAM_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21C62 Instagram 320.0.0.37.93 (iPhone15,2; iOS 17_2; en_US; en; scale=3.00; 1179x2556; 546745331) AppleWebKit/537.36';
const LINE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21C62 Line/14.0.0 iOS/17.2';
const TIKTOK_UA =
  'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36 TikTok 31.5.0';
const FACEBOOK_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 [FBAN/FB4A;FBAV/430.0.0.31.103;FBDM/{density=2.625,width=1080,height=2400,gravity=arm64-v8a,com.facebook.katana}';
const GOOGLE_APP_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/289.0.462830071 Mobile/15E148 Safari/604.1';
const TELEGRAM_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 Telegram/10.5.0';
const TEAMS_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Microsoft Teams/5.9.0';
const SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';
const CHROME_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const EDGE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.2210.91';
const SAMSUNG_UA =
  'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36';

const ORIGINAL_NAVIGATOR = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const ORIGINAL_WINDOW = Object.getOwnPropertyDescriptor(globalThis, 'window');

afterEach(() => {
  if (ORIGINAL_NAVIGATOR) {
    Object.defineProperty(globalThis, 'navigator', ORIGINAL_NAVIGATOR);
  } else {
    delete globalThis.navigator;
  }
  if (ORIGINAL_WINDOW) {
    Object.defineProperty(globalThis, 'window', ORIGINAL_WINDOW);
  } else {
    delete globalThis.window;
  }
});

describe('DEVICE_BINDING_ENABLED', () => {
  it('is temporarily disabled', () => {
    expect(DEVICE_BINDING_ENABLED).toBe(false);
  });
});

describe('getInAppBrowserName / isInAppBrowser', () => {
  it('detects WhatsApp', () => {
    expect(getInAppBrowserName(WHATSAPP_UA)).toBe('WhatsApp');
    expect(isInAppBrowser(WHATSAPP_UA)).toBe(true);
  });

  it('detects Instagram on iPhone', () => {
    expect(getInAppBrowserName(INSTAGRAM_UA)).toBe('Instagram');
    expect(isInAppBrowser(INSTAGRAM_UA)).toBe(true);
  });

  it('detects LINE', () => {
    expect(getInAppBrowserName(LINE_UA)).toBe('LINE');
    expect(isInAppBrowser(LINE_UA)).toBe(true);
  });

  it('detects TikTok', () => {
    expect(getInAppBrowserName(TIKTOK_UA)).toBe('TikTok');
    expect(isInAppBrowser(TIKTOK_UA)).toBe(true);
  });

  it('detects Facebook via FBAN/FBAV', () => {
    expect(getInAppBrowserName(FACEBOOK_UA)).toBe('Facebook');
    expect(isInAppBrowser(FACEBOOK_UA)).toBe(true);
  });

  it('detects Google App via GSA', () => {
    expect(getInAppBrowserName(GOOGLE_APP_UA)).toBe('Google App');
    expect(isInAppBrowser(GOOGLE_APP_UA)).toBe(true);
  });

  it('detects Telegram and Microsoft Teams WebViews', () => {
    expect(getInAppBrowserName(TELEGRAM_UA)).toBe('Telegram');
    expect(isInAppBrowser(TELEGRAM_UA)).toBe(true);
    expect(getInAppBrowserName(TEAMS_UA)).toBe('Microsoft Teams');
    expect(isInAppBrowser(TEAMS_UA)).toBe(true);
  });

  it('returns null for a clean iOS Safari UA', () => {
    expect(getInAppBrowserName(SAFARI_UA)).toBeNull();
    expect(isInAppBrowser(SAFARI_UA)).toBe(false);
  });

  it('returns null for a clean Android Chrome UA', () => {
    expect(getInAppBrowserName(CHROME_UA)).toBeNull();
    expect(isInAppBrowser(CHROME_UA)).toBe(false);
  });

  it('returns null for empty or missing UA', () => {
    expect(getInAppBrowserName('')).toBeNull();
    expect(getInAppBrowserName(undefined)).toBeNull();
  });
});

describe('detectOS', () => {
  it('detects common operating systems from UA', () => {
    expect(detectOS(WHATSAPP_UA)).toBe('Android');
    expect(detectOS(INSTAGRAM_UA)).toBe('iPhone');
    expect(detectOS('Mozilla/5.0 (iPad; CPU OS 17_2 like Mac OS X)')).toBe('iPad');
    expect(detectOS(EDGE_UA)).toBe('Windows');
    expect(detectOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('macOS');
    expect(detectOS('Mozilla/5.0 (X11; Linux x86_64)')).toBe('Linux');
    expect(detectOS('')).toBe('Perangkat');
    expect(detectOS(null)).toBe('Perangkat');
  });
});

describe('getCurrentDeviceLabel', () => {
  it('builds OS and browser labels, including in-app browser suffix', () => {
    const cases = [
      [CHROME_UA, 'Android · Chrome'],
      [SAFARI_UA, 'iPhone · Safari'],
      [WHATSAPP_UA, 'Android · Chrome · WhatsApp'],
      [EDGE_UA, 'Windows · Edge'],
      [SAMSUNG_UA, 'Android · Samsung Internet'],
      [
        'Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0',
        'Linux · Firefox',
      ],
    ];
    for (const [ua, expected] of cases) {
      Object.defineProperty(globalThis, 'navigator', {
        value: { userAgent: ua },
        configurable: true,
        writable: true,
      });
      expect(getCurrentDeviceLabel()).toBe(expected);
    }
  });

  it('falls back safely when navigator is unavailable or has no user agent', () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    expect(getCurrentDeviceLabel()).toBe('Perangkat Web');

    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });
    expect(getCurrentDeviceLabel()).toBe('Perangkat · Browser');
  });
});

describe('getOrCreateDeviceId', () => {
  it("returns 'server' when window is undefined (node environment)", () => {
    expect(getOrCreateDeviceId()).toBe('server');
  });

  it('reuses and trims a stored device id', () => {
    const store = new Map([['gsu_absensi_device_id_v1', '  stored-id-123  ']]);
    const localStorage = {
      getItem: vi.fn((key) => (store.has(key) ? store.get(key) : null)),
      setItem: vi.fn((key, value) => store.set(key, value)),
      removeItem: vi.fn((key) => store.delete(key)),
    };
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage },
      configurable: true,
      writable: true,
    });
    expect(getOrCreateDeviceId()).toBe('stored-id-123');
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it('creates and persists a device id when none exists', () => {
    const store = new Map();
    const localStorage = {
      getItem: vi.fn((key) => (store.has(key) ? store.get(key) : null)),
      setItem: vi.fn((key, value) => store.set(key, value)),
      removeItem: vi.fn((key) => store.delete(key)),
    };
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage },
      configurable: true,
      writable: true,
    });
    const first = getOrCreateDeviceId();
    expect(first).toBeTruthy();
    expect(store.get('gsu_absensi_device_id_v1')).toBe(first);
    expect(getOrCreateDeviceId()).toBe(first);
  });

  it('falls back to a generated id when localStorage throws', () => {
    const localStorage = {
      getItem: vi.fn(() => {
        throw new Error('blocked');
      }),
      setItem: vi.fn(() => {
        throw new Error('blocked');
      }),
      removeItem: vi.fn(),
    };
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage },
      configurable: true,
      writable: true,
    });
    const id = getOrCreateDeviceId();
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(8);
  });
});
