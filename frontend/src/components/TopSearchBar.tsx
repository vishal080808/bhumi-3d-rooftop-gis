import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Compass,
  Download,
  KeyRound,
  MapPin,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { INDIA_CITY_PRESETS } from '../data/indiaCities';
import {
  geocodeAddressQuery,
  resolvePlaceLocation,
  searchIndiaPlaces,
  type PlaceSuggestion,
} from '../services/geocodingService';
import type { CityPreset, LatLng, SavedRoof } from '../types/gis';
import { exportRoofsAsCsv, exportRoofsAsGeoJson } from '../utils/exportRoofs';
import { formatAreaM2, formatAreaSqFt, parseCoordinateQuery } from '../utils/geodesy';

interface TopSearchBarProps {
  hasGoogleMaps: boolean;
  activeCityId: string | null;
  savedRoofs: SavedRoof[];
  onResetIndia: () => void;
  onSelectCity: (city: CityPreset) => void;
  onFlyToCoordinate: (coord: LatLng, label?: string) => void;
  onSelectSavedRoof: (roof: SavedRoof) => void;
  onDeleteSavedRoof: (id: string) => void;
  onOpenSetupModal: () => void;
}

export function TopSearchBar({
  hasGoogleMaps,
  activeCityId,
  savedRoofs,
  onResetIndia,
  onSelectCity,
  onFlyToCoordinate,
  onSelectSavedRoof,
  onDeleteSavedRoof,
  onOpenSetupModal,
}: TopSearchBarProps) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2 || parseCoordinateQuery(trimmed)) {
      setSuggestions([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      const res = await searchIndiaPlaces(trimmed, hasGoogleMaps);
      setSuggestions(res);
      setIsSearching(false);
      setShowDropdown(true);
    }, 260);

    return () => window.clearTimeout(timer);
  }, [query, hasGoogleMaps]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    const parsedCoord = parseCoordinateQuery(trimmed);
    if (parsedCoord) {
      setShowDropdown(false);
      onFlyToCoordinate(
        parsedCoord,
        `${parsedCoord.lat.toFixed(4)}, ${parsedCoord.lng.toFixed(4)}`
      );
      return;
    }

    if (suggestions.length > 0) {
      await handlePickSuggestion(suggestions[0]);
      return;
    }

    setIsSearching(true);
    const geocoded = await geocodeAddressQuery(trimmed, hasGoogleMaps);
    setIsSearching(false);
    if (geocoded) {
      setShowDropdown(false);
      onFlyToCoordinate(geocoded.location, geocoded.label);
    }
  };

  const handlePickSuggestion = async (suggestion: PlaceSuggestion) => {
    setQuery(suggestion.primaryText);
    setShowDropdown(false);
    const loc = await resolvePlaceLocation(suggestion, hasGoogleMaps);
    if (loc) {
      onFlyToCoordinate(
        loc,
        `${suggestion.primaryText}, ${suggestion.secondaryText}`
      );
    }
  };

  return (
    <header className="fixed top-4 left-4 right-4 z-30 flex flex-col gap-2 pointer-events-none">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* Brand Badge */}
        <button
          type="button"
          onClick={onResetIndia}
          title="Return to Pan-India Overview"
          className="pointer-events-auto gis-panel px-3 py-1.5 flex items-center gap-2.5 hover:border-[#FF6B2B] transition-colors cursor-pointer"
        >
          <span className="w-2 h-2 bg-[#FF6B2B] inline-block shrink-0" />
          <Compass className="w-3.5 h-3.5 text-[#F5F5F5]" strokeWidth={2} />
          <div className="text-left leading-none flex items-baseline gap-2">
            <span className="text-xs font-bold tracking-tight text-white uppercase">
              BHUMI 3D
            </span>
            <span className="text-[10px] font-mono-gis text-[#7A7A7A] uppercase">
              35MM GIS
            </span>
          </div>
        </button>

        {/* Center Search Input */}
        <div
          ref={searchBoxRef}
          className="pointer-events-auto relative flex-1 max-w-xl min-w-[260px]"
        >
          <form
            onSubmit={handleSearchSubmit}
            className="gis-panel px-3 py-1.5 flex items-center gap-2 focus-within:border-[#FF6B2B] transition-colors"
          >
            <Search className="w-3.5 h-3.5 text-[#8C8C8C] shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => suggestions.length > 0 && setShowDropdown(true)}
              placeholder="Search Indian city, address, or lat, lng (e.g. 12.9716, 77.5946)"
              className="w-full bg-transparent text-xs font-mono-gis text-[#F5F5F5] placeholder:text-[#666666] focus:outline-none"
            />
            {isSearching && (
              <span className="w-3 h-3 border border-[#FF6B2B] border-t-transparent animate-spin shrink-0" />
            )}
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSuggestions([]);
                  setShowDropdown(false);
                }}
                className="text-[#7A7A7A] hover:text-white p-0.5 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>

          {showDropdown && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 mt-1 gis-panel-elevated overflow-hidden divide-y divide-[#2A2A2A] z-40">
              {suggestions.map((s) => (
                <button
                  key={s.placeId}
                  type="button"
                  onClick={() => handlePickSuggestion(s)}
                  className="w-full px-3.5 py-2 text-left flex items-start gap-2.5 hover:bg-[#1E1E1E] transition-colors cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#FF6B2B] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#F5F5F5] truncate">
                      {s.primaryText}
                    </div>
                    <div className="text-[11px] font-mono-gis text-[#7A7A7A] truncate">
                      {s.secondaryText}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Controls: Saved Roofs + API Status */}
        <div className="pointer-events-auto flex items-center gap-1.5 relative">
          <button
            type="button"
            onClick={() => setShowSavedDrawer((v) => !v)}
            className={`gis-panel px-3 py-1.5 flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer ${
              showSavedDrawer
                ? 'border-[#FF6B2B] text-[#FF6B2B]'
                : 'text-[#D4D4D4] hover:border-[#525252]'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5 text-[#FF6B2B]" />
            <span>Saved</span>
            <span className="font-mono-gis text-[11px] text-[#FF6B2B] tabular-nums">
              [{savedRoofs.length}]
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSetupModal}
            className={`gis-panel px-3 py-1.5 flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer ${
              hasGoogleMaps
                ? 'text-[#F5F5F5] border-[#3E3E3E] hover:border-[#FF6B2B]'
                : 'text-[#D4D4D4] border-[#2A2A2A] hover:border-[#FF6B2B]'
            }`}
            title="Configure Google Maps & Solar API Key"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#FF6B2B]" />
            <span className="hidden sm:inline font-mono-gis text-[11px]">
              {hasGoogleMaps ? 'GOOGLE 3D' : 'PREVIEW · KEY'}
            </span>
          </button>

          {/* Compact Saved Roofs Popover */}
          {showSavedDrawer && (
            <div className="absolute right-0 top-10 w-80 max-w-[92vw] gis-panel-elevated p-3 z-50">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#2A2A2A]">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#F5F5F5]">
                  Saved Measurements ({savedRoofs.length})
                </div>
                <button
                  type="button"
                  onClick={() => setShowSavedDrawer(false)}
                  className="text-[#7A7A7A] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {savedRoofs.length === 0 ? (
                <div className="py-6 text-center text-xs font-mono-gis text-[#7A7A7A]">
                  Click any building or draw a roof polygon, then save it here to
                  export CSV or GeoJSON.
                </div>
              ) : (
                <>
                  <div className="max-h-60 overflow-y-auto gis-scroll divide-y divide-[#242424] pr-1">
                    {savedRoofs.map((roof) => (
                      <div
                        key={roof.id}
                        className="py-2 flex items-start justify-between gap-2 hover:bg-[#1C1C1C] px-1 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSavedRoof(roof);
                            setShowSavedDrawer(false);
                          }}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="text-xs font-semibold text-[#F5F5F5] truncate">
                            {roof.label}
                          </div>
                          <div className="text-[11px] font-mono-gis text-[#FF6B2B] tabular-nums mt-0.5">
                            {formatAreaM2(roof.areaSqM)} ·{' '}
                            {formatAreaSqFt(roof.areaSqFt)}
                          </div>
                          <div className="text-[10px] font-mono-gis text-[#7A7A7A] truncate mt-0.5">
                            {roof.address}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSavedRoof(roof.id)}
                          className="text-[#666666] hover:text-[#FF6B2B] p-1 cursor-pointer"
                          title="Remove saved roof"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="mt-2.5 pt-2.5 border-t border-[#2A2A2A] flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => exportRoofsAsCsv(savedRoofs)}
                      className="flex-1 bg-[#1A1A1A] hover:bg-[#222222] border border-[#333333] px-2.5 py-1.5 text-[11px] font-mono-gis text-[#F5F5F5] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-[#FF6B2B]" />
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => exportRoofsAsGeoJson(savedRoofs)}
                      className="flex-1 bg-[#1A1A1A] hover:bg-[#222222] border border-[#333333] px-2.5 py-1.5 text-[11px] font-mono-gis text-[#F5F5F5] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-[#FF6B2B]" />
                      GeoJSON
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Quick-Fly City Presets Strip */}
      <div className="flex items-center justify-center">
        <div className="pointer-events-auto gis-panel flex items-center divide-x divide-[#2A2A2A] overflow-x-auto max-w-full gis-scroll">
          {INDIA_CITY_PRESETS.map((city, idx) => {
            const active = activeCityId === city.id;
            return (
              <button
                key={city.id}
                type="button"
                onClick={() => onSelectCity(city)}
                className={`px-3 py-1 text-[11px] font-mono-gis whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#FF6B2B] text-[#121212] font-semibold'
                    : 'text-[#A3A3A3] hover:text-white hover:bg-[#1C1C1C]'
                }`}
              >
                <span className={active ? 'text-[#121212]/70' : 'text-[#555555]'}>
                  0{idx + 1}
                </span>
                <span>{city.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}
