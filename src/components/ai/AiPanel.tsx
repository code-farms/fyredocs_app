import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, FileDown, Layers, LogIn, RotateCcw, ScanText, Sparkles, Square } from 'lucide-react-native';

import { useAuth } from '@/auth/authContext';
import { useAiOp } from '@/hooks/useAiOp';
import { useAiQuota } from '@/hooks/useAiQuota';
import { useDocumentText } from '@/hooks/useLibrary';
import { checkCost, estimateRun, formatTokens } from '@/lib/ai/cost';
import { setPendingDeck } from '@/lib/ai/flashcardSession';
import { flashcardsToMarkdown, parseFlashcards, parseList } from '@/lib/ai/parse';
import { collectAiText, getAiProvider, type AiOp, type AiRequest } from '@/lib/ai/provider';
import {
  AiRequestError,
  buildAiRequest,
  checkBudget,
  chunkForMapReduce,
  selectPages,
  summariesAsPages,
} from '@/lib/ai/request';
import { translationForDisplay, translationToStoredText } from '@/lib/ai/translation';
import { AI_MAX_PAGES } from '@/lib/budgets';
import { clipboardAvailable, copyToClipboard } from '@/lib/clipboard';
import { splitPages } from '@/lib/docSearch';
import { formatDate } from '@/lib/format';
import { humanizeJobFailure } from '@/lib/jobErrors';
import { saveTextToLibrary } from '@/lib/library/importers';
import type { LocalDocument } from '@/lib/library/types';
import { canOpenInViewer } from '@/lib/openDocument';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { ActionSheet } from '@/components/ui/ActionSheet';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirm } from '@/components/ui/ConfirmSheet';
import { EmptyState } from '@/components/ui/EmptyState';
import { PromptModal } from '@/components/ui/PromptModal';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Typography';
import { PageRangeSheet } from '@/components/library/PageRangeSheet';
import { AskChat } from '@/components/ai/AskChat';
import { CitedText } from '@/components/ai/CitedText';
import { RewriteSheet } from '@/components/ai/RewriteSheet';

/**
 * The "AI" tab on the local document detail (Phase 23 §2): reading ops,
 * Ask, flashcards, translation and rewrite over the document's stored text
 * (text layer or OCR). Everything runs through the ai-service proxy, so it
 * is sign-in-only — guests get a hint, not a broken button.
 *
 * Cost honesty: every run is estimated the way the server reserves it
 * (input + output cap). A run the quota can't cover is refused up front with
 * the reset date; large or multi-part runs ask first. Over AI_MAX_PAGES the
 * whole-document scope is disabled — the user picks a range or explicitly
 * opts into summarizing in parts. Nothing is ever silently truncated.
 */

type DocOp = Exclude<AiOp, 'ask' | 'rewrite'>;

const OPS: { op: DocOp; label: string; saveAs: string }[] = [
  { op: 'summarize', label: 'Summarize', saveAs: 'Summary' },
  { op: 'keyPoints', label: 'Key points', saveAs: 'Key points' },
  { op: 'explain', label: 'Explain', saveAs: 'Explanation' },
  { op: 'actionItems', label: 'Action items', saveAs: 'Action items' },
  { op: 'notes', label: 'Study notes', saveAs: 'Notes' },
  { op: 'flashcards', label: 'Flashcards', saveAs: 'Flashcards' },
  { op: 'translate', label: 'Translate…', saveAs: 'Translation' },
];

const LIST_OPS = new Set<AiOp>(['keyPoints', 'actionItems']);

const LANGUAGES = ['English', 'Hindi', 'Spanish', 'French', 'German', 'Portuguese', 'Arabic', 'Bengali', 'Chinese', 'Japanese'];

