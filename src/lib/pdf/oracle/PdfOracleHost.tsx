import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { WebView as WebViewType, WebViewMessageEvent } from 'react-native-webview';
import { z } from 'zod';

import { onMemoryWarning } from '@/lib/memoryPressure';
import {
  _oracleInternals,
  pdfOracleAvailable,
  PdfOracleError,
  type OracleRequest,
  type PageText,
} from './index';

/**
 * The oracle's host — one hidden WebView, mounted once in the root layout
 * (the ConfirmHost pattern), serving the module-level queue in ./index.ts.
 *
 * Deliberate behaviours:
 * - LAZY: renders null (and does not require() the 1.8 MB pdf.js source)
 *   until the first request arrives. A WebView process is 30–60 MB.
 * - IDLE UNMOUNT after 60 s, and immediately on a memory warning — the
 *   reader matters, the oracle doesn't.
 * - SERIAL: one request in flight. pdf.js runs on the WebView's single main
 *   thread; parallel getDocument calls only multiply peak memory.
 * - GENERATIONAL: every mount gets a generation, and messages from a
 *   replaced WebView are dropped.
 * - DEGRADED after 3 crashes in a session: reject immediately, never stutter.
 *
 * Security posture: this page parses attacker-controlled PDFs and holds
 * postMessage. It gets no origin (source={{html}}), no file access, no
 * navigation (onShouldStartLoadWithRequest always false), pdf.js runs with
 * isEvalSupported:false, and every inbound message is zod-validated.
 */

const IDLE_UNMOUNT_MS = 60_000;
const MAX_CRASHES = 3;
/** Dense pages can carry thousands of items; cap the bridge payload. */
const MAX_ITEMS = 20_000;

const itemSchema = z.object({
  str: z.string(),
  bx: z.number(),
  by: z.number(),
  ex: z.number(),
  ey: z.number(),
  tx: z.number(),
  ty: z.number(),
  eol: z.boolean(),
});

const messageSchema = z.discriminatedUnion('type', [
  z.object({ v: z.literal(1), type: z.literal('ready') }),
  z.object({
    v: z.literal(1),
    type: z.literal('result'),
    id: z.number(),
    width: z.number(),
    height: z.number(),
    rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
    items: z.array(itemSchema),
    text: z.string(),
    offsets: z.array(z.number()),
    truncated: z.boolean(),
  }),
  z.object({
    v: z.literal(1),
    type: z.literal('error'),
    id: z.number(),
    kind: z.enum(['parse', 'encrypted']),
    message: z.string().optional(),
  }),
]);

/**
 * The driver that runs inside the WebView, appended after the two pdf.js
 * IIFEs. Communicates via window.__oracleDispatch (RN→page, injected) and
 * ReactNativeWebView.postMessage (page→RN). Geometry per item: baseline
 * start/end + the top corner at the start, all mapped through
 * viewport.transform (the only correct y-flip — VH-y breaks /Rotate 90/270)
 * and normalized 0..1. See oracleMath.ts for why endpoints, not vectors.
 */
const DRIVER_JS = String.raw`
(function () {
  var post = function (msg) { window.ReactNativeWebView.postMessage(JSON.stringify(msg)); };
  var r4 = function (v) { return Math.round(v * 10000) / 10000; };

  window.__oracleDispatch = function (payload) {
    var req;
    try { req = JSON.parse(payload); } catch (e) { return; }
    handle(req).catch(function (e) {
      var kind = (e && e.name === 'PasswordException') ? 'encrypted' : 'parse';
      post({ v: 1, type: 'error', id: req.id, kind: kind, message: String(e && e.message || e) });
    });
  };

  async function handle(req) {
    var bytes = new Uint8Array(await (await fetch('data:application/pdf;base64,' + req.b64)).arrayBuffer());
    var task = pdfjsLib.getDocument({
      data: bytes,
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      useWorkerFetch: false,
      stopAtErrors: false,
      verbosity: 0,
    });
    var pdf = await task.promise;
    try {
      var page = await pdf.getPage(req.page + 1);
      // No rotation param: defaults to page.rotate, matching what the native
      // rasterizers draw.
      var viewport = page.getViewport({ scale: 1 });
      var VW = viewport.width, VH = viewport.height;
      var tc = await page.getTextContent({ includeMarkedContent: false });

      var items = [];
      var text = '';
      var offsets = [];
      var truncated = false;
      for (var i = 0; i < tc.items.length; i += 1) {
        if (items.length >= ${MAX_ITEMS}) { truncated = true; break; }
        var it = tc.items[i];
        if (typeof it.str !== 'string') continue;
        var T = it.transform;
        var sx = Math.hypot(T[0], T[1]) || 1;
        var sy = Math.hypot(T[2], T[3]) || 1;
        // Baseline start/end and the glyph-top corner, in USER space (y-up).
        var b = [T[4], T[5]];
        var e2 = [T[4] + (T[0] / sx) * it.width, T[5] + (T[1] / sx) * it.width];
        var t2 = [T[4] + (T[2] / sy) * it.height, T[5] + (T[3] / sy) * it.height];
        // Through the viewport (applies /Rotate and the y-flip), then 0..1.
        var B = pdfjsLib.Util.applyTransform(b, viewport.transform);
        var E = pdfjsLib.Util.applyTransform(e2, viewport.transform);
        var P = pdfjsLib.Util.applyTransform(t2, viewport.transform);
        offsets.push(text.length);
        text += it.str;
        if (it.hasEOL) text += ' ';
        items.push({
          str: it.str,
          bx: r4(B[0] / VW), by: r4(B[1] / VH),
          ex: r4(E[0] / VW), ey: r4(E[1] / VH),
          tx: r4(P[0] / VW), ty: r4(P[1] / VH),
          eol: !!it.hasEOL,
        });
      }
      post({
        v: 1, type: 'result', id: req.id,
        width: VW, height: VH, rotation: viewport.rotation % 360,
        items: items, text: text, offsets: offsets, truncated: truncated,
      });
    } finally {
      await pdf.destroy();
    }
  }

  post({ v: 1, type: 'ready' });
})();
`;

