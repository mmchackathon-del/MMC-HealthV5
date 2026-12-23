import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { MarkerClusterGroup as RawMarkerClusterGroup } from 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';

if (typeof window !== 'undefined' && maplibreWorkerUrl) {
  try {
    setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
  } catch {
    // Allow MapLibre fallback or raster tile fallback without crashing module load.
  }
}

interface LeafletClusterGroup extends L.FeatureGroup {
  zoomToShowLayer?: (layer: L.Layer, callback?: () => void) => void;
}
import {
  AlertTriangle,
  Crosshair,
  LocateFixed,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { getMapConfig } from '../../config/mapConfig';
import { useApp } from '../../context/AppContext';
import type { HealthcareFacilityWithDetails } from '../../types/database';
import { sanitizeExternalUrl, sanitizePhoneHref } from '../../utils/facilityUtils';
import {
  buildDirectionsUrl,
  formatDistanceKm,
  isValidCoordinate,
  NEPAL_DEFAULT_CENTER,
  NEPAL_DEFAULT_ZOOM,
  type GeoCoordinates,
} from '../../utils/geo';
import type { OsmDiscoveredFacility } from '../../utils/overpassUtils';
import { Button } from '../ui/Button';

export interface HospitalMapProps {
  facilities: readonly HealthcareFacilityWithDetails[];
  osmFacilities?: readonly OsmDiscoveredFacility[];
  userLocation?: GeoCoordinates | null;
  heightClass?: string;
  defaultZoom?: number;
  selectedId?: string;
  onSelectFacility?: (id: string) => void;
}

type UnifiedMarkerItem =
  | {
      kind: 'supabase';
      id: string;
      name: string;
      typeLabel: string;
      lat: number;
      lng: number;
      distanceKm: number | null;
      addressText: string;
      phone: string | null;
      website: string | null;
      directionsUrl: string;
      slug: string;
      isEmergency: boolean;
      isVerified: boolean;
      openingHours: string | null;
      speciality: string | null;
      isIncomplete: boolean;
      osmPermalink: string | null;
    }
  | {
      kind: 'osm';
      id: string;
      name: string;
      typeLabel: string;
      lat: number;
      lng: number;
      distanceKm: number;
      addressText: string;
      phone: string | null;
      website: string | null;
      directionsUrl: string;
      category: OsmDiscoveredFacility['category'];
      isEmergency: boolean;
      openingHours: string | null;
      speciality: string | null;
      isIncomplete: boolean;
      osmPermalink: string;
    };

function supportsWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

interface PatchedMaplibreLayer {
  _map?: L.Map | null;
  _glMap?: {
    _actualCanvas?: HTMLElement;
    off?: (type?: string, listener?: (...args: unknown[]) => void) => void;
    once?: (type: string, listener: () => void) => void;
    jumpTo?: (opts: { center: L.LatLng; zoom: number }) => void;
    remove?: () => void;
  } | null;
  _container?: HTMLElement | null;
  _disposed?: boolean;
  _transitionFrameId?: number | null;
  options?: { updateInterval?: number };
  _resizeContainer?: () => void;
  _update?: (...args: unknown[]) => void;
  _throttledUpdate?: (...args: unknown[]) => void;
  _transformGL?: (...args: unknown[]) => void;
  _pinchZoom?: (...args: unknown[]) => void;
  _animateZoom?: (...args: unknown[]) => void;
  _zoomEnd?: (...args: unknown[]) => void;
  _transitionEnd?: (...args: unknown[]) => void;
  _resize?: (...args: unknown[]) => void;
}

/**
 * Guards @maplibre/maplibre-gl-leaflet callbacks against its upstream bug where
 * queued requestAnimFrame / moveend / resize / throttledUpdate handlers run after
 * onRemove sets `this._map = null` or `this._glMap = null`, throwing
 * `TypeError: Cannot read properties of null (reading 'getZoom')`.
 */
function guardMaplibreLayer(layer: L.Layer): void {
  const patched = layer as unknown as PatchedMaplibreLayer;
  const methods: (keyof Pick<
    PatchedMaplibreLayer,
    '_update' | '_transformGL' | '_pinchZoom' | '_animateZoom' | '_zoomEnd'
  >)[] = ['_update', '_transformGL', '_pinchZoom', '_animateZoom', '_zoomEnd'];

  for (const name of methods) {
    const original = patched[name];
    if (typeof original !== 'function') continue;
    patched[name] = function guardedMethod(this: PatchedMaplibreLayer, ...args: unknown[]) {
      if (this._disposed || !this._map || !this._glMap) return;
      try {
        return original.apply(this, args);
      } catch {
        // Ignore late MapLibre/Leaflet sync errors during teardown or tile fallback.
      }
    };
  }

  // Rebind _throttledUpdate so it invokes the guarded _update instead of the stale pre-patch reference.
  if (typeof patched._update === 'function') {
    const interval =
      typeof patched.options?.updateInterval === 'number' ? patched.options.updateInterval : 32;
    patched._throttledUpdate = L.Util.throttle(patched._update, interval, patched);
  }

  // Replace _transitionEnd so its inner requestAnimationFrame callback checks _disposed/_map/_glMap
  // and can be explicitly cancelled during layer removal.
  const safeTransitionEnd = function safeTransitionEndFn(this: PatchedMaplibreLayer) {
    if (this._disposed || !this._map || !this._glMap) return;
    if (typeof this._transitionFrameId === 'number') {
      window.cancelAnimationFrame(this._transitionFrameId);
      this._transitionFrameId = null;
    }
    this._transitionFrameId = window.requestAnimationFrame(() => {
      this._transitionFrameId = null;
      if (this._disposed || !this._map || !this._glMap) return;
      try {
        const zoom = this._map.getZoom();
        const center = this._map.getCenter();
        const offset = this._map.latLngToContainerPoint(this._map.getBounds().getNorthWest());
        this._resizeContainer?.();
        if (this._glMap._actualCanvas) {
          L.DomUtil.setTransform(this._glMap._actualCanvas, offset, 1);
        }
        this._glMap.once?.('moveend', () => {
          if (this._disposed || !this._map || !this._glMap) return;
          this._zoomEnd?.();
        });
        this._glMap.jumpTo?.({ center, zoom: zoom - 1 });
      } catch {
        // Ignore late transition frames during teardown or fallback swap.
      }
    });
  };
  patched._transitionEnd = safeTransitionEnd;
  patched._resize = safeTransitionEnd;
}

function safeRemoveLayer(map: L.Map, layer: L.Layer | null): void {
  if (!layer) return;
  const patched = layer as unknown as PatchedMaplibreLayer;
  patched._disposed = true;
  if (typeof patched._transitionFrameId === 'number') {
    window.cancelAnimationFrame(patched._transitionFrameId);
    patched._transitionFrameId = null;
  }
  try {
    map.stop();
  } catch {
    // ignore if map is already tearing down
  }
  try {
    const mapWithProxy = map as unknown as { _proxy?: HTMLElement };
    if (mapWithProxy._proxy && typeof patched._transitionEnd === 'function') {
      L.DomEvent.off(mapWithProxy._proxy, L.DomUtil.TRANSITION_END, patched._transitionEnd, layer);
    }
  } catch {
    // ignore proxy detach errors
  }
  try {
    if (map.hasLayer(layer)) {
      map.removeLayer(layer);
    }
  } catch {
    // ignore partial WebGL layer teardown
  }
}

function createPinIcon(opts: {
  bg: string;
  border: string;
  glyph: string;
  selected: boolean;
  dashed?: boolean;
}): L.DivIcon {
  const size = opts.selected ? 34 : 28;
  const ringStyle = opts.selected
    ? 'box-shadow: 0 0 0 4px rgba(14, 116, 144, 0.32), 0 4px 10px rgba(15, 23, 42, 0.28);'
    : 'box-shadow: 0 2px 6px rgba(15, 23, 42, 0.26);';
  const borderStyle = opts.dashed ? `2px dashed ${opts.border}` : `2px solid ${opts.border}`;

  return L.divIcon({
    className: 'ss-leaflet-pin-wrapper',
    html: `<span style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:9999px;background:${opts.bg};color:#ffffff;border:${borderStyle};font-size:${opts.glyph.length > 1 ? '10px' : '12px'};font-weight:700;line-height:1;font-family:system-ui,-apple-system,sans-serif;${ringStyle}">${opts.glyph}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2) - 4],
  });
}

function createUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'ss-leaflet-user-wrapper',
    html: `<span style="display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:9999px;background:rgba(13,148,136,0.22);border:2px solid #0f766e;"><span style="width:10px;height:10px;border-radius:9999px;background:#0f766e;border:2px solid #ffffff;"></span></span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -14],
  });
}

