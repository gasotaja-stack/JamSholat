import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sekolah.jamsholat',
  appName: 'Jam Sholat Digital',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
  },
};

export default config;