/** Builds the oracle page. Called from an event handler, never render — the
 *  require() here is what keeps 1.8 MB out of cold start and jest. */
const buildHtml = (): string => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const src = require('./pdfjsSource.gen') as {
    PDFJS_WORKER_SRC: string;
    PDFJS_LIB_SRC: string;
  };
  // Worker FIRST: pdf.mjs takes the fake-worker path when
  // globalThis.pdfjsWorker is already present (verified in 6.2.108).
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>
<script>${src.PDFJS_WORKER_SRC}</script>
<script>${src.PDFJS_LIB_SRC}</script>
<script>${DRIVER_JS}</script>
</body></html>`;
};

export const PdfOracleHost = () => {
  /** Non-null while the WebView should exist — doubles as the mount flag. */
  const [html, setHtml] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const webRef = useRef<WebViewType>(null);
  const readyRef = useRef(false);
  const currentRef = useRef<OracleRequest | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const crashesRef = useRef(0);

  const failCurrent = (err: PdfOracleError) => {
    const req = currentRef.current;
    currentRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    req?.reject(err);
  };

  const armIdleUnmount = () => {
    if (idleRef.current) clearTimeout(idleRef.current);
    idleRef.current = setTimeout(() => {
      if (!currentRef.current && !_oracleInternals.hasPending()) {
        readyRef.current = false;
        setHtml(null);
      }
    }, IDLE_UNMOUNT_MS);
  };

  const pump = useCallback(() => {
    if (!html) {
      setHtml(buildHtml()); // requests stay queued until 'ready'
      return;
    }
    if (!readyRef.current || currentRef.current) return;
    const req = _oracleInternals.takeNext();
    if (!req) {
      armIdleUnmount();
      return;
    }
    currentRef.current = req;
    timerRef.current = setTimeout(() => {
      // The page may be wedged on a malformed PDF; reload rather than trust it.
      failCurrent(new PdfOracleError('timeout'));
      readyRef.current = false;
      webRef.current?.reload();
    }, req.timeoutMs);
    const payload = JSON.stringify({ id: req.id, b64: req.pdfBase64, page: req.pageIndex });
    webRef.current?.injectJavaScript(
      `window.__oracleDispatch(${JSON.stringify(payload)}); true;`
    );
  }, [html]);

  // Serve the module-level queue.
  useEffect(() => _oracleInternals.attach(pump), [pump]);

  // Memory pressure: the oracle is a nice-to-have; drop it first.
  useEffect(
    () =>
      onMemoryWarning(() => {
        failCurrent(new PdfOracleError('crashed', 'memory pressure'));
        readyRef.current = false;
        setHtml(null);
      }),
    []
  );

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (idleRef.current) clearTimeout(idleRef.current);
    },
    []
  );

  const onCrash = () => {
    // Expected after backgrounding (the OS reclaims WebView processes), not
    // an anomaly — unless it keeps happening.
    crashesRef.current += 1;
    failCurrent(new PdfOracleError('crashed'));
    readyRef.current = false;
    if (crashesRef.current >= MAX_CRASHES) {
      _oracleInternals.markDegraded();
      setHtml(null);
      return;
    }
    setGeneration((g) => g + 1); // remount the WebView
  };

  const onMessage = (event: WebViewMessageEvent) => {
    let parsed: z.infer<typeof messageSchema>;
    try {
      parsed = messageSchema.parse(JSON.parse(event.nativeEvent.data));
    } catch {
      return; // hostile or garbled — never throw into RN
    }
    if (parsed.type === 'ready') {
      readyRef.current = true;
      pump();
      return;
    }
    const req = currentRef.current;
    if (!req || parsed.id !== req.id) return; // stale generation or cancelled
    if (timerRef.current) clearTimeout(timerRef.current);
    currentRef.current = null;
    if (parsed.type === 'error') {
      req.reject(new PdfOracleError(parsed.kind, parsed.message));
    } else {
      const { v: _v, type: _t, id: _id, ...page } = parsed;
      req.resolve(page as PageText);
    }
    pump();
  };

  if (!pdfOracleAvailable || html === null) return null;

  // The WebView require stays INSIDE the mount path so the web bundle never
  // touches the native module (the pdf.js source is required in buildHtml,
  // also event-time only).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { WebView } = require('react-native-webview') as typeof import('react-native-webview');

  return (
    <View style={{ width: 0, height: 0 }} pointerEvents="none">
      <WebView
        key={generation}
        ref={webRef}
        source={{ html }}
        originWhitelist={['about:blank']}
        allowFileAccess={false}
        javaScriptCanOpenWindowsAutomatically={false}
        mixedContentMode="never"
        // iOS calls this for the INITIAL html load too, so allow only the
        // frames a source={{html}} document legitimately produces and refuse
        // every real navigation — the oracle must never leave its page.
        onShouldStartLoadWithRequest={(req) =>
          req.url === 'about:blank' || req.url.startsWith('data:') || req.url.startsWith('about:')
        }
        onMessage={onMessage}
        onError={onCrash}
        onRenderProcessGone={onCrash}
        onContentProcessDidTerminate={onCrash}
        webviewDebuggingEnabled={false}
      />
    </View>
  );
};
