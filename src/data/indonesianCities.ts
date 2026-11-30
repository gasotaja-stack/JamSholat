import { CityInfo } from '../types/jws';

export const INDONESIAN_CITIES: CityInfo[] = [
  // DKI Jakarta & Banten & Jawa Barat
  { id: 'jakarta-pusat', name: 'Jakarta Pusat', province: 'DKI Jakarta', lat: -6.1862, lng: 106.8341, tz: 7 },
  { id: 'jakarta-selatan', name: 'Jakarta Selatan', province: 'DKI Jakarta', lat: -6.2615, lng: 106.8106, tz: 7 },
  { id: 'jakarta-timur', name: 'Jakarta Timur', province: 'DKI Jakarta', lat: -6.225, lng: 106.9004, tz: 7 },
  { id: 'jakarta-barat', name: 'Jakarta Barat', province: 'DKI Jakarta', lat: -6.1674, lng: 106.7637, tz: 7 },
  { id: 'jakarta-utara', name: 'Jakarta Utara', province: 'DKI Jakarta', lat: -6.1384, lng: 106.8639, tz: 7 },
  { id: 'bogor', name: 'Kota Bogor', province: 'Jawa Barat', lat: -6.5971, lng: 106.806, tz: 7 },
  { id: 'depok', name: 'Kota Depok', province: 'Jawa Barat', lat: -6.4025, lng: 106.7942, tz: 7 },
  { id: 'bekasi', name: 'Kota Bekasi', province: 'Jawa Barat', lat: -6.2383, lng: 106.9756, tz: 7 },
  { id: 'tangerang', name: 'Kota Tangerang', province: 'Banten', lat: -6.1702, lng: 106.6403, tz: 7 },
  { id: 'tangerang-selatan', name: 'Tangerang Selatan', province: 'Banten', lat: -6.2886, lng: 106.7179, tz: 7 },
  { id: 'serang', name: 'Kota Serang', province: 'Banten', lat: -6.1104, lng: 106.164, tz: 7 },
  { id: 'cilegon', name: 'Kota Cilegon', province: 'Banten', lat: -6.0025, lng: 106.0112, tz: 7 },
  { id: 'bandung', name: 'Kota Bandung', province: 'Jawa Barat', lat: -6.9175, lng: 107.6191, tz: 7 },
  { id: 'cimahi', name: 'Kota Cimahi', province: 'Jawa Barat', lat: -6.8722, lng: 107.5425, tz: 7 },
  { id: 'sukabumi', name: 'Kota Sukabumi', province: 'Jawa Barat', lat: -6.9277, lng: 106.93, tz: 7 },
  { id: 'cirebon', name: 'Kota Cirebon', province: 'Jawa Barat', lat: -6.732, lng: 108.5523, tz: 7 },
  { id: 'tasikmalaya', name: 'Kota Tasikmalaya', province: 'Jawa Barat', lat: -7.3274, lng: 108.2207, tz: 7 },
  { id: 'garut', name: 'Kab. Garut', province: 'Jawa Barat', lat: -7.2279, lng: 107.9087, tz: 7 },
  { id: 'karawang', name: 'Kab. Karawang', province: 'Jawa Barat', lat: -6.3227, lng: 107.3376, tz: 7 },
  // Jawa Tengah & DIY
  { id: 'semarang', name: 'Kota Semarang', province: 'Jawa Tengah', lat: -6.9667, lng: 110.4167, tz: 7 },
  { id: 'yogyakarta', name: 'Kota Yogyakarta', province: 'DI Yogyakarta', lat: -7.7956, lng: 110.3695, tz: 7 },
  { id: 'sleman', name: 'Kab. Sleman', province: 'DI Yogyakarta', lat: -7.7156, lng: 110.3556, tz: 7 },
  { id: 'surakarta', name: 'Surakarta (Solo)', province: 'Jawa Tengah', lat: -7.5755, lng: 110.8243, tz: 7 },
  { id: 'magelang', name: 'Kota Magelang', province: 'Jawa Tengah', lat: -7.4797, lng: 110.2177, tz: 7 },
  { id: 'purwokerto', name: 'Purwokerto (Banyumas)', province: 'Jawa Tengah', lat: -7.4243, lng: 109.2396, tz: 7 },
  { id: 'pekalongan', name: 'Kota Pekalongan', province: 'Jawa Tengah', lat: -6.8898, lng: 109.6746, tz: 7 },
  { id: 'tegal', name: 'Kota Tegal', province: 'Jawa Tengah', lat: -6.8694, lng: 109.1402, tz: 7 },
  { id: 'kudus', name: 'Kab. Kudus', province: 'Jawa Tengah', lat: -6.8048, lng: 110.8405, tz: 7 },
  { id: 'cilacap', name: 'Kab. Cilacap', province: 'Jawa Tengah', lat: -7.7279, lng: 109.0059, tz: 7 },
  { id: 'salatiga', name: 'Kota Salatiga', province: 'Jawa Tengah', lat: -7.3305, lng: 110.5084, tz: 7 },
  // Jawa Timur
  { id: 'surabaya', name: 'Kota Surabaya', province: 'Jawa Timur', lat: -7.2575, lng: 112.7521, tz: 7 },
  { id: 'sidoarjo', name: 'Kab. Sidoarjo', province: 'Jawa Timur', lat: -7.4478, lng: 112.7183, tz: 7 },
  { id: 'gresik', name: 'Kab. Gresik', province: 'Jawa Timur', lat: -7.1566, lng: 112.6555, tz: 7 },
  { id: 'malang', name: 'Kota Malang', province: 'Jawa Timur', lat: -7.9666, lng: 112.6326, tz: 7 },
  { id: 'kediri', name: 'Kota Kediri', province: 'Jawa Timur', lat: -7.848, lng: 112.0178, tz: 7 },
  { id: 'jember', name: 'Kab. Jember', province: 'Jawa Timur', lat: -8.1845, lng: 113.6681, tz: 7 },
  { id: 'banyuwangi', name: 'Kab. Banyuwangi', province: 'Jawa Timur', lat: -8.2192, lng: 114.3691, tz: 7 },
  { id: 'madiun', name: 'Kota Madiun', province: 'Jawa Timur', lat: -7.6298, lng: 111.5239, tz: 7 },
  { id: 'mojokerto', name: 'Kota Mojokerto', province: 'Jawa Timur', lat: -7.4722, lng: 112.4336, tz: 7 },
  { id: 'pasuruan', name: 'Kota Pasuruan', province: 'Jawa Timur', lat: -7.6453, lng: 112.9075, tz: 7 },
  { id: 'blitar', name: 'Kota Blitar', province: 'Jawa Timur', lat: -8.0955, lng: 112.1609, tz: 7 },
  // Sumatera
  { id: 'banda-aceh', name: 'Banda Aceh', province: 'Aceh', lat: 5.5483, lng: 95.3238, tz: 7 },
  { id: 'medan', name: 'Kota Medan', province: 'Sumatera Utara', lat: 3.5952, lng: 98.6722, tz: 7 },
  { id: 'padang', name: 'Kota Padang', province: 'Sumatera Barat', lat: -0.9471, lng: 100.4172, tz: 7 },
  { id: 'bukittinggi', name: 'Kota Bukittinggi', province: 'Sumatera Barat', lat: -0.3056, lng: 100.3692, tz: 7 },
  { id: 'pekanbaru', name: 'Kota Pekanbaru', province: 'Riau', lat: 0.5071, lng: 101.4478, tz: 7 },
  { id: 'batam', name: 'Kota Batam', province: 'Kepulauan Riau', lat: 1.0456, lng: 104.0305, tz: 7 },
  { id: 'tanjungpinang', name: 'Tanjung Pinang', province: 'Kepulauan Riau', lat: 0.9188, lng: 104.4554, tz: 7 },
  { id: 'jambi', name: 'Kota Jambi', province: 'Jambi', lat: -1.6101, lng: 103.6131, tz: 7 },
  { id: 'palembang', name: 'Kota Palembang', province: 'Sumatera Selatan', lat: -2.9761, lng: 104.7754, tz: 7 },
  { id: 'bengkulu', name: 'Kota Bengkulu', province: 'Bengkulu', lat: -3.7928, lng: 102.2608, tz: 7 },
  { id: 'bandar-lampung', name: 'Bandar Lampung', province: 'Lampung', lat: -5.3971, lng: 105.2668, tz: 7 },
  { id: 'pangkalpinang', name: 'Pangkal Pinang', province: 'Bangka Belitung', lat: -2.1316, lng: 106.1169, tz: 7 },
  // Kalimantan
  { id: 'pontianak', name: 'Kota Pontianak', province: 'Kalimantan Barat', lat: -0.0263, lng: 109.3425, tz: 7 },
  { id: 'palangkaraya', name: 'Palangka Raya', province: 'Kalimantan Tengah', lat: -2.2136, lng: 113.9108, tz: 7 },
  { id: 'banjarmasin', name: 'Kota Banjarmasin', province: 'Kalimantan Selatan', lat: -3.3186, lng: 114.5944, tz: 8 },
  { id: 'balikpapan', name: 'Kota Balikpapan', province: 'Kalimantan Timur', lat: -1.2379, lng: 116.8529, tz: 8 },
  { id: 'samarinda', name: 'Kota Samarinda', province: 'Kalimantan Timur', lat: -0.5022, lng: 117.1536, tz: 8 },
  { id: 'tarakan', name: 'Kota Tarakan', province: 'Kalimantan Utara', lat: 3.3, lng: 117.6333, tz: 8 },
  // Bali & Nusa Tenggara
  { id: 'denpasar', name: 'Kota Denpasar', province: 'Bali', lat: -8.6705, lng: 115.2126, tz: 8 },
  { id: 'mataram', name: 'Kota Mataram', province: 'Nusa Tenggara Barat', lat: -8.5833, lng: 116.1167, tz: 8 },
  { id: 'bima', name: 'Kota Bima', province: 'Nusa Tenggara Barat', lat: -8.46, lng: 118.7267, tz: 8 },
  { id: 'kupang', name: 'Kota Kupang', province: 'Nusa Tenggara Timur', lat: -10.1772, lng: 123.607, tz: 8 },
  // Sulawesi
  { id: 'makassar', name: 'Kota Makassar', province: 'Sulawesi Selatan', lat: -5.1477, lng: 119.4327, tz: 8 },
  { id: 'parepare', name: 'Kota Parepare', province: 'Sulawesi Selatan', lat: -4.0167, lng: 119.6236, tz: 8 },
  { id: 'palu', name: 'Kota Palu', province: 'Sulawesi Tengah', lat: -0.8917, lng: 119.8707, tz: 8 },
  { id: 'kendari', name: 'Kota Kendari', province: 'Sulawesi Tenggara', lat: -3.9985, lng: 122.5129, tz: 8 },
  { id: 'manado', name: 'Kota Manado', province: 'Sulawesi Utara', lat: 1.4748, lng: 124.8421, tz: 8 },
  { id: 'gorontalo', name: 'Kota Gorontalo', province: 'Gorontalo', lat: 0.5435, lng: 123.0568, tz: 8 },
  { id: 'mamuju', name: 'Kab. Mamuju', province: 'Sulawesi Barat', lat: -2.6748, lng: 118.8885, tz: 8 },
  // Maluku & Papua
  { id: 'ambon', name: 'Kota Ambon', province: 'Maluku', lat: -3.6954, lng: 128.1814, tz: 9 },
  { id: 'ternate', name: 'Kota Ternate', province: 'Maluku Utara', lat: 0.7893, lng: 127.3878, tz: 9 },
  { id: 'sorong', name: 'Kota Sorong', province: 'Papua Barat Daya', lat: -0.8762, lng: 131.2558, tz: 9 },
  { id: 'manokwari', name: 'Kab. Manokwari', province: 'Papua Barat', lat: -0.8615, lng: 134.062, tz: 9 },
  { id: 'jayapura', name: 'Kota Jayapura', province: 'Papua', lat: -2.5916, lng: 140.669, tz: 9 },
  { id: 'merauke', name: 'Kab. Merauke', province: 'Papua Selatan', lat: -8.4932, lng: 140.4018, tz: 9 },
];

export function getTimezoneLabel(tz: number): string {
  if (tz === 7) return 'WIB';
  if (tz === 8) return 'WITA';
  if (tz === 9) return 'WIT';
  return `UTC${tz >= 0 ? '+' : ''}${tz}`;
}
