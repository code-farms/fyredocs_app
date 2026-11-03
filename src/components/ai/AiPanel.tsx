import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, FileDown, LogIn, RotateCcw, ScanText, Sparkles, Square } from 'lucide-react-native';

import { useAuth } from '@/auth/authContext';
import { useAiOp } from '@/hooks/useAiOp';
import { useDocumentText } from '@/hooks/useLibrary';
import { parseList } from '@/lib/ai/parse';
import type { AiOp } from '@/lib/ai/provider';
import { AiRequestError, buildAiRequest, checkBudget, selectPages } from '@/lib/ai/request';
import { AI_MAX_PAGES } from '@/lib/budgets';
import { clipboardAvailable, copyToClipboard } from '@/lib/clipboard';
import { splitPages } from '@/lib/docSearch';
import { saveTextToLibrary } from '@/lib/library/importers';
import type { LocalDocument } from '@/lib/library/types';
import { canOpenInViewer } from '@/lib/openDocument';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Typography';
import { PageRangeSheet } from '@/components/library/PageRangeSheet';
import { AskChat } from '@/components/ai/AskChat';
import { CitedText } from '@/components/ai/CitedText';

/**
 * The "AI" tab on the local document detail (Phase 23 §2): one-shot reading
 * ops over the document's stored text (text layer or OCR). Everything runs
 * through the ai-service proxy, so it is sign-in-only — guests get a hint,
 * not a broken button. Over AI_MAX_PAGES the whole-document scope is
 * disabled and the user picks a range: long documents are never silently
 * truncated.
 */

type DocOp = Extract<AiOp, 'summarize' | 'explain' | 'keyPoints' | 'actionItems' | 'notes'>;

const OPS: { op: DocOp; label: string; saveAs: string }[] = [
  { op: 'summarize', label: 'Summarize', saveAs: 'Summary' },
  { op: 'keyPoints', label: 'Key points', saveAs: 'Key points' },
  { op: 'explain', label: 'Explain', saveAs: 'Explanation' },
  { op: 'actionItems', label: 'Action items', saveAs: 'Action items' },
  { op: 'notes', label: 'Study notes', saveAs: 'Notes' },
];

const LIST_OPS = new Set<AiOp>(['keyPoints', 'actionItems']);

