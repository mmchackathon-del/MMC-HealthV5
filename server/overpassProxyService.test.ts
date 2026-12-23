import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearServerOverpassCache,
  clearServerOverpassCooldowns,
  clearServerOverpassRateLimits,
  computeBackoffDelayMs,
  getActiveOverpassEndpoints,
  OVERPASS_ENDPOINTS,
  queryOverpassWithFallback,
} from './overpassProxyService.ts';

function jsonResponse(body: unknown, status = 200, contentType = 'application/json'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': contentType },
  });
}

function textResponse(body: string, status = 200, contentType = 'text/html; charset=utf-8'): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': contentType },
  });
}

const KATHMANDU = { lat: 27.7172, lng: 85.324 };

const SAMPLE_ELEMENTS = [
  {
    type: 'node',
    id: 101,
    lat: 27.718,
    lon: 85.325,
    tags: { amenity: 'hospital', name: 'Bir Hospital', phone: '+977-1-4221119' },
  },
  {
    type: 'node',
    id: 101, // duplicate element!
    lat: 27.718,
    lon: 85.325,
    tags: { amenity: 'hospital', name: 'Bir Hospital Duplicate' },
  },
  {
    type: 'way',
    id: 202,
    center: { lat: 27.721, lon: 85.329 },
    tags: { amenity: 'clinic', name: 'City Health Clinic' },
  },
  {
    type: 'node',
    id: 303,
    lat: 27.724,
    lon: 85.331,
    tags: { healthcare: 'clinic', name: 'Valley Care Clinic' },
  },
];

test('rejects invalid coordinates without calling any upstream endpoint', async () => {
  clearServerOverpassCache();
  let calls = 0;
  const res = await queryOverpassWithFallback(
    { coords: { lat: 120, lng: 85.3 } },
    {
      fetchImpl: (async () => {
        calls += 1;
        return jsonResponse({ elements: [] });
      }) as typeof fetch,
    }
  );
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'invalid_coords');
  assert.equal(calls, 0);
});

test('falls back cleanly when primary returns HTTP 406, 429, 502, 503, 504, HTML error, or JSON runtime remark', async () => {
  const failureFactories: Array<{ label: string; make: () => Response }> = [
    { label: '406', make: () => textResponse('406 Not Acceptable', 406, 'text/html') },
    { label: '429', make: () => textResponse('Too Many Requests', 429, 'text/plain') },
    { label: '502', make: () => textResponse('Bad Gateway', 502, 'text/plain') },
    { label: '503', make: () => textResponse('Service Unavailable', 503, 'text/plain') },
    { label: '504', make: () => textResponse('Gateway Timeout', 504, 'text/html') },
    { label: '200-html', make: () => textResponse('<html>Error: runtime error</html>', 200, 'text/html') },
    {
      label: '200-remark-error',
      make: () => jsonResponse({ elements: [], remark: 'runtime error: Query timed out in "query".' }, 200),
    },
  ];

  for (const tc of failureFactories) {
    clearServerOverpassCache();
    const seenUrls: string[] = [];
    const seenUserAgents: string[] = [];

    const res = await queryOverpassWithFallback(
      { coords: KATHMANDU, radiusKm: 10, expandRadius: false },
      {
        endpoints: [
          'https://primary.example.test/api/interpreter',
          'https://fallback.example.test/api/interpreter',
        ],
        retryDelayMs: 0,
        useCache: false,
        fetchImpl: (async (input, init) => {
          const url = String(input);
          seenUrls.push(url);
          const headers = new Headers(init?.headers);
          seenUserAgents.push(headers.get('user-agent') ?? '');
          if (url.includes('primary')) return tc.make();
          return jsonResponse({ elements: SAMPLE_ELEMENTS });
        }) as typeof fetch,
      }
    );

    assert.equal(res.ok, true, `Expected fallback success for ${tc.label}`);
    assert.equal(res.endpointHost, 'fallback.example.test', `Wrong host for ${tc.label}`);
    assert.equal(res.items.length, 3, `Expected deduped 3 elements for ${tc.label}`);
    assert.equal(res.counts.hospitals, 1);
    assert.equal(res.counts.clinics, 2);
    assert.ok(seenUrls.some((u) => u.includes('fallback.example.test')));
    assert.ok(seenUserAgents.every((ua) => ua.includes('SwasthyaSetu/')), `Missing User-Agent for ${tc.label}`);
  }
});

