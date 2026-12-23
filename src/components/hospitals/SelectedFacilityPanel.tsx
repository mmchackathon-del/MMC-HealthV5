import {
  Clock,
  ExternalLink,
  Mail,
  MapPin,
  PhoneCall,
  ShieldAlert,
  Stethoscope,
  X,
} from 'lucide-react';
import { useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import type { HealthcareFacilityWithDetails } from '../../types/database';
import { sanitizeExternalUrl, sanitizePhoneHref } from '../../utils/facilityUtils';
import { buildDirectionsUrl, formatDistanceKm, isValidCoordinate, type GeoCoordinates } from '../../utils/geo';
import type { OsmDiscoveredFacility } from '../../utils/overpassUtils';
import { AppLink, Button } from '../ui/Button';

export type SelectedHospitalItem =
  | { kind: 'osm'; osm: OsmDiscoveredFacility }
  | { kind: 'supabase'; facility: HealthcareFacilityWithDetails };

interface SelectedFacilityPanelProps {
  item: SelectedHospitalItem | null;
  userLocation: GeoCoordinates | null;
  onClose: () => void;
}

export function SelectedFacilityPanel({
  item,
  userLocation,
  onClose,
}: SelectedFacilityPanelProps) {
  const { p3, language } = useApp();

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  if (item.kind === 'osm') {
    const { osm } = item;
    const telHref = sanitizePhoneHref(osm.phone);
    const emergencyTelHref = sanitizePhoneHref(osm.emergencyPhone ?? null);
    const webHref = sanitizeExternalUrl(osm.website);
    const osmPermalinkHref = sanitizeExternalUrl(osm.osmPermalink);
    const hasCoords = isValidCoordinate(osm.latitude, osm.longitude);
    const directionsUrl = buildDirectionsUrl({
      latitude: osm.latitude,
      longitude: osm.longitude,
      name: osm.displayName,
      address: osm.address,
      origin: userLocation,
    });
    const typeLabel = language === 'ne' ? osm.facilityTypeLabelNe : osm.facilityTypeLabel;
    const categoryTone =
      osm.category === 'hospital'
        ? 'bg-sky-100 text-sky-900'
        : osm.category === 'clinic'
          ? 'bg-teal-soft text-teal'
          : 'bg-warning-soft text-warning';

    return (
      <aside
        role="region"
        aria-label={p3.directory.selectedDetailsTitle}
        data-testid="selected-facility-panel"
        className="rounded-xl border-2 border-brand bg-surface p-5 shadow-md"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className={`rounded px-2 py-0.5 ${categoryTone}`}>{typeLabel}</span>
              <span className="rounded bg-surface-subtle px-2 py-0.5 text-ink-secondary">
                {p3.directory.sourceOsmBadge}
              </span>
              {osm.emergencyYes ? (
                <span className="inline-flex items-center gap-1 rounded bg-emergency-soft px-2 py-0.5 text-emergency">
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Emergency tagged</span>
                </span>
              ) : null}
            </div>
            <h3 className="font-display text-lg font-bold leading-snug text-ink sm:text-xl">
              {osm.displayName}
            </h3>
            {osm.alternateName ? (
              <p className="text-xs text-ink-muted">{osm.alternateName}</p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={p3.directory.closeDetailsButton}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-canvas text-ink-secondary hover:bg-surface-subtle hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div className="space-y-1.5">
            <p className="flex items-start gap-2 text-ink-secondary">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
              <span>{osm.address ?? p3.directory.unavailable}</span>
            </p>
            <p className="text-xs font-semibold text-teal tabular-nums">
              ~ {formatDistanceKm(osm.distanceKm)} {p3.directory.distanceAwaySuffix}
              {hasCoords ? (
                <>
                  {' · '}
                  {osm.latitude.toFixed(5)}, {osm.longitude.toFixed(5)}
                </>
              ) : null}
            </p>
            {osm.openingHours ? (
              <p className="flex items-start gap-2 text-xs text-ink-secondary">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
                <span>
                  <strong className="font-medium text-ink">{p3.directory.osmOpeningHoursLabel}</strong>{' '}
                  {osm.openingHours}
                </span>
              </p>
            ) : null}
            {osm.speciality ? (
              <p className="flex items-start gap-2 text-xs text-ink-secondary">
                <Stethoscope className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
                <span>
                  <strong className="font-medium text-ink">{p3.directory.osmSpecialityLabel}</strong>{' '}
                  {osm.speciality}
                </span>
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5 text-xs text-ink-secondary">
            <p>
              <strong className="font-medium text-ink">Phone:</strong>{' '}
              {osm.phone ? (
                telHref ? (
                  <a href={telHref} className="font-medium text-brand underline">
                    {osm.phone}
                  </a>
                ) : (
                  osm.phone
                )
              ) : (
                p3.directory.unavailable
              )}
            </p>
            {osm.emergencyPhone ? (
              <p>
                <strong className="font-medium text-ink">Emergency phone:</strong>{' '}
                {emergencyTelHref ? (
                  <a href={emergencyTelHref} className="font-semibold text-emergency underline">
                    {osm.emergencyPhone}
                  </a>
                ) : (
                  osm.emergencyPhone
                )}
              </p>
            ) : null}
            {osm.email ? (
              <p className="flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 text-ink-subtle" aria-hidden="true" />
                <a href={`mailto:${osm.email}`} className="text-brand underline break-all">
                  {osm.email}
                </a>
              </p>
            ) : null}
            <p>
              <strong className="font-medium text-ink">Website:</strong>{' '}
              {webHref ? (
                <a
                  href={webHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-brand underline break-all"
                >
                  {webHref}
                </a>
              ) : (
                p3.directory.unavailable
              )}
            </p>
            {osm.operator ? (
              <p>
                <strong className="font-medium text-ink">Operator:</strong> {osm.operator}
              </p>
            ) : null}
            {osm.beds ? (
              <p>
                <strong className="font-medium text-ink">Beds (OSM):</strong> {osm.beds}
              </p>
            ) : null}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-sm font-medium text-on-brand hover:bg-brand-hover cc-transition"
          >
            <span>{p3.directory.directions}</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          {telHref ? (
            <a
              href={telHref}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-strong bg-canvas px-3 text-sm font-medium text-success hover:bg-surface-subtle cc-transition"
            >
              <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{p3.directory.callFacility}</span>
            </a>
          ) : null}
          {osmPermalinkHref ? (
            <a
              href={osmPermalinkHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-strong bg-canvas px-3 text-sm font-medium text-ink hover:bg-surface-subtle cc-transition"
            >
              <span>{p3.directory.osmViewRecordLink}</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : null}
          <span className="ml-auto text-[11px] text-ink-muted">
            {osm.attribution} · {osm.osmType}/{osm.osmId}
          </span>
        </div>
      </aside>
    );
  }

  const { facility } = item;
  const telHref = sanitizePhoneHref(facility.phone);
  const webHref = sanitizeExternalUrl(facility.official_website);
  const hasCoords = isValidCoordinate(facility.latitude, facility.longitude);
  const directionsUrl = buildDirectionsUrl({
    latitude: facility.latitude,
    longitude: facility.longitude,
    name: facility.name,
    address: facility.address,
    municipality: facility.municipality,
    countryCode: facility.country_code,
    origin: userLocation,
  });

  return (
    <aside
      role="region"
      aria-label={p3.directory.selectedDetailsTitle}
      data-testid="selected-facility-panel"
      className="rounded-xl border-2 border-brand bg-surface p-5 shadow-md"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="rounded bg-brand-soft px-2 py-0.5 text-brand-strong">
              {facility.facility_type}
            </span>
            <span className="rounded bg-surface-subtle px-2 py-0.5 text-ink-secondary">
              {p3.directory.sourceDirectoryBadge}
            </span>
          </div>
          <h3 className="font-display text-lg font-bold leading-snug text-ink sm:text-xl">
            {facility.name}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={p3.directory.closeDetailsButton}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-canvas text-ink-secondary hover:bg-surface-subtle hover:text-ink cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div className="space-y-1.5">
          <p className="flex items-start gap-2 text-ink-secondary">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <span>
              {[facility.address, facility.municipality, facility.district, facility.province]
                .filter(Boolean)
                .join(', ') || p3.directory.unavailable}
            </span>
          </p>
          {typeof facility.distanceKm === 'number' ? (
            <p className="text-xs font-semibold text-teal tabular-nums">
              ~ {formatDistanceKm(facility.distanceKm)} {p3.directory.distanceAwaySuffix}
            </p>
          ) : null}
          {hasCoords ? (
            <p className="text-xs text-ink-muted tabular-nums">
              {(facility.latitude as number).toFixed(5)}, {(facility.longitude as number).toFixed(5)}
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5 text-xs text-ink-secondary">
          <p>
            <strong className="font-medium text-ink">Phone:</strong>{' '}
            {facility.phone ? (
              telHref ? (
                <a href={telHref} className="font-medium text-brand underline">
                  {facility.phone}
                </a>
              ) : (
                facility.phone
              )
            ) : (
              p3.directory.unavailable
            )}
          </p>
          <p>
            <strong className="font-medium text-ink">Website:</strong>{' '}
            {webHref ? (
              <a
                href={webHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-brand underline break-all"
              >
                {webHref}
              </a>
            ) : (
              p3.directory.unavailable
            )}
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
        <AppLink to={`/hospitals/${facility.slug}`} variant="primary" size="sm">
          {p3.directory.viewDetails}
        </AppLink>
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-strong bg-white px-3 text-sm font-semibold text-black [&_svg]:text-black hover:bg-surface-subtle cc-transition"
        >
          <span>{p3.directory.directions}</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </a>
        {telHref ? (
          <a
            href={telHref}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-strong bg-white px-3 text-sm font-semibold text-black [&_svg]:text-black hover:bg-surface-subtle cc-transition"
          >
            <PhoneCall className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{p3.directory.callFacility}</span>
          </a>
        ) : null}
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          {p3.directory.closeDetailsButton}
        </Button>
      </div>
    </aside>
  );
}
