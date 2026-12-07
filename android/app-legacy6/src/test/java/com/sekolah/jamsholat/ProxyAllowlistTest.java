package com.sekolah.jamsholat;

import org.junit.Test;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class ProxyAllowlistTest {
    @Test
    public void allowsPublicGeocodingAndWeatherHttpsHosts() {
        assertTrue(LocalAdminServer.isAllowedProxyUrl("https://api.open-meteo.com/v1/forecast?latitude=-6.2&longitude=106.8"));
        assertTrue(LocalAdminServer.isAllowedProxyUrl("https://geocoding-api.open-meteo.com/v1/search?name=Bandung&countryCode=ID"));
        assertTrue(LocalAdminServer.isAllowedProxyUrl("https://nominatim.openstreetmap.org/search?q=Bandung&format=jsonv2"));
        assertTrue(LocalAdminServer.isAllowedProxyUrl("https://emsifa.github.io/api-wilayah-indonesia/api/provinces.json"));
        assertTrue(LocalAdminServer.isAllowedProxyUrl("https://www.emsifa.com/api-wilayah-indonesia/api/provinces.json"));
    }

    @Test
    public void blocksUnlistedOrNonHttpsUrls() {
        assertFalse(LocalAdminServer.isAllowedProxyUrl(null));
        assertFalse(LocalAdminServer.isAllowedProxyUrl(""));
        assertFalse(LocalAdminServer.isAllowedProxyUrl("http://api.open-meteo.com/v1/forecast"));
        assertFalse(LocalAdminServer.isAllowedProxyUrl("https://example.com/api"));
        assertFalse(LocalAdminServer.isAllowedProxyUrl("https://127.0.0.1:8080/api/settings"));
        assertFalse(LocalAdminServer.isAllowedProxyUrl("https://user@api.open-meteo.com/v1/forecast"));
        assertFalse(LocalAdminServer.isAllowedProxyUrl("https://api.open-meteo.com:8443/v1/forecast"));
    }
}
