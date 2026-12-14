import type { WorkspaceSettings } from '../shared/types.ts';

export const DEFAULT_COMPANY_NAME = 'ChartroomERP';
export const DEFAULT_COMPANY_TAGLINE = 'Self-Hosted Business Operating System';
export const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB raster upload limit

export const ALLOWED_LOGO_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export type AllowedLogoMimeType = (typeof ALLOWED_LOGO_MIME_TYPES)[number];

const MIME_TO_EXT: Record<AllowedLogoMimeType, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

const EXT_TO_MIME: Record<string, AllowedLogoMimeType> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export function getLogoUrl(logoStorageKey: string | null | undefined): string | null {
  if (!logoStorageKey || !logoStorageKey.trim()) {
    return null;
  }
  return `/api/v1/workspace/logo/${encodeURIComponent(logoStorageKey.trim())}`;
}

export function normalizeWorkspaceBranding(
  input?: Partial<Pick<WorkspaceSettings, 'companyName' | 'companyTagline' | 'logoStorageKey' | 'updatedAt'>> | null,
): WorkspaceSettings {
  const rawName = typeof input?.companyName === 'string' ? input.companyName.trim() : '';
  const rawTagline = typeof input?.companyTagline === 'string' ? input.companyTagline.trim() : '';
  const logoStorageKey =
    typeof input?.logoStorageKey === 'string' && input.logoStorageKey.trim().length > 0
      ? input.logoStorageKey.trim()
      : null;

  return {
    companyName: (rawName || DEFAULT_COMPANY_NAME).slice(0, 80),
    companyTagline: (rawTagline || DEFAULT_COMPANY_TAGLINE).slice(0, 140),
    logoStorageKey,
    logoUrl: getLogoUrl(logoStorageKey),
    updatedAt: typeof input?.updatedAt === 'string' && input.updatedAt ? input.updatedAt : new Date(0).toISOString(),
  };
}

export function getLogoMimeTypeFromKey(storageKey: string): AllowedLogoMimeType | null {
  const clean = storageKey.trim().toLowerCase();
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx === -1) return null;
  const ext = clean.slice(dotIdx);
  return EXT_TO_MIME[ext] ?? null;
}

export interface ParsedLogoUpload {
  mimeType: AllowedLogoMimeType;
  ext: string;
  base64Body: string;
  estimatedBytes: number;
}

export function validateLogoDataUrl(dataUrl: string): ParsedLogoUpload {
  if (typeof dataUrl !== 'string' || !dataUrl.trim()) {
    throw new Error('Logo image data is empty.');
  }

  const trimmed = dataUrl.trim();
  const match = /^data:([^;]+);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(trimmed);
  if (!match) {
    throw new Error('Logo must be a base64-encoded PNG, JPEG, or WebP image.');
  }

  const mimeType = match[1].toLowerCase() as AllowedLogoMimeType;
  if (!ALLOWED_LOGO_MIME_TYPES.includes(mimeType)) {
    throw new Error('Unsupported logo format. Please upload a PNG, JPEG, or WebP image (SVG is blocked for security).');
  }

  const base64Body = match[2].replace(/\s+/g, '');
  if (!base64Body) {
    throw new Error('Logo image payload is empty.');
  }

  const padding = base64Body.endsWith('==') ? 2 : base64Body.endsWith('=') ? 1 : 0;
  const estimatedBytes = Math.floor((base64Body.length * 3) / 4) - padding;
  if (estimatedBytes <= 0) {
    throw new Error('Logo image file is empty.');
  }
  if (estimatedBytes > MAX_LOGO_BYTES) {
    throw new Error('Logo image exceeds the 2 MB size limit.');
  }

  return {
    mimeType,
    ext: MIME_TO_EXT[mimeType],
    base64Body,
    estimatedBytes,
  };
}

export function verifyRasterMagicBytes(bytes: Uint8Array, mimeType: AllowedLogoMimeType): boolean {
  if (mimeType === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mimeType === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export function getCompanyInitials(companyName: string): string {
  const words = companyName
    .trim()
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return 'CE';
  if (words.length === 1) {
    const word = words[0];
    // Extract camel/Pascal capitals if available (e.g. ChartroomERP -> CE)
    const capitals = word.slice(1).match(/[A-Z]/g);
    if (capitals && capitals.length > 0) {
      return `${word[0]}${capitals[0]}`.toUpperCase();
    }
    return word.slice(0, 2).toUpperCase();
  }
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}
