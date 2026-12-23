import { getMapConfig } from '../config/mapConfig';
import { isValidCoordinate, type GeoCoordinates } from '../utils/geo';
import {
  buildOverpassHealthcareQuery,
  countOsmCategories,
  DEFAULT_OSM_NEARBY_RADIUS_KM,
  getRadiusExpansionSequence,
  hasOverpassRuntimeError,
  isRetryableOverpassStatus,
  MIN_RESULTS_BEFORE_RADIUS_EXPANSION,
  parseOverpassResponse,
  sanitizeOsmFacilityList,
  type OsmDiscoveredFacility,
  type OsmDiscoveryCounts,
} from '../utils/overpassUtils';

export type OverpassErrorCode =
  | 'invalid_coords'
  | 'rate_limited'
  | 'timeout'
  | 'unavailable'
  | 'aborted';

export interface OverpassDiscoveryResult {
  ok: boolean;
  items: OsmDiscoveredFacility[];
  counts: OsmDiscoveryCounts;
  fromCache: boolean;
  cachedAt: string | null;
  radiusKm: number;
  requestedRadiusKm: number;
  expandedRadius: boolean;
  endpointHost: string | null;
  errorCode?: OverpassErrorCode;
  error?: string;
}

interface CacheEntry {
  expiresAt: number;
  cachedAt: string;
  items: OsmDiscoveredFacility[];
  counts: OsmDiscoveryCounts;
  radiusKm: number;
  requestedRadiusKm: number;
  expandedRadius: boolean;
  endpointHost: string | null;
}

// Ephemeral in-memory session cache only (never persisted to localStorage or DB)
const SESSION_CACHE = new Map<string, CacheEntry>();
const IN_FLIGHT_REQUESTS = new Map<string, Promise<OverpassDiscoveryResult>>();
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 60;
const PROXY_TIMEOUT_MS = 22_000;
const DIRECT_ENDPOINT_TIMEOUT_MS = 10_000;

// maps.mail.ru is placed first for browser fallback because it supports CORS (ACAO: *).
// Primary server-side requests use lz4.overpass-api.de and overpass-api.de with User-Agent.
const DIRECT_FALLBACK_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass-api.de/api/interpreter',
] as const;

function makeCacheKey(coords: GeoCoordinates, radiusKm: number, expandRadius: boolean): string {
  return `${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}::${radiusKm}::${expandRadius ? 'exp' : 'fix'}`;
}

function pruneCache(): void {
  const now = Date.now();
  for (const [k, v] of SESSION_CACHE.entries()) {
    if (v.expiresAt <= now) SESSION_CACHE.delete(k);
  }
  while (SESSION_CACHE.size > MAX_CACHE_ENTRIES) {
    const oldest = SESSION_CACHE.keys().next().value;
    if (oldest === undefined) break;
    SESSION_CACHE.delete(oldest);
  }
}

function emptyCounts(): OsmDiscoveryCounts {
  return { total: 0, hospitals: 0, clinics: 0, doctors: 0, other: 0 };
}

function sanitizeIsoTimestamp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
}

export function clearOverpassSessionCache(): void {
  SESSION_CACHE.clear();
  IN_FLIGHT_REQUESTS.clear();
}

