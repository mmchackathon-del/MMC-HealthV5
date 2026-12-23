import type { HealthcareFacilityWithDetails } from '../types/database.ts';
import { sanitizeExternalUrl } from './facilityUtils.ts';
import { calculateDistanceKm, isValidCoordinate, type GeoCoordinates } from './geo.ts';

export const OSM_NEARBY_RADIUS_OPTIONS_KM = [10, 25, 50] as const;
export const DEFAULT_OSM_NEARBY_RADIUS_KM = 10;

export type OsmHealthcareCategory = 'hospital' | 'clinic' | 'doctor' | 'other';

export interface OsmDiscoveredFacility {
  id: string;
  osmType: 'node' | 'way' | 'relation';
  osmId: number;
  name: string | null;
  alternateName?: string | null;
  displayName: string;
  category: OsmHealthcareCategory;
  facilityTypeLabel: string;
  facilityTypeLabelNe: string;
  latitude: number;
  longitude: number;
  address: string | null;
  phone: string | null;
  emergencyPhone?: string | null;
  email?: string | null;
  website: string | null;
  openingHours: string | null;
  emergencyYes: boolean;
  speciality: string | null;
  operator?: string | null;
  beds?: string | null;
  wheelchair?: string | null;
  distanceKm: number;
  isIncomplete: boolean;
  incompleteFields: string[];
  osmPermalink: string;
  attribution: string;
}

export interface OsmDiscoveryCounts {
  total: number;
  hospitals: number;
  clinics: number;
  doctors: number;
  other: number;
}

export const RETRYABLE_OVERPASS_STATUS_CODES = new Set([406, 408, 429, 500, 502, 503, 504]);
export const MIN_RESULTS_BEFORE_RADIUS_EXPANSION = 3;

export function isRetryableOverpassStatus(status: number): boolean {
  return RETRYABLE_OVERPASS_STATUS_CODES.has(status);
}

/**
 * Returns the ordered sequence of radii to try when automatically expanding
 * a sparse nearby search (e.g., 10 -> [10, 25, 50]).
 */
export function getRadiusExpansionSequence(initialRadiusKm: number): number[] {
  const safeInitial = OSM_NEARBY_RADIUS_OPTIONS_KM.includes(
    initialRadiusKm as (typeof OSM_NEARBY_RADIUS_OPTIONS_KM)[number]
  )
    ? initialRadiusKm
    : DEFAULT_OSM_NEARBY_RADIUS_KM;
  return OSM_NEARBY_RADIUS_OPTIONS_KM.filter((km) => km >= safeInitial);
}

/**
 * Detects Overpass server errors embedded inside HTTP 200 JSON responses
 * via the `remark` field (e.g. runtime timeout or memory limit).
 */
export function hasOverpassRuntimeError(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return 'Malformed Overpass response.';
  const record = payload as { remark?: unknown; elements?: unknown };
  if (typeof record.remark === 'string') {
    const remark = record.remark.trim();
    if (/runtime error|timed out|timeout|too busy|out of memory|dispatcher/i.test(remark)) {
      return remark;
    }
  }
  if (!Array.isArray(record.elements)) {
    return 'Overpass response did not include an elements array.';
  }
  return null;
}

export function countOsmCategories(items: readonly OsmDiscoveredFacility[]): OsmDiscoveryCounts {
  const counts: OsmDiscoveryCounts = {
    total: items.length,
    hospitals: 0,
    clinics: 0,
    doctors: 0,
    other: 0,
  };
  for (const item of items) {
    if (item.category === 'hospital') counts.hospitals += 1;
    else if (item.category === 'clinic') counts.clinics += 1;
    else if (item.category === 'doctor') counts.doctors += 1;
    else counts.other += 1;
  }
  return counts;
}

const VALID_OSM_TYPES = new Set<OsmDiscoveredFacility['osmType']>(['node', 'way', 'relation']);
const VALID_OSM_CATEGORIES = new Set<OsmHealthcareCategory>(['hospital', 'clinic', 'doctor', 'other']);

function asNullableString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed ? trimmed : null;
}