test('falls back when primary times out with AbortError', async () => {
  clearServerOverpassCache();
  const res = await queryOverpassWithFallback(
    { coords: KATHMANDU, radiusKm: 10, expandRadius: false },
    {
      endpoints: [
        'https://timeout.example.test/api/interpreter',
        'https://backup.example.test/api/interpreter',
      ],
      timeoutMs: 25,
      retryDelayMs: 0,
      useCache: false,
      fetchImpl: (async (input, init) => {
        if (String(input).includes('timeout')) {
          await new Promise<void>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const err = new Error('The operation was aborted.');
              err.name = 'AbortError';
              reject(err);
            });
          });
        }
        return jsonResponse({ elements: SAMPLE_ELEMENTS });
      }) as typeof fetch,
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.endpointHost, 'backup.example.test');
});

test('returns graceful error when all endpoints fail', async () => {
  clearServerOverpassCache();
  const res = await queryOverpassWithFallback(
    { coords: KATHMANDU, radiusKm: 10, expandRadius: false },
    {
      endpoints: [
        'https://down1.example.test/api/interpreter',
        'https://down2.example.test/api/interpreter',
      ],
      retryDelayMs: 0,
      useCache: false,
      fetchImpl: (async () => textResponse('Service Unavailable', 503, 'text/plain')) as typeof fetch,
    }
  );
  assert.equal(res.ok, false);
  assert.equal(res.items.length, 0);
  assert.equal(res.errorCode, 'unavailable');
  assert.ok(res.attempts.length >= 2);
});

test('expands search radius automatically when too few results are returned', async () => {
  clearServerOverpassCache();
  const queriedRadii: string[] = [];

  const res = await queryOverpassWithFallback(
    { coords: KATHMANDU, radiusKm: 10, expandRadius: true, minResults: 3 },
    {
      endpoints: ['https://single.example.test/api/interpreter'],
      useCache: false,
      fetchImpl: (async (_input, init) => {
        const body = String(init?.body ?? '');
        const match = decodeURIComponent(body).match(/around:(\d+),/);
        const meters = match?.[1] ?? '';
        queriedRadii.push(meters);
        if (meters === '10000') {
          return jsonResponse({ elements: [] });
        }
        return jsonResponse({ elements: SAMPLE_ELEMENTS });
      }) as typeof fetch,
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.requestedRadiusKm, 10);
  assert.equal(res.radiusKm, 25);
  assert.equal(res.expandedRadius, true);
  assert.deepEqual(queriedRadii, ['10000', '25000']);
});

test('serves repeated requests from cache with explicit fromCache=true and coalesces concurrent requests', async () => {
  clearServerOverpassCache();
  let upstreamCalls = 0;

  const mockFetch = (async () => {
    upstreamCalls += 1;
    await new Promise((r) => setTimeout(r, 30));
    return jsonResponse({ elements: SAMPLE_ELEMENTS });
  }) as typeof fetch;

  const deps = {
    endpoints: ['https://cache.example.test/api/interpreter'],
    fetchImpl: mockFetch,
    useCache: true,
  };

  // Fire two identical requests simultaneously -> coalesced into 1 upstream call
  const [r1, r2] = await Promise.all([
    queryOverpassWithFallback({ coords: KATHMANDU, radiusKm: 10 }, deps),
    queryOverpassWithFallback({ coords: KATHMANDU, radiusKm: 10 }, deps),
  ]);
  assert.equal(upstreamCalls, 1);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r1.fromCache, false);

  // Subsequent request returns cached result honestly marked fromCache=true
  const r3 = await queryOverpassWithFallback({ coords: KATHMANDU, radiusKm: 10 }, deps);
  assert.equal(upstreamCalls, 1);
  assert.equal(r3.fromCache, true);
  assert.ok(typeof r3.cachedAt === 'string' && r3.cachedAt.length > 0);

  // forceRefresh bypasses cache
  const r4 = await queryOverpassWithFallback({ coords: KATHMANDU, radiusKm: 10, forceRefresh: true }, deps);
  assert.equal(upstreamCalls, 2);
  assert.equal(r4.fromCache, false);
});

