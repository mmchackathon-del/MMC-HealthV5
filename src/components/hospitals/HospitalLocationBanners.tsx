import { AlertCircle, AlertTriangle, Loader2, LocateFixed, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { GeoCoordinates } from '../../utils/geo';
import { OSM_NEARBY_RADIUS_OPTIONS_KM } from '../../utils/overpassUtils';
import { Button } from '../ui/Button';

interface HospitalLocationBannersProps {
  locationError: string;
  locatingLocation: boolean;
  userLocation: GeoCoordinates | null;
  withCoordsCount: number;
  totalCombinedCount: number;
  osmHasSearched: boolean;
  osmLoading: boolean;
  filteredOsmCount: number;
  osmCounts: {
    hospitals: number;
    clinics: number;
    doctors: number;
  };
  skippedDuplicateCount: number;
  nearbyRadiusKm: number;
  osmEffectiveRadiusKm: number;
  osmExpandedRadius: boolean;
  osmError: string;
  osmFromCache: boolean;
  osmCachedAt: string | null;
  nearbyIntent: boolean;
  schemaPending: boolean;
  errorMsg: string;
  onRequestLocation: () => void;
  onOpenLocationModal: () => void;
  onRadiusChange: (nextKm: number) => void;
  onSearchAgain: () => void;
}

export function HospitalLocationBanners({
  locationError,
  locatingLocation,
  userLocation,
  withCoordsCount,
  totalCombinedCount,
  osmHasSearched,
  osmLoading,
  filteredOsmCount,
  osmCounts,
  skippedDuplicateCount,
  nearbyRadiusKm,
  osmEffectiveRadiusKm,
  osmExpandedRadius,
  osmError,
  osmFromCache,
  osmCachedAt,
  nearbyIntent,
  schemaPending,
  errorMsg,
  onRequestLocation,
  onOpenLocationModal,
  onRadiusChange,
  onSearchAgain,
}: HospitalLocationBannersProps) {
  const { p3, language } = useApp();

  return (
    <>
      {locationError ? (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm text-ink"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <span>{locationError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={locatingLocation}
            onClick={onRequestLocation}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{p3.directory.retryLocationButton}</span>
          </Button>
        </div>
      ) : null}

      {locatingLocation ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-center gap-2 rounded-xl border border-brand/30 bg-brand-soft px-4 py-3 text-sm text-ink"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand" aria-hidden="true" />
          <span>{p3.directory.locatingLocation}</span>
        </div>
      ) : null}

      {userLocation ? (
        <div
          role="region"
          aria-label={p3.directory.osmDiscoveryTitle}
          className="mt-4 space-y-3 rounded-xl border border-teal/35 bg-teal-soft px-4 py-3.5 text-sm text-ink"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-2.5">
              <LocateFixed className="mt-0.5 h-4 w-4 shrink-0 text-teal" aria-hidden="true" />
              <div>
                <p className="font-medium text-ink">{p3.directory.locationActiveLabel}</p>
                <p className="mt-0.5 text-xs text-ink-secondary tabular-nums">
                  {p3.directory.coordsReadoutPrefix} {userLocation.lat.toFixed(4)}, {userLocation.lng.toFixed(4)}
                  {' · '}
                  {withCoordsCount} / {totalCombinedCount} {p3.directory.coordsMappedSummary}
                  {osmHasSearched && !osmLoading && filteredOsmCount > 0
                    ? ` · ${osmCounts.hospitals} ${p3.directory.osmHospitalsWord}, ${osmCounts.clinics} ${p3.directory.osmClinicsWord}${
                        osmCounts.doctors > 0 ? `, ${osmCounts.doctors} ${p3.directory.osmDoctorsWord}` : ''
                      }`
                    : ''}
                  {skippedDuplicateCount > 0
                    ? ` · ${skippedDuplicateCount} ${p3.directory.osmDedupeNote}`
                    : ''}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <label htmlFor="nearby-radius-banner" className="text-xs font-medium text-ink-secondary">
                {p3.directory.radiusLabel}:
              </label>
              <select
                id="nearby-radius-banner"
                value={nearbyRadiusKm}
                onChange={(e) => onRadiusChange(Number(e.target.value))}
                className="min-h-9 rounded-lg border border-border-strong bg-canvas px-2.5 text-xs font-medium text-ink"
              >
                {OSM_NEARBY_RADIUS_OPTIONS_KM.map((km) => (
                  <option key={km} value={km}>
                    {language === 'ne' ? `${km} कि.मि.` : `${km} km`}
                  </option>
                ))}
              </select>

              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={osmLoading}
                onClick={onSearchAgain}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${osmLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{p3.directory.osmSearchAgain}</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={locatingLocation}
                onClick={onRequestLocation}
              >
                <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{p3.directory.refreshLocation}</span>
              </Button>
            </div>
          </div>

          {osmLoading ? (
            <p
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 text-xs font-medium text-brand-strong"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>{p3.directory.osmLoadingLabel}</span>
            </p>
          ) : null}

          {osmHasSearched && !osmLoading && !osmError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-teal/20 pt-2.5 text-xs text-ink-secondary">
              <div className="flex flex-wrap items-center gap-2">
                <span>{p3.directory.osmDisclaimer}</span>
                {osmExpandedRadius ? (
                  <span className="font-semibold text-brand-strong">
                    {p3.directory.osmExpandedRadiusPrefix} {nearbyRadiusKm} km → {osmEffectiveRadiusKm} km
                  </span>
                ) : null}
              </div>
              {osmFromCache ? (
                <span className="rounded bg-canvas/80 px-2 py-0.5 font-semibold text-teal tabular-nums">
                  {p3.directory.osmCachedBadge}
                  {osmCachedAt && !Number.isNaN(Date.parse(osmCachedAt))
                    ? ` · ${p3.directory.osmCachedAtPrefix} ${new Date(osmCachedAt).toLocaleTimeString(
                        language === 'ne' ? 'ne-NP' : 'en-US',
                        { hour: '2-digit', minute: '2-digit' }
                      )}`
                    : ''}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {osmError ? (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-ink"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <span>{osmError}</span>
          </div>
          {userLocation ? (
            <Button type="button" variant="outline" size="sm" onClick={onSearchAgain}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{p3.directory.osmRetryButton}</span>
            </Button>
          ) : null}
        </div>
      ) : null}

      {nearbyIntent ? (
        <div
          role="status"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/30 bg-brand-soft px-4 py-3 text-sm text-ink"
        >
          <span>
            {userLocation ? p3.directory.nearbySearchActiveHint : p3.directory.nearbySearchPrompt}
          </span>
          {!userLocation ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={locatingLocation}
              onClick={onOpenLocationModal}
            >
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{p3.directory.useMyLocation}</span>
            </Button>
          ) : null}
        </div>
      ) : null}

      {schemaPending ? (
        <div
          role="status"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-brand/30 bg-brand-soft p-4 text-sm text-ink"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          <span>
            {language === 'ne'
              ? 'जडान गरिएको Supabase डाटाबेसमा अस्पताल निर्देशिका तालिकाहरू अझै सेटअप भएका छैनन्। अधिकृत सुविधाहरू प्रकाशित गर्न प्रशासन कन्सोल प्रयोग गर्नुहोस्।'
              : 'The hospital directory tables are not initialized on the connected database yet. Once database setup (supabase/setup_complete.sql) is applied, verified registry records will appear here.'}
          </span>
        </div>
      ) : null}

      {errorMsg ? (
        <div role="alert" className="mt-4 rounded-xl border border-emergency/35 bg-emergency-soft p-4 text-sm text-ink">
          {errorMsg}
        </div>
      ) : null}
    </>
  );
}
