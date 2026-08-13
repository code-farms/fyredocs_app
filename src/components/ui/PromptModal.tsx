import { useState } from 'react';
import { Modal, Text, View } from 'react-native';

import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';

interface PromptModalProps {
  visible: boolean;
  title: string;
  placeholder?: string;
  initialValue?: string;
  confirmLabel?: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

/**
 * The field lives in its own component, mounted only while the modal is
 * visible: each open gets fresh state seeded from initialValue naturally,
 * with no reset-on-visible effect (a sync setState in an effect cascades
 * renders).
 */
const PromptForm = ({
  title,
  placeholder,
  initialValue,
  confirmLabel,
  onConfirm,
  onCancel,
}: Omit<PromptModalProps, 'visible' | 'initialValue' | 'confirmLabel'> & {
  initialValue: string;
  confirmLabel: string;
}) => {
  const [value, setValue] = useState(initialValue);
  return (
    <View className="w-full rounded-2xl bg-card p-5">
      <Text maxFontSizeMultiplier={1.8} className="mb-4 text-lg font-bold text-foreground">{title}</Text>
      <Input value={value} onChangeText={setValue} placeholder={placeholder} autoFocus />
      <View className="mt-5 flex-row gap-3">
        <View className="flex-1">
          <Button title="Cancel" variant="outline" onPress={onCancel} />
        </View>
        <View className="flex-1">
          <Button title={confirmLabel} onPress={() => onConfirm(value.trim())} disabled={!value.trim()} />
        </View>
      </View>
    </View>
  );
};

/** Cross-platform single-field prompt (Alert.prompt is iOS-only). */
export const PromptModal = ({
  visible,
  title,
  placeholder,
  initialValue = '',
  confirmLabel = 'Save',
  onConfirm,
  onCancel,
}: PromptModalProps) => (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
    <View className="flex-1 items-center justify-center bg-black/40 px-8">
      {visible ? (
        <PromptForm
          title={title}
          placeholder={placeholder}
          initialValue={initialValue}
          confirmLabel={confirmLabel}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      ) : null}
    </View>
  </Modal>
);