test('getActiveOverpassEndpoints blocks arbitrary non-allowlisted URLs (SSRF safeguard)', () => {
  clearServerOverpassRateLimits();
  assert.deepEqual(getActiveOverpassEndpoints('http://127.0.0.1:8080/secret'), [...OVERPASS_ENDPOINTS]);
  assert.deepEqual(getActiveOverpassEndpoints('https://evil.example.com/api'), [...OVERPASS_ENDPOINTS]);
  assert.deepEqual(getActiveOverpassEndpoints('https://169.254.169.254/latest/meta-data'), [...OVERPASS_ENDPOINTS]);

  const valid = getActiveOverpassEndpoints('https://lz4.overpass-api.de/api/interpreter');
  assert.equal(valid[0], 'https://lz4.overpass-api.de/api/interpreter');
  assert.equal(valid.length, OVERPASS_ENDPOINTS.length);
  assert.equal(OVERPASS_ENDPOINTS[0], 'https://lz4.overpass-api.de/api/interpreter');
  assert.equal(OVERPASS_ENDPOINTS[1], 'https://overpass-api.de/api/interpreter');
  assert.equal(OVERPASS_ENDPOINTS[2], 'https://maps.mail.ru/osm/tools/overpass/api/interpreter');
});

test('retries HTTP 500 once with bounded exponential backoff + jitter before falling back', async () => {
  clearServerOverpassCache();
  clearServerOverpassCooldowns();

  assert.equal(computeBackoffDelayMs(300, 0, () => 0), 150);
  assert.equal(computeBackoffDelayMs(300, 0, () => 1), 450);
  assert.equal(computeBackoffDelayMs(300, 1, () => 0.5), 600);
  assert.equal(computeBackoffDelayMs(1000, 5, () => 0.5), 2000);

  const calls: string[] = [];
  const res = await queryOverpassWithFallback(
    { coords: KATHMANDU, radiusKm: 10, expandRadius: false },
    {
      endpoints: [
        'https://primary500.example.test/api/interpreter',
        'https://fallback200.example.test/api/interpreter',
      ],
      retryDelayMs: 5,
      random: () => 0.5,
      useCache: false,
      fetchImpl: (async (input) => {
        const host = new URL(String(input)).host;
        calls.push(host);
        if (host === 'primary500.example.test') {
          return textResponse('Internal Server Error', 500, 'text/plain');
        }
        return jsonResponse({ elements: SAMPLE_ELEMENTS });
      }) as typeof fetch,
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.endpointHost, 'fallback200.example.test');
  assert.deepEqual(calls, [
    'primary500.example.test',
    'primary500.example.test',
    'fallback200.example.test',
  ]);
});

test('cools down mirrors reporting open64 database outage and prioritizes healthy mirrors next call', async () => {
  clearServerOverpassCache();
  clearServerOverpassCooldowns();
  let fakeNow = 1_000_000;
  const orderPerRun: string[][] = [];

  for (let run = 0; run < 2; run += 1) {
    const seen: string[] = [];
    const res = await queryOverpassWithFallback(
      { coords: KATHMANDU, radiusKm: 10, expandRadius: false },
      {
        endpoints: [
          'https://broken-db.example.test/api/interpreter',
          'https://healthy.example.test/api/interpreter',
        ],
        now: () => fakeNow,
        useCache: false,
        fetchImpl: (async (input) => {
          const host = new URL(String(input)).host;
          seen.push(host);
          if (host === 'broken-db.example.test') {
            return textResponse(
              '<html><strong>Error</strong>: runtime error: open64: 2 No such file or directory /opt/osm/db//osm3s_osm_base Unix</html>',
              200,
              'text/html; charset=utf-8'
            );
          }
          return jsonResponse({ elements: SAMPLE_ELEMENTS });
        }) as typeof fetch,
      }
    );
    assert.equal(res.ok, true);
    assert.equal(res.endpointHost, 'healthy.example.test');
    orderPerRun.push(seen);
    fakeNow += 10_000;
  }

  assert.deepEqual(orderPerRun[0], ['broken-db.example.test', 'healthy.example.test']);
  assert.deepEqual(orderPerRun[1], ['healthy.example.test']);
  clearServerOverpassCooldowns();
});

