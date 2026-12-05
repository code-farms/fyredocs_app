import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, KeyRound, Trash2 } from 'lucide-react-native';

import { LEGAL_URLS } from '@/config/env';
import { useFileUpload } from '@/hooks/useFileUpload';
import { getLastBackupAt, runBackup } from '@/lib/backup';
import { formatBytes, formatRelative } from '@/lib/format';
import { sweepCacheDir } from '@/lib/cachePurge';

import { usePreferences } from '@/context/PreferencesContext';
import { useAuth } from '@/auth/authContext';
import { clearAppSecret, getSecretKind, type AppSecretKind } from '@/lib/appLockStore';
import { FILTER_LABELS, FILTER_ORDER, type FilterId } from '@/lib/scanner/filters';
import { ttsRateValue } from '@/lib/preferences';
import { skiaAvailable } from '@/lib/scanner/enhanceEngine';
import { visionCameraAvailable } from '@/lib/scanner/vision';
import { getVoices, speechAvailable } from '@/lib/speech';
import { toast } from '@/lib/toast';
import { useColors, withAlpha } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Card } from '@/components/ui/Card';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Typography';
import { isFlagEnabled } from '@/lib/flags';
import { AppLockRow } from '@/components/settings/AppLockRow';
import { DevFlagsSheet } from '@/components/settings/DevFlagsSheet';
import { PinSetupSheet } from '@/components/settings/PinSetupSheet';
import { SettingsRow, SettingsSection, SettingsSwitchRow } from '@/components/settings/SettingsRow';
import { ThemeRow } from '@/components/settings/ThemeRow';
import { requireUnlock } from '@/components/settings/UnlockHost';
import { VoicePickerSheet } from '@/components/settings/VoicePickerSheet';

/**
 * Settings hub — every app preference lives here, grouped in sections
 * (Phase 8). Everything is device-level and guest-safe — no row requires an
 * account, with two deliberate, labeled exceptions: Notifications (the feed
 * itself is account-backed) and Backup (Phase 9) carry sign-in/coming-soon
 * captions instead of hiding.
 */

/** Segmented wrapped in a labeled block — the ThemeRow shape, reused. */
const PickerBlock = <T extends string>({
  label,
  caption,
  value,
  onChange,
  options,
  last = false,
}: {
  label: string;
  caption?: string;
  value: T;
  onChange: (v: T) => void;
  options: { label: string; value: T }[];
  last?: boolean;
}) => (
  <View className={`py-3.5 ${last ? '' : 'border-b border-border'}`}>
    <Text variant="body-lg" className="mb-2">
      {label}
    </Text>
    <Segmented value={value} onChange={onChange} options={options} />
    {caption ? (
      <Text variant="caption" tone="muted" className="mt-2">
        {caption}
      </Text>
    ) : null}
  </View>
);

/** PIN/passcode management row: set → change/remove, both unlock-gated. */
const PinRow = () => {
  const colors = useColors();
  const [kind, setKind] = useState<AppSecretKind | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      void getSecretKind().then(setKind);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const openSetup = async () => {
    if (kind && !(await requireUnlock('Verify to change your app code.'))) return;
    setSetupOpen(true);
  };

  const remove = async () => {
    if (!(await requireUnlock('Verify to remove your app code.'))) return;
    await clearAppSecret();
    setKind(null);
    toast.success('App code removed');
  };

  return (
    <>
      <SettingsRow
        icon={<KeyRound size={20} color={colors.primary} />}
        label="PIN / passcode"
        caption="Locks the app; also guards locked folders."
        value={kind === 'pin' ? 'PIN set' : kind === 'password' ? 'Passcode set' : 'Off'}
        onPress={() => void openSetup()}
      />
      {kind ? <SettingsRow label="Remove PIN / passcode" onPress={() => void remove()} /> : null}
      {setupOpen ? (
        <PinSetupSheet
          visible
          onClose={() => setSetupOpen(false)}
          onSaved={(saved) => {
            setKind(saved);
            setSetupOpen(false);
          }}
        />
      ) : null}
    </>
  );
};

