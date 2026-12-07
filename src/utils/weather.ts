import { buildQueryString, fetchExternalJson } from './externalFetch';

export type WeatherIconKind =
  | 'sun'
  | 'moon'
  | 'cloud-sun'
  | 'cloud'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'storm';

export interface LocalWeatherData {
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  windSpeed: number;
  tempMax: number;
  tempMin: number;
  isDay: boolean;
  weatherCode: number;
  conditionLabel: string;
  iconKind: WeatherIconKind;
  updatedAt: Date;
}

export function interpretWmoCode(
  code: number,
  isDay: boolean
): { label: string; iconKind: WeatherIconKind } {
  if (code === 0) {
    return { label: isDay ? 'Cerah' : 'Cerah Malam', iconKind: isDay ? 'sun' : 'moon' };
  }
  if (code === 1 || code === 2) {
    return { label: 'Cerah Berawan', iconKind: isDay ? 'cloud-sun' : 'cloud' };
  }
  if (code === 3) {
    return { label: 'Berawan', iconKind: 'cloud' };
  }
  if (code === 45 || code === 48) {
    return { label: 'Berkabut', iconKind: 'fog' };
  }
  if (code >= 51 && code <= 57) {
    return { label: 'Gerimis', iconKind: 'drizzle' };
  }
  if (code === 61 || code === 80) {
    return { label: 'Hujan Ringan', iconKind: 'rain' };
  }
  if (code === 63 || code === 81) {
    return { label: 'Hujan Sedang', iconKind: 'rain' };
  }
  if (code === 65 || code === 66 || code === 67 || code === 82) {
    return { label: 'Hujan Lebat', iconKind: 'rain' };
  }
  if (code >= 71 && code <= 77) {
    return { label: 'Salju / Es', iconKind: 'cloud' };
  }
  if (code >= 95) {
    return { label: 'Hujan Petir', iconKind: 'storm' };
  }
  return { label: 'Berawan', iconKind: 'cloud' };
}

export async function fetchLocalWeather(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<LocalWeatherData> {
  const qs = buildQueryString({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    current:
      'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m',
    daily: 'temperature_2m_max,temperature_2m_min',
    timezone: 'auto',
    forecast_days: '1',
  });

  const json = await fetchExternalJson<{
    current?: {
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      wind_speed_10m?: number;
      is_day?: number;
      weather_code?: number;
    };
    daily?: {
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
    };
  }>(`https://api.open-meteo.com/v1/forecast?${qs}`, {
    signal,
  });

  const current = json.current;
  const daily = json.daily;

  if (!current || typeof current.temperature_2m !== 'number') {
    throw new Error('Data cuaca tidak tersedia');
  }

  const isDay = current.is_day === 1;
  const code = Number(current.weather_code ?? 0);
  const { label, iconKind } = interpretWmoCode(code, isDay);

  return {
    temperature: Math.round(current.temperature_2m),
    apparentTemperature: Math.round(current.apparent_temperature ?? current.temperature_2m),
    humidity: Math.round(current.relative_humidity_2m ?? 0),
    windSpeed: Math.round(current.wind_speed_10m ?? 0),
    tempMax: Math.round(daily?.temperature_2m_max?.[0] ?? current.temperature_2m),
    tempMin: Math.round(daily?.temperature_2m_min?.[0] ?? current.temperature_2m),
    isDay,
    weatherCode: code,
    conditionLabel: label,
    iconKind,
    updatedAt: new Date(),
  };
}