function defaultLabelsForCategory(category: OsmHealthcareCategory): { en: string; ne: string } {
  switch (category) {
    case 'hospital':
      return { en: 'Hospital', ne: 'अस्पताल' };
    case 'clinic':
      return { en: 'Clinic', ne: 'क्लिनिक' };
    case 'doctor':
      return { en: "Doctor's Office", ne: 'डाक्टर क्लिनिक' };
    default:
      return { en: 'Healthcare Facility', ne: 'स्वास्थ्य संस्था' };
  }
}

/**
 * Validates and normalizes an untrusted OSM facility record (e.g. from JSON API
 * responses or cache) so malformed elements can never crash React or Leaflet.
 */
export function sanitizeOsmFacility(
  raw: unknown,
  origin?: GeoCoordinates | null
): OsmDiscoveredFacility | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;

  const osmTypeRaw = rec.osmType;
  const osmType =
    typeof osmTypeRaw === 'string' &&
    VALID_OSM_TYPES.has(osmTypeRaw as OsmDiscoveredFacility['osmType'])
      ? (osmTypeRaw as OsmDiscoveredFacility['osmType'])
      : null;

  const osmId = typeof rec.osmId === 'number' && Number.isFinite(rec.osmId) ? rec.osmId : null;
  if (!osmType || osmId === null) return null;

  const latitude = rec.latitude;
  const longitude = rec.longitude;
  if (!isValidCoordinate(latitude, longitude)) return null;
  const lat = latitude as number;
  const lng = longitude as number;

  const category: OsmHealthcareCategory =
    typeof rec.category === 'string' && VALID_OSM_CATEGORIES.has(rec.category as OsmHealthcareCategory)
      ? (rec.category as OsmHealthcareCategory)
      : 'other';

  const fallbackLabels = defaultLabelsForCategory(category);
  const facilityTypeLabel = asNullableString(rec.facilityTypeLabel) ?? fallbackLabels.en;
  const facilityTypeLabelNe = asNullableString(rec.facilityTypeLabelNe) ?? fallbackLabels.ne;
  const name = asNullableString(rec.name);
  const displayName = asNullableString(rec.displayName) ?? name ?? `Unnamed ${facilityTypeLabel} (OSM)`;

  const distanceRaw = rec.distanceKm;
  const distanceKm =
    typeof distanceRaw === 'number' && Number.isFinite(distanceRaw) && distanceRaw >= 0
      ? distanceRaw
      : origin && isValidCoordinate(origin.lat, origin.lng)
        ? calculateDistanceKm(origin, { lat, lng })
        : 0;

  const rawId = asNullableString(rec.id);
  const id = rawId ?? `osm:${osmType}:${osmId}`;

  const defaultPermalink = `https://www.openstreetmap.org/${osmType}/${osmId}`;
  const osmPermalink = sanitizeExternalUrl(asNullableString(rec.osmPermalink)) ?? defaultPermalink;
  const website = sanitizeExternalUrl(asNullableString(rec.website));
  const incompleteFields = Array.isArray(rec.incompleteFields)
    ? rec.incompleteFields.filter((f): f is string => typeof f === 'string')
    : [];

  return {
    id,
    osmType,
    osmId,
    name,
    alternateName: asNullableString(rec.alternateName),
    displayName,
    category,
    facilityTypeLabel,
    facilityTypeLabelNe,
    latitude: lat,
    longitude: lng,
    address: asNullableString(rec.address),
    phone: asNullableString(rec.phone),
    emergencyPhone: asNullableString(rec.emergencyPhone),
    email: asNullableString(rec.email),
    website,
    openingHours: asNullableString(rec.openingHours),
    emergencyYes: Boolean(rec.emergencyYes),
    speciality: asNullableString(rec.speciality),
    operator: asNullableString(rec.operator),
    beds: asNullableString(rec.beds),
    wheelchair: asNullableString(rec.wheelchair),
    distanceKm,
    isIncomplete: Boolean(rec.isIncomplete),
    incompleteFields,
    osmPermalink,
    attribution: asNullableString(rec.attribution) ?? '© OpenStreetMap contributors',
  };
}

