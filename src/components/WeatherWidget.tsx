import React, { useCallback, useEffect, useState } from 'react';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';
import {
  LocalWeatherData,
  WeatherIconKind,
  fetchLocalWeather,
} from '../utils/weather';

interface WeatherWidgetProps {
  lat: number;
  lng: number;
  locationName: string;
}

const REFRESH_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

function renderWeatherIcon(kind: WeatherIconKind) {
  const cls = 'w-6 h-6 shrink-0';
  switch (kind) {
    case 'sun':
      return <Sun className={`${cls} text-amber-300`} />;
    case 'moon':
      return <Moon className={`${cls} text-amber-200`} />;
    case 'cloud-sun':
      return <CloudSun className={`${cls} text-amber-200`} />;
    case 'fog':
      return <CloudFog className={`${cls} text-stone-300`} />;
    case 'drizzle':
      return <CloudDrizzle className={`${cls} text-sky-300`} />;
    case 'rain':
      return <CloudRain className={`${cls} text-sky-300`} />;
    case 'storm':
      return <CloudLightning className={`${cls} text-amber-300`} />;
    case 'cloud':
    default:
      return <Cloud className={`${cls} text-stone-200`} />;
  }
}

export const WeatherWidget: React.FC<WeatherWidgetProps> = ({
  lat,
  lng,
  locationName,
}) => {
  const [weather, setWeather] = useState<LocalWeatherData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const loadWeather = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setError(false);
        const data = await fetchLocalWeather(lat, lng, signal);
        setWeather(data);
        setLoading(false);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(true);
        setLoading(false);
      }
    },
    [lat, lng]
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    loadWeather(controller.signal);

    const timer = window.setInterval(() => {
      loadWeather();
    }, REFRESH_INTERVAL_MS);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [loadWeather]);

  const shortCity = locationName.split(',')[0]?.trim() || 'Cuaca Lokal';

  if (loading && !weather) {
    return (
      <div
        aria-label="Memuat cuaca lokal"
        className="flex items-center gap-3 px-3.5 py-2 rounded-lg bg-black/55 backdrop-blur-md border border-white/15 text-white"
      >
        <div className="w-6 h-6 rounded bg-white/15 animate-pulse" />
        <div className="space-y-1.5">
          <div className="w-24 h-3.5 rounded bg-white/15 animate-pulse" />
          <div className="w-32 h-2.5 rounded bg-white/10 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error && !weather) {
    return (
      <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-black/55 backdrop-blur-md border border-white/15 text-stone-300 text-xs">
        <span>Cuaca tidak tersedia</span>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            loadWeather();
          }}
          aria-label="Muat ulang cuaca"
          className="p-1 rounded hover:bg-white/15 text-amber-300 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  if (!weather) return null;

  return (
    <div
      aria-label={`Cuaca ${shortCity}: ${weather.temperature} derajat Celsius, ${weather.conditionLabel}`}
      className="flex items-center gap-3 px-3.5 py-2 rounded-lg bg-black/55 backdrop-blur-md border border-white/15 text-white shadow-sm"
    >
      {renderWeatherIcon(weather.iconKind)}

      <div className="flex items-baseline gap-2">
        <span className="tabular-clock text-xl sm:text-2xl font-bold leading-none text-white">
          {weather.temperature}°C
        </span>
      </div>

      <div className="h-7 w-px bg-white/15 hidden sm:block" aria-hidden="true" />

      <div className="hidden sm:flex flex-col leading-tight min-w-0">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-100">
          <span className="truncate max-w-[130px]">{weather.conditionLabel}</span>
          <span aria-hidden="true" className="text-white/40">
            ·
          </span>
          <span className="text-amber-200/90 truncate max-w-[120px]">{shortCity}</span>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-stone-300/85 tabular-clock mt-0.5">
          <span>
            {weather.tempMin}°–{weather.tempMax}°
          </span>
          <span aria-hidden="true" className="text-white/35">
            ·
          </span>
          <span>Lembap {weather.humidity}%</span>
          <span aria-hidden="true" className="text-white/35">
            ·
          </span>
          <span>Angin {weather.windSpeed} km/j</span>
        </div>
      </div>
    </div>
  );
};
