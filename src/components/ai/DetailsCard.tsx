import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AlertTriangle, Eye, EyeOff, PenLine, RefreshCw, Sparkles, Tag } from 'lucide-react-native';

import { ApiHttpError } from '@/api/client';
import { useAuth } from '@/auth/authContext';
import { useExtractDocument, useExtraction } from '@/hooks/useExtraction';
import { useDocumentTagIds, useLibraryMutations, useLocalTags } from '@/hooks/useLibrary';
import { aiAvailable } from '@/lib/ai/provider';
import { docTypeLabel, expiryWarning, fieldRows, formPairs, maskId } from '@/lib/ai/extraction';
import { ExtractionError } from '@/lib/ai/extractRun';
import { checkIdNumber } from '@/lib/ai/idNumbers';
import { isFlagEnabled } from '@/lib/flags';
import { formatRelative } from '@/lib/format';
import { humanizeJobFailure } from '@/lib/jobErrors';
import type { LocalDocument } from '@/lib/library/types';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ExtractionActions } from '@/components/ai/ExtractionActions';
import { Text } from '@/components/ui/Typography';

/**
 * "Details" on the local document detail (Phase 23 §3): what AI understood
 * about the document — its type, typed fields, form fields and tables — plus
 * one-tap suggestions (rename, tag) that never apply themselves.
 *
 * Lives in the Preview view, not the AI tab: stored fields are local data
 * and stay readable offline, signed out, or with AI switched off. Running
 * (or re-running) extraction is what needs AI + sign-in.
 *
 * ID numbers render masked (last 4) until revealed; nothing here is ever
 * sent anywhere but the device's own database.
 */
