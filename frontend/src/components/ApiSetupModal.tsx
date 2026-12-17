import { useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Sparkles, X } from 'lucide-react';

interface ApiSetupModalProps {
  isOpen: boolean;
  currentApiKey: string;
  currentMapId: string;
  googleLoadError: string | null;
  hasGoogleMaps: boolean;
  onApplyKey: (apiKey: string, mapId: string) => void;
  onClose: () => void;
}

export function ApiSetupModal({
  isOpen,
  currentApiKey,
  currentMapId,
  googleLoadError,
  hasGoogleMaps,
  onApplyKey,
  onClose,
}: ApiSetupModalProps) {
  const [keyInput, setKeyInput] = useState(currentApiKey);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onApplyKey(keyInput.trim(), currentMapId);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0D10]/85">
      <div className="w-full max-w-lg cad-panel p-6 text-[#F3F4F6] relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 p-1.5 text-[#7D8590] hover:text-[#F3F4F6] cursor-pointer"
          aria-label="Close setup modal"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3 pb-3 border-b border-[#26292E]">
          <div className="w-9 h-9 bg-[#0B0D10] border border-[#F59E0B] flex items-center justify-center">
            <KeyRound className="w-4 h-4 text-[#F59E0B]" />
          </div>
          <div>
            <h2 className="cad-header text-sm font-bold text-[#F3F4F6]">
              OPTIONAL GOOGLE SOLAR / STATIC SATELLITE KEY
            </h2>
            <p className="text-xs font-mono-gis text-[#7D8590]">
              3D Vector Map & Geocoding work out of the box without a key.
            </p>
          </div>
        </div>

        {googleLoadError && (
          <div className="mt-3 bg-[#0B0D10] border border-[#F59E0B] p-3 flex items-start gap-2.5 text-xs text-[#F3F4F6]">
            <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold font-mono-gis text-[#F59E0B]">API NOTICE</div>
              <div className="text-[#7D8590] mt-0.5">{googleLoadError}</div>
            </div>
          </div>
        )}

        <div className="mt-3 bg-[#0B0D10] border border-[#26292E] p-3.5 space-y-2 text-xs">
          <div className="cad-header text-[10px] text-[#7D8590]">
            OPTIONAL GOOGLE CLOUD APIS
          </div>
          <ul className="space-y-1.5 text-[#D1D5DB]">
            {[
              ['Solar API', 'Roof segments, pitch, azimuth & solar irradiance'],
              ['Maps Static API', 'Optional satellite snapshot inside 2D CAD pane'],
            ].map(([name, desc]) => (
              <li key={name} className="flex items-start gap-2">
                <CheckCircle2
                  className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                    hasGoogleMaps ? 'text-[#F59E0B]' : 'text-[#525862]'
                  }`}
                />
                <span>
                  <strong className="text-[#F3F4F6]">{name}</strong> — {desc}
                </span>
              </li>
            ))}
          </ul>

          <div className="pt-2 border-t border-[#26292E] text-[11px] font-mono-gis text-[#7D8590]">
            Or set{' '}
            <code className="px-1 py-0.5 bg-[#111418] text-[#F59E0B]">
              VITE_GOOGLE_MAPS_API_KEY
            </code>{' '}
            in <code className="text-[#F3F4F6]">.env</code>.
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label className="block text-[11px] font-mono-gis text-[#7D8590] mb-1">
              Google API Key (optional)
            </label>
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="AIzaSy..."
              className="w-full bg-[#0B0D10] border border-[#26292E] focus:border-[#F59E0B] px-3 py-2 text-xs font-mono-gis text-[#F3F4F6] focus:outline-none"
            />
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="bg-[#0B0D10] hover:bg-[#191D24] border border-[#26292E] px-3.5 py-2 text-xs font-mono-gis text-[#F3F4F6] flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>CLOSE</span>
            </button>
            <button
              type="submit"
              className="bg-[#F59E0B] hover:bg-[#fbbf24] px-4 py-2 text-xs font-mono-gis font-bold text-[#0B0D10] cursor-pointer"
            >
              APPLY KEY
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