function buildPopupElement(
  item: UnifiedMarkerItem,
  labels: {
    sourceDirectoryBadge: string;
    sourceOsmBadge: string;
    viewDetails: string;
    directions: string;
    callFacility: string;
    osmIncompleteBadge: string;
    osmOpeningHoursLabel: string;
    osmViewRecordLink: string;
    distanceAwaySuffix: string;
  },
  onViewDetails: (slug: string) => void
): HTMLElement {
  const root = document.createElement('div');
  root.className = 'min-w-[210px] max-w-[260px] space-y-1.5 text-slate-900 font-sans';

  const topRow = document.createElement('div');
  topRow.className = 'flex flex-wrap items-center gap-1.5 text-[11px] font-semibold';

  const sourceBadge = document.createElement('span');
  sourceBadge.className =
    item.kind === 'supabase'
      ? 'inline-block rounded bg-sky-100 px-1.5 py-0.5 text-sky-900'
      : 'inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-900';
  sourceBadge.textContent =
    item.kind === 'supabase' ? labels.sourceDirectoryBadge : labels.sourceOsmBadge;
  topRow.appendChild(sourceBadge);

  const typeSpan = document.createElement('span');
  typeSpan.className = 'text-slate-600';
  typeSpan.textContent = item.typeLabel;
  topRow.appendChild(typeSpan);
  root.appendChild(topRow);

  const title = document.createElement('p');
  title.className = 'text-sm font-bold leading-snug text-slate-900 m-0';
  title.textContent = item.name;
  root.appendChild(title);

  if (item.addressText) {
    const addr = document.createElement('p');
    addr.className = 'text-xs text-slate-600 leading-snug m-0';
    addr.textContent = item.addressText;
    root.appendChild(addr);
  }

  if (typeof item.distanceKm === 'number' && Number.isFinite(item.distanceKm)) {
    const dist = document.createElement('p');
    dist.className = 'text-xs font-semibold text-teal-700 m-0';
    dist.textContent = `~ ${formatDistanceKm(item.distanceKm)} ${labels.distanceAwaySuffix}`;
    root.appendChild(dist);
  }

  if (item.openingHours) {
    const hours = document.createElement('p');
    hours.className = 'text-xs text-slate-700 m-0';
    hours.textContent = `${labels.osmOpeningHoursLabel} ${item.openingHours}`;
    root.appendChild(hours);
  }

  if (item.isIncomplete) {
    const incomplete = document.createElement('p');
    incomplete.className = 'text-[11px] font-medium text-amber-800 m-0';
    incomplete.textContent = labels.osmIncompleteBadge;
    root.appendChild(incomplete);
  }

  const actions = document.createElement('div');
  actions.className = 'flex flex-wrap items-center gap-2.5 pt-1.5 text-xs font-semibold';

  if (item.kind === 'supabase') {
    const detailBtn = document.createElement('button');
    detailBtn.type = 'button';
    detailBtn.className = 'text-sky-700 underline cursor-pointer bg-transparent border-0 p-0 text-xs font-semibold';
    detailBtn.textContent = labels.viewDetails;
    detailBtn.addEventListener('click', () => onViewDetails(item.slug));
    actions.appendChild(detailBtn);
  } else {
    const safeOsmUrl = sanitizeExternalUrl(item.osmPermalink);
    if (safeOsmUrl) {
      const osmLink = document.createElement('a');
      osmLink.href = safeOsmUrl;
      osmLink.target = '_blank';
      osmLink.rel = 'noopener noreferrer';
      osmLink.className = 'text-emerald-700 underline';
      osmLink.textContent = labels.osmViewRecordLink;
      actions.appendChild(osmLink);
    }
  }

  const dirLink = document.createElement('a');
  dirLink.href = item.directionsUrl;
  dirLink.target = '_blank';
  dirLink.rel = 'noopener noreferrer';
  dirLink.className = 'text-slate-700 underline';
  dirLink.textContent = labels.directions;
  actions.appendChild(dirLink);

  const telHref = sanitizePhoneHref(item.phone);
  if (telHref) {
    const telLink = document.createElement('a');
    telLink.href = telHref;
    telLink.className = 'text-emerald-800 underline';
    telLink.textContent = labels.callFacility;
    actions.appendChild(telLink);
  }

  root.appendChild(actions);
  return root;
}

