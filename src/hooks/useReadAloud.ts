import { useEffect, useMemo, useRef, useState } from 'react';

import {
  maxUtteranceLength,
  pauseSpeaking,
  resumeSpeaking,
  speak,
  speechPauseSupported,
  stopSpeaking,
} from '@/lib/speech';
import { enqueue } from '@/lib/toastQueue';
import {
  chunkForSpeech,
  firstReadablePosition,
  nextPosition,
  pageSentences,
  type TtsPosition,
} from '@/lib/tts/sentences';

/**
 * Read-aloud controller (Phase 13). Drives the engine ONE utterance at a
 * time via `onDone` — `Speech.stop()` deletes the whole native queue, and
 * Android has no pause, so position must live here, not in the engine.
 * Android "pause" is stop-and-remember; resume re-speaks from the current
 * sentence chunk. iOS pauses truly, mid-word.
 *
 * A generation counter guards every native callback: stale `onDone`s from a
 * stopped utterance must never advance the new playback. Inputs are
 * mirrored into refs post-commit (they're only read from those callbacks),
 * so rate/voice changes apply at the next utterance boundary — no restart.
 */

export type ReadAloudStatus = 'idle' | 'speaking' | 'paused';

export interface ReadAloudPosition extends TtsPosition {
  /** Sub-sentence chunk index (over-long sentences only); UI ignores it. */
  chunk: number;
}

interface UseReadAloudArgs {
  /** Stored document text (\f page separators), null when absent. */
  content: string | null;
  /** Rendered page count — OCR page splits can drift; page jumps clamp. */
  pageCount: number;
  rate: number;
  /** Voice identifier; '' = system default. */
  voice: string;
  /** Fired when playback crosses onto a new page (the viewer follows). */
  onPageChange: (page: number) => void;
}

const START: ReadAloudPosition = { page: 0, sentence: 0, chunk: 0 };

export const useReadAloud = ({ content, pageCount, rate, voice, onPageChange }: UseReadAloudArgs) => {
  const pages = useMemo(() => pageSentences(content ?? ''), [content]);

  const [status, setStatus] = useState<ReadAloudStatus>('idle');
  const [position, setPosition] = useState<ReadAloudPosition>(START);

  const genRef = useRef(0);
  const posRef = useRef<ReadAloudPosition>(START);
  const statusRef = useRef<ReadAloudStatus>('idle');
  const pagesRef = useRef(pages);
  const rateRef = useRef(rate);
  const voiceRef = useRef(voice);
  const onPageChangeRef = useRef(onPageChange);
  const pageCountRef = useRef(pageCount);
  useEffect(() => {
    pagesRef.current = pages;
    rateRef.current = rate;
    voiceRef.current = voice;
    onPageChangeRef.current = onPageChange;
    pageCountRef.current = pageCount;
  }, [pages, rate, voice, onPageChange, pageCount]);

  const setBoth = (next: ReadAloudStatus) => {
    statusRef.current = next;
    setStatus(next);
  };
  const moveTo = (next: ReadAloudPosition) => {
    posRef.current = next;
    setPosition(next);
  };

  // A function declaration (not useCallback) because it recurses; it reads
  // exclusively refs and is only ever invoked from event/native callbacks.
  function speakCurrent(gen: number) {
    const pos = posRef.current;
    const chunks = chunkForSpeech(pagesRef.current[pos.page]?.[pos.sentence] ?? '', maxUtteranceLength);
    const text = chunks[Math.min(pos.chunk, chunks.length - 1)];
    if (!text) {
      setBoth('idle');
      return;
    }
    speak(text, {
      voice: voiceRef.current || undefined,
      rate: rateRef.current,
      onDone: () => {
        if (genRef.current !== gen) return;
        if (pos.chunk + 1 < chunks.length) {
          moveTo({ ...pos, chunk: pos.chunk + 1 });
          speakCurrent(gen);
          return;
        }
        const next = nextPosition(pagesRef.current, pos);
        if (!next) {
          setBoth('idle');
          moveTo({ ...pos, sentence: 0, chunk: 0 });
          enqueue('info', 'End of document');
          return;
        }
        if (next.page !== pos.page) {
          onPageChangeRef.current(Math.min(Math.max(1, pageCountRef.current) - 1, next.page));
        }
        moveTo({ ...next, chunk: 0 });
        speakCurrent(gen);
      },
      onError: () => {
        if (genRef.current !== gen) return;
        setBoth('idle');
        enqueue('error', "Couldn't read this aloud");
      },
    });
  }

  /** Starts (or re-targets) playback; an empty tapped page starts from the
   *  next readable one. */
  const playFrom = (page: number, sentence = 0) => {
    const all = pagesRef.current;
    const target: TtsPosition | null = all[page]?.length
      ? { page, sentence: Math.min(sentence, all[page].length - 1) }
      : firstReadablePosition(all, page);
    if (!target) {
      enqueue('info', 'Nothing to read from here');
      return;
    }
    const gen = ++genRef.current;
    stopSpeaking(); // also flushes an iOS paused utterance out of the way
    moveTo({ ...target, chunk: 0 });
    setBoth('speaking');
    speakCurrent(gen);
  };

  const pause = () => {
    if (statusRef.current !== 'speaking') return;
    if (speechPauseSupported) {
      pauseSpeaking();
    } else {
      // Android: gen bump FIRST so the stop's callbacks can't advance.
      genRef.current += 1;
      stopSpeaking();
    }
    setBoth('paused');
  };

  const resume = () => {
    if (statusRef.current !== 'paused') return;
    setBoth('speaking');
    if (speechPauseSupported) {
      resumeSpeaking();
    } else {
      speakCurrent(++genRef.current); // re-speak from the sentence chunk
    }
  };

  const stop = () => {
    genRef.current += 1;
    stopSpeaking();
    setBoth('idle');
    moveTo({ ...posRef.current, sentence: 0, chunk: 0 });
  };

  // Kill the engine when the screen unmounts or the text changes under us.
  useEffect(
    () => () => {
      genRef.current += 1;
      stopSpeaking();
    },
    [content]
  );

  const sentenceCountFor = (page: number) => pages[page]?.length ?? 0;

  return { status, position, playFrom, pause, resume, stop, sentenceCountFor };
};
