import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  ExternalLink,
  Loader2,
  LocateFixed,
  Map as MapIcon,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { fetchDataSources, fetchHealthcareFacilities } from '../lib/hospitalService';
import { fetchNearbyOsmHealthcare } from '../lib/overpassService';
import type {
  FacilityDataSourceRecord,
  HealthcareFacilityWithDetails,
} from '../types/database';
import {
  attachDistances,
  countFacilitiesWithDistance,
  filterFacilities,
  getUniqueFacetOptions,
  isNearbySearchIntent,
  paginateItems,
  sortFacilities,
  SUPPORTED_COUNTRIES,
  type FacilitySortOption,
} from '../utils/facilityUtils';
import { isValidCoordinate, type GeoCoordinates } from '../utils/geo';
import {
  countOsmCategories,
  deduplicateOsmAgainstSupabase,
  DEFAULT_OSM_NEARBY_RADIUS_KM,
  filterOsmFacilities,
  type OsmDiscoveredFacility,
  type OsmHealthcareCategory,
} from '../utils/overpassUtils';
import { AppLink, Button, Emergency102Button } from '../components/ui/Button';
import { AccessibleModal } from '../components/ui/Overlay';
import { LoadingState } from '../components/ui/Feedback';
import { PageHeader } from '../components/shared/PageHeader';
import { SupabaseNotice } from '../components/shared/SupabaseNotice';
import { AppErrorBoundary } from '../components/shared/AppErrorBoundary';
import { MapErrorBoundary } from '../components/hospitals/MapErrorBoundary';
import {
  SelectedFacilityPanel,
  type SelectedHospitalItem,
} from '../components/hospitals/SelectedFacilityPanel';
import { HospitalLocationBanners } from '../components/hospitals/HospitalLocationBanners';
import {
  HospitalFilterPanel,
  type HospitalSourceFilter,
  type HospitalViewMode,
} from '../components/hospitals/HospitalFilterPanel';
import {
  HospitalResultCard,
  type CombinedDirectoryItem,
} from '../components/hospitals/HospitalResultCard';

const HospitalMap = lazy(() => import('../components/hospitals/HospitalMap'));

const PAGE_SIZE = 12;

