/**
 * Feature-detected email compose. expo-mail-composer is a native module added
 * in Phase 6 — until the dev client is rebuilt with it, the require throws
 * and Email actions hide themselves (same pattern as clipboard.ts).
 *
 * This opens the OS compose sheet with the file attached — no backend email
 * is involved (the backend's mailer is auth-service-private by design).
 */

import { recordActivity } from '@/lib/library/store';

type MailComposerModule = {
  isAvailableAsync: () => Promise<boolean>;
  composeAsync: (options: {
    subject?: string;
    body?: string;
    attachments?: string[];
  }) => Promise<{ status: string }>;
};

let mailMod: MailComposerModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('expo-mail-composer') as Partial<MailComposerModule> | undefined;
  if (typeof mod?.composeAsync === 'function') {
    mailMod = mod as MailComposerModule;
  }
} catch {
  mailMod = null;
}

/** True when the mail-composer native module exists in this runtime. Note:
 *  the device may still have no mail account — composeEmail surfaces that. */
export const mailAvailable = mailMod !== null;

export const composeEmail = async (options: {
  subject: string;
  body?: string;
  attachment?: string;
}): Promise<void> => {
  if (!mailMod) throw new Error('Email unavailable in this runtime');
  if (!(await mailMod.isAvailableAsync())) {
    throw new Error('No email account is set up on this device');
  }
  await mailMod.composeAsync({
    subject: options.subject,
    body: options.body,
    attachments: options.attachment ? [options.attachment] : undefined,
  });
  void recordActivity({ eventType: 'share.emailed' });
};