export const DetailsCard = ({ doc }: { doc: LocalDocument }) => {
  const colors = useColors();
  const { isAuthenticated } = useAuth();
  const stored = useExtraction(doc.id);
  const extract = useExtractDocument();
  const mut = useLibraryMutations();
  const tags = useLocalTags();
  const tagIds = useDocumentTagIds(doc.id);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());

  const canRun = isAuthenticated && aiAvailable() && isFlagEnabled('aiReading');
  const data = stored.data;

  const run = () =>
    extract.mutate(doc, {
      onError: (err) =>
        toast.error(
          err instanceof ExtractionError
            ? err.message
            : humanizeJobFailure(err instanceof ApiHttpError ? err.code : undefined, undefined),
        ),
    });

  if (stored.isLoading) return null;

  if (!data) {
    if (!canRun) return null;
    return (
      <Card className="mt-3">
        <View className="flex-row items-center gap-3">
          <Sparkles size={18} color={colors.primary} />
          <View className="flex-1">
            <Text className="font-medium">Understand this document</Text>
            <Text variant="caption" tone="muted">
              Detect its type and pull out names, dates, totals and tables.
            </Text>
          </View>
        </View>
        <View className="mt-3">
          <Button title="Detect details" size="sm" variant="outline" loading={extract.isPending} onPress={run} />
        </View>
      </Card>
    );
  }

  const { extraction, extractedAt } = data;
  const label = docTypeLabel(extraction);
  // Category renders (and is edited) in ExtractionActions.
  const rows = fieldRows(extraction).filter((r) => r.key !== 'category');
  const pairs = formPairs(extraction);
  const expiry = expiryWarning(extraction);
  const idCheck =
    extraction.docType === 'id_document' && typeof extraction.fields.documentNumber === 'string'
      ? checkIdNumber(extraction.subtype, extraction.fields.documentNumber)
      : null;
  const suggestedName = extraction.title && extraction.title !== doc.name ? extraction.title : null;
  const typeTag = extraction.docType !== 'other' ? label : null;
  const existingTag = typeTag ? (tags.data ?? []).find((t) => t.name.toLowerCase() === typeTag.toLowerCase()) : undefined;
  const alreadyTagged = !!existingTag && (tagIds.data ?? []).includes(existingTag.id);

  const toggle = (key: string) =>
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const tagIt = async () => {
    if (!typeTag) return;
    try {
      const tag = existingTag ?? (await mut.createTag.mutateAsync({ name: typeTag }));
      await mut.attachTag.mutateAsync({ documentId: doc.id, tagId: tag.id });
      toast.success(`Tagged as ${typeTag}`);
    } catch {
      toast.error("Couldn't add the tag.");
    }
  };

  return (
    <Card className="mt-3">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="font-semibold">Details</Text>
        <View className="flex-row gap-1.5">
          {extraction.confidence > 0 && extraction.confidence < 0.5 ? <Badge variant="warning" label="Low confidence" /> : null}
          <Badge variant="info" label={label} />
        </View>
      </View>

      {expiry ? (
        <View className="mt-2 flex-row items-center gap-1.5">
          <AlertTriangle size={14} color={colors.destructive} />
          <Text variant="caption" style={{ color: colors.destructive }}>
            {expiry === 'expired' ? 'This document has expired' : 'Expires within 60 days'}
          </Text>
        </View>
      ) : null}

      {idCheck === 'invalid' ? (
        <View className="mt-2 flex-row items-center gap-1.5">
          <AlertTriangle size={14} color={colors.destructive} />
          <Text variant="caption" style={{ color: colors.destructive }}>
            {`This number doesn't match the ${label} format — check it against the card`}
          </Text>
        </View>
      ) : null}

      {rows.length > 0 ? (
        <View className="mt-3 gap-2">
          {rows.map((r) => {
            const hidden = r.sensitive && !revealed.has(r.key);
            return (
              <View key={r.key} className="flex-row items-start gap-3">
                <Text variant="body-sm" tone="muted" className="w-28">
                  {r.label}
                </Text>
                <Text variant="body-sm" className="flex-1" selectable={!hidden}>
                  {hidden ? maskId(r.value) : r.value}
                </Text>
                {r.sensitive ? (
                  <Pressable
                    onPress={() => toggle(r.key)}
                    accessibilityRole="button"
                    accessibilityLabel={hidden ? `Show ${r.label.toLowerCase()}` : `Hide ${r.label.toLowerCase()}`}
                    hitSlop={8}>
                    {hidden ? <Eye size={16} color={colors.primary} /> : <EyeOff size={16} color={colors.primary} />}
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : (
        <Text variant="body-sm" tone="muted" className="mt-2">
          No specific fields were found.
        </Text>
      )}

      {pairs.length > 0 ? (
        <View className="mt-3 gap-1.5">
          {pairs.map((p, i) => (
            <View key={i} className="flex-row gap-3">
              <Text variant="body-sm" tone="muted" className="w-28">
                {p.key}
              </Text>
              <Text variant="body-sm" className="flex-1" selectable>
                {p.value || '—'}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <ExtractionActions doc={doc} extraction={extraction} />

      {suggestedName || (typeTag && !alreadyTagged) ? (
        <View className="mt-3 flex-row flex-wrap gap-2">
          {suggestedName ? (
            <Button
              title={`Rename to “${suggestedName}”`}
              size="sm"
              variant="outline"
              icon={<PenLine size={14} color={colors.primary} />}
              onPress={() =>
                mut.update.mutate(
                  { id: doc.id, patch: { name: suggestedName } },
                  { onSuccess: () => toast.success('Renamed'), onError: () => toast.error("Couldn't rename.") },
                )
              }
            />
          ) : null}
          {typeTag && !alreadyTagged ? (
            <Button
              title={`Tag as ${typeTag}`}
              size="sm"
              variant="outline"
              icon={<Tag size={14} color={colors.primary} />}
              onPress={() => void tagIt()}
            />
          ) : null}
        </View>
      ) : null}

      <View className="mt-3 flex-row items-center justify-between">
        <Text variant="caption" tone="subtle">
          Detected {formatRelative(new Date(extractedAt))} · check against the original
        </Text>
        {canRun ? (
          <Button
            title="Re-detect"
            size="sm"
            variant="ghost"
            loading={extract.isPending}
            icon={<RefreshCw size={14} color={colors.primary} />}
            onPress={run}
          />
        ) : null}
      </View>
    </Card>
  );
};