export function HospitalsPage() {
  const { p3, language } = useApp();
  const { loading: authLoading, user, roles } = useAuth();
  const isAdmin = !authLoading && Boolean(user) && roles.includes('admin');
  const [countryCode, setCountryCode] = useState<string>('NP');
  const [loading, setLoading] = useState<boolean>(true);
  const [facilities, setFacilities] = useState<HealthcareFacilityWithDetails[]>([]);
  const [dataSources, setDataSources] = useState<FacilityDataSourceRecord[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [schemaPending, setSchemaPending] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<HospitalViewMode>('list');

  // Filter states
  const [query, setQuery] = useState('');
  const [province, setProvince] = useState('');
  const [district, setDistrict] = useState('');
  const [municipality, setMunicipality] = useState('');
  const [facilityType, setFacilityType] = useState('');
  const [service, setService] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [emergencyVerifiedOnly, setEmergencyVerifiedOnly] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<FacilitySortOption>('name_asc');
  const [maxDistanceKm, setMaxDistanceKm] = useState<number | null>(null);
  const [sourceFilter, setSourceFilter] = useState<HospitalSourceFilter>('all');
  const [osmCategory, setOsmCategory] = useState<'' | OsmHealthcareCategory>('');
  const [page, setPage] = useState(1);

  // Ephemeral browser geolocation (never saved to DB or localStorage)
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [locatingLocation, setLocatingLocation] = useState(false);
  const [userLocation, setUserLocation] = useState<GeoCoordinates | null>(null);
  const [locationError, setLocationError] = useState('');
  const [selectedMapId, setSelectedMapId] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Live OpenStreetMap Overpass nearby discovery (ephemeral session state)
  const [nearbyRadiusKm, setNearbyRadiusKm] = useState<number>(DEFAULT_OSM_NEARBY_RADIUS_KM);
  const [osmEffectiveRadiusKm, setOsmEffectiveRadiusKm] = useState<number>(DEFAULT_OSM_NEARBY_RADIUS_KM);
  const [osmExpandedRadius, setOsmExpandedRadius] = useState<boolean>(false);
  const [osmLoading, setOsmLoading] = useState<boolean>(false);
  const [osmRawItems, setOsmRawItems] = useState<OsmDiscoveredFacility[]>([]);
  const [osmFromCache, setOsmFromCache] = useState<boolean>(false);
  const [osmCachedAt, setOsmCachedAt] = useState<string | null>(null);
  const [osmError, setOsmError] = useState<string>('');
  const [osmHasSearched, setOsmHasSearched] = useState<boolean>(false);
  const overpassReqSeqRef = useRef<number>(0);
  const overpassAbortRef = useRef<AbortController | null>(null);
  const searchDebounceRef = useRef<number | null>(null);
  const autoLocationAttemptedRef = useRef<boolean>(false);

  useEffect(() => {
    return () => {
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
      }
      overpassAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([fetchHealthcareFacilities(), fetchDataSources()])
      .then(([facRes, srcRes]) => {
        if (!active) return;
        if (facRes.ok && facRes.data) {
          setFacilities(facRes.data);
          setErrorMsg('');
          setSchemaPending(false);
        } else if (facRes.code === 'schema_pending') {
          setFacilities([]);
          setErrorMsg('');
          setSchemaPending(true);
        } else if (facRes.code !== 'not_configured') {
          setErrorMsg(facRes.error ?? 'Unable to load facilities.');
          setSchemaPending(false);
        }
        if (srcRes.ok && srcRes.data) {
          setDataSources(srcRes.data);
        }
      })
      .catch(() => {
        if (!active) return;
        setErrorMsg('Unable to load facilities.');
        setSchemaPending(false);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const runOverpassDiscovery = useCallback(
    async (coords: GeoCoordinates, radiusKm: number, forceRefresh = false) => {
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }

      overpassAbortRef.current?.abort();
      const controller = new AbortController();
      overpassAbortRef.current = controller;

      const seq = ++overpassReqSeqRef.current;
      setOsmLoading(true);
      setOsmError('');
      setOsmHasSearched(true);

      try {
        const res = await fetchNearbyOsmHealthcare({
          coords,
          radiusKm,
          expandRadius: true,
          forceRefresh,
          signal: controller.signal,
        });

        if (seq !== overpassReqSeqRef.current || res.errorCode === 'aborted') return;

        if (res.ok) {
          setOsmRawItems(res.items);
          setOsmFromCache(res.fromCache);
          setOsmCachedAt(res.cachedAt);
          setOsmEffectiveRadiusKm(res.radiusKm);
          setOsmExpandedRadius(res.expandedRadius);
          setOsmError('');
        } else {
          setOsmFromCache(false);
          setOsmCachedAt(null);
          setOsmExpandedRadius(false);
          setOsmError(res.error ?? 'Unable to fetch nearby OpenStreetMap facilities.');
        }
      } catch {
        if (seq !== overpassReqSeqRef.current) return;
        setOsmFromCache(false);
        setOsmCachedAt(null);
        setOsmExpandedRadius(false);
        setOsmError(
          'Unable to reach live OpenStreetMap discovery right now. Verified directory listings remain available.'
        );
      } finally {
        if (seq === overpassReqSeqRef.current) {
          setOsmLoading(false);
        }
      }
    },
    []
  );

  const scheduleOverpassDiscovery = useCallback(
    (coords: GeoCoordinates, radiusKm: number, forceRefresh = false) => {
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
      }
      searchDebounceRef.current = window.setTimeout(() => {
        searchDebounceRef.current = null;
        void runOverpassDiscovery(coords, radiusKm, forceRefresh);
      }, 200);
    },
    [runOverpassDiscovery]
  );

  const selectedCountry = SUPPORTED_COUNTRIES.find((c) => c.code === countryCode) ?? SUPPORTED_COUNTRIES[0];
  const withDistances = useMemo(
    () => attachDistances(facilities, userLocation),
    [facilities, userLocation]
  );
  const nearbyIntent = useMemo(() => isNearbySearchIntent(query), [query]);
  const effectiveSortBy: FacilitySortOption =
    nearbyIntent && userLocation ? 'distance' : sortBy;

  const facets = useMemo(() => {
    const inCountry = withDistances.filter((f) => f.country_code.toUpperCase() === countryCode);
    return getUniqueFacetOptions(inCountry);
  }, [withDistances, countryCode]);

  const filteredSupabase = useMemo(() => {
    if (sourceFilter === 'osm') return [];
    const filtered = filterFacilities(withDistances, {
      query: nearbyIntent ? '' : query,
      countryCode,
      province,
      district,
      municipality,
      facilityType,
      service,
      specialization,
      emergencyVerifiedOnly,
      verifiedOnly,
      maxDistanceKm: userLocation ? maxDistanceKm : null,
    });
    return sortFacilities(filtered, effectiveSortBy);
  }, [
    sourceFilter,
    withDistances,
    nearbyIntent,
    query,
    countryCode,
    province,
    district,
    municipality,
    facilityType,
    service,
    specialization,
    emergencyVerifiedOnly,
    verifiedOnly,
    userLocation,
    maxDistanceKm,
    effectiveSortBy,
  ]);

  const osmDeduplicated = useMemo(
    () => deduplicateOsmAgainstSupabase(osmRawItems, facilities),
    [osmRawItems, facilities]
  );

  const filteredOsm = useMemo(() => {
    if (!userLocation || sourceFilter === 'directory') return [];
    const effectiveMaxKm = Math.max(nearbyRadiusKm, osmEffectiveRadiusKm);
    return filterOsmFacilities(osmDeduplicated.uniqueOsm, {
      query: nearbyIntent ? '' : query,
      category: osmCategory,
      maxDistanceKm: effectiveMaxKm,
      emergencyOnly: emergencyVerifiedOnly,
    });
  }, [
    userLocation,
    sourceFilter,
    osmDeduplicated.uniqueOsm,
    nearbyIntent,
    query,
    osmCategory,
    nearbyRadiusKm,
    osmEffectiveRadiusKm,
    emergencyVerifiedOnly,
  ]);

  const osmCounts = useMemo(() => countOsmCategories(filteredOsm), [filteredOsm]);

  const combinedItems = useMemo<CombinedDirectoryItem[]>(() => {
    const supaItems: CombinedDirectoryItem[] = filteredSupabase.map((facility) => ({
      kind: 'supabase',
      facility,
      distanceKm: typeof facility.distanceKm === 'number' ? facility.distanceKm : null,
      id: facility.id,
    }));
    const osmItems: CombinedDirectoryItem[] = filteredOsm.map((osm) => ({
      kind: 'osm',
      osm,
      distanceKm: osm.distanceKm,
      id: osm.id,
    }));

    if (effectiveSortBy === 'distance' && userLocation) {
      return [...supaItems, ...osmItems].sort((a, b) => {
        const da = a.distanceKm;
        const db = b.distanceKm;
        if (da !== null && db !== null) return da - db;
        if (da !== null) return -1;
        if (db !== null) return 1;
        return 0;
      });
    }

    return [...supaItems, ...osmItems];
  }, [filteredSupabase, filteredOsm, effectiveSortBy, userLocation]);

  const withCoordsCount = useMemo(
    () => (userLocation ? countFacilitiesWithDistance(filteredSupabase) + filteredOsm.length : 0),
    [userLocation, filteredSupabase, filteredOsm.length]
  );

  const paginated = useMemo(
    () => paginateItems(combinedItems, page, PAGE_SIZE),
    [combinedItems, page]
  );

  const lastSyncedText = useMemo(() => {
    const dates = dataSources
      .map((s) => s.last_synced_at)
      .filter((d): d is string => Boolean(d))
      .sort()
      .reverse();
    if (dates.length === 0 || Number.isNaN(Date.parse(dates[0]))) return p3.directory.notSyncedYet;
    return new Date(dates[0]).toLocaleDateString(language === 'ne' ? 'ne-NP' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }, [dataSources, language, p3.directory.notSyncedYet]);

  const hasActiveFilters = Boolean(
    query ||
      province ||
      district ||
      municipality ||
      facilityType ||
      service ||
      specialization ||
      emergencyVerifiedOnly ||
      verifiedOnly ||
      maxDistanceKm ||
      sourceFilter !== 'all' ||
      osmCategory
  );

  const resetFilters = () => {
    setQuery('');
    setProvince('');
    setDistrict('');
    setMunicipality('');
    setFacilityType('');
    setService('');
    setSpecialization('');
    setEmergencyVerifiedOnly(false);
    setVerifiedOnly(false);
    setMaxDistanceKm(null);
    setSourceFilter('all');
    setOsmCategory('');
    setPage(1);
  };

  const selectedHospitalItem = useMemo<SelectedHospitalItem | null>(() => {
    if (!detailsOpen || !selectedMapId) return null;
    const match = combinedItems.find((item) => item.id === selectedMapId);
    if (!match) return null;
    return match.kind === 'osm'
      ? { kind: 'osm', osm: match.osm }
      : { kind: 'supabase', facility: match.facility };
  }, [detailsOpen, selectedMapId, combinedItems]);

  const handleClearLocation = () => {
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    overpassAbortRef.current?.abort();
    overpassReqSeqRef.current += 1;
    setUserLocation(null);
    setMaxDistanceKm(null);
    setLocationError('');
    setOsmLoading(false);
    setOsmRawItems([]);
    setOsmFromCache(false);
    setOsmCachedAt(null);
    setOsmEffectiveRadiusKm(nearbyRadiusKm);
    setOsmExpandedRadius(false);
    setOsmError('');
    setOsmHasSearched(false);
    setSourceFilter('all');
    setOsmCategory('');
    setSelectedMapId('');
    setDetailsOpen(false);
    setViewMode('list');
    if (sortBy === 'distance') setSortBy('name_asc');
    setPage(1);
  };

  const handleRequestLocation = useCallback(() => {
    setLocationModalOpen(false);
    setLocationError('');
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationError(p3.directory.locationUnsupportedError);
      return;
    }
    setLocatingLocation(true);
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords: GeoCoordinates = {
            lat: pos?.coords?.latitude,
            lng: pos?.coords?.longitude,
          };
          if (!isValidCoordinate(coords.lat, coords.lng)) {
            setLocatingLocation(false);
            setLocationError(p3.directory.locationUnavailableError);
            return;
          }
          setUserLocation(coords);
          setSortBy('distance');
          setViewMode((current) => (current === 'list' ? 'split' : current));
          setPage(1);
          setLocatingLocation(false);
          void runOverpassDiscovery(coords, nearbyRadiusKm, false);
        },
        (err) => {
          setLocatingLocation(false);
          if (err?.code === 1) {
            setLocationError(p3.directory.locationDeniedError);
          } else if (err?.code === 3) {
            setLocationError(p3.directory.locationTimeoutError);
          } else {
            setLocationError(p3.directory.locationUnavailableError);
          }
        },
        { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 }
      );
    } catch {
      setLocatingLocation(false);
      setLocationError(p3.directory.locationUnavailableError);
    }
  }, [
    nearbyRadiusKm,
    p3.directory.locationDeniedError,
    p3.directory.locationTimeoutError,
    p3.directory.locationUnavailableError,
    p3.directory.locationUnsupportedError,
    runOverpassDiscovery,
  ]);

  // Automatically request browser location once when opening the hospital discovery page
  useEffect(() => {
    if (autoLocationAttemptedRef.current) return;
    autoLocationAttemptedRef.current = true;
    handleRequestLocation();
  }, [handleRequestLocation]);

  const handleRadiusChange = (nextKm: number) => {
    setNearbyRadiusKm(nextKm);
    setOsmEffectiveRadiusKm(nextKm);
    setOsmExpandedRadius(false);
    setPage(1);
    if (userLocation) {
      scheduleOverpassDiscovery(userLocation, nextKm, false);
    }
  };

  const handleSearchAgain = () => {
    if (!userLocation) {
      handleRequestLocation();
      return;
    }
    void runOverpassDiscovery(userLocation, nearbyRadiusKm, true);
  };

  const handleSelectFacility = (id: string, switchToMapIfList = false) => {
    setSelectedMapId(id);
    setDetailsOpen(true);
    if (switchToMapIfList && viewMode === 'list') {
      setViewMode('split');
    }
  };

  const focusItemOnMap = (id: string) => {
    setSelectedMapId(id);
    setDetailsOpen(true);
    setViewMode((current) => (current === 'list' ? 'split' : current));
  };

  return (
    <div className="bg-canvas pb-14">
      <PageHeader
        variant="crimson"
        icon={<Building2 className="h-5 w-5" aria-hidden="true" />}
        kicker={p3.directory.eyebrow}
        title={p3.directory.title}
        description={p3.directory.subtitle}
        actions={
          <>
            {userLocation ? (
              <Button
                type="button"
                variant="surface"
                size="md"
                onClick={handleClearLocation}
              >
                <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{p3.directory.clearLocation}</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="surface"
                size="md"
                disabled={locatingLocation}
                onClick={() => setLocationModalOpen(true)}
              >
                {locatingLocation ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <LocateFixed className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{locatingLocation ? p3.directory.locatingLocation : p3.directory.useMyLocation}</span>
              </Button>
            )}
            <Emergency102Button to="/emergency" onCrimson size="md" ariaLabel="Emergency 102" />
          </>
        }
      />

      <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
        <div className="space-y-4">
          <SupabaseNotice compact />

          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)] sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-3xl">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
                <span>{p3.directory.dataSourceTitle}</span>
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                {p3.directory.dataSourceBody}
              </p>
              <p className="mt-1.5 text-xs text-ink-muted">
                {p3.directory.coverageNote} · <span className="font-medium text-ink">{p3.directory.lastUpdatedLabel}</span> {lastSyncedText}
              </p>
            </div>
            {selectedCountry.registryUrl ? (
              <a
                href={selectedCountry.registryUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-border-strong bg-white px-3.5 text-sm font-semibold text-black [&_svg]:text-black hover:bg-surface-subtle cc-transition"
              >
                <span>{p3.directory.dataSourceLinkLabel}</span>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </div>

      <HospitalLocationBanners
        locationError={locationError}
        locatingLocation={locatingLocation}
        userLocation={userLocation}
        withCoordsCount={withCoordsCount}
        totalCombinedCount={combinedItems.length}
        osmHasSearched={osmHasSearched}
        osmLoading={osmLoading}
        filteredOsmCount={filteredOsm.length}
        osmCounts={osmCounts}
        skippedDuplicateCount={osmDeduplicated.skippedDuplicateCount}
        nearbyRadiusKm={nearbyRadiusKm}
        osmEffectiveRadiusKm={osmEffectiveRadiusKm}
        osmExpandedRadius={osmExpandedRadius}
        osmError={osmError}
        osmFromCache={osmFromCache}
        osmCachedAt={osmCachedAt}
        nearbyIntent={nearbyIntent}
        schemaPending={schemaPending}
        errorMsg={errorMsg}
        onRequestLocation={handleRequestLocation}
        onOpenLocationModal={() => setLocationModalOpen(true)}
        onRadiusChange={handleRadiusChange}
        onSearchAgain={handleSearchAgain}
      />

      <HospitalFilterPanel
        query={query}
        countryCode={countryCode}
        effectiveSortBy={effectiveSortBy}
        userLocation={userLocation}
        province={province}
        district={district}
        municipality={municipality}
        facilityType={facilityType}
        service={service}
        specialization={specialization}
        facets={facets}
        sourceFilter={sourceFilter}
        osmCategory={osmCategory}
        maxDistanceKm={maxDistanceKm}
        emergencyVerifiedOnly={emergencyVerifiedOnly}
        verifiedOnly={verifiedOnly}
        hasActiveFilters={hasActiveFilters}
        viewMode={viewMode}
        onQueryChange={(val) => {
          setQuery(val);
          setPage(1);
        }}
        onCountryChange={(code) => {
          setCountryCode(code);
          resetFilters();
        }}
        onSortChange={(next) => {
          setSortBy(next);
          setPage(1);
        }}
        onOpenLocationModal={() => setLocationModalOpen(true)}
        onProvinceChange={(val) => {
          setProvince(val);
          setPage(1);
        }}
        onDistrictChange={(val) => {
          setDistrict(val);
          setPage(1);
        }}
        onMunicipalityChange={(val) => {
          setMunicipality(val);
          setPage(1);
        }}
        onFacilityTypeChange={(val) => {
          setFacilityType(val);
          setPage(1);
        }}
        onServiceChange={(val) => {
          setService(val);
          setPage(1);
        }}
        onSpecializationChange={(val) => {
          setSpecialization(val);
          setPage(1);
        }}
        onSourceFilterChange={(val) => {
          setSourceFilter(val);
          setPage(1);
        }}
        onOsmCategoryChange={(val) => {
          setOsmCategory(val);
          setPage(1);
        }}
        onMaxDistanceKmChange={(val) => {
          setMaxDistanceKm(val);
          setPage(1);
        }}
        onEmergencyVerifiedOnlyChange={(checked) => {
          setEmergencyVerifiedOnly(checked);
          setPage(1);
        }}
        onVerifiedOnlyChange={(checked) => {
          setVerifiedOnly(checked);
          setPage(1);
        }}
        onResetFilters={resetFilters}
        onViewModeChange={setViewMode}
      />

      <p className="mt-4 text-xs text-ink-muted">{p3.directory.openHoursDisclaimer}</p>

      {/* Main content area */}
      <div className="mt-6 space-y-6">
        {selectedHospitalItem ? (
          <AppErrorBoundary
            compact
            resetKey={selectedMapId}
            retryLabel={p3.directory.osmRetryButton}
            onRetry={() => setDetailsOpen(false)}
          >
            <SelectedFacilityPanel
              item={selectedHospitalItem}
              userLocation={userLocation}
              onClose={() => setDetailsOpen(false)}
            />
          </AppErrorBoundary>
        ) : null}

        {countryCode !== 'NP' ? (
          <div className="rounded-xl border border-border bg-surface p-8 text-center">
            <Building2 className="mx-auto h-8 w-8 text-ink-muted" aria-hidden="true" />
            <h2 className="mt-3 text-lg font-semibold text-ink">{p3.directory.countryNotConfiguredTitle}</h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-ink-muted">
              {p3.directory.countryNotConfiguredBody}
            </p>
          </div>
        ) : loading ? (
          <LoadingState label="Loading healthcare facilities..." />
        ) : viewMode === 'map' ? (
          <MapErrorBoundary
            title={p3.directory.mapFallbackTitle}
            body={p3.directory.mapFallbackBody}
            retryLabel={p3.directory.osmRetryButton}
            resetKey={`${viewMode}:${filteredOsm.length}`}
          >
            <Suspense fallback={<LoadingState label="Loading interactive map..." />}>
              <HospitalMap
                facilities={filteredSupabase}
                osmFacilities={filteredOsm}
                userLocation={userLocation}
                selectedId={selectedMapId}
                onSelectFacility={(id) => {
                  setSelectedMapId(id);
                  setDetailsOpen(true);
                }}
              />
            </Suspense>
          </MapErrorBoundary>
        ) : combinedItems.length === 0 ? (
          <div className="space-y-6">
            {viewMode === 'split' ? (
              <MapErrorBoundary
                title={p3.directory.mapFallbackTitle}
                body={p3.directory.mapFallbackBody}
                retryLabel={p3.directory.osmRetryButton}
                resetKey={`${viewMode}:${filteredOsm.length}`}
              >
                <Suspense fallback={<LoadingState label="Loading interactive map..." />}>
                  <HospitalMap
                    facilities={filteredSupabase}
                    osmFacilities={filteredOsm}
                    userLocation={userLocation}
                    heightClass="h-[340px] sm:h-[420px]"
                    selectedId={selectedMapId}
                    onSelectFacility={(id) => {
                      setSelectedMapId(id);
                      setDetailsOpen(true);
                    }}
                  />
                </Suspense>
              </MapErrorBoundary>
            ) : null}
            <div className="rounded-2xl border border-border bg-surface p-8 text-center shadow-[var(--cc-shadow-sm)] sm:p-10">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <Building2 className="h-6 w-6" aria-hidden="true" />
              </span>
              <h2 className="mt-4 font-display text-xl font-bold text-ink">{p3.directory.emptyTitle}</h2>
              <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
                {osmLoading
                  ? p3.directory.osmLoadingLabel
                  : hasActiveFilters || userLocation
                    ? p3.directory.emptyFilteredBody
                    : p3.directory.emptyBody}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {hasActiveFilters ? (
                  <Button type="button" variant="outline" size="md" onClick={resetFilters}>
                    {p3.directory.clearFilters}
                  </Button>
                ) : null}
                {userLocation && !osmLoading ? (
                  <Button type="button" variant="primary" size="md" onClick={handleSearchAgain}>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    <span>{p3.directory.osmRetryButton}</span>
                  </Button>
                ) : null}
                <Button type="button" variant="outline" size="md" onClick={() => setViewMode('map')}>
                  <MapIcon className="h-4 w-4" aria-hidden="true" />
                  <span>{p3.directory.mapView}</span>
                </Button>
                {isAdmin ? (
                  <AppLink to="/dashboard/admin" variant="primary" size="md">
                    {p3.directory.emptyAdminCta}
                  </AppLink>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <div
            className={
              viewMode === 'split'
                ? 'grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start'
                : 'space-y-4'
            }
          >
            {viewMode === 'split' ? (
              <div className="xl:col-span-6 xl:sticky xl:top-20">
                <MapErrorBoundary
                  title={p3.directory.mapFallbackTitle}
                  body={p3.directory.mapFallbackBody}
                  retryLabel={p3.directory.osmRetryButton}
                  resetKey={`${viewMode}:${filteredOsm.length}`}
                >
                  <Suspense fallback={<LoadingState label="Loading interactive map..." />}>
                    <HospitalMap
                      facilities={filteredSupabase}
                      osmFacilities={filteredOsm}
                      userLocation={userLocation}
                      heightClass="h-[340px] sm:h-[420px] xl:h-[520px]"
                      selectedId={selectedMapId}
                      onSelectFacility={(id) => {
                        setSelectedMapId(id);
                        setDetailsOpen(true);
                      }}
                    />
                  </Suspense>
                </MapErrorBoundary>
              </div>
            ) : null}

            <div className={viewMode === 'split' ? 'xl:col-span-6' : ''}>
              <AppErrorBoundary
                compact
                resetKey={`${page}:${filteredOsm.length}:${filteredSupabase.length}`}
                retryLabel={p3.directory.osmRetryButton}
                onRetry={handleSearchAgain}
              >
                <p className="mb-4 text-sm font-medium text-ink-secondary tabular-nums">
                  {paginated.total} {p3.directory.resultsCount}
                  {filteredOsm.length > 0
                    ? ` (${filteredSupabase.length} ${p3.directory.sourceDirectoryBadge} · ${osmCounts.hospitals} ${p3.directory.osmHospitalsWord}, ${osmCounts.clinics} ${p3.directory.osmClinicsWord}${
                        osmCounts.doctors > 0 ? `, ${osmCounts.doctors} ${p3.directory.osmDoctorsWord}` : ''
                      })`
                    : ''}
                </p>
                <div
                  className={
                    viewMode === 'split'
                      ? 'grid grid-cols-1 gap-4'
                      : 'grid grid-cols-1 gap-4 md:grid-cols-2'
                  }
                >
                  {paginated.items.map((item) => (
                    <HospitalResultCard
                      key={item.id}
                      item={item}
                      isSelected={selectedMapId === item.id}
                      userLocation={userLocation}
                      onSelectFacility={(id) => handleSelectFacility(id)}
                      onFocusOnMap={focusItemOnMap}
                    />
                  ))}
                </div>

                {paginated.totalPages > 1 ? (
                  <div className="mt-8 flex items-center justify-center gap-4">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={paginated.page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      {p3.directory.previousPage}
                    </Button>
                    <span className="text-sm text-ink-secondary tabular-nums">
                      {p3.directory.pageOf} {paginated.page} / {paginated.totalPages}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={paginated.page >= paginated.totalPages}
                      onClick={() => setPage((p) => Math.min(paginated.totalPages, p + 1))}
                    >
                      {p3.directory.nextPage}
                    </Button>
                  </div>
                ) : null}
              </AppErrorBoundary>
            </div>
          </div>
        )}
      </div>

      {/* Geolocation permission explanation modal */}
      <AccessibleModal
        open={locationModalOpen}
        onClose={() => setLocationModalOpen(false)}
        title={p3.directory.locationExplainTitle}
      >
        <p className="text-sm leading-relaxed text-ink-secondary">{p3.directory.locationExplainBody}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" size="md" onClick={() => setLocationModalOpen(false)}>
            {p3.directory.locationCancelButton}
          </Button>
          <Button type="button" variant="primary" size="md" onClick={handleRequestLocation}>
            {p3.directory.locationAllowButton}
          </Button>
        </div>
      </AccessibleModal>
      </div>
    </div>
  );
}
