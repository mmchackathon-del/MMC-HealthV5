import { CheckCircle2, Clock, ExternalLink, Map as MapIcon, MapPin, PhoneCall } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type {
  FacilityVerificationStatus,
  HealthcareFacilityWithDetails,
} from '../../types/database';
import { sanitizeExternalUrl, sanitizePhoneHref } from '../../utils/facilityUtils';
import { buildDirectionsUrl, formatDistanceKm, isValidCoordinate, type GeoCoordinates } from '../../utils/geo';
import type { OsmDiscoveredFacility } from '../../utils/overpassUtils';
import { AppLink } from '../ui/Button';

export type CombinedDirectoryItem =
  | { kind: 'supabase'; facility: HealthcareFacilityWithDetails; distanceKm: number | null; id: string }
  | { kind: 'osm'; osm: OsmDiscoveredFacility; distanceKm: number; id: string };

function getVerificationLabel(status: FacilityVerificationStatus, p3: ReturnType<typeof useApp>['p3']) {
  switch (status) {
    case 'verified':
      return { text: p3.directory.statusVerified, tone: 'text-success' };
    case 'registered':
      return { text: p3.directory.statusRegistered, tone: 'text-brand' };
    case 'disputed':
      return { text: p3.directory.statusDisputed, tone: 'text-warning' };
    default:
      return { text: p3.directory.statusUnverified, tone: 'text-ink-muted' };
  }
}

interface HospitalResultCardProps {
  item: CombinedDirectoryItem;
  isSelected: boolean;
  userLocation: GeoCoordinates | null;
  onSelectFacility: (id: string) => void;
  onFocusOnMap: (id: string) => void;
}

