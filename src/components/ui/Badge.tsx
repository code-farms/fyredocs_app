import { View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';

import { useColors, type ThemeColors } from '@/theme/colors';
import { Text } from '@/components/ui/Typography';

/**
 * Status pill on the *-subtle token pairs. One component for every status
 * rendered in the app — upload states, job states, export states — replacing
 * the three hand-rolled inline styles that used to disagree with each other.
 */

export type BadgeVariant = 'success' | 'warning' | 'destructive' | 'info' | 'muted';

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  success: 'bg-success-subtle',
  warning: 'bg-warning-subtle',
  destructive: 'bg-destructive-subtle',
  info: 'bg-info-subtle',
  muted: 'bg-muted',
};

const TEXT_CLASSES: Record<BadgeVariant, string> = {
  success: 'text-success-subtle-foreground',
  warning: 'text-warning-subtle-foreground',
  destructive: 'text-destructive-subtle-foreground',
  info: 'text-info-subtle-foreground',
  muted: 'text-muted-foreground',
};

const iconColor = (variant: BadgeVariant, colors: ThemeColors): string => {
  switch (variant) {
    case 'success':
      return colors.successSubtleForeground;
    case 'warning':
      return colors.warningSubtleForeground;
    case 'destructive':
      return colors.destructiveSubtleForeground;
    case 'info':
      return colors.infoSubtleForeground;
    default:
      return colors.mutedForeground;
  }
};

interface BadgeProps {
  variant: BadgeVariant;
  label: string;
  icon?: LucideIcon;
  className?: string;
}

export const Badge = ({ variant, label, icon: Icon, className = '' }: BadgeProps) => {
  const colors = useColors();
  return (
    <View
      className={`flex-row items-center gap-1 self-start rounded-full px-2 py-0.5 ${BADGE_CLASSES[variant]} ${className}`}>
      {Icon ? <Icon size={11} color={iconColor(variant, colors)} /> : null}
      <Text variant="caption" className={`font-medium ${TEXT_CLASSES[variant]}`}>
        {label}
      </Text>
    </View>
  );
};

/**
 * Canonical status → badge mapping. Pure data, unit-tested, and the single
 * place a new status gets a face. Upload states come from ScanSessionContext
 * / file uploads, job states from useJob, export/document states from their
 * APIs.
 */
export type KnownStatus =
  // uploads
  | 'pending'
  | 'uploading'
  | 'uploaded'
  // jobs
  | 'queued'
  | 'processing'
  | 'completed'
  | 'expired'
  // documents / exports
  | 'ready'
  // shared
  | 'failed';

export const STATUS_BADGE: Record<KnownStatus, { variant: BadgeVariant; label: string }> = {
  pending: { variant: 'muted', label: 'Uploading' },
  uploading: { variant: 'muted', label: 'Uploading' },
  uploaded: { variant: 'success', label: 'Uploaded' },
  queued: { variant: 'muted', label: 'Queued' },
  processing: { variant: 'info', label: 'Processing' },
  completed: { variant: 'success', label: 'Done' },
  expired: { variant: 'warning', label: 'Expired' },
  ready: { variant: 'success', label: 'Ready' },
  failed: { variant: 'destructive', label: 'Failed' },
};

/** Renders the canonical badge for a status; unknown statuses render muted as-is. */
export const StatusBadge = ({ status, className }: { status: string; className?: string }) => {
  const known = STATUS_BADGE[status as KnownStatus];
  return (
    <Badge
      variant={known?.variant ?? 'muted'}
      label={known?.label ?? status}
      className={className}
    />
  );
};
