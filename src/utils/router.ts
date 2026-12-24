export type RoutePath =
  | '/'
  | '/about'
  | '/hospitals'
  | '/doctors'
  | '/services'
  | '/how-it-works'
  | '/faq'
  | '/help'
  | '/contact'
  | '/emergency'
  | '/appointments'
  | '/medicines'
  | '/maternal-care'
  | '/messages'
  | '/notifications'
  | '/ai-assistant'
  | '/records'
  | '/signin'
  | '/register'
  | '/forgot-password'
  | '/reset-password'
  | '/auth/callback'
  | '/dashboard'
  | '/patient/dashboard'
  | '/dashboard/doctor'
  | '/doctor/dashboard'
  | '/dashboard/admin'
  | '/admin/dashboard'
  | '/apply-doctor'
  | '/profile'
  | '/profile/edit'
  | '/settings'
  | '/onboarding'
  | '/easy-mode'
  | '/app-preview'
  | '/privacy'
  | '/terms';

export const KNOWN_ROUTES: readonly RoutePath[] = [
  '/',
  '/about',
  '/hospitals',
  '/doctors',
  '/services',
  '/how-it-works',
  '/faq',
  '/help',
  '/contact',
  '/emergency',
  '/appointments',
  '/medicines',
  '/maternal-care',
  '/messages',
  '/notifications',
  '/ai-assistant',
  '/records',
  '/signin',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/auth/callback',
  '/dashboard',
  '/patient/dashboard',
  '/dashboard/doctor',
  '/doctor/dashboard',
  '/dashboard/admin',
  '/admin/dashboard',
  '/apply-doctor',
  '/profile',
  '/profile/edit',
  '/settings',
  '/onboarding',
  '/easy-mode',
  '/app-preview',
  '/privacy',
  '/terms',
] as const;

/**
 * Normalizes a pathname by removing query/hash fragments, collapsing duplicate
 * slashes, and stripping trailing slashes (except root `/`).
 */
export function normalizePath(input: string): string {
  const withoutQueryOrHash = input.split(/[?#]/)[0] ?? '/';
  let cleaned = withoutQueryOrHash.trim().replace(/\/{2,}/g, '/');
  if (!cleaned.startsWith('/')) {
    cleaned = `/${cleaned}`;
  }
  if (cleaned.length > 1 && cleaned.endsWith('/')) {
    cleaned = cleaned.slice(0, -1);
  }
  return cleaned.toLowerCase();
}

export function matchRoute(pathname: string): RoutePath | null {
  const normalized = normalizePath(pathname);
  if (KNOWN_ROUTES.includes(normalized as RoutePath)) {
    return normalized as RoutePath;
  }
  return null;
}

function extractSingleSegment(normalizedPath: string, prefix: string): string | null {
  if (!normalizedPath.startsWith(prefix)) return null;
  const raw = normalizedPath.slice(prefix.length);
  if (!raw || raw.includes('/')) return null;
  try {
    const decoded = decodeURIComponent(raw).trim().toLowerCase();
    if (!decoded || decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\')) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function getHospitalSlugFromPath(pathname: string): string | null {
  const normalized = normalizePath(pathname);
  const seg = extractSingleSegment(normalized, '/hospitals/');
  if (!seg || !/^[a-z0-9][a-z0-9-_]{0,120}$/.test(seg)) return null;
  return seg;
}

export function getDoctorSlugFromPath(pathname: string): string | null {
  const normalized = normalizePath(pathname);
  const seg = extractSingleSegment(normalized, '/doctors/');
  if (!seg || !/^[a-z0-9._-]{1,160}$/.test(seg)) return null;
  return seg;
}

export function getAppointmentIdFromPath(pathname: string): string | null {
  const normalized = normalizePath(pathname);
  const seg = extractSingleSegment(normalized, '/appointments/');
  if (!seg || seg === 'undefined' || seg === 'null' || !/^[a-z0-9][a-z0-9-_]{0,80}$/.test(seg)) {
    return null;
  }
  return seg;
}

export function isActivePath(currentPath: string, targetPath: RoutePath): boolean {
  const normalizedCurrent = normalizePath(currentPath);
  if (targetPath === '/') {
    return normalizedCurrent === '/';
  }
  if (targetPath === '/hospitals' && normalizedCurrent.startsWith('/hospitals/')) {
    return true;
  }
  if (targetPath === '/doctors' && normalizedCurrent.startsWith('/doctors/')) {
    return true;
  }
  if (targetPath === '/appointments' && normalizedCurrent.startsWith('/appointments/')) {
    return true;
  }
  if (
    targetPath === '/dashboard' &&
    (normalizedCurrent === '/patient/dashboard' || normalizedCurrent === '/dashboard')
  ) {
    return true;
  }
  if (
    targetPath === '/dashboard/doctor' &&
    (normalizedCurrent === '/doctor/dashboard' || normalizedCurrent === '/dashboard/doctor')
  ) {
    return true;
  }
  if (
    targetPath === '/dashboard/admin' &&
    (normalizedCurrent === '/admin/dashboard' || normalizedCurrent === '/dashboard/admin')
  ) {
    return true;
  }
  return normalizedCurrent === targetPath;
}
