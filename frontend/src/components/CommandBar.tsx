import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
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
import {
  formatAreaM2,
  formatAreaSqFt,
  parseCoordinateQuery,
} from '../utils/geodesy';

interface CommandBarProps {
  activeCityId: string | null;
  savedRoofs: SavedRoof[];
  hasGoogleKey: boolean;
  onResetHero: () => void;
  onSelectCity: (city: CityPreset) => void;
  onFlyToCoordinate: (coord: LatLng, label?: string) => void;
  onSelectSavedRoof: (roof: SavedRoof) => void;
  onDeleteSavedRoof: (id: string) => void;
  onOpenSetupModal: () => void;
}

export function CommandBar({
  activeCityId,
  savedRoofs,
  hasGoogleKey,
  onResetHero,
  onSelectCity,
  onFlyToCoordinate,
  onSelectSavedRoof,
  onDeleteSavedRoof,
  onOpenSetupModal,
}: CommandBarProps) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const skipNextAutocompleteRef = useRef(false);

  useEffect(() => {
    if (skipNextAutocompleteRef.current) {
      skipNextAutocompleteRef.current = false;
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2 || parseCoordinateQuery(trimmed)) {
      setSuggestions([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      const res = await searchIndiaPlaces(trimmed, false);
      setSuggestions(res);
      setIsSearching(false);
      setShowDropdown(true);
    }, 260);

    return () => window.clearTimeout(timer);
  }, [query]);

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

  const handlePickSuggestion = async (suggestion: PlaceSuggestion) => {
    skipNextAutocompleteRef.current = true;
    setQuery(suggestion.primaryText);
    setShowDropdown(false);
    const loc = await resolvePlaceLocation(suggestion, false);
    if (loc) {
      onFlyToCoordinate(
        loc,
        `${suggestion.primaryText}, ${suggestion.secondaryText}`
      );
    }
  };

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
    const geocoded = await geocodeAddressQuery(trimmed, false);
    setIsSearching(false);
    if (geocoded) {
      setShowDropdown(false);
      onFlyToCoordinate(geocoded.location, geocoded.label);
    }
  };

  return (
    <header className="fixed top-3 left-3 right-3 z-30 flex flex-col gap-1.5 pointer-events-none">
      {/* Primary Command Bar */}
      <div className="pointer-events-auto cad-panel flex flex-wrap items-stretch justify-between">
        {/* Brand Block */}
        <button
          type="button"
          onClick={onResetHero}
          className="px-3.5 py-2 flex items-center gap-2.5 border-r border-[#26292E] hover:bg-[#171B21] transition-colors cursor-pointer shrink-0"
          title="Toggle Command Hero"
        >
          <span className="w-2 h-2 bg-[#F59E0B] inline-block" />
          <div className="text-left leading-none flex items-baseline gap-2">
            <span className="font-display-cad text-xs font-bold tracking-wider text-[#F3F4F6] uppercase">
              BHUMI 3D
            </span>
            <span className="text-[10px] font-mono-gis text-[#7D8590] uppercase">
              CAD / GIS
            </span>
          </div>
        </button>

        {/* Geocoding Search Input */}
        <div
          ref={searchBoxRef}
          className="relative flex-1 min-w-[240px]"
        >
          <form
            onSubmit={handleSearchSubmit}
            className="h-full px-3 py-2 flex items-center gap-2 focus-within:bg-[#0B0D10]"
          >
            <Search className="w-3.5 h-3.5 text-[#7D8590] shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => suggestions.length > 0 && setShowDropdown(true)}
              placeholder="Search Indian apartment, building, or city..."
              className="w-full bg-transparent text-xs font-mono-gis text-[#F3F4F6] placeholder:text-[#7D8590] focus:outline-none"
            />
            {isSearching && (
              <span className="w-3 h-3 border border-[#F59E0B] border-t-transparent animate-spin shrink-0" />
            )}
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSuggestions([]);
                  setShowDropdown(false);
                }}
                className="text-[#7D8590] hover:text-[#F3F4F6] p-0.5 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>

          {showDropdown && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-px bg-[#111418] border border-[#26292E] divide-y divide-[#26292E] z-50">
              {suggestions.map((s) => (
                <button
                  key={s.placeId}
                  type="button"
                  onClick={() => handlePickSuggestion(s)}
                  className="w-full px-3.5 py-2 text-left flex items-start gap-2.5 hover:bg-[#191D24] transition-colors cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#F59E0B] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#F3F4F6] truncate">
                      {s.primaryText}
                    </div>
                    <div className="text-[10px] font-mono-gis text-[#7D8590] truncate">
                      {s.secondaryText}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Command Buttons */}
        <div className="flex items-stretch border-l border-[#26292E] relative shrink-0">
          <button
            type="button"
            onClick={() => setShowSavedDrawer((v) => !v)}
            className={`px-3 py-2 flex items-center gap-2 text-xs font-mono-gis transition-colors cursor-pointer ${
              showSavedDrawer
                ? 'bg-[#191D24] text-[#F59E0B]'
                : 'text-[#F3F4F6] hover:bg-[#171B21]'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span>SAVED</span>
            <span className="text-[#F59E0B] tabular-nums">
              [{savedRoofs.length}]
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSetupModal}
            className="px-3 py-2 border-l border-[#26292E] flex items-center gap-1.5 text-[11px] font-mono-gis text-[#7D8590] hover:text-[#F3F4F6] hover:bg-[#171B21] transition-colors cursor-pointer"
            title="Optional Google Solar / Static Satellite API Key"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span className="hidden sm:inline">
              {hasGoogleKey ? 'SOLAR KEY OK' : 'API KEY'}
            </span>
          </button>

          {showSavedDrawer && (
            <div className="absolute right-0 top-full mt-px w-80 max-w-[92vw] bg-[#111418] border border-[#26292E] p-3 z-50">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#26292E]">
                <span className="cad-header text-[10px] text-[#F3F4F6]">
                  SAVED MEASUREMENTS ({savedRoofs.length})
                </span>
                <button
                  type="button"
                  onClick={() => setShowSavedDrawer(false)}
                  className="text-[#7D8590] hover:text-[#F3F4F6] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {savedRoofs.length === 0 ? (
                <div className="py-5 text-center text-[11px] font-mono-gis text-[#7D8590]">
                  Select any building or draw a polygon, then save it here for
                  CSV/GeoJSON export.
                </div>
              ) : (
                <>
                  <div className="max-h-56 overflow-y-auto gis-scroll divide-y divide-[#26292E]">
                    {savedRoofs.map((roof) => (
                      <div
                        key={roof.id}
                        className="py-2 flex items-start justify-between gap-2 hover:bg-[#171B21] px-1"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSavedRoof(roof);
                            setShowSavedDrawer(false);
                          }}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="text-xs font-semibold text-[#F3F4F6] truncate">
                            {roof.label}
                          </div>
                          <div className="text-[11px] font-mono-gis text-[#F59E0B] tabular-nums mt-0.5">
                            {formatAreaM2(roof.areaSqM)} ·{' '}
                            {formatAreaSqFt(roof.areaSqFt)}
                          </div>
                          <div className="text-[10px] font-mono-gis text-[#7D8590] truncate">
                            {roof.address}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSavedRoof(roof.id)}
                          className="text-[#7D8590] hover:text-[#F59E0B] p-1 cursor-pointer"
                          title="Remove saved roof"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="mt-2 pt-2 border-t border-[#26292E] grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => exportRoofsAsCsv(savedRoofs)}
                      className="bg-[#0B0D10] hover:bg-[#191D24] border border-[#26292E] py-1.5 text-[11px] font-mono-gis text-[#F3F4F6] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-[#F59E0B]" />
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => exportRoofsAsGeoJson(savedRoofs)}
                      className="bg-[#0B0D10] hover:bg-[#191D24] border border-[#26292E] py-1.5 text-[11px] font-mono-gis text-[#F3F4F6] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-[#F59E0B]" />
                      GeoJSON
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* City Preset Hairline Strip */}
      <div className="flex items-center justify-start">
        <div className="pointer-events-auto cad-panel flex items-center divide-x divide-[#26292E] overflow-x-auto max-w-full gis-scroll">
          {INDIA_CITY_PRESETS.map((city, idx) => {
            const active = activeCityId === city.id;
            return (
              <button
                key={city.id}
                type="button"
                onClick={() => onSelectCity(city)}
                className={`px-3 py-1 text-[11px] font-mono-gis whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#F59E0B] text-[#0B0D10] font-bold'
                    : 'text-[#7D8590] hover:text-[#F3F4F6] hover:bg-[#171B21]'
                }`}
              >
                <span className={active ? 'text-[#0B0D10]/75' : 'text-[#525862]'}>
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
