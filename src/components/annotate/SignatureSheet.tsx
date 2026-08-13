import { useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Camera, Image as ImageIcon, Plus, Trash2 } from 'lucide-react-native';

import { keySignatureImage } from '@/lib/annotate/signatureImage';
import {
  deleteSignature,
  listSignatures,
  saveSignature,
  type SavedSignature,
} from '@/lib/annotate/signatures';
import { toAbsoluteUri } from '@/lib/library/files';
import { toast } from '@/lib/toast';
import { HUD, useColors } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Typography';
import { SignaturePad } from './SignaturePad';

/**
 * Signature picker (Phase 7): saved signatures + draw-new. Used by the
 * annotate editor (place on page) and the sign-pdf tool panel (attach to the
 * job) — both just need a SavedSignature back.
 */
export const SignatureSheet = ({
  visible,
  onClose,
  onSelect,
}: {
  visible: boolean;
  onClose: () => void;
  onSelect: (sig: SavedSignature) => void;
}) => {
  const colors = useColors();
  const [signatures, setSignatures] = useState<SavedSignature[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [importing, setImporting] = useState(false);

  /**
   * Import a photographed signature. Produces exactly what SignaturePad
   * produces — a transparent, bounds-cropped PNG plus its aspect — so
   * everything downstream (placement, bake, sign-pdf) is unchanged.
   */
  const importSignature = async (source: 'library' | 'camera') => {
    if (importing) return;
    setImporting(true);
    try {
      const picked =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ quality: 1 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      const asset = picked.canceled ? null : picked.assets?.[0];
      if (!asset) return;
      const keyed = await keySignatureImage(asset.uri);
      if (!keyed) {
        toast.error("Couldn't find a signature in that photo — try dark ink on light paper.");
        return;
      }
      const saved = await saveSignature(keyed.pngBase64, keyed.width, keyed.height);
      onSelect(saved);
    } catch {
      toast.error("Couldn't import that image.");
    } finally {
      setImporting(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    // Deferred a tick per the set-state-in-effect rule (scanner precedent).
    const t = setTimeout(() => {
      setDrawing(false);
      void listSignatures().then(setSignatures);
    }, 0);
    return () => clearTimeout(t);
  }, [visible]);

  return (
    <BottomSheet visible={visible} onClose={onClose} title={drawing ? 'Draw signature' : 'Your signature'}>
      {drawing ? (
        <SignaturePad
          onCancel={() => setDrawing(false)}
          onDone={(sig) => {
            void (async () => {
              try {
                const saved = await saveSignature(sig.pngBase64, sig.width, sig.height);
                onSelect(saved);
              } catch {
                toast.error("Couldn't save the signature.");
              }
            })();
          }}
        />
      ) : (
        <View className="pb-2">
          {signatures.map((sig) => (
            <View
              key={sig.id}
              className="mb-2 flex-row items-center gap-2 rounded-2xl border border-border p-2">
              <Pressable
                onPress={() => onSelect(sig)}
                accessibilityRole="button"
                accessibilityLabel="Use this signature"
                className="flex-1 items-center rounded-xl py-1 active:opacity-70"
                style={{ backgroundColor: HUD.white }}>
                <Image
                  source={{ uri: toAbsoluteUri(sig.relPath) }}
                  style={{ width: 180, height: 180 * sig.aspect }}
                  resizeMode="contain"
                />
              </Pressable>
              <IconButton
                icon={Trash2}
                label="Delete signature"
                onPress={() => {
                  void deleteSignature(sig.id).then(() =>
                    setSignatures((prev) => prev.filter((s) => s.id !== sig.id))
                  );
                }}
              />
            </View>
          ))}
          {signatures.length === 0 ? (
            <Text variant="body-sm" tone="muted" className="mb-3 text-center">
              No saved signatures yet.
            </Text>
          ) : null}
          <Button
            title="Draw new signature"
            variant={signatures.length === 0 ? 'gradient' : 'outline'}
            icon={<Plus size={16} color={signatures.length === 0 ? colors.onBrand : colors.primary} />}
            onPress={() => setDrawing(true)}
          />
          <View className="mt-2 flex-row gap-2">
            <View className="flex-1">
              <Button
                title={importing ? 'Reading…' : 'Photo'}
                variant="outline"
                loading={importing}
                icon={<ImageIcon size={16} color={colors.primary} />}
                onPress={() => void importSignature('library')}
              />
            </View>
            <View className="flex-1">
              <Button
                title="Camera"
                variant="outline"
                loading={importing}
                icon={<Camera size={16} color={colors.primary} />}
                onPress={() => void importSignature('camera')}
              />
            </View>
          </View>
          <Text variant="caption" tone="muted" className="mt-2 text-center">
            Photograph a signature in dark ink on light paper — the background is
            removed automatically.
          </Text>
        </View>
      )}
    </BottomSheet>
  );
};
