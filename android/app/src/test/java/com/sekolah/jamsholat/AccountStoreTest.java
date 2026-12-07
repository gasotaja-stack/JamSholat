package com.sekolah.jamsholat;

import org.junit.Test;
import java.util.Set;
import static org.junit.Assert.*;

public class AccountStoreTest {

    @Test
    public void passwordHashAndVerify_saltedSha256() {
        String salt1 = AccountStore.generateRandomHex(16);
        String salt2 = AccountStore.generateRandomHex(16);
        assertNotEquals(salt1, salt2);

        String hash1 = AccountStore.hashPassword(salt1, "masjid2026");
        String hash2 = AccountStore.hashPassword(salt2, "masjid2026");
        assertNotEquals("Salt berbeda harus menghasilkan hash berbeda", hash1, hash2);

        assertTrue(AccountStore.verifyPassword(salt1, hash1, "masjid2026"));
        assertFalse(AccountStore.verifyPassword(salt1, hash1, "masjid2025"));
        assertFalse(AccountStore.verifyPassword(salt1, hash1, ""));
    }

    @Test
    public void rolePermissions_enforceStrictSeparation() {
        AccountStore.Permissions superAdmin = AccountStore.Permissions.forRole(AccountStore.ROLE_SUPER_ADMIN, null);
        assertTrue(superAdmin.isFullAccess());
        assertTrue(superAdmin.accounts);

        AccountStore.Permissions bendahara = AccountStore.Permissions.forRole(AccountStore.ROLE_BENDAHARA, null);
        assertTrue(bendahara.finance);
        assertFalse(bendahara.display);
        assertFalse(bendahara.location);
        assertFalse(bendahara.content);
        assertFalse(bendahara.accounts);
        Set<String> bendaharaKeys = AccountStore.allowedConfigKeysFor(bendahara);
        assertEquals(1, bendaharaKeys.size());
        assertTrue(bendaharaKeys.contains("finance"));

        AccountStore.Permissions operator = AccountStore.Permissions.forRole(AccountStore.ROLE_OPERATOR, null);
        assertTrue(operator.content);
        assertTrue(operator.scheduled);
        assertFalse(operator.finance);
        assertFalse(operator.location);
        assertFalse(operator.accounts);
        Set<String> opKeys = AccountStore.allowedConfigKeysFor(operator);
        assertTrue(opKeys.contains("runningTexts"));
        assertTrue(opKeys.contains("scheduledMedia"));
        assertFalse(opKeys.contains("finance"));
        assertFalse(opKeys.contains("bleAdminPin"));
    }

    @Test
    public void sanitizeUsername_stripsInvalidCharacters() {
        assertEquals("ust.hasan_1", AccountStore.sanitizeUsername("  Ust.Hasan_1!@# "));
        assertEquals(24, AccountStore.sanitizeUsername("abcdefghijklmnopqrstuvwxyz123456").length());
    }
}
