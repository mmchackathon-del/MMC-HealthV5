export type MapTileProviderKind = 'openfreemap' | 'raster';

function readViteEnv(key: string): string {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return (metaEnv?.[key] ?? '').trim();
}

export interface MapProviderConfig {
  provider: MapTileProviderKind;
  openFreeMapLightStyleUrl: string;
  rasterTileUrl: string;
  fallbackRasterTileUrl: string;
  rasterAttribution: string;
  openFreeMapAttribution: string;
  overpassApiUrl: string;
  nearbyApiPath: string;
}

export const DEFAULT_OPENFREEMAP_LIGHT_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
export const DEFAULT_OSM_RASTER_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const DEFAULT_OVERPASS_API_URL = 'https://overpass-api.de/api/interpreter';
export const DEFAULT_NEARBY_API_PATH = '/api/hospitals/nearby';

/**
 * Runtime-configurable map tile and Overpass API configuration.
 * Zero paid API keys required. Providers can be swapped via VITE_MAP_* env vars
 * without modifying map rendering components.
 */
export function getMapConfig(): MapProviderConfig {
  const rawProvider = readViteEnv('VITE_MAP_TILE_PROVIDER').toLowerCase();
  const rasterTileUrl = readViteEnv('VITE_MAP_RASTER_TILE_URL');
  const provider: MapTileProviderKind =
    rawProvider === 'raster' && rasterTileUrl ? 'raster' : 'openfreemap';

  const openFreeMapLightStyleUrl =
    readViteEnv('VITE_MAP_STYLE_URL') || DEFAULT_OPENFREEMAP_LIGHT_STYLE;

  const overpassApiUrl = readViteEnv('VITE_OVERPASS_API_URL') || DEFAULT_OVERPASS_API_URL;
  const fallbackRasterTileUrl = rasterTileUrl || DEFAULT_OSM_RASTER_TILE_URL;

  return {
    provider,
    openFreeMapLightStyleUrl,
    rasterTileUrl,
    fallbackRasterTileUrl,
    rasterAttribution:
      readViteEnv('VITE_MAP_RASTER_ATTRIBUTION') ||
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    openFreeMapAttribution:
      '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    overpassApiUrl,
    nearbyApiPath: DEFAULT_NEARBY_API_PATH,
  };
}
