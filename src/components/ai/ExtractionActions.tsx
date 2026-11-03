import { useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Contact, Copy, FileSpreadsheet, Receipt } from 'lucide-react-native';

import { shareContactCard, shareExpenseCsv, shareTableCsv } from '@/lib/ai/exportActions';
import { formPairs, type Extraction } from '@/lib/ai/extraction';
import { saveExtraction } from '@/lib/ai/extractRun';
import { clipboardAvailable, copyToClipboard } from '@/lib/clipboard';
import type { LocalDocument } from '@/lib/library/types';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { ActionSheet } from '@/components/ui/ActionSheet';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Typography';

/** Mirrors ai-service extract.ReceiptCategories — the server coerces to it. */
export const RECEIPT_CATEGORIES = [
  'food',
  'groceries',
  'transport',
  'travel',
  'lodging',
  'fuel',
  'shopping',
  'utilities',
  'health',
  'entertainment',
  'office',
  'other',
] as const;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * What the specialized scanners DO with an extraction (Phase 23 §5):
 * business card → contact (.vcf), receipt → editable category + expense
 * CSV of every receipt, tables → CSV, forms → copy. All exports go through
 * the share sheet; nothing is uploaded.
 */
export const ExtractionActions = ({ doc, extraction }: { doc: LocalDocument; extraction: Extraction }) => {
  const colors = useColors();
  const queryClient = useQueryClient();
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const guard = async (fn: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await fn();
    } catch {
      toast.error(failure);
    } finally {
      setBusy(false);
    }
  };

  const setCategory = (category: string) =>
    void guard(async () => {
      await saveExtraction(doc.id, { ...extraction, fields: { ...extraction.fields, category } });
      await queryClient.invalidateQueries({ queryKey: ['library', 'extraction', doc.id] });
    }, "Couldn't change the category.");

  const tables = extraction.tables;
  const pairs = formPairs(extraction);
  const category = typeof extraction.fields.category === 'string' ? extraction.fields.category : 'other';

  return (
    <View className="mt-3 gap-2">
      {extraction.docType === 'business_card' ? (
        <Button
          title="Save contact"
          size="sm"
          variant="outline"
          disabled={busy}
          icon={<Contact size={14} color={colors.primary} />}
          accessibilityHint="Shares a vCard your Contacts app can import"
          onPress={() => void guard(() => shareContactCard(extraction, doc.name), "Couldn't create the contact card.")}
        />
      ) : null}

      {extraction.docType === 'receipt' ? (
        <>
          <View className="flex-row items-center justify-between">
            <Text variant="body-sm" tone="muted">
              Category: <Text variant="body-sm">{cap(category)}</Text>
            </Text>
            <Button title="Change" size="sm" variant="ghost" disabled={busy} onPress={() => setCategoryOpen(true)} />
          </View>
          <Button
            title="Export all receipts (CSV)"
            size="sm"
            variant="outline"
            disabled={busy}
            icon={<Receipt size={14} color={colors.primary} />}
            onPress={() =>
              void guard(async () => {
                const n = await shareExpenseCsv();
                if (n === 0) toast.info('No receipts with detected details yet.');
              }, "Couldn't export the receipts.")
            }
          />
        </>
      ) : null}

      {tables.map((t, i) => (
        <View key={i} className="rounded-xl border border-border px-3 py-2">
          <Text variant="body-sm" className="font-medium">
            {t.title || `Table ${i + 1}`}
          </Text>
          <Text variant="caption" tone="muted">
            {plural(t.rows.length, 'row')} × {plural(Math.max(t.header.length, t.rows[0]?.length ?? 0), 'column')}
          </Text>
          {t.header.length > 0 ? (
            <Text variant="caption" tone="muted" numberOfLines={1} className="mt-1">
              {t.header.join(' · ')}
            </Text>
          ) : null}
          <View className="mt-2 items-start">
            <Button
              title="Export CSV"
              size="sm"
              variant="ghost"
              disabled={busy}
              icon={<FileSpreadsheet size={14} color={colors.primary} />}
              onPress={() => void guard(() => shareTableCsv(t, doc.name, i), "Couldn't export the table.")}
            />
          </View>
        </View>
      ))}

      {pairs.length > 0 && clipboardAvailable ? (
        <Button
          title="Copy form fields"
          size="sm"
          variant="outline"
          icon={<Copy size={14} color={colors.primary} />}
          onPress={() =>
            void guard(async () => {
              await copyToClipboard(pairs.map((p) => `${p.key}: ${p.value}`).join('\n'));
              toast.success('Copied to clipboard');
            }, "Couldn't copy the fields.")
          }
        />
      ) : null}

      <ActionSheet
        visible={categoryOpen}
        onClose={() => setCategoryOpen(false)}
        title="Expense category"
        actions={RECEIPT_CATEGORIES.map((c) => ({ label: cap(c), onPress: () => setCategory(c) }))}
      />
    </View>
  );
};
