import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';

import { useAuth } from '@/auth/authContext';
import { useAiOp } from '@/hooks/useAiOp';
import { useDocumentText } from '@/hooks/useLibrary';
import { AiRequestError, buildAiRequest, checkBudget, selectPages } from '@/lib/ai/request';
import { splitPages } from '@/lib/docSearch';
import { toast } from '@/lib/toast';
import { useColors } from '@/theme/colors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Typography';
import { AskChat } from '@/components/ai/AskChat';
import { CitedText } from '@/components/ai/CitedText';
import { PageOcrButton } from '@/components/viewer/PageOcrButton';

/**
 * The viewer's AI sheet (Phase 23 §2): page-scoped Explain / Summarize on
 * the page being read, and Ask over the document. Ask covers the whole
 * document within AI_MAX_PAGES; past it, the budget window around the
 * current page — stated in the sheet, never silently. Citations jump the
 * reader and close the sheet. Explain-SELECTED-text waits on text selection
 * (Phase 12's glyph-rect call), so page-level is the honest first cut.
 */

type Tab = 'page' | 'ask';
type PageOp = 'explain' | 'summarize';

export const ViewerAiSheet = ({
  visible,
  onClose,
  docId,
  currentPage,
  onJump,
}: {
  visible: boolean;
  onClose: () => void;
  docId: string;
  /** 0-based page being read when the sheet opened. */
  currentPage: number;
  onJump: (pageIndex: number) => void;
}) => {
  const router = useRouter();
  const colors = useColors();
  const { isAuthenticated } = useAuth();
  const text = useDocumentText(docId);
  const ai = useAiOp();
  const [tab, setTab] = useState<Tab>('page');
  const [op, setOp] = useState<PageOp | null>(null);
  const [opPage, setOpPage] = useState(currentPage);

  const content = text.data?.content ?? '';
  const pageCount = useMemo(() => (content ? splitPages(content).length : 0), [content]);
  const budget = checkBudget(pageCount, currentPage);
  const askScope = budget.ok
    ? { pages: selectPages(content), label: 'the whole document' }
    : {
        pages: selectPages(
          content,
          Array.from({ length: budget.suggestRange.end - budget.suggestRange.start + 1 }, (_, i) => budget.suggestRange.start + i),
        ),
        label: `pages ${budget.suggestRange.start + 1}–${budget.suggestRange.end + 1}`,
      };

  // A page result describes the page it was asked about; once the reader
  // moves on it is stale, so it is hidden rather than mislabelling the new page.
  const pageResultFresh = opPage === currentPage;

  const jump = (pageIndex: number) => {
    onClose();
    onJump(pageIndex);
  };

  const runPage = (next: PageOp) => {
    try {
      const request = buildAiRequest(next, selectPages(content, [currentPage]));
      setOp(next);
      setOpPage(currentPage);
      void ai.run(request);
    } catch (err) {
      toast.error(err instanceof AiRequestError ? 'This page has no extracted text.' : "Couldn't start that.");
    }
  };

  let body;
  if (!isAuthenticated) {
    body = (
      <View className="items-start gap-3 pb-2">
        <Text tone="muted">AI runs on FyreDocs servers, so it needs an account.</Text>
        <Button
          title="Sign in"
          size="sm"
          onPress={() => {
            onClose();
            router.push('/(auth)/sign-in');
          }}
        />
      </View>
    );
  } else if (!content.trim()) {
    body = (
      <View className="items-start gap-3 pb-2">
        <Text tone="muted">
          {"AI reads the document's text. Extract it once — digital PDFs extract instantly on your device."}
        </Text>
        <Button
          title="Extract text"
          size="sm"
          variant="outline"
          onPress={() => {
            onClose();
            router.push({ pathname: '/library/[id]', params: { id: docId, tab: 'text' } });
          }}
        />
        <PageOcrButton docId={docId} pageIndex={currentPage} pageCount={pageCount} label="Just this page" />
      </View>
    );
  } else if (tab === 'page') {
    body = (
      <View className="pb-2">
        <Text variant="body-sm" tone="muted">
          Page {currentPage + 1}
        </Text>
        <View className="mt-2 flex-row gap-2">
          <Button
            title="Explain this page"
            size="sm"
            variant={op === 'explain' && pageResultFresh ? 'primary' : 'outline'}
            disabled={ai.state.status === 'running'}
            onPress={() => runPage('explain')}
          />
          <Button
            title="Summarize page"
            size="sm"
            variant={op === 'summarize' && pageResultFresh ? 'primary' : 'outline'}
            disabled={ai.state.status === 'running'}
            onPress={() => runPage('summarize')}
          />
        </View>
        {ai.state.status !== 'idle' && pageResultFresh ? (
          <View className="mt-3 rounded-2xl bg-muted px-3 py-2" accessibilityLiveRegion="polite">
            {ai.state.text ? (
              <CitedText text={ai.state.text} pageCount={pageCount} onCite={ai.state.status === 'done' ? jump : undefined} />
            ) : ai.state.status === 'running' ? (
              <Text tone="muted">Reading the page…</Text>
            ) : null}
            {ai.state.status === 'error' ? <Text style={{ color: colors.destructive }}>{ai.state.error}</Text> : null}
          </View>
        ) : null}
      </View>
    );
  } else {
    body = (
      <View className="pb-2">
        <Text variant="caption" tone="muted" className="mb-2">
          Asking about {askScope.label}
          {budget.ok ? '' : ' — the document is longer than AI reads at once'}.
        </Text>
        <AskChat pages={askScope.pages} pageCount={pageCount} onCite={jump} />
      </View>
    );
  }

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Ask AI" maxHeightFraction={0.9}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {isAuthenticated && content.trim() ? (
          <View className="mb-3">
            <Segmented
              options={[
                { label: 'This page', value: 'page' as const },
                { label: 'Ask', value: 'ask' as const },
              ]}
              value={tab}
              onChange={setTab}
            />
          </View>
        ) : null}
        <ScrollView keyboardShouldPersistTaps="handled">{body}</ScrollView>
      </KeyboardAvoidingView>
    </BottomSheet>
  );
};