export function HospitalResultCard({
  item,
  isSelected,
  userLocation,
  onSelectFacility,
  onFocusOnMap,
}: HospitalResultCardProps) {
  const { p3, language } = useApp();

  if (item.kind === 'osm') {
    const osm = item.osm;
    const telHref = sanitizePhoneHref(osm.phone);
    const webHref = sanitizeExternalUrl(osm.website);
    const osmPermalinkHref = sanitizeExternalUrl(osm.osmPermalink);
    const directionsUrl = buildDirectionsUrl({
      latitude: osm.latitude,
      longitude: osm.longitude,
      name: osm.displayName,
      address: osm.address,
      origin: userLocation,
    });
    const typeLabel = language === 'ne' ? osm.facilityTypeLabelNe : osm.facilityTypeLabel;

    return (
      <article
        data-testid={`facility-card-${osm.id}`}
        className={`flex flex-col justify-between rounded-2xl border bg-surface p-5 shadow-[var(--cc-shadow-sm)] cc-transition ${
          isSelected
            ? 'border-brand ring-2 ring-brand/25 shadow-[var(--cc-shadow-md)]'
            : 'border-border hover:border-brand/40 hover:shadow-[var(--cc-shadow-md)]'
        }`}
      >
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span
              className={`font-semibold ${
                osm.category === 'hospital'
                  ? 'text-sky-700'
                  : osm.category === 'clinic'
                    ? 'text-teal'
                    : 'text-warning'
              }`}
            >
              {typeLabel}
            </span>
            <span className="inline-flex items-center gap-1 rounded bg-teal-soft px-2 py-0.5 font-medium text-teal">
              {p3.directory.sourceOsmBadge}
            </span>
          </div>

          <h3 className="mt-2 font-display text-lg font-bold text-ink">
            <button
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectFacility(osm.id)}
              className="text-left hover:text-brand hover:underline cursor-pointer"
            >
              {osm.displayName}
            </button>
          </h3>
          {osm.alternateName ? (
            <p className="text-xs text-ink-muted">{osm.alternateName}</p>
          ) : null}

          <p className="mt-1.5 flex items-start gap-1.5 text-sm text-ink-muted">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />
            <span>{osm.address ?? p3.directory.unavailable}</span>
          </p>

          <p className="mt-1.5 text-xs font-semibold text-teal tabular-nums">
            ~ {formatDistanceKm(osm.distanceKm)} {p3.directory.distanceAwaySuffix}
          </p>

          <div className="mt-3 space-y-1 text-xs text-ink-muted">
            <p>
              <span className="font-medium text-ink-secondary">Phone:</span>{' '}
              {osm.phone ?? p3.directory.unavailable}
            </p>
            <p>
              <span className="font-medium text-ink-secondary">Website:</span>{' '}
              {webHref ? (
                <a href={webHref} target="_blank" rel="noopener noreferrer" className="text-brand underline">
                  {webHref}
                </a>
              ) : (
                p3.directory.unavailable
              )}
            </p>
            {osm.openingHours ? (
              <p className="flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-ink-subtle" aria-hidden="true" />
                <span>
                  <strong className="font-medium text-ink-secondary">{p3.directory.osmOpeningHoursLabel}</strong>{' '}
                  {osm.openingHours}
                </span>
              </p>
            ) : null}
            {osm.speciality ? (
              <p>
                <strong className="font-medium text-ink-secondary">{p3.directory.osmSpecialityLabel}</strong>{' '}
                {osm.speciality}
              </p>
            ) : null}
            {osm.emergencyYes ? (
              <p className="font-semibold text-emergency">Emergency tagged (OSM)</p>
            ) : null}
            {osm.isIncomplete ? (
              <p className="text-warning font-medium">{p3.directory.osmIncompleteBadge}</p>
            ) : null}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand px-3.5 text-sm font-semibold text-on-brand hover:bg-brand-hover cc-transition"
          >
            <span>{p3.directory.directions}</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={() => onFocusOnMap(osm.id)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-strong bg-canvas px-3 text-sm font-medium text-ink hover:bg-surface-subtle cursor-pointer cc-transition"
          >
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{p3.directory.osmFocusOnMap}</span>
          </button>
          {osmPermalinkHref ? (
            <a
              href={osmPermalinkHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-strong bg-canvas px-3 text-sm font-medium text-ink hover:bg-surface-subtle cc-transition"
            >
              <span>{p3.directory.osmViewRecordLink}</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : null}
          {telHref ? (
            <a
              href={telHref}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-strong bg-canvas px-3 text-sm font-medium text-success hover:bg-surface-subtle cc-transition"
            >
              <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{p3.directory.callFacility}</span>
            </a>
          ) : null}
        </div>
      </article>
    );
  }

  const facility = item.facility;
  const badge = getVerificationLabel(facility.verification_status, p3);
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
    <article className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)] hover:border-brand/40 hover:shadow-[var(--cc-shadow-md)] cc-transition">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-brand">{facility.facility_type}</span>
          <span className={`inline-flex items-center gap-1 font-medium ${badge.tone}`}>
            {facility.verification_status === 'verified' ? (
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : null}
            <span>{badge.text}</span>
          </span>
        </div>

        <h3 className="mt-2 font-display text-lg font-bold text-ink">
          <AppLink to={`/hospitals/${facility.slug}`} className="hover:text-brand hover:underline">
            {facility.name}
          </AppLink>
        </h3>

        <p className="mt-1.5 flex items-start gap-1.5 text-sm text-ink-muted">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />
          <span>
            {[facility.address, facility.municipality, facility.district, facility.province]
              .filter(Boolean)
              .join(', ')}
          </span>
        </p>

        {typeof facility.distanceKm === 'number' ? (
          <p className="mt-1.5 text-xs font-semibold text-teal tabular-nums">
            ~ {formatDistanceKm(facility.distanceKm)} {p3.directory.distanceAwaySuffix}
          </p>
        ) : userLocation ? (
          <p className="mt-1.5 text-xs text-ink-muted">
            {p3.directory.distanceUnavailableNote}
          </p>
        ) : null}

        <div className="mt-3 space-y-1 text-xs text-ink-muted">
          <p>
            <span className="font-medium text-ink-secondary">Phone:</span>{' '}
            {facility.phone ?? p3.directory.unavailable}
          </p>
          <p>
            <span className="font-medium text-ink-secondary">Website:</span>{' '}
            {webHref ? (
              <a href={webHref} target="_blank" rel="noopener noreferrer" className="text-brand underline">
                {webHref}
              </a>
            ) : (
              p3.directory.unavailable
            )}
          </p>
          {facility.emergency_services_verified ? (
            <p className="font-semibold text-emergency">{p3.directory.emergencyVerifiedBadge}</p>
          ) : null}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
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
        {hasCoords ? (
          <button
            type="button"
            onClick={() => onFocusOnMap(facility.id)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-strong bg-white px-3 text-sm font-semibold text-black [&_svg]:text-black hover:bg-surface-subtle cursor-pointer cc-transition"
          >
            <MapIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{p3.directory.osmFocusOnMap}</span>
          </button>
        ) : null}
        {telHref ? (
          <a
            href={telHref}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-strong bg-white px-3 text-sm font-semibold text-black [&_svg]:text-black hover:bg-surface-subtle cc-transition"
          >
            <PhoneCall className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{p3.directory.callFacility}</span>
          </a>
        ) : null}
      </div>
    </article>
  );
}
