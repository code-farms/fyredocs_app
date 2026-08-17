/**
 * One-call activity tracking for feature code: writes the local row always,
 * and queues a server outbox copy when the event type is server-bound AND
 * the caller is signed in (guest activity stays on-device — guests' server
 * analytics already flow through the existing job pipeline).
 *
 * Auth state is passed in by the caller instead of read here: this module
 * stays React-free (toastQueue layering), and every call site already knows
 * its auth state.
 */

import { Platform } from 'react-native';
import Constants from 'expo-constants';

import { enqueueActivityOutbox, recordActivity } from '@/lib/library/store';
import { getSessionId } from './engine';
import { isServerEvent, type ActivityEventType, type ActivityStatus } from './events';

export interface TrackActivityInput {
  eventType: ActivityEventType;
  status?: ActivityStatus;
  docId?: string | null;
  toolId?: string;
  correlationId?: string;
  failureReason?: string;
  errorCode?: string;
  metadata?: Record<string, unknown>;
}

export const trackActivity = (
  input: TrackActivityInput,
  opts: { signedIn: boolean }
): void => {
  void recordActivity({
    eventType: input.eventType,
    docId: input.docId ?? null,
    status: input.status ?? 'success',
    metadata: { ...input.metadata, ...(input.toolId ? { toolId: input.toolId } : {}) },
  });

  if (!opts.signedIn || !isServerEvent(input.eventType)) return;

  void enqueueActivityOutbox({
    eventType: input.eventType,
    status: input.status ?? 'success',
    toolId: input.toolId,
    correlationId: input.correlationId,
    failureReason: input.failureReason,
    errorCode: input.errorCode,
    metadata: sanitizeServerMetadata(input.metadata),
    sessionId: getSessionId(),
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    appVersion: Constants.expoConfig?.version,
    occurredAt: new Date().toISOString(),
  });
};

/** Server metadata mirrors the local whitelist posture: scalars only. */
const sanitizeServerMetadata = (
  metadata?: Record<string, unknown>
): Record<string, string | number | boolean> | undefined => {
  if (!metadata) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
};