export function sanitizeOsmFacilityList(
  raw: unknown,
  origin?: GeoCoordinates | null
): OsmDiscoveredFacility[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: OsmDiscoveredFacility[] = [];
  for (const entry of raw) {
    const item = sanitizeOsmFacility(entry, origin);
    if (!item) continue;
    const dedupeKey = `${item.osmType}:${item.osmId}`;
    if (seen.has(dedupeKey) || seen.has(item.id)) continue;
    seen.add(dedupeKey);
    seen.add(item.id);
    clean.push(item);
  }
  return clean.sort((a, b) => a.distanceKm - b.distanceKm);
}

/**
 * Builds a compact, policy-compliant Overpass QL query for nearby healthcare
 * amenities and tags around user-consented browser coordinates.
 * Never includes personal identifiers.
 */
export function buildOverpassHealthcareQuery(
  coords: GeoCoordinates,
  radiusKm: number
): string {
  const safeRadiusKm = OSM_NEARBY_RADIUS_OPTIONS_KM.includes(
    radiusKm as (typeof OSM_NEARBY_RADIUS_OPTIONS_KM)[number]
  )
    ? radiusKm
    : DEFAULT_OSM_NEARBY_RADIUS_KM;
  const radiusMeters = Math.round(safeRadiusKm * 1000);
  if (!isValidCoordinate(coords.lat, coords.lng)) {
    throw new Error('Invalid coordinates for Overpass query.');
  }
  const lat = Number(coords.lat.toFixed(5));
  const lng = Number(coords.lng.toFixed(5));

  return [
    '[out:json][timeout:18];',
    '(',
    `  nwr(around:${radiusMeters},${lat},${lng})["amenity"~"^(hospital|clinic|doctors)$"];`,
    `  nwr(around:${radiusMeters},${lat},${lng})["healthcare"~"^(hospital|clinic|centre|doctor)$"];`,
    ');',
    'out center tags 180;',
  ].join('\n');
}

/**
 * Inspects actual returned OpenStreetMap tags and classifies facilities accurately
 * without mislabeling clinics or doctor offices as hospitals.
 */
export function classifyOsmHealthcareFacility(tags: Record<string, string | undefined>): {
  category: OsmHealthcareCategory;
  labelEn: string;
  labelNe: string;
} {
  const amenity = (tags.amenity ?? '').trim().toLowerCase();
  const healthcare = (tags.healthcare ?? '').trim().toLowerCase();

  if (amenity === 'hospital' || healthcare === 'hospital') {
    return {
      category: 'hospital',
      labelEn: 'Hospital',
      labelNe: 'अस्पताल',
    };
  }
  if (amenity === 'clinic' || healthcare === 'clinic' || healthcare === 'centre') {
    return {
      category: 'clinic',
      labelEn: healthcare === 'centre' ? 'Health Centre' : 'Clinic',
      labelNe: healthcare === 'centre' ? 'स्वास्थ्य केन्द्र' : 'क्लिनिक',
    };
  }
  if (amenity === 'doctors' || healthcare === 'doctor') {
    return {
      category: 'doctor',
      labelEn: "Doctor's Office",
      labelNe: 'डाक्टर क्लिनिक',
    };
  }
  return {
    category: 'other',
    labelEn: 'Healthcare Facility',
    labelNe: 'स्वास्थ्य संस्था',
  };
}

function buildOsmAddress(tags: Record<string, string | undefined>): string | null {
  const direct = (tags['addr:full'] ?? '').trim();
  if (direct) return direct;

  const streetPart = [tags['addr:housenumber'], tags['addr:street']]
    .map((v) => (v ?? '').trim())
    .filter(Boolean)
    .join(' ');
  const parts = [
    streetPart,
    tags['addr:suburb'],
    tags['addr:city'] ?? tags['addr:municipality'] ?? tags['addr:town'] ?? tags['addr:village'],
    tags['addr:district'],
    tags['addr:state'] ?? tags['addr:province'],
  ]
    .map((v) => (v ?? '').trim())
    .filter(Boolean);

  return parts.length > 0 ? parts.join(', ') : null;
}

