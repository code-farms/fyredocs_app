import { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';

import {
  clearFlagOverrides,
  DEFAULT_FLAGS,
  getFlagOverrides,
  getFlags,
  setFlagOverride,
  type FeatureFlags,
  type FlagName,
} from '@/lib/flags';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Typography';

/**
 * Device-local flag overrides (Phase 10) — the hidden, unlock-gated dev
 * surface behind the Version row. Shows EFFECTIVE values; a switch write
 * creates an override that outranks remote flags on THIS device only, so a
 * device can always be un-bricked without waiting on the gateway.
 */
export const DevFlagsSheet = ({ visible, onClose }: { visible: boolean; onClose: () => void }) => {
  const [flags, setFlags] = useState<FeatureFlags>(getFlags());
  const [overrides, setOverrides] = useState(getFlagOverrides());

  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => {
      setFlags(getFlags());
      setOverrides(getFlagOverrides());
    }, 0);
    return () => clearTimeout(t);
  }, [visible]);

  const flip = async (name: FlagName, value: boolean) => {
    await setFlagOverride(name, value);
    setFlags(getFlags());
    setOverrides(getFlagOverrides());
  };

  const reset = async () => {
    await clearFlagOverrides();
    setFlags(getFlags());
    setOverrides({});
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Developer flags">
      <Text variant="caption" tone="muted" className="mb-3">
        Effective values shown. Precedence: code defaults → remote (gateway) → these overrides.
        Overrides apply to this device only.
      </Text>
      {(Object.keys(DEFAULT_FLAGS) as FlagName[]).map((name, i, all) => (
        <View
          key={name}
          className={`flex-row items-center py-3 ${i === all.length - 1 ? '' : 'border-b border-border'}`}>
          <View className="flex-1 flex-row items-center gap-2">
            <Text variant="body-sm" className="font-medium">
              {name}
            </Text>
            {name in overrides ? <Badge variant="muted" label="overridden" /> : null}
          </View>
          <Switch value={flags[name]} onValueChange={(v) => void flip(name, v)} />
        </View>
      ))}
      <View className="mt-4 pb-1">
        <Button
          title="Reset all overrides"
          variant="outline"
          disabled={Object.keys(overrides).length === 0}
          onPress={() => void reset()}
        />
      </View>
    </BottomSheet>
  );
};
