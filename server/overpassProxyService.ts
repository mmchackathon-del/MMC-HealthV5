import { isValidCoordinate, type GeoCoordinates } from '../src/utils/geo.ts';
import {
  buildOverpassHealthcareQuery,
  countOsmCategories,
  DEFAULT_OSM_NEARBY_RADIUS_KM,
  getRadiusExpansionSequence,
  hasOverpassRuntimeError,
  isRetryableOverpassStatus,
  MIN_RESULTS_BEFORE_RADIUS_EXPANSION,
  OSM_NEARBY_RADIUS_OPTIONS_KM,
  parseOverpassResponse,
  type OsmDiscoveredFacility,
  type OsmDiscoveryCounts,
} from '../src/utils/overpassUtils.ts';
import {
  applySecurityHeaders,
  enforceHttpMethod,
  getHeader,
  sendJson,
  type NodeHttpRequest,
  type NodeHttpResponse,
} from './httpUtils.ts';

/**
 * Strict allowlist of global public OpenStreetMap Overpass API interpreters.
 * Never accepts arbitrary URLs from clients (prevents SSRF).
 */
export const OVERPASS_ENDPOINTS: readonly string[] = [
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const OVERPASS_USER_AGENT =
  'SwasthyaSetu/1.0 (+https://swasthyasetu.health; live-hospital-discovery)';
const DEFAULT_ENDPOINT_TIMEOUT_MS = 12_000;
const MAX_TOTAL_BUDGET_MS = 24_000;
const ENDPOINT_COOLDOWN_MS = 2 * 60 * 1000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const RETRY_DELAY_MS = 300;
const MAX_RETRY_DELAY_MS = 2_000;

export interface OverpassEndpointAttempt {
  endpointHost: string;
  status: number | null;
  ok: boolean;
  error?: string;
  durationMs: number;
}

export interface OverpassProxyResult {
  ok: boolean;
  items: OsmDiscoveredFacility[];
  counts: OsmDiscoveryCounts;
  fromCache: boolean;
  cachedAt: string | null;
  radiusKm: number;
  requestedRadiusKm: number;
  expandedRadius: boolean;
  endpointHost: string | null;
  attempts: OverpassEndpointAttempt[];
  attribution: string;
  errorCode?: 'invalid_coords' | 'rate_limited' | 'timeout' | 'unavailable';
  error?: string;
}

interface CacheRecord {
  expiresAt: number;
  cachedAt: string;
  items: OsmDiscoveredFacility[];
  counts: OsmDiscoveryCounts;
  radiusKm: number;
  requestedRadiusKm: number;
  expandedRadius: boolean;
  endpointHost: string;
}

interface RateBucket {
  timestamps: number[];
}

const SERVER_CACHE = new Map<string, CacheRecord>();
const IN_FLIGHT = new Map<string, Promise<OverpassProxyResult>>();
const RATE_BUCKETS = new Map<string, RateBucket>();
const ENDPOINT_COOLDOWNS = new Map<string, number>();

export function clearServerOverpassCache(): void {
  SERVER_CACHE.clear();
  IN_FLIGHT.clear();
}

export function clearServerOverpassRateLimits(): void {
  RATE_BUCKETS.clear();
}

export function clearServerOverpassCooldowns(): void {
  ENDPOINT_COOLDOWNS.clear();
}

export function computeBackoffDelayMs(
  baseDelayMs: number,
  attempt: number,
  randomFn: () => number = Math.random
): number {
  if (baseDelayMs <= 0) return 0;
  const exp = Math.min(MAX_RETRY_DELAY_MS, baseDelayMs * Math.pow(2, attempt));
  const jitterFactor = 0.5 + Math.max(0, Math.min(1, randomFn()));
  return Math.round(exp * jitterFactor);
}

function isHardDatabaseOutageSnippet(text: string): boolean {
  return /open64|No such file or directory|osm3s_osm_base|Cannot allocate memory/i.test(text);
}

function orderEndpointsByHealth(endpoints: readonly string[], now: number): string[] {
  const healthy: string[] = [];
  const cooling: string[] = [];
  for (const endpoint of endpoints) {
    const until = ENDPOINT_COOLDOWNS.get(endpoint) ?? 0;
    if (until > now) {
      cooling.push(endpoint);
    } else {
      if (until > 0) ENDPOINT_COOLDOWNS.delete(endpoint);
      healthy.push(endpoint);
    }
  }
  // If every endpoint is cooling down, still try them all so recovery is never blocked.
  return healthy.length > 0 ? healthy : cooling;
}

function getEndpointHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'unknown';
  }
}