function pickFirstCleanString(
  tags: Record<string, string | undefined>,
  keys: readonly string[]
): string | null {
  for (const k of keys) {
    const val = (tags[k] ?? '').trim();
    if (val) return val;
  }
  return null;
}

interface RawOverpassElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string | undefined>;
}

/**
 * Parses raw Overpass JSON output into verified-coordinate OsmDiscoveredFacility
 * records sorted nearest-first. Never invents missing names, phones, or addresses.
 */
export function parseOverpassResponse(
  payload: unknown,
  origin: GeoCoordinates
): OsmDiscoveredFacility[] {
  if (!payload || typeof payload !== 'object' || !isValidCoordinate(origin.lat, origin.lng)) {
    return [];
  }
  const elements = (payload as { elements?: unknown }).elements;
  if (!Array.isArray(elements)) {
    return [];
  }

  const seenKeys = new Set<string>();
  const results: OsmDiscoveredFacility[] = [];

  for (const raw of elements as RawOverpassElement[]) {
    if (!raw || typeof raw.id !== 'number' || !Number.isFinite(raw.id)) continue;
    const osmType =
      raw.type === 'node' || raw.type === 'way' || raw.type === 'relation' ? raw.type : null;
    if (!osmType) continue;

    const lat = typeof raw.lat === 'number' ? raw.lat : raw.center?.lat;
    const lng = typeof raw.lon === 'number' ? raw.lon : raw.center?.lon;
    if (!isValidCoordinate(lat, lng)) continue;

    const dedupeKey = `${osmType}:${raw.id}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const tags = raw.tags ?? {};
    const classified = classifyOsmHealthcareFacility(tags);

    const rawName = pickFirstCleanString(tags, ['name', 'name:en', 'name:ne', 'official_name', 'short_name']);
    const englishName = pickFirstCleanString(tags, ['name:en']);
    const nepaliName = pickFirstCleanString(tags, ['name:ne']);
    const alternateName =
      englishName && englishName !== rawName
        ? englishName
        : nepaliName && nepaliName !== rawName
          ? nepaliName
          : null;
    const displayName = rawName ?? `Unnamed ${classified.labelEn} (OSM)`;

    const address = buildOsmAddress(tags);
    const phone = pickFirstCleanString(tags, ['phone', 'contact:phone', 'mobile', 'contact:mobile']);
    const emergencyPhone = pickFirstCleanString(tags, ['emergency:phone', 'phone:emergency']);
    const email = pickFirstCleanString(tags, ['email', 'contact:email']);
    const rawWebsite = pickFirstCleanString(tags, ['website', 'contact:website', 'url']);
    const website = sanitizeExternalUrl(rawWebsite);
    const openingHours = pickFirstCleanString(tags, ['opening_hours']);
    const speciality = pickFirstCleanString(tags, ['healthcare:speciality', 'speciality']);
    const operator = pickFirstCleanString(tags, ['operator']);
    const beds = pickFirstCleanString(tags, ['beds']);
    const wheelchair = pickFirstCleanString(tags, ['wheelchair']);
    const emergencyYes = (tags.emergency ?? '').trim().toLowerCase() === 'yes';

    const incompleteFields: string[] = [];
    if (!rawName) incompleteFields.push('name');
    if (!address) incompleteFields.push('address');
    if (!phone && !emergencyPhone) incompleteFields.push('phone');

    const distanceKm = calculateDistanceKm(origin, {
      lat: lat as number,
      lng: lng as number,
    });

    results.push({
      id: `osm:${osmType}:${raw.id}`,
      osmType,
      osmId: raw.id,
      name: rawName,
      alternateName,
      displayName,
      category: classified.category,
      facilityTypeLabel: classified.labelEn,
      facilityTypeLabelNe: classified.labelNe,
      latitude: lat as number,
      longitude: lng as number,
      address,
      phone,
      emergencyPhone,
      email,
      website,
      openingHours,
      emergencyYes,
      speciality,
      operator,
      beds,
      wheelchair,
      distanceKm,
      isIncomplete: !rawName || (!address && !phone && !emergencyPhone),
      incompleteFields,
      osmPermalink: `https://www.openstreetmap.org/${osmType}/${raw.id}`,
      attribution: '© OpenStreetMap contributors',
    });
  }

  return results.sort((a, b) => a.distanceKm - b.distanceKm);
}

