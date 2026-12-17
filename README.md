# BHUMI 3D — India 3D Urban Building & Solar Rooftop Explorer

**Live Website:** https://vishal080808.github.io/bhumi-3d-rooftop-gis/

Interactive 3D architectural GIS & rooftop solar engineering studio for India, organized into `frontend/`, `backend/`, and `env/`.

## Structure

- **`frontend/`** — React 19 + TypeScript + Vite + Tailwind CSS + MapLibre/deck.gl/Google Maps 3D rooftop explorer & Solar CAD Studio (`SolarStudioView`).
- **`backend/`** — Node HTTP tariff proxy (`GET/POST /api/tariff`) that reverse-geocodes building coordinates (`lat, lng`) to Indian state/city and fetches per-unit electricity rates from the India Energy Atlas API (`https://api.energymap.in`) using `ATLAS_API_KEY` in the `X-API-Key` header.
- **`env/`** — Environment configuration templates (`.env.example`). Copy `env/.env.example` to `env/.env` and add your API keys locally (never commit `env/.env`).

## Quick Start

1. Copy environment template:
   ```bash
   cp env/.env.example env/.env
   ```
   Fill in `VITE_GOOGLE_MAPS_API_KEY` and `ATLAS_API_KEY` inside `env/.env`.

2. Install frontend dependencies & run:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
   The frontend opens at `http://localhost:5173` (with `/api/tariff` automatically wired in Vite dev/preview middleware).

3. Optional standalone backend server (`port 3001`):
   ```bash
   cd backend
   npm start
   ```
