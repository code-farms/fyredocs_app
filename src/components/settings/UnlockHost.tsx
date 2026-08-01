import { useCallback, useEffect, useRef, useState } from 'react';

import { biometricPrompt, isAppLockEnabled, SecretInput } from '@/auth/AppLock';
import { getLockState, type AppSecretKind } from '@/lib/appLockStore';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Text } from '@/components/ui/Typography';

/**
 * Promise-based credential check (Phase 8) — the ConfirmSheet pattern applied
 * to unlocking: locked folders, credential changes, and "show hidden" all
 * call `requireUnlock(reason)` and get a boolean.
 *
 * Resolution order: biometric first when enabled (one OS prompt), then the
 * PIN/passcode sheet as fallback. With NO credential configured it resolves
 * true — there is nothing to check; callers that need a credential to exist
 * (locking a folder) enforce that separately.
 */

interface UnlockRequest {
  reason: string;
  resolve: (ok: boolean) => void;
}

const queue: UnlockRequest[] = [];
let notify: (() => void) | null = null;

export const requireUnlock = (reason: string): Promise<boolean> =>
  new Promise<boolean>((resolve) => {
    queue.push({ reason, resolve });
    notify?.();
  });

/** True when some app credential (biometric or PIN/passcode) is configured. */
export const hasAppCredential = async (): Promise<boolean> => {
  const [bio, state] = await Promise.all([isAppLockEnabled(), getLockState()]);
  return bio || state.kind !== null;
};

export const UnlockHost = () => {
  const [active, setActive] = useState<UnlockRequest | null>(null);
  const [sheetKind, setSheetKind] = useState<AppSecretKind | null>(null);
  const [visible, setVisible] = useState(false);
  const answerRef = useRef(false);

  const settle = useCallback((req: UnlockRequest, ok: boolean) => {
    req.resolve(ok);
    setActive(null);
    setSheetKind(null);
    setTimeout(() => notify?.(), 0);
  }, []);

  const pump = useCallback(() => {
    setActive((current) => {
      if (current) return current;
      const next = queue.shift();
      if (!next) return null;
      // Resolution strategy runs async off the state transition.
      void (async () => {
        const [bio, state] = await Promise.all([isAppLockEnabled(), getLockState()]);
        if (!bio && state.kind === null) {
          settle(next, true);
          return;
        }
        if (bio && (await biometricPrompt(next.reason))) {
          settle(next, true);
          return;
        }
        if (state.kind === null) {
          // Biometric-only setup and the prompt failed/cancelled.
          settle(next, false);
          return;
        }
        setSheetKind(state.kind);
        setVisible(true);
      })();
      return next;
    });
  }, [settle]);

  useEffect(() => {
    notify = pump;
    const t = setTimeout(pump, 0);
    return () => {
      clearTimeout(t);
      notify = null;
    };
  }, [pump]);

  if (!active || !sheetKind) return null;

  return (
    <BottomSheet
      visible={visible}
      onClose={() => {
        answerRef.current = false;
        setVisible(false);
      }}
      title="Unlock required"
      onDismissed={() => settle(active, answerRef.current)}>
      <Text tone="muted" className="mb-4">
        {active.reason}
      </Text>
      <SecretInput
        kind={sheetKind}
        onVerified={() => {
          answerRef.current = true;
          setVisible(false);
        }}
      />
    </BottomSheet>
  );
};