/** Default read-aloud voice (Phase 13): row shows the resolved voice NAME
 *  (identifiers are device-enumerated, so the lookup is async). */
const TtsVoiceRow = () => {
  const { prefs, setPref } = usePreferences();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [voiceName, setVoiceName] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      if (!prefs.ttsVoice) {
        setVoiceName(null);
        return;
      }
      void getVoices().then((voices) => {
        if (cancelled) return;
        setVoiceName(voices.find((v) => v.identifier === prefs.ttsVoice)?.name ?? prefs.ttsVoice);
      });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [prefs.ttsVoice]);

  return (
    <>
      <SettingsRow
        label="Voice"
        caption="Tap a voice in the list to hear a sample."
        value={prefs.ttsVoice ? (voiceName ?? '…') : 'System default'}
        onPress={() => setPickerOpen(true)}
        last
      />
      {pickerOpen ? (
        <VoicePickerSheet
          visible
          onClose={() => setPickerOpen(false)}
          selected={prefs.ttsVoice}
          onSelect={(id) => setPref('ttsVoice', id)}
          sampleRate={ttsRateValue(prefs.ttsRate)}
        />
      ) : null}
    </>
  );
};

/** Manual secure-temp sweep (Phase 16) with the cache-honesty caption: the
 *  cache dir is NOT protected by the app's encrypted database and never was
 *  — OS device encryption is the real protection (the secure-delete framing). */
const ClearCacheRow = () => {
  const [running, setRunning] = useState(false);
  const [statusLine, setStatusLine] = useState('');

  const run = async () => {
    setRunning(true);
    try {
      const { bytes } = await sweepCacheDir('boot');
      setStatusLine(bytes > 0 ? `Freed ${formatBytes(bytes)}` : 'Nothing to clear');
    } finally {
      setRunning(false);
    }
  };

  return (
    <SettingsRow
      label={running ? 'Clearing…' : 'Clear temporary files'}
      caption={
        statusLine ||
        'Temporary scan and tool files live in the app cache, which is not protected by the app — your device’s OS encryption is what protects it. Cleared automatically at launch.'
      }
      onPress={running ? undefined : () => void run()}
      last
    />
  );
};

