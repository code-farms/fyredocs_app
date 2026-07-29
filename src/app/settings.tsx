import { ScrollView } from 'react-native';
import Constants from 'expo-constants';

import { Card } from '@/components/ui/Card';
import { AppLockRow } from '@/components/settings/AppLockRow';
import { SettingsRow, SettingsSection } from '@/components/settings/SettingsRow';
import { ThemeRow } from '@/components/settings/ThemeRow';

/**
 * Settings hub — every app preference lives here, grouped in sections. This
 * screen is the structural home for the Phase 8 roadmap: each future
 * preference is one more SettingsSection/SettingsRow (Scanning: default
 * filter, auto-enhance, camera quality · OCR: language · Export: default
 * format, compression quality · Security: PIN lock, lock folder, secure
 * delete · Backup: frequency, with Phase 9). Everything here is device-level
 * and guest-safe — no row may require an account.
 */
export default function SettingsScreen() {
  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-12 pt-4">
      <SettingsSection title="Appearance">
        <Card className="py-0">
          <ThemeRow />
        </Card>
      </SettingsSection>

      <SettingsSection title="Security">
        <Card className="py-0">
          <AppLockRow />
        </Card>
      </SettingsSection>

      <SettingsSection title="About">
        <Card className="py-0">
          <SettingsRow label="Version" value={Constants.expoConfig?.version ?? '—'} last />
        </Card>
      </SettingsSection>
    </ScrollView>
  );
}