function makeCacheKey(coords: GeoCoordinates, radiusKm: number, expand: boolean): string {
  return `${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}::${radiusKm}::${expand ? 'exp' : 'fix'}`;
}

function pruneCache(): void {
  const now = Date.now();
  for (const [key, entry] of SERVER_CACHE.entries()) {
    if (entry.expiresAt <= now) {
      SERVER_CACHE.delete(key);
    }
  }
  while (SERVER_CACHE.size > MAX_CACHE_ENTRIES) {
    const oldestKey = SERVER_CACHE.keys().next().value;
    if (oldestKey === undefined) break;
    SERVER_CACHE.delete(oldestKey);
  }
}

function getClientIp(req: NodeHttpRequest): string {
  const forwarded = getHeader(req, 'x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(clientKey: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
  const existing = RATE_BUCKETS.get(clientKey) ?? { timestamps: [] };
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  existing.timestamps = existing.timestamps.filter((ts) => ts > cutoff);

  if (existing.timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = existing.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    RATE_BUCKETS.set(clientKey, existing);
    return { allowed: false, retryAfterSec };
  }

  existing.timestamps.push(now);
  RATE_BUCKETS.set(clientKey, existing);

  if (RATE_BUCKETS.size > 500) {
    for (const [key, bucket] of RATE_BUCKETS.entries()) {
      bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
      if (bucket.timestamps.length === 0) RATE_BUCKETS.delete(key);
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

function isAllowedConfiguredOverpassUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return OVERPASS_ENDPOINTS.some((allowed) => new URL(allowed).host === parsed.host);
  } catch {
    return false;
  }
}

export function getActiveOverpassEndpoints(envUrl?: string): string[] {
  const configured = (envUrl ?? process.env.OVERPASS_API_URL ?? '').trim();
  if (configured && isAllowedConfiguredOverpassUrl(configured)) {
    const rest = OVERPASS_ENDPOINTS.filter((url) => url !== configured);
    return [configured, ...rest];
  }
  return [...OVERPASS_ENDPOINTS];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function applyAllowedCorsHeaders(req: NodeHttpRequest, res: NodeHttpResponse): void {
  const origin = getHeader(req, 'origin');
  if (!origin) return;

  const host = getHeader(req, 'x-forwarded-host') || getHeader(req, 'host') || '';
  const appUrl = (process.env.APP_URL ?? '').trim();
  let allowed = false;

  try {
    const parsedOrigin = new URL(origin);
    if (host && parsedOrigin.host === host) {
      allowed = true;
    } else if (appUrl) {
      const parsedApp = new URL(appUrl);
      if (parsedOrigin.origin === parsedApp.origin) {
        allowed = true;
      }
    }
  } catch {
    allowed = false;
  }

  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}

export interface QueryOverpassDeps {
  fetchImpl?: typeof fetch;
  endpoints?: readonly string[];
  timeoutMs?: number;
  totalBudgetMs?: number;
  retryDelayMs?: number;
  useCache?: boolean;
  now?: () => number;
  random?: () => number;
}

interface SingleRadiusOutcome {
  ok: boolean;
  items: OsmDiscoveredFacility[];
  endpointHost: string | null;
  errorCode?: 'rate_limited' | 'timeout' | 'unavailable';
  error?: string;
}

async function fetchSingleRadiusFromOverpass(
  coords: GeoCoordinates,
  radiusKm: number,
  endpoints: readonly string[],
  timeoutMs: number,
  retryDelayMs: number,
  deadlineMs: number,
  fetchImpl: typeof fetch,
  nowFn: () => number,
  randomFn: () => number,
  attempts: OverpassEndpointAttempt[]
): Promise<SingleRadiusOutcome> {
  const query = buildOverpassHealthcareQuery(coords, radiusKm);
  const body = new URLSearchParams({ data: query }).toString();

  const orderedEndpoints = orderEndpointsByHealth(endpoints, nowFn());
  let sawRateLimit = false;
  let sawTimeout = false;

  for (let i = 0; i < orderedEndpoints.length; i += 1) {
    const remainingBudgetMs = deadlineMs - nowFn();
    if (remainingBudgetMs <= 500) {
      sawTimeout = true;
      break;
    }

    const endpoint = orderedEndpoints[i];
    const endpointHost = getEndpointHost(endpoint);
    // Give healthy primary/secondary mirrors one bounded retry with exponential backoff + jitter
    const maxTries = i < 2 ? 1 : 0;
    const perAttemptTimeoutMs = Math.max(1000, Math.min(timeoutMs, remainingBudgetMs));

    for (let attempt = 0; attempt <= maxTries; attempt += 1) {
      const start = nowFn();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), perAttemptTimeoutMs);

      try {
        const response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            Accept: 'application/json',
            'User-Agent': OVERPASS_USER_AGENT,
          },
          body,
          signal: controller.signal,
        });

        const durationMs = Math.max(0, nowFn() - start);

        if (!response.ok) {
          if (response.status === 429) sawRateLimit = true;
          attempts.push({
            endpointHost,
            status: response.status,
            ok: false,
            error: `HTTP ${response.status}`,
            durationMs,
          });
          console.warn(
            `[overpass-proxy] ${endpointHost} returned HTTP ${response.status} (${durationMs}ms, radius=${radiusKm}km)`
          );
          if (
            attempt < maxTries &&
            isRetryableOverpassStatus(response.status) &&
            response.status !== 429 &&
            response.status !== 406
          ) {
            const delay = computeBackoffDelayMs(retryDelayMs, attempt, randomFn);
            if (delay > 0 && deadlineMs - nowFn() > delay + 1000) {
              await sleep(delay);
            }
            continue;
          }
          break;
        }

        const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
        const rawText = await response.text();
        let json: unknown;
        try {
          json = JSON.parse(rawText);
        } catch {
          const isDbOutage = isHardDatabaseOutageSnippet(rawText);
          if (isDbOutage) {
            ENDPOINT_COOLDOWNS.set(endpoint, nowFn() + ENDPOINT_COOLDOWN_MS);
          }
          attempts.push({
            endpointHost,
            status: response.status,
            ok: false,
            error: isDbOutage
              ? 'Upstream Overpass database unavailable'
              : contentType.includes('html')
                ? 'Returned HTML instead of JSON'
                : 'Invalid JSON response',
            durationMs,
          });
          console.warn(
            `[overpass-proxy] ${endpointHost} returned non-JSON payload${isDbOutage ? ' (cooling down mirror)' : ''} (${durationMs}ms)`
          );
          break;
        }

        const runtimeError = hasOverpassRuntimeError(json);
        if (runtimeError) {
          if (isHardDatabaseOutageSnippet(runtimeError)) {
            ENDPOINT_COOLDOWNS.set(endpoint, nowFn() + ENDPOINT_COOLDOWN_MS);
          }
          attempts.push({
            endpointHost,
            status: response.status,
            ok: false,
            error: runtimeError.slice(0, 140),
            durationMs,
          });
          console.warn(
            `[overpass-proxy] ${endpointHost} runtime error: ${runtimeError.slice(0, 120)} (${durationMs}ms)`
          );
          if (/timed out|timeout/i.test(runtimeError)) sawTimeout = true;
          break;
        }

        const items = parseOverpassResponse(json, coords);
        ENDPOINT_COOLDOWNS.delete(endpoint);
        attempts.push({
          endpointHost,
          status: response.status,
          ok: true,
          durationMs,
        });
        return { ok: true, items, endpointHost };
      } catch (err) {
        const durationMs = Math.max(0, nowFn() - start);
        const isAbort = err instanceof Error && err.name === 'AbortError';
        if (isAbort) sawTimeout = true;
        const safeErrText = isAbort
          ? 'Request timed out'
          : err instanceof Error
            ? err.message.slice(0, 120)
            : 'Network error';
        attempts.push({
          endpointHost,
          status: null,
          ok: false,
          error: safeErrText,
          durationMs,
        });
        console.warn(
          `[overpass-proxy] ${endpointHost} failed: ${safeErrText} (${durationMs}ms, radius=${radiusKm}km)`
        );
        if (attempt < maxTries && !isAbort) {
          const delay = computeBackoffDelayMs(retryDelayMs, attempt, randomFn);
          if (delay > 0 && deadlineMs - nowFn() > delay + 1000) {
            await sleep(delay);
          }
          continue;
        }
        break;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  if (sawRateLimit && !sawTimeout) {
    return {
      ok: false,
      items: [],
      endpointHost: null,
      errorCode: 'rate_limited',
      error:
        'OpenStreetMap discovery servers are temporarily rate-limited. Please wait a moment and retry.',
    };
  }
  if (sawTimeout) {
    return {
      ok: false,
      items: [],
      endpointHost: null,
      errorCode: 'timeout',
      error:
        'OpenStreetMap discovery servers timed out while searching nearby hospitals. Please retry.',
    };
  }
  return {
    ok: false,
    items: [],
    endpointHost: null,
    errorCode: 'unavailable',
    error:
      'All OpenStreetMap discovery endpoints are temporarily unavailable. Verified directory listings remain usable.',
  };
}

/**
 * Executes a resilient Overpass API nearby healthcare search with multi-endpoint
 * fallback, controlled retry, HTML/remark error detection, optional automatic
 * radius expansion, in-flight coalescing, and bounded TTL caching.
 */
export async function queryOverpassWithFallback(
  params: {
    coords: GeoCoordinates;
    radiusKm?: number;
    expandRadius?: boolean;
    forceRefresh?: boolean;
    minResults?: number;
  },
  deps: QueryOverpassDeps = {}
): Promise<OverpassProxyResult> {
  const requestedRadiusKm =
    typeof params.radiusKm === 'number' &&
    OSM_NEARBY_RADIUS_OPTIONS_KM.includes(
      params.radiusKm as (typeof OSM_NEARBY_RADIUS_OPTIONS_KM)[number]
    )
      ? params.radiusKm
      : DEFAULT_OSM_NEARBY_RADIUS_KM;

  if (!isValidCoordinate(params.coords.lat, params.coords.lng)) {
    return {
      ok: false,
      items: [],
      counts: { total: 0, hospitals: 0, clinics: 0, doctors: 0, other: 0 },
      fromCache: false,
      cachedAt: null,
      radiusKm: requestedRadiusKm,
      requestedRadiusKm,
      expandedRadius: false,
      endpointHost: null,
      attempts: [],
      attribution: '© OpenStreetMap contributors',
      errorCode: 'invalid_coords',
      error: 'Valid latitude (-90 to 90) and longitude (-180 to 180) are required.',
    };
  }

  const expandRadius = params.expandRadius !== false;
  const minResults =
    typeof params.minResults === 'number' && Number.isFinite(params.minResults) && params.minResults > 0
      ? Math.min(20, Math.floor(params.minResults))
      : MIN_RESULTS_BEFORE_RADIUS_EXPANSION;
  const useCache = deps.useCache !== false;
  const nowFn = deps.now ?? Date.now;
  const cacheKey = makeCacheKey(params.coords, requestedRadiusKm, expandRadius);

  if (useCache && !params.forceRefresh) {
    const cached = SERVER_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > nowFn()) {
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
        attempts: [],
        attribution: '© OpenStreetMap contributors',
      };
    }
  }

  if (useCache && !params.forceRefresh) {
    const existing = IN_FLIGHT.get(cacheKey);
    if (existing) {
      return existing;
    }
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const endpoints = deps.endpoints ?? getActiveOverpassEndpoints();
  const timeoutMs = deps.timeoutMs ?? DEFAULT_ENDPOINT_TIMEOUT_MS;
  const totalBudgetMs = deps.totalBudgetMs ?? MAX_TOTAL_BUDGET_MS;
  const retryDelayMs = deps.retryDelayMs ?? RETRY_DELAY_MS;
  const randomFn = deps.random ?? Math.random;

  const work = (async (): Promise<OverpassProxyResult> => {
    const attempts: OverpassEndpointAttempt[] = [];
    const radii = expandRadius ? getRadiusExpansionSequence(requestedRadiusKm) : [requestedRadiusKm];
    const deadlineMs = nowFn() + totalBudgetMs;

    let bestOutcome: SingleRadiusOutcome | null = null;
    let finalRadiusKm = requestedRadiusKm;

    for (const candidateRadiusKm of radii) {
      if (bestOutcome && bestOutcome.ok && deadlineMs - nowFn() < 1500) {
        break;
      }
      const outcome = await fetchSingleRadiusFromOverpass(
        params.coords,
        candidateRadiusKm,
        endpoints,
        timeoutMs,
        retryDelayMs,
        deadlineMs,
        fetchImpl,
        nowFn,
        randomFn,
        attempts
      );

      if (outcome.ok) {
        bestOutcome = outcome;
        finalRadiusKm = candidateRadiusKm;
        if (outcome.items.length >= minResults || candidateRadiusKm === radii[radii.length - 1]) {
          break;
        }
        // Too few results — continue to next larger radius step
        continue;
      }

      // If an earlier radius already succeeded (with few results), return it instead of failing
      if (bestOutcome && bestOutcome.ok) {
        break;
      }
      bestOutcome = outcome;
      break;
    }

    if (!bestOutcome || !bestOutcome.ok) {
      return {
        ok: false,
        items: [],
        counts: { total: 0, hospitals: 0, clinics: 0, doctors: 0, other: 0 },
        fromCache: false,
        cachedAt: null,
        radiusKm: finalRadiusKm,
        requestedRadiusKm,
        expandedRadius: false,
        endpointHost: null,
        attempts,
        attribution: '© OpenStreetMap contributors',
        errorCode: bestOutcome?.errorCode ?? 'unavailable',
        error:
          bestOutcome?.error ??
          'Unable to fetch nearby healthcare facilities from OpenStreetMap right now.',
      };
    }

    const counts = countOsmCategories(bestOutcome.items);
    const expandedRadius = finalRadiusKm > requestedRadiusKm;
    const timestampIso = new Date(nowFn()).toISOString();

    if (useCache && bestOutcome.endpointHost) {
      pruneCache();
      SERVER_CACHE.set(cacheKey, {
        expiresAt: nowFn() + CACHE_TTL_MS,
        cachedAt: timestampIso,
        items: bestOutcome.items,
        counts,
        radiusKm: finalRadiusKm,
        requestedRadiusKm,
        expandedRadius,
        endpointHost: bestOutcome.endpointHost,
      });
    }

    return {
      ok: true,
      items: bestOutcome.items,
      counts,
      fromCache: false,
      cachedAt: null,
      radiusKm: finalRadiusKm,
      requestedRadiusKm,
      expandedRadius,
      endpointHost: bestOutcome.endpointHost,
      attempts,
      attribution: '© OpenStreetMap contributors',
    };
  })();

  if (useCache && !params.forceRefresh) {
    IN_FLIGHT.set(cacheKey, work);
    work.finally(() => {
      if (IN_FLIGHT.get(cacheKey) === work) {
        IN_FLIGHT.delete(cacheKey);
      }
    });
  }

  return work;
}