export const AiPanel = ({ doc, onNeedText }: { doc: LocalDocument; onNeedText: () => void }) => {
  const router = useRouter();
  const colors = useColors();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const text = useDocumentText(doc.id);
  const quota = useAiQuota(isAuthenticated);
  const ai = useAiOp();

  const [scope, setScope] = useState<{ indices?: number[]; label: string } | null>(null);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const [otherLangOpen, setOtherLangOpen] = useState(false);
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const [lastOp, setLastOp] = useState<DocOp | null>(null);
  const [targetLang, setTargetLang] = useState('');
  const [parts, setParts] = useState<{ done: number; total: number } | null>(null);
  const cancelParts = useRef(false);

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

  const refreshQuota = () => void queryClient.invalidateQueries({ queryKey: ['ai', 'quota'] });

  /** Cost gate: false when refused or declined. */
  const affordable = async (requests: AiRequest[], calls = requests.length): Promise<boolean> => {
    const c = checkCost(estimateRun(requests), quota.data, calls);
    if (c.kind === 'insufficient') {
      toast.error(
        `Not enough AI quota left this month — this needs about ${formatTokens(c.estimate)} tokens and ${formatTokens(c.remaining)} remain. It resets ${formatDate(c.resetsAt)}.`,
      );
      return false;
    }
    if (c.kind === 'confirm') {
      const left = c.remaining !== undefined ? ` of the ${formatTokens(c.remaining)} you have left this month` : '';
      return confirm({
        title: calls > 1 ? `Run ${calls} AI requests?` : 'Run a large AI request?',
        message: `This uses up to about ${formatTokens(c.estimate)} tokens${left}.`,
        confirmLabel: 'Run',
      });
    }
    return true;
  };

  const runOp = async (op: DocOp, lang?: string) => {
    if (!effectiveScope) {
      setRangeOpen(true);
      return;
    }
    let request: AiRequest;
    try {
      request = buildAiRequest(op, selectPages(content, effectiveScope.indices), { targetLang: lang });
    } catch (err) {
      toast.error(err instanceof AiRequestError ? err.message : "Couldn't start that.");
      return;
    }
    if (!(await affordable([request]))) return;
    setLastOp(op);
    if (lang) setTargetLang(lang);
    await ai.run(request);
    refreshQuota();
  };

  /** Explicit map-reduce for documents over the page budget: summarize each
   *  AI_MAX_PAGES chunk, then summarize the summaries. Opt-in and confirmed
   *  (it is several requests), never a silent fallback. */
  const summarizeInParts = async () => {
    const provider = getAiProvider();
    if (!provider) return;
    const chunks = chunkForMapReduce(selectPages(content));
    const requests = chunks.map((c) => buildAiRequest('summarize', c));
    if (!(await affordable(requests, chunks.length + 1))) return;
    cancelParts.current = false;
    ai.reset();
    setLastOp('summarize');
    setParts({ done: 0, total: chunks.length });
    const summaries: string[] = [];
    for (let i = 0; i < requests.length; i++) {
      if (cancelParts.current) break;
      try {
        summaries.push((await collectAiText(provider.run(requests[i]))).text);
      } catch (err) {
        toast.error(humanizeJobFailure((err as { code?: string }).code, undefined));
        setParts(null);
        refreshQuota();
        return;
      }
      setParts({ done: i + 1, total: chunks.length });
    }
    setParts(null);
    if (cancelParts.current) {
      refreshQuota();
      return;
    }
    await ai.run(buildAiRequest('summarize', summariesAsPages(chunks, summaries)));
    refreshQuota();
  };

  const openPage = (pageIndex: number) => {
    if (!canOpenInViewer(doc)) {
      toast.info(`Page ${pageIndex + 1}`);
      return;
    }
    router.push({ pathname: '/viewer', params: { docId: doc.id, page: String(pageIndex) } });
  };

  const meta = OPS.find((o) => o.op === lastOp);
  const running = ai.state.status === 'running' || parts !== null;
  const answer = ai.state.text;
  const cards = lastOp === 'flashcards' && ai.state.status === 'done' ? parseFlashcards(answer) : [];

  const saveAs = async (name: string, body: string) => {
    try {
      const saved = await saveTextToLibrary(name, body);
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      toast.success('Saved to your library');
      router.push({ pathname: '/library/[id]', params: { id: saved.id } });
    } catch {
      toast.error("Couldn't save to the library.");
    }
  };

  const save = () => {
    if (!meta || !answer) return;
    if (lastOp === 'flashcards') return saveAs(`${doc.name} — Flashcards`, flashcardsToMarkdown(doc.name, cards));
    if (lastOp === 'translate') return saveAs(`${doc.name} — ${targetLang}`, translationToStoredText(answer));
    return saveAs(`${doc.name} — ${meta.saveAs}`, answer);
  };

  const copy = async () => {
    try {
      await copyToClipboard(lastOp === 'translate' ? translationForDisplay(answer) : answer);
      toast.success('Copied to clipboard');
    } catch {
      toast.error("Couldn't copy the text.");
    }
  };

  const resultBody = () => {
    if (parts) {
      return (
        <Text tone="muted" accessibilityLiveRegion="polite">
          Summarizing part {Math.min(parts.done + 1, parts.total)} of {parts.total}…
        </Text>
      );
    }
    if (running && !answer) return <Text tone="muted">Reading the document…</Text>;
    if (lastOp === 'flashcards') {
      if (running) return <Text tone="muted">Writing flashcards…</Text>;
      return cards.length > 0 ? (
        <Text>{cards.length} flashcards ready.</Text>
      ) : ai.state.status === 'done' ? (
        <Text tone="muted">No flashcards came back — try again or pick different pages.</Text>
      ) : null;
    }
    if (lastOp === 'translate') return <Text selectable>{translationForDisplay(answer)}</Text>;
    if (meta && LIST_OPS.has(meta.op) && !running) {
      return (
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
      );
    }
    return <CitedText text={answer} pageCount={pageCount} onCite={running ? undefined : openPage} />;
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
          <>
            <Text variant="caption" tone="muted" className="mt-2">
              This document has {pageCount} pages; AI reads up to {AI_MAX_PAGES} at a time so nothing is cut off silently.
            </Text>
            <View className="mt-2 items-start">
              <Button
                title={`Summarize all ${pageCount} pages in parts`}
                variant="outline"
                size="sm"
                disabled={running}
                icon={<Layers size={14} color={colors.primary} />}
                onPress={() => void summarizeInParts()}
              />
            </View>
          </>
        ) : null}
        <View className="mt-3 flex-row flex-wrap gap-2">
          {OPS.map((o) => (
            <Button
              key={o.op}
              title={o.label}
              size="sm"
              variant={lastOp === o.op ? 'primary' : 'outline'}
              disabled={running}
              onPress={() => (o.op === 'translate' ? setLangOpen(true) : void runOp(o.op))}
            />
          ))}
          <Button title="Simplify text…" size="sm" variant="outline" disabled={running} onPress={() => setRewriteOpen(true)} />
        </View>
        {quota.data ? (
          <Text variant="caption" tone="subtle" className="mt-3">
            {formatTokens(quota.data.remainingTokens)} of {formatTokens(quota.data.limitTokens)} AI tokens left this month
          </Text>
        ) : null}
      </Card>

      {(ai.state.status !== 'idle' || parts) && meta ? (
        <Card className="mt-3">
          <View className="mb-2 flex-row items-center justify-between">
            <Text className="font-semibold">
              {lastOp === 'translate' && targetLang ? `Translation · ${targetLang}` : meta.label}
            </Text>
            {running ? (
              <Button
                title="Stop"
                variant="ghost"
                size="sm"
                icon={<Square size={14} color={colors.primary} />}
                onPress={() => {
                  cancelParts.current = true;
                  ai.stop();
                }}
              />
            ) : null}
          </View>

          {resultBody()}

          {ai.state.status === 'error' ? (
            <View className="mt-3">
              <Text style={{ color: colors.destructive }}>{ai.state.error}</Text>
              <View className="mt-2">
                <Button
                  title="Try again"
                  variant="outline"
                  size="sm"
                  icon={<RotateCcw size={14} color={colors.primary} />}
                  onPress={() => void runOp(meta.op, lastOp === 'translate' ? targetLang : undefined)}
                />
              </View>
            </View>
          ) : null}

          {ai.state.status === 'done' && answer && !running ? (
            <>
              <Text variant="caption" tone="subtle" className="mt-3">
                AI can make mistakes — check important details against the pages cited.
              </Text>
              <View className="mt-3 flex-row flex-wrap gap-2">
                {lastOp === 'flashcards' && cards.length > 0 ? (
                  <Button
                    title="Review"
                    size="sm"
                    onPress={() => {
                      setPendingDeck(doc.name, cards);
                      router.push('/ai/flashcards');
                    }}
                  />
                ) : null}
                {clipboardAvailable && lastOp !== 'flashcards' ? (
                  <Button
                    title="Copy"
                    variant="outline"
                    size="sm"
                    icon={<Copy size={14} color={colors.primary} />}
                    onPress={() => void copy()}
                  />
                ) : null}
                {lastOp !== 'flashcards' || cards.length > 0 ? (
                  <Button
                    title="Save to library"
                    variant="outline"
                    size="sm"
                    icon={<FileDown size={14} color={colors.primary} />}
                    onPress={() => void save()}
                  />
                ) : null}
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
      <ActionSheet
        visible={langOpen}
        onClose={() => setLangOpen(false)}
        title="Translate into"
        actions={[
          ...LANGUAGES.map((lang) => ({ label: lang, onPress: () => void runOp('translate', lang) })),
          { label: 'Other language…', onPress: () => setOtherLangOpen(true) },
        ]}
      />
      <PromptModal
        visible={otherLangOpen}
        title="Translate into"
        placeholder="e.g. Marathi, Korean, Swahili"
        confirmLabel="Translate"
        onCancel={() => setOtherLangOpen(false)}
        onConfirm={(lang) => {
          setOtherLangOpen(false);
          if (lang.trim()) void runOp('translate', lang.trim());
        }}
      />
      <RewriteSheet visible={rewriteOpen} onClose={() => setRewriteOpen(false)} />
    </View>
  );
};