const STOP_WORDS = new Set([
  'hospital',
  'clinic',
  'medical',
  'center',
  'centre',
  'health',
  'care',
  'teaching',
  'nepal',
  'pvt',
  'ltd',
  'the',
  'and',
]);

function normalizeNameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function namesLikelyMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const cleanA = a.trim().toLowerCase().replace(/[^a-z0-9\u0900-\u097f]/g, '');
  const cleanB = b.trim().toLowerCase().replace(/[^a-z0-9\u0900-\u097f]/g, '');
  if (!cleanA || !cleanB) return false;
  if (cleanA === cleanB) return true;
  if (cleanA.length >= 6 && cleanB.length >= 6 && (cleanA.includes(cleanB) || cleanB.includes(cleanA))) {
    return true;
  }

  const tokensA = normalizeNameTokens(a);
  const tokensB = normalizeNameTokens(b);
  if (tokensA.length === 0 || tokensB.length === 0) return false;

  const setB = new Set(tokensB);
  const intersection = tokensA.filter((t) => setB.has(t)).length;
  const minLen = Math.min(tokensA.length, tokensB.length);
  return intersection / minLen >= 0.7;
}

/**
 * Cautiously identifies OSM facilities that represent an already-listed
 * Supabase hospital (close coordinates + clear name or address match).
 * Never merges uncertain records so legitimate facilities are never hidden.
 */
export function deduplicateOsmAgainstSupabase(
  osmFacilities: readonly OsmDiscoveredFacility[],
  supabaseFacilities: readonly Pick<
    HealthcareFacilityWithDetails,
    'id' | 'name' | 'address' | 'municipality' | 'latitude' | 'longitude' | 'is_active'
  >[]
): {
  uniqueOsm: OsmDiscoveredFacility[];
  skippedDuplicateCount: number;
} {
  const activeSupabaseWithCoords = supabaseFacilities.filter(
    (f) => f.is_active && isValidCoordinate(f.latitude, f.longitude)
  );

  const uniqueOsm: OsmDiscoveredFacility[] = [];
  let skippedDuplicateCount = 0;

  for (const osm of osmFacilities) {
    const matched = activeSupabaseWithCoords.some((supa) => {
      const distKm = calculateDistanceKm(
        { lat: osm.latitude, lng: osm.longitude },
        { lat: supa.latitude as number, lng: supa.longitude as number }
      );
      if (distKm > 0.25) return false;

      if (osm.name && namesLikelyMatch(osm.name, supa.name) && distKm <= 0.25) {
        return true;
      }
      if (distKm <= 0.06 && osm.address && supa.address) {
        return namesLikelyMatch(osm.address, supa.address);
      }
      return false;
    });

    if (matched) {
      skippedDuplicateCount += 1;
    } else {
      uniqueOsm.push(osm);
    }
  }

  return { uniqueOsm, skippedDuplicateCount };
}

export function filterOsmFacilities(
  list: readonly OsmDiscoveredFacility[],
  criteria: {
    query?: string;
    category?: '' | OsmHealthcareCategory;
    maxDistanceKm?: number | null;
    emergencyOnly?: boolean;
  }
): OsmDiscoveredFacility[] {
  const q = (criteria.query ?? '').trim().toLowerCase();
  const cat = criteria.category ?? '';
  const maxKm = criteria.maxDistanceKm;

  return list.filter((item) => {
    if (cat && item.category !== cat) return false;
    if (criteria.emergencyOnly && !item.emergencyYes) return false;
    if (typeof maxKm === 'number' && Number.isFinite(maxKm) && maxKm > 0 && item.distanceKm > maxKm) {
      return false;
    }
    if (q) {
      const haystack = [
        item.displayName,
        item.alternateName ?? '',
        item.facilityTypeLabel,
        item.facilityTypeLabelNe,
        item.address ?? '',
        item.speciality ?? '',
        item.operator ?? '',
        item.phone ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}