export function HospitalMap({
  facilities,
  osmFacilities = [],
  userLocation = null,
  heightClass = 'h-[460px]',
  defaultZoom,
  selectedId: controlledSelectedId,
  onSelectFacility,
}: HospitalMapProps) {
  const { p3, language, navigate } = useApp();
  const [internalSelectedId, setInternalSelectedId] = useState<string>('');
  const [tileWarning, setTileWarning] = useState<boolean>(false);
  const [tileRetryNonce, setTileRetryNonce] = useState<number>(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.Layer | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | LeafletClusterGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, L.Marker>>(new Map());
  const markerMetaByIdRef = useRef<Map<string, UnifiedMarkerItem>>(new Map());
  const prevSelectedIdRef = useRef<string>('');
  const navigateRef = useRef(navigate);
  const onSelectRef = useRef(onSelectFacility);
  const lastViewportKeyRef = useRef<string>('');

  navigateRef.current = navigate;
  onSelectRef.current = onSelectFacility;

  const selectedId = controlledSelectedId !== undefined ? controlledSelectedId : internalSelectedId;
  const setSelectedId = (id: string) => {
    setInternalSelectedId(id);
    onSelectRef.current?.(id);
  };

  const unifiedMarkers = useMemo<UnifiedMarkerItem[]>(() => {
    const supaItems: UnifiedMarkerItem[] = facilities
      .filter((f) => isValidCoordinate(f.latitude, f.longitude))
      .map((f) => ({
        kind: 'supabase',
        id: f.id,
        name: f.name,
        typeLabel: f.facility_type,
        lat: f.latitude as number,
        lng: f.longitude as number,
        distanceKm: typeof f.distanceKm === 'number' ? f.distanceKm : null,
        addressText: [f.address, f.municipality, f.district].filter(Boolean).join(', '),
        phone: f.phone,
        website: f.official_website,
        directionsUrl: buildDirectionsUrl({
          latitude: f.latitude,
          longitude: f.longitude,
          name: f.name,
          address: f.address,
          municipality: f.municipality,
          countryCode: f.country_code,
          origin: userLocation,
        }),
        slug: f.slug,
        isEmergency: f.emergency_services_verified,
        isVerified: f.verification_status === 'verified',
        openingHours: null,
        speciality: f.specializations.slice(0, 2).join(', ') || null,
        isIncomplete: false,
        osmPermalink: null,
      }));

    const osmItems: UnifiedMarkerItem[] = osmFacilities
      .filter((o) => isValidCoordinate(o.latitude, o.longitude))
      .map((o) => ({
        kind: 'osm',
        id: o.id,
        name: o.displayName,
        typeLabel: language === 'ne' ? o.facilityTypeLabelNe : o.facilityTypeLabel,
        lat: o.latitude,
        lng: o.longitude,
        distanceKm: o.distanceKm,
        addressText: o.address ?? '',
        phone: o.phone,
        website: o.website,
        directionsUrl: buildDirectionsUrl({
          latitude: o.latitude,
          longitude: o.longitude,
          name: o.displayName,
          address: o.address,
          origin: userLocation,
        }),
        category: o.category,
        isEmergency: o.emergencyYes,
        openingHours: o.openingHours,
        speciality: o.speciality,
        isIncomplete: o.isIncomplete,
        osmPermalink: o.osmPermalink,
      }));

    return [...supaItems, ...osmItems];
  }, [facilities, osmFacilities, userLocation, language]);

  const initialCenter = useMemo<[number, number]>(() => {
    if (userLocation && isValidCoordinate(userLocation.lat, userLocation.lng)) {
      return [userLocation.lat, userLocation.lng];
    }
    if (unifiedMarkers.length > 0) {
      return [unifiedMarkers[0].lat, unifiedMarkers[0].lng];
    }
    return [NEPAL_DEFAULT_CENTER.lat, NEPAL_DEFAULT_CENTER.lng];
  }, [userLocation, unifiedMarkers]);

  const initialZoom = useMemo(() => {
    if (defaultZoom) return defaultZoom;
    if (userLocation) return 12;
    if (unifiedMarkers.length === 1) return 14;
    if (unifiedMarkers.length > 1) return 10;
    return NEPAL_DEFAULT_ZOOM;
  }, [defaultZoom, userLocation, unifiedMarkers.length]);

  // 1. Mount single Leaflet map instance + ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: initialCenter,
      zoom: initialZoom,
      minZoom: 2,
      maxZoom: 19,
      zoomControl: true,
      attributionControl: false,
    });

    L.control.attribution({ prefix: false }).addTo(map);
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

    mapRef.current = map;

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (mapRef.current !== map) return;
            try {
              map.invalidateSize({ animate: false });
            } catch {
              // ignore resize ticks during unmount
            }
          })
        : null;
    resizeObserver?.observe(el);

    const frameId = window.requestAnimationFrame(() => {
      if (mapRef.current !== map) return;
      try {
        map.invalidateSize({ animate: false });
      } catch {
        // ignore if already removed
      }
    });

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver?.disconnect();
      safeRemoveLayer(map, baseLayerRef.current);
      safeRemoveLayer(map, markerLayerRef.current);
      safeRemoveLayer(map, userLayerRef.current);
      baseLayerRef.current = null;
      markerLayerRef.current = null;
      userLayerRef.current = null;
      markersByIdRef.current.clear();
      markerMetaByIdRef.current.clear();
      mapRef.current = null;
      try {
        map.remove();
      } catch {
        // ignore teardown errors
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Attach or swap OpenFreeMap / configurable raster base layer safely (with free OSM raster fallback if WebGL is unavailable)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    let active = true;
    let glMapRef: {
      on?: (event: string, fn: () => void) => void;
      off?: (event: string, fn: () => void) => void;
    } | null = null;
    let onGlError: (() => void) | null = null;

    setTileWarning(false);

    if (baseLayerRef.current) {
      safeRemoveLayer(map, baseLayerRef.current);
      baseLayerRef.current = null;
    }

    const cfg = getMapConfig();

    const attachRasterFallback = (tileUrl: string, attribution: string) => {
      if (!active || mapRef.current !== map) return;
      if (baseLayerRef.current) {
        safeRemoveLayer(map, baseLayerRef.current);
        baseLayerRef.current = null;
      }
      let tileErrorCount = 0;
      const tileLayer = L.tileLayer(tileUrl, {
        attribution,
        maxZoom: 19,
      });
      tileLayer.on('tileerror', () => {
        if (!active) return;
        tileErrorCount += 1;
        if (tileErrorCount >= 4) {
          setTileWarning(true);
        }
      });
      tileLayer.on('load', () => {
        if (!active) return;
        tileErrorCount = 0;
        setTileWarning(false);
      });
      tileLayer.addTo(map);
      baseLayerRef.current = tileLayer;
    };

    if (cfg.provider === 'raster' && cfg.rasterTileUrl) {
      attachRasterFallback(cfg.rasterTileUrl, cfg.rasterAttribution);
      return () => {
        active = false;
      };
    }

    if (!supportsWebGL()) {
      attachRasterFallback(cfg.fallbackRasterTileUrl, cfg.rasterAttribution);
      return () => {
        active = false;
      };
    }

    let switchedToFallback = false;
    const switchOnceToRaster = () => {
      if (!active || switchedToFallback || mapRef.current !== map) return;
      switchedToFallback = true;
      if (glMapRef && onGlError) {
        try {
          glMapRef.off?.('error', onGlError);
        } catch {
          // ignore
        }
      }
      attachRasterFallback(cfg.fallbackRasterTileUrl, cfg.rasterAttribution);
    };

    try {
      const styleUrl = cfg.openFreeMapLightStyleUrl;
      const glLayer = maplibreGL({
        style: styleUrl,
        attributionControl: false,
      });
      guardMaplibreLayer(glLayer);
      glLayer.addTo(map);
      baseLayerRef.current = glLayer;

      // Ensure explicit OpenFreeMap + OpenStreetMap attribution is present
      const attribControl = (map as unknown as { attributionControl?: L.Control.Attribution }).attributionControl;
      if (attribControl) {
        attribControl.setPrefix(false);
        attribControl.addAttribution(cfg.openFreeMapAttribution);
      }

      const glMap = glLayer.getMaplibreMap?.();
      if (glMap) {
        glMapRef = glMap;
        onGlError = () => {
          switchOnceToRaster();
        };
        glMap.on('error', onGlError);
      }
    } catch {
      switchOnceToRaster();
    }

    return () => {
      active = false;
      if (glMapRef && onGlError) {
        try {
          glMapRef.off?.('error', onGlError);
        } catch {
          // ignore
        }
      }
      if (baseLayerRef.current && mapRef.current === map) {
        safeRemoveLayer(map, baseLayerRef.current);
        baseLayerRef.current = null;
      }
    };
  }, [tileRetryNonce]);

  const buildMarkerIcon = (item: UnifiedMarkerItem, isSelected: boolean): L.DivIcon => {
    if (item.kind === 'supabase') {
      return createPinIcon({
        bg: item.isEmergency ? '#b91c1c' : item.isVerified ? '#0369a1' : '#475569',
        border: '#ffffff',
        glyph: item.isEmergency ? '!' : item.isVerified ? '✓' : 'H',
        selected: isSelected,
      });
    }
    const osmStyle =
      item.category === 'hospital'
        ? { bg: '#1d4ed8', glyph: 'H' }
        : item.category === 'clinic'
          ? { bg: '#0f766e', glyph: '+' }
          : item.category === 'doctor'
            ? { bg: '#b45309', glyph: 'Dr' }
            : { bg: '#475569', glyph: '•' };
    return createPinIcon({
      bg: osmStyle.bg,
      border: '#e2e8f0',
      glyph: osmStyle.glyph,
      selected: isSelected,
      dashed: true,
    });
  };

  // 3. Render user temporary location + facility markers (with MarkerCluster for > 15 markers)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (markerLayerRef.current) {
      map.removeLayer(markerLayerRef.current);
      markerLayerRef.current = null;
    }
    if (userLayerRef.current) {
      map.removeLayer(userLayerRef.current);
      userLayerRef.current = null;
    }
    markersByIdRef.current.clear();
    markerMetaByIdRef.current.clear();

    if (userLocation && isValidCoordinate(userLocation.lat, userLocation.lng)) {
      const userGroup = L.layerGroup();
      const userMarker = L.marker([userLocation.lat, userLocation.lng], {
        icon: createUserLocationIcon(),
        title: p3.directory.locationActiveLabel,
        zIndexOffset: 900,
      });
      const userPopupEl = document.createElement('div');
      userPopupEl.className = 'text-xs font-semibold text-teal-800';
      userPopupEl.textContent = p3.directory.locationActiveLabel;
      userMarker.bindPopup(userPopupEl);
      userMarker.addTo(userGroup);
      userGroup.addTo(map);
      userLayerRef.current = userGroup;
    }

    const useCluster = unifiedMarkers.length > 15;
    const containerGroup: L.LayerGroup | LeafletClusterGroup = useCluster
      ? (new RawMarkerClusterGroup({
          chunkedLoading: true,
          maxClusterRadius: 48,
          showCoverageOnHover: false,
          spiderfyOnMaxZoom: true,
          animate: !prefersReducedMotion,
        }) as unknown as LeafletClusterGroup)
      : L.layerGroup();

    const popupLabels = {
      sourceDirectoryBadge: p3.directory.sourceDirectoryBadge,
      sourceOsmBadge: p3.directory.sourceOsmBadge,
      viewDetails: p3.directory.viewDetails,
      directions: p3.directory.directions,
      callFacility: p3.directory.callFacility,
      osmIncompleteBadge: p3.directory.osmIncompleteBadge,
      osmOpeningHoursLabel: p3.directory.osmOpeningHoursLabel,
      osmViewRecordLink: p3.directory.osmViewRecordLink,
      distanceAwaySuffix: p3.directory.distanceAwaySuffix,
    };

    for (const item of unifiedMarkers) {
      const isSelected = selectedId === item.id;
      const marker = L.marker([item.lat, item.lng], {
        icon: buildMarkerIcon(item, isSelected),
        title: `${item.name} (${item.typeLabel})`,
        keyboard: true,
        zIndexOffset: isSelected ? 800 : item.kind === 'supabase' ? 200 : item.category === 'hospital' ? 120 : 60,
      });

      marker.bindPopup(
        () =>
          buildPopupElement(item, popupLabels, (slug) => {
            navigateRef.current(`/hospitals/${slug}`);
          }),
        { maxWidth: 280 }
      );

      marker.on('click', () => {
        setInternalSelectedId(item.id);
        onSelectRef.current?.(item.id);
      });

      markersByIdRef.current.set(item.id, marker);
      markerMetaByIdRef.current.set(item.id, item);
      marker.addTo(containerGroup);
    }

    prevSelectedIdRef.current = selectedId;
    containerGroup.addTo(map);
    markerLayerRef.current = containerGroup;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unifiedMarkers, userLocation, p3]);

  // 4. Update selected marker icon & open popup cleanly WITHOUT recreating the marker layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const prevId = prevSelectedIdRef.current;
    if (prevId && prevId !== selectedId) {
      const prevMarker = markersByIdRef.current.get(prevId);
      const prevMeta = markerMetaByIdRef.current.get(prevId);
      if (prevMarker && prevMeta) {
        prevMarker.setIcon(buildMarkerIcon(prevMeta, false));
        prevMarker.setZIndexOffset(
          prevMeta.kind === 'supabase' ? 200 : prevMeta.category === 'hospital' ? 120 : 60
        );
      }
    }

    prevSelectedIdRef.current = selectedId;
    if (!selectedId) return;

    const marker = markersByIdRef.current.get(selectedId);
    const meta = markerMetaByIdRef.current.get(selectedId);
    if (!marker || !meta) return;

    marker.setIcon(buildMarkerIcon(meta, true));
    marker.setZIndexOffset(800);

    const group = markerLayerRef.current;
    let active = true;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    try {
      if (group && 'zoomToShowLayer' in group && typeof group.zoomToShowLayer === 'function') {
        group.zoomToShowLayer(marker, () => {
          if (!active || mapRef.current !== map) return;
          try {
            marker.openPopup();
          } catch {
            // ignore if marker was removed mid-animation
          }
        });
      } else {
        map.panTo(marker.getLatLng(), { animate: !prefersReducedMotion });
        marker.openPopup();
      }
    } catch {
      // ignore if marker/cluster transitioned during update
    }

    return () => {
      active = false;
    };
  }, [selectedId]);

  // 5. Adjust viewport when user location arrives or marker set changes meaningfully (never locking pan/zoom)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const firstId = unifiedMarkers[0]?.id ?? '';
    const lastId = unifiedMarkers[unifiedMarkers.length - 1]?.id ?? '';
    const viewportKey = `${userLocation ? `${userLocation.lat.toFixed(3)},${userLocation.lng.toFixed(3)}` : 'none'}::${unifiedMarkers.length}::${firstId}::${lastId}`;
    if (viewportKey === lastViewportKeyRef.current) return;
    lastViewportKeyRef.current = viewportKey;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    try {
      if (userLocation && isValidCoordinate(userLocation.lat, userLocation.lng)) {
        const nearestMarkers = unifiedMarkers.slice(0, 12);
        if (nearestMarkers.length > 0) {
          const bounds = L.latLngBounds([[userLocation.lat, userLocation.lng]]);
          for (const m of nearestMarkers) {
            bounds.extend([m.lat, m.lng]);
          }
          map.fitBounds(bounds, {
            padding: [42, 42],
            maxZoom: 14,
            animate: !prefersReducedMotion,
          });
        } else {
          map.setView([userLocation.lat, userLocation.lng], 12, { animate: !prefersReducedMotion });
        }
        return;
      }

      if (unifiedMarkers.length === 1) {
        map.setView([unifiedMarkers[0].lat, unifiedMarkers[0].lng], defaultZoom ?? 14, {
          animate: !prefersReducedMotion,
        });
      } else if (unifiedMarkers.length > 1) {
        const bounds = L.latLngBounds(unifiedMarkers.map((m) => [m.lat, m.lng] as [number, number]));
        map.fitBounds(bounds, {
          padding: [36, 36],
          maxZoom: 14,
          animate: !prefersReducedMotion,
        });
      }
    } catch {
      // ignore if map container was hidden or torn down before viewport sync
    }
  }, [userLocation, unifiedMarkers, defaultZoom]);

  const handleFitAll = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts: [number, number][] = unifiedMarkers.map((m) => [m.lat, m.lng]);
    if (userLocation && isValidCoordinate(userLocation.lat, userLocation.lng)) {
      pts.push([userLocation.lat, userLocation.lng]);
    }
    if (pts.length === 0) {
      map.setView([NEPAL_DEFAULT_CENTER.lat, NEPAL_DEFAULT_CENTER.lng], NEPAL_DEFAULT_ZOOM);
      return;
    }
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    map.fitBounds(L.latLngBounds(pts), {
      padding: [36, 36],
      maxZoom: 14,
      animate: !prefersReducedMotion,
    });
  };

  return (
    <div className="space-y-3">
      {tileWarning ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-xs sm:text-sm text-ink"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <span>{p3.directory.mapTileWarning}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setTileRetryNonce((n) => n + 1)}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{p3.directory.retryMapTiles}</span>
          </Button>
        </div>
      ) : null}

      <div
        className={`isolate relative z-0 w-full overflow-hidden rounded-xl border border-border bg-surface-subtle ${heightClass}`}
      >
        <div
          ref={containerRef}
          data-testid="leaflet-hospital-map"
          className="h-full w-full"
          aria-label="Interactive healthcare facilities map"
        />
        {unifiedMarkers.length > 1 ? (
          <div className="pointer-events-auto absolute right-3 top-3 z-[450]">
            <button
              type="button"
              onClick={handleFitAll}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-strong bg-canvas/95 px-2.5 py-1.5 text-xs font-semibold text-ink shadow-sm backdrop-blur hover:bg-surface cursor-pointer"
            >
              <Crosshair className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              <span>{p3.directory.mapFitBoundsButton}</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Legend & attribution strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-2.5 text-xs text-ink-secondary">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-full bg-[#b91c1c]" aria-hidden="true" />
            <span>{p3.directory.emergencyVerifiedBadge}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-full bg-[#0369a1]" aria-hidden="true" />
            <span>{p3.directory.sourceDirectoryBadge}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-full border border-dashed border-slate-300 bg-[#1d4ed8]" aria-hidden="true" />
            <span>OSM Hospital</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-full border border-dashed border-slate-300 bg-[#0f766e]" aria-hidden="true" />
            <span>OSM Clinic</span>
          </span>
          {userLocation ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-teal">
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Your location</span>
            </span>
          ) : null}
        </div>
        <span className="text-[11px] text-ink-muted">{p3.directory.mapAttributionNote}</span>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-ink-muted">
        <p className="flex items-start gap-1.5">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
          <span>{p3.directory.mapNonEmergencyNote}</span>
        </p>
        {unifiedMarkers.length === 0 ? (
          <p className="font-medium text-ink-secondary">{p3.directory.noCoordsOnMap}</p>
        ) : null}
      </div>

      {/* Keyboard-accessible summary of mappable markers when displaying a multi-facility directory */}
      {unifiedMarkers.length > 1 ? (
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="mb-2 text-xs font-semibold text-ink-secondary">
            {p3.directory.mapPinsListTitle} ({unifiedMarkers.length})
          </p>
          <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
            {unifiedMarkers.slice(0, 30).map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={selectedId === m.id}
                onClick={() => setSelectedId(m.id)}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-left text-xs transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 ${
                  selectedId === m.id
                    ? 'border-brand bg-brand-soft font-semibold text-brand-strong'
                    : 'border-border bg-canvas text-ink hover:bg-surface-subtle'
                }`}
              >
                <span className="truncate max-w-[200px]">{m.name}</span>
                <span className="text-ink-muted">· {m.typeLabel}</span>
                {typeof m.distanceKm === 'number' ? (
                  <span className="text-teal tabular-nums">({formatDistanceKm(m.distanceKm)})</span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default HospitalMap;
