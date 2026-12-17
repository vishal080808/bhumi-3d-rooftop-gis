import type { LatLng } from '../types/gis';

export interface PlaceSuggestion {
  placeId: string;
  primaryText: string;
  secondaryText: string;
  location?: LatLng;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    suburb?: string;
    district?: string;
    city?: string;
    state?: string;
    country?: string;
    countrycode?: string;
    osm_value?: string;
  };
}

/**
 * Autocomplete search restricted to India using Photon (Komoot/OSM) with
 * Nominatim fallback, returning real coordinates for apartments, buildings, and cities.
 */
export async function searchIndiaPlaces(
  query: string,
  hasGoogleMaps: boolean
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  // 1. Photon geocoder (fast, CORS-enabled, India-biased)
  try {
    const photonUrl = new URL('https://photon.komoot.io/api/');
    photonUrl.searchParams.set('q', trimmed);
    photonUrl.searchParams.set('lat', '20.5937');
    photonUrl.searchParams.set('lon', '78.9629');
    photonUrl.searchParams.set('limit', '10');
    photonUrl.searchParams.set('lang', 'en');

    const res = await fetch(photonUrl.toString(), {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const json = (await res.json()) as { features?: PhotonFeature[] };
      const indiaFeatures = (json.features ?? []).filter((f) => {
        const cc = f.properties?.countrycode?.toUpperCase();
        const coords = f.geometry?.coordinates;
        if (cc === 'IN') return true;
        if (!coords) return false;
        const [lng, lat] = coords;
        return lat >= 6.5 && lat <= 37.5 && lng >= 68.0 && lng <= 97.6;
      });

      if (indiaFeatures.length > 0) {
        return indiaFeatures.slice(0, 6).map((f, idx) => {
          const p = f.properties ?? {};
          const coords = f.geometry?.coordinates ?? [77.5946, 12.9716];
          const primary =
            p.name ||
            [p.housenumber, p.street].filter(Boolean).join(' ') ||
            p.city ||
            trimmed;
          const secondary = [p.suburb || p.district, p.city, p.state]
            .filter(Boolean)
            .filter((v, i, arr) => arr.indexOf(v) === i && v !== primary)
            .join(', ');

          return {
            placeId: `photon-${p.osm_id ?? idx}-${coords[0].toFixed(4)}`,
            primaryText: primary,
            secondaryText: secondary || 'India',
            location: {
              lat: coords[1],
              lng: coords[0],
            },
          };
        });
      }
    }
  } catch {
    // Fall through to Nominatim
  }

  // 2. Google Places fallback if loaded
  if (hasGoogleMaps && window.google?.maps?.places?.AutocompleteService) {
    try {
      const service = new window.google.maps.places.AutocompleteService();
      const predictions = await new Promise<
        google.maps.places.AutocompletePrediction[]
      >((resolve, reject) => {
        service.getPlacePredictions(
          {
            input: trimmed,
            componentRestrictions: { country: 'in' },
          },
          (results, status) => {
            if (
              status === window.google.maps.places.PlacesServiceStatus.OK &&
              results
            ) {
              resolve(results);
            } else if (
              status ===
              window.google.maps.places.PlacesServiceStatus.ZERO_RESULTS
            ) {
              resolve([]);
            } else {
              reject(new Error(`Places status: ${status}`));
            }
          }
        );
      });

      return predictions.slice(0, 6).map((p) => ({
        placeId: p.place_id,
        primaryText: p.structured_formatting?.main_text || p.description,
        secondaryText: p.structured_formatting?.secondary_text || 'India',
      }));
    } catch {
      // Fall through to Nominatim
    }
  }

  // 3. OpenStreetMap Nominatim India fallback
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&limit=6&q=${encodeURIComponent(trimmed)}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      place_id: number;
      display_name: string;
      lat: string;
      lon: string;
    }>;

    return data.map((item) => {
      const parts = item.display_name.split(',');
      return {
        placeId: `nom-${item.place_id}`,
        primaryText: parts[0]?.trim() || item.display_name,
        secondaryText: parts.slice(1, 4).join(',').trim() || 'India',
        location: {
          lat: parseFloat(item.lat),
          lng: parseFloat(item.lon),
        },
      };
    });
  } catch {
    return [];
  }
}

export async function resolvePlaceLocation(
  suggestion: PlaceSuggestion,
  hasGoogleMaps: boolean
): Promise<LatLng | null> {
  if (suggestion.location) return suggestion.location;

  if (hasGoogleMaps && window.google?.maps?.Geocoder) {
    try {
      const geocoder = new window.google.maps.Geocoder();
      const res = await geocoder.geocode({ placeId: suggestion.placeId });
      const loc = res.results?.[0]?.geometry?.location;
      if (loc) {
        return { lat: loc.lat(), lng: loc.lng() };
      }
    } catch {
      // ignore
    }
  }

  return null;
}

export async function geocodeAddressQuery(
  query: string,
  hasGoogleMaps: boolean
): Promise<{ location: LatLng; label: string } | null> {
  const suggestions = await searchIndiaPlaces(query, hasGoogleMaps);
  if (suggestions[0]?.location) {
    return {
      location: suggestions[0].location,
      label: `${suggestions[0].primaryText}, ${suggestions[0].secondaryText}`,
    };
  }

  if (hasGoogleMaps && window.google?.maps?.Geocoder) {
    try {
      const geocoder = new window.google.maps.Geocoder();
      const res = await geocoder.geocode({
        address: query,
        componentRestrictions: { country: 'IN' },
      });
      const first = res.results?.[0];
      if (first?.geometry?.location) {
        return {
          location: {
            lat: first.geometry.location.lat(),
            lng: first.geometry.location.lng(),
          },
          label: first.formatted_address,
        };
      }
    } catch {
      // ignore
    }
  }

  return null;
}

export async function reverseGeocodeCoordinate(
  coord: LatLng,
  hasGoogleMaps: boolean
): Promise<string> {
  if (hasGoogleMaps && window.google?.maps?.Geocoder) {
    try {
      const geocoder = new window.google.maps.Geocoder();
      const res = await geocoder.geocode({ location: coord });
      const formatted = res.results?.[0]?.formatted_address;
      if (formatted) return formatted;
    } catch {
      // fall through
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${coord.lat.toFixed(6)}&lon=${coord.lng.toFixed(6)}&zoom=18`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const data = (await res.json()) as { display_name?: string };
      if (data.display_name) {
        return data.display_name;
      }
    }
  } catch {
    // ignore
  }

  return `${coord.lat.toFixed(5)}° N, ${coord.lng.toFixed(5)}° E`;
}
