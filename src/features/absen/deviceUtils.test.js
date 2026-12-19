import { describe, it, expect } from 'vitest';
import {
  DEVICE_BINDING_ENABLED,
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
const SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';
const CHROME_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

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

  it('returns null for a clean iOS Safari UA', () => {
    expect(getInAppBrowserName(SAFARI_UA)).toBeNull();
    expect(isInAppBrowser(SAFARI_UA)).toBe(false);
  });

  it('returns null for a clean Android Chrome UA', () => {
    expect(getInAppBrowserName(CHROME_UA)).toBeNull();
    expect(isInAppBrowser(CHROME_UA)).toBe(false);
  });
});

describe('getOrCreateDeviceId', () => {
  it("returns 'server' when window is undefined (node environment)", () => {
    expect(getOrCreateDeviceId()).toBe('server');
  });
});
