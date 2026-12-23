import { List, Map as MapIcon, Search } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  MAX_DISTANCE_OPTIONS_KM,
  SUPPORTED_COUNTRIES,
  type FacilitySortOption,
} from '../../utils/facilityUtils';
import type { GeoCoordinates } from '../../utils/geo';
import type { OsmHealthcareCategory } from '../../utils/overpassUtils';

export type HospitalSourceFilter = 'all' | 'directory' | 'osm';
export type HospitalViewMode = 'list' | 'split' | 'map';

interface FacilityFacets {
  provinces: string[];
  districts: string[];
  municipalities: string[];
  types: string[];
  services: string[];
  specializations: string[];
}

interface HospitalFilterPanelProps {
  query: string;
  countryCode: string;
  effectiveSortBy: FacilitySortOption;
  userLocation: GeoCoordinates | null;
  province: string;
  district: string;
  municipality: string;
  facilityType: string;
  service: string;
  specialization: string;
  facets: FacilityFacets;
  sourceFilter: HospitalSourceFilter;
  osmCategory: '' | OsmHealthcareCategory;
  maxDistanceKm: number | null;
  emergencyVerifiedOnly: boolean;
  verifiedOnly: boolean;
  hasActiveFilters: boolean;
  viewMode: HospitalViewMode;
  onQueryChange: (val: string) => void;
  onCountryChange: (code: string) => void;
  onSortChange: (next: FacilitySortOption) => void;
  onOpenLocationModal: () => void;
  onProvinceChange: (val: string) => void;
  onDistrictChange: (val: string) => void;
  onMunicipalityChange: (val: string) => void;
  onFacilityTypeChange: (val: string) => void;
  onServiceChange: (val: string) => void;
  onSpecializationChange: (val: string) => void;
  onSourceFilterChange: (val: HospitalSourceFilter) => void;
  onOsmCategoryChange: (val: '' | OsmHealthcareCategory) => void;
  onMaxDistanceKmChange: (val: number | null) => void;
  onEmergencyVerifiedOnlyChange: (checked: boolean) => void;
  onVerifiedOnlyChange: (checked: boolean) => void;
  onResetFilters: () => void;
  onViewModeChange: (mode: HospitalViewMode) => void;
}

