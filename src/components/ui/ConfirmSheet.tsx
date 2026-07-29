import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Typography';

/**
 * Promise-based confirmation sheet — replaces nested Alert.alert confirms.
 *
 *   if (await confirm({ title: 'Delete permanently?', destructive: true })) …
 *
 * A single ConfirmHost is mounted once in the root layout; `confirm()` is
 * callable from anywhere (components, hooks, plain modules). Requests queue
 * — one sheet at a time, strictly sequential. Backdrop/back dismiss resolves
 * false, same as Cancel.
 */

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface ConfirmRequest {
  options: ConfirmOptions;
  resolve: (confirmed: boolean) => void;
}

type Listener = () => void;

// Module-level queue so confirm() needs no React context at the call site.
const queue: ConfirmRequest[] = [];
let notify: Listener | null = null;

export const confirm = (options: ConfirmOptions): Promise<boolean> =>
  new Promise<boolean>((resolve) => {
    queue.push({ options, resolve });
    notify?.();
  });

export const ConfirmHost = () => {
  const [active, setActive] = useState<ConfirmRequest | null>(null);
  const [visible, setVisible] = useState(false);
  // The user's answer, parked until the sheet finishes dismissing so a
  // follow-up modal (or the next queued confirm) never races the close.
  const answerRef = useRef(false);

  const pump = useCallback(() => {
    setActive((current) => {
      if (current) return current;
      const next = queue.shift();
      if (next) setVisible(true);
      return next ?? null;
    });
  }, []);

  useEffect(() => {
    notify = pump;
    // Drain anything queued before mount — deferred a tick, since pump sets
    // state and a sync setState in the effect body would cascade a render.
    const t = setTimeout(pump, 0);
    return () => {
      clearTimeout(t);
      notify = null;
    };
  }, [pump]);

  const answer = (confirmed: boolean) => {
    answerRef.current = confirmed;
    setVisible(false);
  };

  if (!active) return null;

  const { options } = active;
  return (
    <BottomSheet
      visible={visible}
      onClose={() => answer(false)}
      title={options.title}
      onDismissed={() => {
        active.resolve(answerRef.current);
        answerRef.current = false;
        setActive(null);
        // Serve the next queued request, if any.
        setTimeout(pump, 0);
      }}>
      {options.message ? (
        <Text tone="muted" className="mb-4">
          {options.message}
        </Text>
      ) : null}
      <View className="gap-2 pb-1">
        <Button
          title={options.confirmLabel ?? 'Confirm'}
          variant={options.destructive ? 'destructive' : 'primary'}
          onPress={() => answer(true)}
        />
        <Button title={options.cancelLabel ?? 'Cancel'} variant="outline" onPress={() => answer(false)} />
      </View>
    </BottomSheet>
  );
};