export const AiPanel = ({ doc, onNeedText }: { doc: LocalDocument; onNeedText: () => void }) => {
  const router = useRouter();
  const colors = useColors();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const text = useDocumentText(doc.id);
  const ai = useAiOp();

  const [scope, setScope] = useState<{ indices?: number[]; label: string } | null>(null);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [lastOp, setLastOp] = useState<DocOp | null>(null);

  const content = text.data?.content ?? '';
  const pageCount = useMemo(() => (content ? splitPages(content).length : 0), [content]);
  const budget = checkBudget(pageCount);
  const effectiveScope = scope ?? (budget.ok ? { label: 'Whole document' } : null);

  if (!isAuthenticated) {
    return (
      <EmptyState
        icon={Sparkles}
        title="Sign in to use AI"
        subtitle="Summaries, key points and notes run on FyreDocs servers, so they need an account."
        action={
          <Button
            title="Sign in"
            icon={<LogIn size={16} color={colors.primaryForeground} />}
            onPress={() => router.push('/(auth)/sign-in')}
          />
        }
      />
    );
  }

  if (text.isLoading) return <Skeleton className="h-40 w-full rounded-2xl" />;

  if (!content.trim()) {
    return (
      <EmptyState
        icon={ScanText}
        title="Extract text first"
        subtitle="AI reads the document's text. Extract it once from the Text tab — digital PDFs extract instantly on your device."
        action={<Button title="Go to Text" variant="outline" onPress={onNeedText} />}
      />
    );
  }

  const runOp = (op: DocOp) => {
    if (!effectiveScope) {
      setRangeOpen(true);
      return;
    }
    try {
      const request = buildAiRequest(op, selectPages(content, effectiveScope.indices));
      setLastOp(op);
      void ai.run(request);
    } catch (err) {
      toast.error(err instanceof AiRequestError ? err.message : "Couldn't start that.");
    }
  };

  const openPage = (pageIndex: number) => {
    if (!canOpenInViewer(doc)) {
      toast.info(`Page ${pageIndex + 1}`);
      return;
    }
    router.push({ pathname: '/viewer', params: { docId: doc.id, page: String(pageIndex) } });
  };

  const meta = OPS.find((o) => o.op === lastOp);
  const running = ai.state.status === 'running';
  const answer = ai.state.text;

  const save = async () => {
    if (!meta || !answer) return;
    try {
      const saved = await saveTextToLibrary(`${doc.name} — ${meta.saveAs}`, answer);
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      toast.success(`Saved ${meta.saveAs.toLowerCase()} to your library`);
      router.push({ pathname: '/library/[id]', params: { id: saved.id } });
    } catch {
      toast.error("Couldn't save to the library.");
    }
  };

  const copy = async () => {
    try {
      await copyToClipboard(answer);
      toast.success('Copied to clipboard');
    } catch {
      toast.error("Couldn't copy the text.");
    }
  };

  return (
    <View>
      <Card>
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1">
            <Text variant="caption" tone="muted">
              Reading
            </Text>
            <Text className="font-medium">{effectiveScope?.label ?? `Pick up to ${AI_MAX_PAGES} pages`}</Text>
          </View>
          <Button title="Pages…" variant="ghost" size="sm" onPress={() => setRangeOpen(true)} />
        </View>
        {!budget.ok && !scope ? (
          <Text variant="caption" tone="muted" className="mt-2">
            This document has {pageCount} pages; AI reads up to {AI_MAX_PAGES} at a time so nothing is cut off silently.
          </Text>
        ) : null}
        <View className="mt-3 flex-row flex-wrap gap-2">
          {OPS.map((o) => (
            <Button
              key={o.op}
              title={o.label}
              size="sm"
              variant={lastOp === o.op ? 'primary' : 'outline'}
              disabled={running}
              onPress={() => runOp(o.op)}
            />
          ))}
        </View>
      </Card>

      {ai.state.status !== 'idle' && meta ? (
        <Card className="mt-3">
          <View className="mb-2 flex-row items-center justify-between">
            <Text className="font-semibold">{meta.label}</Text>
            {running ? (
              <Button
                title="Stop"
                variant="ghost"
                size="sm"
                icon={<Square size={14} color={colors.primary} />}
                onPress={ai.stop}
              />
            ) : null}
          </View>

          {running && !answer ? (
            <Text tone="muted" accessibilityLiveRegion="polite">
              Reading the document…
            </Text>
          ) : LIST_OPS.has(meta.op) && !running ? (
            <View className="gap-2">
              {parseList(answer).map((item, i) => (
                <View key={i} className="flex-row gap-2">
                  <Text tone="muted">•</Text>
                  <View className="flex-1">
                    <CitedText text={item} pageCount={pageCount} onCite={openPage} />
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <CitedText text={answer} pageCount={pageCount} onCite={running ? undefined : openPage} />
          )}

          {ai.state.status === 'error' ? (
            <View className="mt-3">
              <Text style={{ color: colors.destructive }}>{ai.state.error}</Text>
              <View className="mt-2">
                <Button
                  title="Try again"
                  variant="outline"
                  size="sm"
                  icon={<RotateCcw size={14} color={colors.primary} />}
                  onPress={() => runOp(meta.op)}
                />
              </View>
            </View>
          ) : null}

          {ai.state.status === 'done' && answer ? (
            <>
              <Text variant="caption" tone="subtle" className="mt-3">
                AI can make mistakes — check important details against the pages cited.
              </Text>
              <View className="mt-3 flex-row gap-2">
                {clipboardAvailable ? (
                  <Button
                    title="Copy"
                    variant="outline"
                    size="sm"
                    icon={<Copy size={14} color={colors.primary} />}
                    onPress={() => void copy()}
                  />
                ) : null}
                <Button
                  title="Save to library"
                  variant="outline"
                  size="sm"
                  icon={<FileDown size={14} color={colors.primary} />}
                  onPress={() => void save()}
                />
              </View>
            </>
          ) : null}
        </Card>
      ) : null}

      <Card className="mt-3">
        <Text className="mb-2 font-semibold">Ask about this document</Text>
        {effectiveScope ? (
          <AskChat
            key={effectiveScope.label}
            pages={selectPages(content, effectiveScope.indices)}
            pageCount={pageCount}
            onCite={openPage}
          />
        ) : (
          <Text variant="body-sm" tone="muted">
            Pick up to {AI_MAX_PAGES} pages above to ask questions about them.
          </Text>
        )}
      </Card>

      <PageRangeSheet
        visible={rangeOpen}
        onClose={() => setRangeOpen(false)}
        doc={doc}
        pageCountHint={pageCount}
        title="Pages for AI"
        confirmLabel="Use these pages"
        onConfirm={(sel) => {
          setRangeOpen(false);
          if (sel.indices.length > AI_MAX_PAGES) {
            toast.error(`Pick at most ${AI_MAX_PAGES} pages.`);
            return;
          }
          setScope({ indices: sel.indices, label: sel.label });
        }}
      />
    </View>
  );
};