function linkAbortSignal(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number
): { controller: AbortController; cleanup: () => void; wasExternalAbort: () => boolean } {
  const controller = new AbortController();
  let externalAborted = false;

  const onExternalAbort = () => {
    externalAborted = true;
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      externalAborted = true;
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  return {
    controller,
    wasExternalAbort: () => externalAborted,
    cleanup: () => {
      globalThis.clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

function getDirectEndpoints(): string[] {
  const list: string[] = [...DIRECT_FALLBACK_ENDPOINTS];
  const configured = getMapConfig().overpassApiUrl;
  if (configured && /^https:\/\//i.test(configured) && !list.includes(configured)) {
    list.push(configured);
  }
  return list;
}

/**
 * Fallback used only when the backend proxy route is absent (e.g. HTTP 404 on a
 * static-only deployment). Rotates across compatible Overpass endpoints safely.
 */
async function fetchDirectOverpassFallback(
  coords: GeoCoordinates,
  requestedRadiusKm: number,
  expandRadius: boolean,
  externalSignal?: AbortSignal
): Promise<OverpassDiscoveryResult> {
  const endpoints = getDirectEndpoints();
  const radii = expandRadius ? getRadiusExpansionSequence(requestedRadiusKm) : [requestedRadiusKm];
  let bestItems: OsmDiscoveredFacility[] | null = null;
  let finalRadiusKm = requestedRadiusKm;
  let usedHost: string | null = null;
  let sawRateLimit = false;
  let sawTimeout = false;

  for (const candidateRadius of radii) {
    const query = buildOverpassHealthcareQuery(coords, candidateRadius);
    const body = new URLSearchParams({ data: query }).toString();
    let radiusSucceeded = false;

    for (const endpoint of endpoints) {
      const { controller, cleanup, wasExternalAbort } = linkAbortSignal(
        externalSignal,
        DIRECT_ENDPOINT_TIMEOUT_MS
      );
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            Accept: 'application/json',
          },
          body,
          signal: controller.signal,
        });

        if (!res.ok) {
          if (res.status === 429) sawRateLimit = true;
          if (isRetryableOverpassStatus(res.status)) continue;
          continue;
        }

        const text = await res.text();
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          continue;
        }

        if (hasOverpassRuntimeError(json)) {
          continue;
        }

        const items = parseOverpassResponse(json, coords);
        bestItems = items;
        finalRadiusKm = candidateRadius;
        try {
          usedHost = new URL(endpoint).host;
        } catch {
          usedHost = null;
        }
        radiusSucceeded = true;
        break;
      } catch (err) {
        if (wasExternalAbort()) {
          return {
            ok: false,
            items: [],
            counts: emptyCounts(),
            fromCache: false,
            cachedAt: null,
            radiusKm: requestedRadiusKm,
            requestedRadiusKm,
            expandedRadius: false,
            endpointHost: null,
            errorCode: 'aborted',
          };
        }
        if (err instanceof Error && err.name === 'AbortError') {
          sawTimeout = true;
        }
      } finally {
        cleanup();
      }
    }

    if (radiusSucceeded) {
      if (
        (bestItems?.length ?? 0) >= MIN_RESULTS_BEFORE_RADIUS_EXPANSION ||
        candidateRadius === radii[radii.length - 1]
      ) {
        break;
      }
    } else if (bestItems !== null) {
      break;
    } else {
      break;
    }
  }

  if (bestItems === null) {
    return {
      ok: false,
      items: [],
      counts: emptyCounts(),
      fromCache: false,
      cachedAt: null,
      radiusKm: requestedRadiusKm,
      requestedRadiusKm,
      expandedRadius: false,
      endpointHost: null,
      errorCode: sawRateLimit ? 'rate_limited' : sawTimeout ? 'timeout' : 'unavailable',
      error: sawRateLimit
        ? 'OpenStreetMap live discovery is temporarily rate-limited. Please wait a moment and try again.'
        : sawTimeout
          ? 'Live OpenStreetMap discovery timed out. Please retry or use manual location filters.'
          : 'Unable to reach live OpenStreetMap discovery right now. Verified directory listings remain available.',
    };
  }

  return {
    ok: true,
    items: bestItems,
    counts: countOsmCategories(bestItems),
    fromCache: false,
    cachedAt: null,
    radiusKm: finalRadiusKm,
    requestedRadiusKm,
    expandedRadius: finalRadiusKm > requestedRadiusKm,
    endpointHost: usedHost,
  };
}

/**
 * Fetches nearby community-mapped healthcare facilities via the backend
 * `/api/hospitals/nearby` Overpass proxy (which handles policy-compliant User-Agent,
 * multi-endpoint fallback, retries, radius expansion, rate limiting, and caching).
 * Supports external AbortController cancellation and session cache transparency.
 */