/** Manual "Back up now" with inline progress + result (Phase 9). */
const BackupNowRow = ({ disabled }: { disabled: boolean }) => {
  const upload = useFileUpload();
  const queryClient = useQueryClient();
  const [running, setRunning] = useState(false);
  const [statusLine, setStatusLine] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      void getLastBackupAt().then((at) => {
        if (at > 0) setStatusLine(`Last backup ${formatRelative(new Date(at))}`);
      });
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const run = async () => {
    setRunning(true);
    try {
      const summary = await runBackup(upload.uploadAll, (done, total) =>
        setStatusLine(total > 0 ? `Backing up ${Math.min(done + 1, total)} of ${total}…` : 'Checking…')
      );
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      setStatusLine(
        summary.backedUp + summary.failed === 0
          ? 'Everything is already backed up'
          : `${summary.backedUp} backed up${summary.failed ? ` · ${summary.failed} failed` : ''}${summary.remaining ? ` · ${summary.remaining} remaining` : ''}`
      );
    } catch {
      setStatusLine("Backup couldn't run — check your connection.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <SettingsRow
      label={running ? 'Backing up…' : 'Back up now'}
      caption={statusLine || undefined}
      onPress={disabled || running ? undefined : () => void run()}
      last
    />
  );
};

export default function SettingsScreen() {
  const { prefs, setPref } = usePreferences();
  const { isAuthenticated } = useAuth();
  const colors = useColors();
  const [filterPickerOpen, setFilterPickerOpen] = useState(false);
  const [versionTaps, setVersionTaps] = useState(0);
  const [devFlagsOpen, setDevFlagsOpen] = useState(false);
  const devRowVisible = versionTaps >= 5;

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-12 pt-4">
      {skiaAvailable || visionCameraAvailable ? (
        <SettingsSection title="Scanning">
          <Card className="py-0">
            {skiaAvailable ? (
              <>
                <SettingsSwitchRow
                  label="Auto-enhance new scans"
                  caption="Bake the default filter onto every captured page."
                  value={prefs.autoEnhance}
                  onValueChange={(v) => setPref('autoEnhance', v)}
                />
                <SettingsRow
                  label="Default filter"
                  value={FILTER_LABELS[prefs.defaultFilter]}
                  onPress={() => setFilterPickerOpen(true)}
                  last={!visionCameraAvailable}
                />
              </>
            ) : null}
            {visionCameraAvailable ? (
              <PickerBlock
                label="Camera quality"
                caption="Higher quality = larger scans and slower processing."
                value={prefs.cameraQuality}
                onChange={(v) => setPref('cameraQuality', v)}
                options={[
                  { label: 'Standard', value: 'standard' },
                  { label: 'High', value: 'high' },
                  { label: 'Maximum', value: 'max' },
                ]}
                last
              />
            ) : null}
          </Card>
        </SettingsSection>
      ) : null}

      <SettingsSection title="OCR">
        <Card className="py-0">
          <PickerBlock
            label="Text recognition language"
            caption="Used by the scanner and the OCR tool. Pick English + हिन्दी for pages that mix both."
            value={prefs.ocrLanguage}
            onChange={(v) => setPref('ocrLanguage', v)}
            options={[
              { label: 'English', value: 'eng' },
              { label: 'हिन्दी', value: 'hin' },
              { label: 'English + हिन्दी', value: 'eng+hin' },
            ]}
            last
          />
        </Card>
      </SettingsSection>

      <SettingsSection title="Export">
        <Card className="py-0">
          <PickerBlock
            label="Default image format"
            value={prefs.exportFormat}
            onChange={(v) => setPref('exportFormat', v)}
            options={[
              { label: 'PNG', value: 'png' },
              { label: 'JPG', value: 'jpg' },
              { label: 'TIFF', value: 'tiff' },
            ]}
          />
          <PickerBlock
            label="Default image quality"
            value={prefs.exportDpi}
            onChange={(v) => setPref('exportDpi', v)}
            options={[
              { label: 'Standard (150 dpi)', value: '150' },
              { label: 'High (300 dpi)', value: '300' },
              { label: 'Print (600 dpi)', value: '600' },
            ]}
          />
          <PickerBlock
            label="Compression quality"
            value={prefs.compressionQuality}
            onChange={(v) => setPref('compressionQuality', v)}
            options={[
              { label: 'Low', value: 'low' },
              { label: 'Medium', value: 'medium' },
              { label: 'High', value: 'high' },
              { label: 'Extreme', value: 'extreme' },
            ]}
            last
          />
        </Card>
      </SettingsSection>

      <SettingsSection title="Security">
        <Card className="py-0">
          <AppLockRow />
          <PinRow />
          <SettingsSwitchRow
            icon={<Trash2 size={20} color={colors.primary} />}
            label="Secure delete"
            caption="Overwrite file contents before deleting. Modern flash storage can keep remnants — the OS's device encryption is the real protection."
            value={prefs.secureDelete}
            onValueChange={(v) => setPref('secureDelete', v)}
          />
          <ClearCacheRow />
        </Card>
      </SettingsSection>

      <SettingsSection title="Appearance">
        <Card className="py-0">
          <ThemeRow />
        </Card>
      </SettingsSection>

      {speechAvailable ? (
        <SettingsSection title="Read aloud">
          <Card className="py-0">
            <PickerBlock
              label="Reading speed"
              caption="Default for the reader's read-aloud controls."
              value={prefs.ttsRate}
              onChange={(v) => setPref('ttsRate', v)}
              options={[
                { label: '0.75×', value: '0.75' },
                { label: '1×', value: '1.0' },
                { label: '1.25×', value: '1.25' },
                { label: '1.5×', value: '1.5' },
              ]}
            />
            <TtsVoiceRow />
          </Card>
        </SettingsSection>
      ) : null}

      <SettingsSection title="Notifications">
        <Card className="py-0">
          <SettingsSwitchRow
            icon={<Bell size={20} color={colors.primary} />}
            label="In-app notifications"
            caption={
              isAuthenticated
                ? 'Checks for job updates while the app is open. There are no push notifications.'
                : 'Sign in to receive job notifications. There are no push notifications.'
            }
            value={prefs.notificationsEnabled}
            onValueChange={(v) => setPref('notificationsEnabled', v)}
            disabled={!isAuthenticated}
            last
          />
        </Card>
      </SettingsSection>

      <SettingsSection title="Backup">
        <Card className="py-0">
          {!isFlagEnabled('cloudBackup') ? (
            <SettingsRow label="Backup" caption="Temporarily unavailable." last />
          ) : (
            <>
          <PickerBlock
            label="Backup frequency"
            caption={
              isAuthenticated
                ? 'Backs up new and changed documents when you open the app. No background uploads.'
                : 'Sign in to back up your library to the cloud.'
            }
            value={prefs.backupFrequency}
            onChange={(v) => setPref('backupFrequency', v)}
            options={[
              { label: 'Off', value: 'off' },
              { label: 'Daily', value: 'daily' },
              { label: 'Weekly', value: 'weekly' },
            ]}
          />
          <BackupNowRow disabled={!isAuthenticated} />
            </>
          )}
        </Card>
      </SettingsSection>

      <SettingsSection title="About">
        <Card className="py-0">
          <SettingsRow
            label="Privacy policy"
            onPress={() => void WebBrowser.openBrowserAsync(LEGAL_URLS.privacy)}
          />
          <SettingsRow
            label="Terms of service"
            onPress={() => void WebBrowser.openBrowserAsync(LEGAL_URLS.terms)}
          />
          {/* 5 taps on Version reveal the dev-flags row (session-only). */}
          <SettingsRow
            label="Version"
            value={Constants.expoConfig?.version ?? '—'}
            last={!devRowVisible}
            onPress={() => setVersionTaps((t) => t + 1)}
          />
          {devRowVisible ? (
            <SettingsRow
              label="Developer flags"
              caption="Device-local feature-flag overrides."
              onPress={() => {
                void requireUnlock('Verify to change developer flags.').then((ok) => {
                  if (ok) setDevFlagsOpen(true);
                });
              }}
              last
            />
          ) : null}
        </Card>
      </SettingsSection>

      {devFlagsOpen ? <DevFlagsSheet visible onClose={() => setDevFlagsOpen(false)} /> : null}

      {filterPickerOpen ? (
        <BottomSheet visible onClose={() => setFilterPickerOpen(false)} title="Default filter">
          <View className="flex-row flex-wrap gap-2 pb-2">
            {FILTER_ORDER.map((id: FilterId) => {
              const active = prefs.defaultFilter === id;
              return (
                <Pressable
                  key={id}
                  onPress={() => {
                    setPref('defaultFilter', id);
                    setFilterPickerOpen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  className="rounded-xl border px-3 py-2"
                  style={{
                    borderColor: active ? colors.primary : colors.border,
                    backgroundColor: active ? withAlpha(colors.primary, 0.12) : 'transparent',
                  }}>
                  <Text variant="body-sm" className={active ? 'font-semibold' : undefined}>
                    {FILTER_LABELS[id]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </BottomSheet>
      ) : null}
    </ScrollView>
  );
}