export async function handleNearbyHospitalsRequest(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  applySecurityHeaders(res);
  applyAllowedCorsHeaders(req, res);

  if ((req.method || 'GET').toUpperCase() === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (!enforceHttpMethod(req, res, ['GET'])) {
    return;
  }

  const clientIp = getClientIp(req);
  const limit = checkRateLimit(clientIp);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    sendJson(res, 429, {
      ok: false,
      errorCode: 'rate_limited',
      error: `Too many nearby search requests. Please wait ${limit.retryAfterSec}s and try again.`,
    });
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(req.url || '/api/hospitals/nearby', 'http://localhost');
  } catch {
    sendJson(res, 400, {
      ok: false,
      errorCode: 'invalid_coords',
      error: 'Invalid request URL.',
    });
    return;
  }

  const latRaw = parsedUrl.searchParams.get('lat');
  const lngRaw = parsedUrl.searchParams.get('lng');
  const radiusRaw = parsedUrl.searchParams.get('radiusKm');
  const expandRaw = parsedUrl.searchParams.get('expand');
  const refreshRaw = parsedUrl.searchParams.get('refresh');

  const lat = latRaw !== null && latRaw.trim() !== '' ? Number(latRaw) : Number.NaN;
  const lng = lngRaw !== null && lngRaw.trim() !== '' ? Number(lngRaw) : Number.NaN;

  if (!isValidCoordinate(lat, lng)) {
    sendJson(res, 400, {
      ok: false,
      errorCode: 'invalid_coords',
      error: 'Valid lat (-90..90) and lng (-180..180) query parameters are required.',
    });
    return;
  }

  let radiusKm = DEFAULT_OSM_NEARBY_RADIUS_KM;
  if (radiusRaw !== null && radiusRaw.trim() !== '') {
    const parsedRadius = Number(radiusRaw);
    if (
      !Number.isFinite(parsedRadius) ||
      !OSM_NEARBY_RADIUS_OPTIONS_KM.includes(
        parsedRadius as (typeof OSM_NEARBY_RADIUS_OPTIONS_KM)[number]
      )
    ) {
      sendJson(res, 400, {
        ok: false,
        errorCode: 'invalid_coords',
        error: `radiusKm must be one of: ${OSM_NEARBY_RADIUS_OPTIONS_KM.join(', ')}.`,
      });
      return;
    }
    radiusKm = parsedRadius;
  }

  const expandRadius = expandRaw !== '0' && expandRaw !== 'false';
  const forceRefresh = refreshRaw === '1' || refreshRaw === 'true';

  try {
    const result = await queryOverpassWithFallback({
      coords: { lat, lng },
      radiusKm,
      expandRadius,
      forceRefresh,
    });

    if (!result.ok) {
      const status =
        result.errorCode === 'rate_limited'
          ? 429
          : result.errorCode === 'timeout'
            ? 504
            : result.errorCode === 'invalid_coords'
              ? 400
              : 503;
      console.warn(
        `[overpass-proxy] nearby search failed with ${result.errorCode} (HTTP ${status}) for (${lat.toFixed(3)}, ${lng.toFixed(3)}, r=${radiusKm}km, attempts=${result.attempts.length})`
      );
      sendJson(res, status, result);
      return;
    }

    sendJson(res, 200, result, result.fromCache ? 'private, max-age=60' : 'private, max-age=120');
  } catch (err) {
    console.error('[overpass-proxy] unexpected error handling /api/hospitals/nearby:', err);
    sendJson(res, 500, {
      ok: false,
      items: [],
      counts: { total: 0, hospitals: 0, clinics: 0, doctors: 0, other: 0 },
      fromCache: false,
      cachedAt: null,
      radiusKm,
      requestedRadiusKm: radiusKm,
      expandedRadius: false,
      endpointHost: null,
      attempts: [],
      attribution: '© OpenStreetMap contributors',
      errorCode: 'unavailable',
      error:
        'An unexpected server error occurred while searching nearby hospitals. Please retry in a moment.',
    });
  }
}