export function HospitalFilterPanel({
  query,
  countryCode,
  effectiveSortBy,
  userLocation,
  province,
  district,
  municipality,
  facilityType,
  service,
  specialization,
  facets,
  sourceFilter,
  osmCategory,
  maxDistanceKm,
  emergencyVerifiedOnly,
  verifiedOnly,
  hasActiveFilters,
  viewMode,
  onQueryChange,
  onCountryChange,
  onSortChange,
  onOpenLocationModal,
  onProvinceChange,
  onDistrictChange,
  onMunicipalityChange,
  onFacilityTypeChange,
  onServiceChange,
  onSpecializationChange,
  onSourceFilterChange,
  onOsmCategoryChange,
  onMaxDistanceKmChange,
  onEmergencyVerifiedOnlyChange,
  onVerifiedOnlyChange,
  onResetFilters,
  onViewModeChange,
}: HospitalFilterPanelProps) {
  const { p3, language } = useApp();

  return (
    <section
      aria-label={p3.directory.searchLabel}
      className="mt-6 rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)]"
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="md:col-span-5">
          <label htmlFor="hospital-search" className="block text-xs font-semibold text-ink-secondary">
            {p3.directory.searchLabel}
          </label>
          <div className="relative mt-1.5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
            <input
              id="hospital-search"
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={p3.directory.searchPlaceholder}
              className="min-h-11 w-full rounded-lg border border-border-strong bg-canvas pl-10 pr-3 text-sm text-ink"
            />
          </div>
        </div>

        <div className="md:col-span-3">
          <label htmlFor="hospital-country" className="block text-xs font-semibold text-ink-secondary">
            {p3.directory.countryLabel}
          </label>
          <select
            id="hospital-country"
            value={countryCode}
            onChange={(e) => onCountryChange(e.target.value)}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink"
          >
            {SUPPORTED_COUNTRIES.map((country) => (
              <option key={country.code} value={country.code}>
                {language === 'ne' ? country.nameNe : country.nameEn}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-4">
          <label htmlFor="hospital-sort" className="block text-xs font-semibold text-ink-secondary">
            {p3.directory.sortLabel}
          </label>
          <select
            id="hospital-sort"
            value={effectiveSortBy}
            onChange={(e) => {
              const next = e.target.value as FacilitySortOption;
              if (next === 'distance' && !userLocation) {
                onOpenLocationModal();
                return;
              }
              onSortChange(next);
            }}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-border-strong bg-canvas px-3 text-sm text-ink"
          >
            <option value="name_asc">{p3.directory.sortNameAsc}</option>
            <option value="name_desc">{p3.directory.sortNameDesc}</option>
            <option value="distance">{p3.directory.sortDistance}</option>
            <option value="recently_verified">{p3.directory.sortRecentlyVerified}</option>
          </select>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        {[
          { id: 'prov', label: p3.directory.provinceLabel, value: province, set: onProvinceChange, opts: facets.provinces },
          { id: 'dist', label: p3.directory.districtLabel, value: district, set: onDistrictChange, opts: facets.districts },
          { id: 'muni', label: p3.directory.municipalityLabel, value: municipality, set: onMunicipalityChange, opts: facets.municipalities },
          { id: 'type', label: p3.directory.facilityTypeLabel, value: facilityType, set: onFacilityTypeChange, opts: facets.types },
          { id: 'svc', label: p3.directory.serviceLabel, value: service, set: onServiceChange, opts: facets.services },
          { id: 'spec', label: p3.directory.specializationLabel, value: specialization, set: onSpecializationChange, opts: facets.specializations },
        ].map((f) => (
          <div key={f.id}>
            <label htmlFor={`filter-${f.id}`} className="block text-xs font-medium text-ink-muted">
              {f.label}
            </label>
            <select
              id={`filter-${f.id}`}
              value={f.value}
              onChange={(e) => f.set(e.target.value)}
              disabled={f.opts.length === 0}
              className="mt-1 min-h-10 w-full rounded-lg border border-border bg-canvas px-2.5 text-sm text-ink disabled:opacity-55"
            >
              <option value="">{p3.directory.allOption}</option>
              {f.opts.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>

      {userLocation ? (
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-3">
          <div>
            <label htmlFor="filter-source" className="block text-xs font-medium text-ink-muted">
              {p3.directory.sourceLabel}
            </label>
            <select
              id="filter-source"
              value={sourceFilter}
              onChange={(e) => onSourceFilterChange(e.target.value as HospitalSourceFilter)}
              className="mt-1 min-h-10 w-full rounded-lg border border-border bg-canvas px-2.5 text-sm text-ink"
            >
              <option value="all">{p3.directory.sourceAll}</option>
              <option value="directory">{p3.directory.sourceDirectory}</option>
              <option value="osm">{p3.directory.sourceOsm}</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-osm-cat" className="block text-xs font-medium text-ink-muted">
              {p3.directory.osmCategoryLabel}
            </label>
            <select
              id="filter-osm-cat"
              value={osmCategory}
              disabled={sourceFilter === 'directory'}
              onChange={(e) => onOsmCategoryChange(e.target.value as '' | OsmHealthcareCategory)}
              className="mt-1 min-h-10 w-full rounded-lg border border-border bg-canvas px-2.5 text-sm text-ink disabled:opacity-55"
            >
              <option value="">{p3.directory.osmCategoryAll}</option>
              <option value="hospital">{p3.directory.osmCategoryHospital}</option>
              <option value="clinic">{p3.directory.osmCategoryClinic}</option>
              <option value="doctor">{p3.directory.osmCategoryDoctor}</option>
              <option value="other">{p3.directory.osmCategoryOther}</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-dir-radius" className="block text-xs font-medium text-ink-muted">
              {p3.directory.sourceDirectoryBadge} · {p3.directory.radiusLabel}
            </label>
            <select
              id="filter-dir-radius"
              value={maxDistanceKm ?? ''}
              onChange={(e) => {
                const raw = e.target.value;
                onMaxDistanceKmChange(raw ? Number(raw) : null);
              }}
              className="mt-1 min-h-10 w-full rounded-lg border border-border bg-canvas px-2.5 text-sm text-ink"
            >
              <option value="">{p3.directory.allDistancesOption}</option>
              {MAX_DISTANCE_OPTIONS_KM.map((km) => (
                <option key={km} value={km}>
                  {language === 'ne' ? `${km} कि.मि. भित्र` : `Within ${km} km`}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-4 text-sm text-ink">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={emergencyVerifiedOnly}
              onChange={(e) => onEmergencyVerifiedOnlyChange(e.target.checked)}
              className="h-4 w-4 accent-brand"
            />
            <span>{p3.directory.emergencyVerifiedOnly}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={verifiedOnly}
              onChange={(e) => onVerifiedOnlyChange(e.target.checked)}
              className="h-4 w-4 accent-brand"
            />
            <span>{p3.directory.verifiedOnly}</span>
          </label>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={onResetFilters}
              className="text-sm font-medium text-brand hover:underline cursor-pointer"
            >
              {p3.directory.clearFilters}
            </button>
          ) : null}
        </div>

        <div className="inline-flex flex-wrap rounded-xl border border-border bg-canvas p-1" role="group" aria-label="View mode">
          <button
            type="button"
            aria-pressed={viewMode === 'list'}
            onClick={() => onViewModeChange('list')}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs sm:text-sm font-semibold cursor-pointer cc-transition ${
              viewMode === 'list' ? 'bg-brand text-white shadow-xs' : 'text-black hover:bg-white'
            }`}
          >
            <List className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{p3.directory.listView}</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'split'}
            onClick={() => onViewModeChange('split')}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs sm:text-sm font-semibold cursor-pointer cc-transition ${
              viewMode === 'split' ? 'bg-brand text-white shadow-xs' : 'text-black hover:bg-white'
            }`}
          >
            <MapIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{p3.directory.splitView}</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'map'}
            onClick={() => onViewModeChange('map')}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs sm:text-sm font-semibold cursor-pointer cc-transition ${
              viewMode === 'map' ? 'bg-brand text-white shadow-xs' : 'text-black hover:bg-white'
            }`}
          >
            <MapIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{p3.directory.mapView}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
