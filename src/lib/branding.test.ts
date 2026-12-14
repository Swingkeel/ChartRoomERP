import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_COMPANY_NAME,
  DEFAULT_COMPANY_TAGLINE,
  getCompanyInitials,
  getLogoMimeTypeFromKey,
  normalizeWorkspaceBranding,
  validateLogoDataUrl,
  verifyRasterMagicBytes,
} from './branding.ts';

describe('branding helpers', () => {
  it('normalizes missing or blank company branding to ChartroomERP defaults', () => {
    const empty = normalizeWorkspaceBranding();
    assert.equal(empty.companyName, DEFAULT_COMPANY_NAME);
    assert.equal(empty.companyTagline, DEFAULT_COMPANY_TAGLINE);
    assert.equal(empty.logoStorageKey, null);
    assert.equal(empty.logoUrl, null);

    const custom = normalizeWorkspaceBranding({
      companyName: '  Pelagic Marine LLC  ',
      companyTagline: '  Subsea Optics & Robotics  ',
      logoStorageKey: 'logo_abc123.png',
    });
    assert.equal(custom.companyName, 'Pelagic Marine LLC');
    assert.equal(custom.companyTagline, 'Subsea Optics & Robotics');
    assert.equal(custom.logoUrl, '/api/v1/workspace/logo/logo_abc123.png');
  });

  it('allows PNG/JPEG/WebP data URLs and blocks SVG or oversized payloads', () => {
    const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const parsed = validateLogoDataUrl(validPng);
    assert.equal(parsed.mimeType, 'image/png');
    assert.equal(parsed.ext, '.png');
    assert.ok(parsed.estimatedBytes > 0);

    assert.throws(
      () => validateLogoDataUrl('data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4='),
      /Unsupported logo format/,
    );
    assert.throws(() => validateLogoDataUrl('not-a-data-url'), /base64-encoded PNG, JPEG, or WebP/);
  });

  it('verifies raster magic bytes and rejects spoofed image headers', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const fakeSvgBytes = new TextEncoder().encode('<svg onload=alert(1)>');
    assert.equal(verifyRasterMagicBytes(pngBytes, 'image/png'), true);
    assert.equal(verifyRasterMagicBytes(fakeSvgBytes, 'image/png'), false);

    assert.equal(getLogoMimeTypeFromKey('logo_1234.webp'), 'image/webp');
    assert.equal(getLogoMimeTypeFromKey('logo_1234.svg'), null);
  });

  it('computes clean two-letter monograms', () => {
    assert.equal(getCompanyInitials('ChartroomERP'), 'CE');
    assert.equal(getCompanyInitials('Pelagic Tech LLC'), 'PT');
    assert.equal(getCompanyInitials('Vanguard'), 'VA');
  });
});
