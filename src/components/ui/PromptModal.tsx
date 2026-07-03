import { useEffect, useState } from 'react';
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

/** Cross-platform single-field prompt (Alert.prompt is iOS-only). */
export const PromptModal = ({
  visible,
  title,
  placeholder,
  initialValue = '',
  confirmLabel = 'Save',
  onConfirm,
  onCancel,
}: PromptModalProps) => {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (visible) setValue(initialValue);
  }, [visible, initialValue]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View className="flex-1 items-center justify-center bg-black/40 px-8">
        <View className="w-full rounded-2xl bg-card p-5">
          <Text className="mb-4 text-lg font-bold text-foreground">{title}</Text>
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
      </View>
    </Modal>
  );
};
