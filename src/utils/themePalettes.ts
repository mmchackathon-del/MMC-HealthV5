export interface ThemeColorTokens {
  canvas: string;
  surface: string;
  surfaceSubtle: string;
  surfaceElevated: string;
  border: string;
  borderStrong: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  brand: string;
  brandHover: string;
  brandStrong: string;
  brandSoft: string;
  onBrand: string;
  teal: string;
  tealHover: string;
  tealSoft: string;
  onTeal: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  onAccent: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  emergency: string;
  emergencyHover: string;
  emergencySoft: string;
  onEmergency: string;
  focus: string;
}

/**
 * Permanent Red & White healthcare design system for SwasthyaSetu.
 * No dark mode or alternative theme variants are supported.
 */
export const RED_WHITE_THEME = {
  id: 'red-white-healthcare' as const,
  nameEn: 'SwasthyaSetu Red & White',
  nameNe: 'स्वास्थ्य सेतु रातो र सेतो थिम',
  colors: {
    canvas: '#FAF8F7',
    surface: '#FFFFFF',
    surfaceSubtle: '#F4EFEF',
    surfaceElevated: '#FCF9F9',
    border: '#E7DDDD',
    borderStrong: '#C9B7B7',
    ink: '#18181B',
    inkSecondary: '#474247',
    inkMuted: '#595358',
    brand: '#B91C1C',
    brandHover: '#991B1B',
    brandStrong: '#7F1D1D',
    brandSoft: '#FEE2E2',
    onBrand: '#FFFFFF',
    teal: '#1E3A5F',
    tealHover: '#162D4A',
    tealSoft: '#E8EFF7',
    onTeal: '#FFFFFF',
    accent: '#D97706',
    accentSoft: '#FEF3C7',
    accentText: '#92400E',
    onAccent: '#1E1202',
    success: '#166534',
    successSoft: '#DCFCE7',
    warning: '#854D0E',
    warningSoft: '#FEF3C7',
    emergency: '#B4232C',
    emergencyHover: '#921B22',
    emergencySoft: '#FDE8EA',
    onEmergency: '#FFFFFF',
    focus: '#B91C1C',
  } satisfies ThemeColorTokens,
};

function parseHexRgb(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '').trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : cleaned;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const transform = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * transform(r) + 0.7152 * transform(g) + 0.0722 * transform(b);
}

export function hexContrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = relativeLuminance(parseHexRgb(foregroundHex));
  const l2 = relativeLuminance(parseHexRgb(backgroundHex));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}