export async function fetchNearbyOsmHealthcare(params: {
  coords: GeoCoordinates;
  radiusKm?: number;
  expandRadius?: boolean;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<OverpassDiscoveryResult> {
  const requestedRadiusKm = params.radiusKm ?? DEFAULT_OSM_NEARBY_RADIUS_KM;
  const expandRadius = params.expandRadius !== false;

  if (!isValidCoordinate(params.coords.lat, params.coords.lng)) {
    return {
      ok: false,
      items: [],
      counts: emptyCounts(),
      fromCache: false,
      cachedAt: null,
      radiusKm: requestedRadiusKm,
      requestedRadiusKm,
      expandedRadius: false,
      endpointHost: null,
      errorCode: 'invalid_coords',
      error: 'Valid browser coordinates are required for nearby discovery.',
    };
  }

  const cacheKey = makeCacheKey(params.coords, requestedRadiusKm, expandRadius);

  if (!params.forceRefresh) {
    const cached = SESSION_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ok: true,
        items: cached.items,
        counts: cached.counts,
        fromCache: true,
        cachedAt: cached.cachedAt,
        radiusKm: cached.radiusKm,
        requestedRadiusKm: cached.requestedRadiusKm,
        expandedRadius: cached.expandedRadius,
        endpointHost: cached.endpointHost,
      };
    }

    // Coalesce identical concurrent client requests only when caller did not supply its own AbortSignal
    if (!params.signal) {
      const existing = IN_FLIGHT_REQUESTS.get(cacheKey);
      if (existing) {
        return existing;
      }
    }
  }

  const execute = async (): Promise<OverpassDiscoveryResult> => {
    const cfg = getMapConfig();
    const qs = new URLSearchParams({
      lat: params.coords.lat.toFixed(5),
      lng: params.coords.lng.toFixed(5),
      radiusKm: String(requestedRadiusKm),
      expand: expandRadius ? '1' : '0',
    });
    if (params.forceRefresh) {
      qs.set('refresh', '1');
    }

    const { controller, cleanup, wasExternalAbort } = linkAbortSignal(
      params.signal,
      PROXY_TIMEOUT_MS
    );

    try {
      const response = await fetch(`${cfg.nearbyApiPath}?${qs.toString()}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      // If the proxy route is missing (404) or hits an internal error (500/502) on a deployment,
      // try the free CORS-enabled OpenStreetMap mirror directly before giving up.
      if (response.status === 404 || response.status === 500 || response.status === 502) {
        cleanup();
        const fallbackRes = await fetchDirectOverpassFallback(
          params.coords,
          requestedRadiusKm,
          expandRadius,
          params.signal
        );
        if (fallbackRes.ok) {
          pruneCache();
          SESSION_CACHE.set(cacheKey, {
            expiresAt: Date.now() + CACHE_TTL_MS,
            cachedAt: new Date().toISOString(),
            items: fallbackRes.items,
            counts: fallbackRes.counts,
            radiusKm: fallbackRes.radiusKm,
            requestedRadiusKm: fallbackRes.requestedRadiusKm,
            expandedRadius: fallbackRes.expandedRadius,
            endpointHost: fallbackRes.endpointHost,
          });
          return fallbackRes;
        }
        // If direct fallback also fails, still return a structured friendly error (never crash).
        if (response.status !== 404) {
          return {
            ...fallbackRes,
            error:
              fallbackRes.error ??
              `Live OpenStreetMap discovery is temporarily unavailable (HTTP ${response.status}). Verified directory listings remain available.`,
          };
        }
        return fallbackRes;
      }

      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (!contentType.includes('application/json')) {
        return {
          ok: false,
          items: [],
          counts: emptyCounts(),
          fromCache: false,
          cachedAt: null,
          radiusKm: requestedRadiusKm,
          requestedRadiusKm,
          expandedRadius: false,
          endpointHost: null,
          errorCode: 'unavailable',
          error: `Live discovery returned an unexpected response (HTTP ${response.status}).`,
        };
      }

      let data: Partial<OverpassDiscoveryResult>;
      try {
        const parsed = (await response.json()) as unknown;
        data =
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Partial<OverpassDiscoveryResult>)
            : {};
      } catch {
        return {
          ok: false,
          items: [],
          counts: emptyCounts(),
          fromCache: false,
          cachedAt: null,
          radiusKm: requestedRadiusKm,
          requestedRadiusKm,
          expandedRadius: false,
          endpointHost: null,
          errorCode: 'unavailable',
          error: 'Live OpenStreetMap discovery returned an unreadable response. Please retry.',
        };
      }

      if (!response.ok || !data.ok) {
        const errorCode: OverpassErrorCode =
          data.errorCode === 'rate_limited' || response.status === 429
            ? 'rate_limited'
            : data.errorCode === 'timeout' || response.status === 504
              ? 'timeout'
              : data.errorCode === 'invalid_coords' || response.status === 400
                ? 'invalid_coords'
                : 'unavailable';

        return {
          ok: false,
          items: [],
          counts: emptyCounts(),
          fromCache: false,
          cachedAt: null,
          radiusKm:
            typeof data.radiusKm === 'number' && Number.isFinite(data.radiusKm)
              ? data.radiusKm
              : requestedRadiusKm,
          requestedRadiusKm,
          expandedRadius: false,
          endpointHost: null,
          errorCode,
          error:
            typeof data.error === 'string' && data.error.trim()
              ? data.error
              : `Live OpenStreetMap discovery is temporarily unavailable (HTTP ${response.status}). Verified directory listings remain available.`,
        };
      }

      const items = sanitizeOsmFacilityList(data.items, params.coords);
      const counts = countOsmCategories(items);
      const resultRadiusKm =
        typeof data.radiusKm === 'number' && Number.isFinite(data.radiusKm) && data.radiusKm > 0
          ? data.radiusKm
          : requestedRadiusKm;
      const expandedRadius = Boolean(data.expandedRadius) || resultRadiusKm > requestedRadiusKm;
      const fromCache = Boolean(data.fromCache);
      const safeCachedAt = sanitizeIsoTimestamp(data.cachedAt);
      const cachedAt = safeCachedAt ?? (fromCache ? new Date().toISOString() : null);
      const endpointHost = typeof data.endpointHost === 'string' ? data.endpointHost : null;

      pruneCache();
      SESSION_CACHE.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        cachedAt: cachedAt ?? new Date().toISOString(),
        items,
        counts,
        radiusKm: resultRadiusKm,
        requestedRadiusKm,
        expandedRadius,
        endpointHost,
      });

      return {
        ok: true,
        items,
        counts,
        fromCache,
        cachedAt,
        radiusKm: resultRadiusKm,
        requestedRadiusKm,
        expandedRadius,
        endpointHost,
      };
    } catch (err) {
      if (wasExternalAbort()) {
        return {
          ok: false,
          items: [],
          counts: emptyCounts(),
          fromCache: false,
          cachedAt: null,
          radiusKm: requestedRadiusKm,
          requestedRadiusKm,
          expandedRadius: false,
          endpointHost: null,
          errorCode: 'aborted',
        };
      }
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        ok: false,
        items: [],
        counts: emptyCounts(),
        fromCache: false,
        cachedAt: null,
        radiusKm: requestedRadiusKm,
        requestedRadiusKm,
        expandedRadius: false,
        endpointHost: null,
        errorCode: isAbort ? 'timeout' : 'unavailable',
        error: isAbort
          ? 'Live OpenStreetMap discovery timed out. Please retry or use manual location filters.'
          : 'Unable to reach live OpenStreetMap discovery right now. Verified directory listings remain available.',
      };
    } finally {
      cleanup();
    }
  };

  const promise = execute();
  if (!params.forceRefresh && !params.signal) {
    IN_FLIGHT_REQUESTS.set(cacheKey, promise);
    promise.finally(() => {
      if (IN_FLIGHT_REQUESTS.get(cacheKey) === promise) {
        IN_FLIGHT_REQUESTS.delete(cacheKey);
      }
    });
  }
  return promise;
}
