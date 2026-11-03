import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Check, Grid3x3, Repeat, Ruler, ScanLine, Wand2, X } from 'lucide-react-native';

import { useScanSession } from '@/context/ScanSessionContext';
import { SCAN_STATUS_SUCCESS, nativeScannerAvailable, scanDocumentNative } from '@/lib/scanner/native';
import { DocSize } from '@/lib/scanner/quad';
import { QuadStabilityTracker } from '@/lib/scanner/quadStability';
import { visionCameraAvailable } from '@/lib/scanner/vision';
import { HUD, useColors } from '@/theme/colors';
import { GridOverlay } from '@/components/scanner/GridOverlay';
import { SizeGuide } from '@/components/scanner/SizeGuide';
import { SteadyMeter, useSteadiness } from '@/components/scanner/SteadyMeter';
import { FlashControl, FlashSetting } from '@/components/scanner/FlashControl';
import { PageTray } from '@/components/scanner/PageTray';
import {
  LiveDetectionEvent,
  VisionProCamera,
  VisionProCameraRef,
} from '@/components/scanner/VisionProCamera';
import { Button } from '@/components/ui/Button';

const MODE_KEY = 'fyredocs.scanner.mode';
const SIZE_GUIDES: DocSize[] = ['auto', 'a4', 'letter', 'id', 'card'];
const BURST_COUNT = 3;

type Mode = 'auto' | 'pro';

/** HUD icon button used across the capture screen. */
const HudButton = ({
  icon,
  label,
  active,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    hitSlop={8}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ selected: active ?? false }}
    className={`items-center rounded-full px-3 py-2 active:opacity-70 ${active ? 'bg-primary/80' : 'bg-black/40'}`}>
    {icon}
    <Text className="mt-0.5 text-xs font-medium text-white/90">{label}</Text>
  </Pressable>
);

export default function ScannerScreen() {
  const router = useRouter();
  const colors = useColors();
  const { width: winW, height: winH } = useWindowDimensions();
  const session = useScanSession();
  const [permission, requestPermission] = useCameraPermissions();

  const cameraRef = useRef<CameraView | null>(null);
  const visionRef = useRef<VisionProCameraRef | null>(null);
  const [mode, setMode] = useState<Mode>('pro');
  const [flash, setFlash] = useState<FlashSetting>('off');
  const [grid, setGrid] = useState(false);
  const [sizeGuide, setSizeGuide] = useState<DocSize>('auto');
  const [continuous, setContinuous] = useState(true);
  const [autoCapture, setAutoCapture] = useState(false);
  const [busy, setBusy] = useState(false);
  // Guards a capture already in flight. A ref, not state: the check and the set
  // must both happen synchronously within one tap handler, and a state update would
  // not be visible until the next render — letting a double-tap start two captures.
  const capturingRef = useRef(false);

  const { steadiness, isSteady } = useSteadiness(mode === 'pro' && !busy);
  // Auto-capture runs on three refs rather than state because none of them should
  // trigger a render, and the effect below must read their CURRENT values on every
  // steadiness sample:
  //   steadySinceRef      when the current steady stretch began (null = not steady)
  //   autoShotCooldownRef when the last auto shot fired
  //   capturingRef        whether a capture is already running (above)
  const steadySinceRef = useRef<number | null>(null);
  const autoShotCooldownRef = useRef(0);

  // Live edge detection (VisionCamera builds only). The tracker turns raw
  // ~6 Hz detections into an edge-stability verdict; the latest confident
  // detection seeds addCapture so crop suggestions work offline.
  const stabilityRef = useRef(new QuadStabilityTracker());
  const lastDetectionRef = useRef<LiveDetectionEvent | null>(null);
  const [edgesStable, setEdgesStable] = useState(false);

  const handleDetection = useCallback((event: LiveDetectionEvent) => {
    lastDetectionRef.current = event.confidence > 0 ? event : null;
    const stable = stabilityRef.current.push(event, event.at);
    setEdgesStable((prev) => (prev === stable ? prev : stable));
  }, []);

  // Restore the preferred mode, honouring "auto" only when the native scanner
  // actually exists in this runtime. In Expo Go it does not (see
  // src/lib/scanner/native.ts), so a persisted "auto" from a dev build would
  // otherwise select a mode that cannot work and leave the user on a dead screen.
  useEffect(() => {
    AsyncStorage.getItem(MODE_KEY).then((stored) => {
      if (stored === 'auto' && nativeScannerAvailable) setMode('auto');
      else if (stored === 'pro') setMode('pro');
    });
  }, []);
  const switchMode = (next: Mode) => {
    if (next === 'auto' && !nativeScannerAvailable) {
      Alert.alert(
        'Auto mode needs a dev build',
        'Live edge detection uses a native module that isn’t in Expo Go. Use Pro mode here, or install a development build for the full auto scanner.'
      );
      return;
    }
    setMode(next);
    AsyncStorage.setItem(MODE_KEY, next).catch(() => {});
  };

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
  }, [permission, requestPermission]);

  const captureOne = useCallback(async () => {
    if (capturingRef.current) return;
    const vision = visionRef.current;
    const camera = cameraRef.current;
    if (!vision && !camera) return;
    capturingRef.current = true;
    setBusy(true);
    // Captured BEFORE addCapture, which consumes the one-shot replace flag.
    const wasReplacing = session.replaceTargetId !== null;
    try {
      if (vision) {
        // A detection older than ~1.5s is a stale framing (user moved the
        // phone since) — better no seed than a wrong one.
        const live = lastDetectionRef.current;
        const liveQuad =
          live && Date.now() - live.at < 1500
            ? { quad: live.quad, confidence: live.confidence }
            : undefined;
        const photo = await vision.capture(flash);
        if (photo?.uri) {
          await session.addCapture(photo.uri, {
            width: photo.width,
            height: photo.height,
            liveQuad,
          });
        }
      } else if (camera) {
        const photo = await camera.takePictureAsync({ quality: 0.92 });
        if (photo?.uri) {
          await session.addCapture(photo.uri, { width: photo.width, height: photo.height });
        }
      }
    } catch (e) {
      console.error('[scanner] capture failed', e);
      Alert.alert('Capture failed', e instanceof Error ? e.message : String(e));
    } finally {
      capturingRef.current = false;
      setBusy(false);
    }
    // Replace flows return to the page editor so the swap is visible.
    if (wasReplacing) router.push('/scanner/pages');
  }, [session, flash, router]);

  const captureBurst = useCallback(async () => {
    for (let i = 0; i < BURST_COUNT; i += 1) {
      // Sequential — the camera can't overlap captures.
       
      await captureOne();
    }
  }, [captureOne]);

  // Auto-capture assist. With live edge detection (VisionCamera builds) the
  // PRIMARY gate is edge stability — the detector must have held a confident
  // lock on the same quad for a full window (~1.3s, see QuadStabilityTracker)
  // — and accelerometer steadiness stays as a secondary gate so a pan that
  // happens to track a document never fires mid-motion. Without live
  // detection (Expo Go), the original steadiness-only behavior applies:
  //
  //   1200ms steady  — how long the device must be held still before firing. Long
  //                    enough that panning across a page does not trip it, short
  //                    enough that a user deliberately holding still does not think
  //                    it is broken.
  //   2500ms cooldown — minimum gap between auto shots. Without it, a document
  //                    that stays steady after a capture immediately satisfies the
  //                    steady condition again and the camera machine-guns the same
  //                    framing.
  //
  // steadySinceRef is cleared on every exit path — losing steadiness, disabling
  // auto-capture, going busy — so a stretch of steadiness always has to be earned
  // fresh rather than resuming from a stale timestamp.
  useEffect(() => {
    if (!autoCapture || mode !== 'pro' || busy) {
      steadySinceRef.current = null;
      return;
    }
    const now = Date.now();
    if (!isSteady || (visionCameraAvailable && !edgesStable)) {
      steadySinceRef.current = null;
      return;
    }
    if (steadySinceRef.current === null) {
      steadySinceRef.current = now;
      return;
    }
    // The edge-stability window already encodes ~1.3s of sustained lock, so
    // the additional steady wait shrinks when detection is driving the gate.
    const steadyWait = visionCameraAvailable ? 300 : 1200;
    if (now - steadySinceRef.current > steadyWait && now - autoShotCooldownRef.current > 2500) {
      autoShotCooldownRef.current = now;
      steadySinceRef.current = null;
      void captureOne();
    }
  }, [steadiness, isSteady, edgesStable, autoCapture, mode, busy, captureOne]);

  // Auto mode: hand off to the native scanner (VisionKit / ML Kit) — live
  // edge detection, auto-snap, perspective correction, multi-page.
  const launchNativeScanner = useCallback(async () => {
    setBusy(true);
    try {
      const result = await scanDocumentNative({ croppedImageQuality: 92 });
      if (result.status === SCAN_STATUS_SUCCESS && result.scannedImages?.length) {
        for (const uri of result.scannedImages) {
          // Native output is already cropped + perspective-corrected.
           
          await session.addCapture(uri.startsWith('file://') ? uri : `file://${uri}`, { preCropped: true });
        }
        router.push('/scanner/review');
      }
    } catch (e) {
      Alert.alert('Scanner unavailable', e instanceof Error ? e.message : 'Falling back to Pro mode.');
      switchMode('pro');
    } finally {
      setBusy(false);
    }
  }, [session, router]);

  useEffect(() => {
    if (mode === 'auto' && permission?.granted) {
      // Deferred a tick: launchNativeScanner flips `busy` synchronously, and
      // a sync setState inside the effect body would cascade a render.
      const t = setTimeout(() => void launchNativeScanner(), 0);
      return () => clearTimeout(t);
    }
    // Launch once per switch to auto — not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, permission?.granted]);

  if (!permission) return <View className="flex-1 bg-black" />;

  if (!permission.granted) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-8">
        <ScanLine size={40} color={colors.primary} />
        <Text className="mt-4 text-center text-lg font-semibold text-foreground">
          Camera access needed
        </Text>
        <Text className="mt-1 text-center text-muted-foreground">
          Allow camera access to scan documents, or pick photos from your library on the tool page.
        </Text>
        <View className="mt-6 w-full gap-3">
          <Button title="Grant access" onPress={() => requestPermission()} />
          <Button title="Go back" variant="outline" onPress={() => router.back()} />
        </View>
      </View>
    );
  }

  const cycleSizeGuide = () =>
    setSizeGuide((prev) => SIZE_GUIDES[(SIZE_GUIDES.indexOf(prev) + 1) % SIZE_GUIDES.length]);

  return (
    <View className="flex-1 bg-black">
      {mode === 'pro' ? (
        <>
          {visionCameraAvailable ? (
            // VisionCamera path: live on-device edge detection + quad overlay.
            <VisionProCamera ref={visionRef} active flash={flash} onDetection={handleDetection} />
          ) : (
            // Expo Go fallback — no frame access, detection stays post-capture.
            // CameraView takes no children — overlays are absolute siblings.
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing="back"
              flash={flash === 'torch' ? 'off' : flash}
              enableTorch={flash === 'torch'}
              autofocus="on"
            />
          )}
          {grid ? <GridOverlay /> : null}
          <SizeGuide size={sizeGuide} viewWidth={winW} viewHeight={winH} />
        </>
      ) : (
        <View className="flex-1 items-center justify-center">
          <Text className="text-white/70">Opening document scanner…</Text>
        </View>
      )}

      {/* Replace-mode banner — armed from the page editor's "Replace" action. */}
      {session.replaceTargetId ? (
        <View className="absolute left-4 right-4 top-28 z-10 flex-row items-center rounded-xl bg-black/70 px-3 py-2.5">
          <Text className="flex-1 text-xs font-medium text-white">
            Replacing page{' '}
            {Math.max(1, session.pages.findIndex((p) => p.id === session.replaceTargetId) + 1)} — the
            next capture replaces it
          </Text>
          <Pressable
            onPress={() => session.setReplaceTarget(null)}
            accessibilityRole="button"
            accessibilityLabel="Cancel replace"
            hitSlop={8}>
            <X size={16} color={HUD.white} />
          </Pressable>
        </View>
      ) : null}

      {/* Top bar */}
      <View className="absolute left-0 right-0 top-14 flex-row items-center justify-between px-4">
        <Pressable
          onPress={() => router.back()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close scanner"
          className="rounded-full bg-black/40 p-2">
          <X size={20} color={HUD.white} />
        </Pressable>

        <View className="flex-row overflow-hidden rounded-full bg-black/40">
          {(['auto', 'pro'] as Mode[]).map((m) => {
            const disabled = m === 'auto' && !nativeScannerAvailable;
            return (
              <Pressable
                key={m}
                onPress={() => switchMode(m)}
                accessibilityRole="button"
                accessibilityLabel={m === 'auto' ? 'Auto mode' : 'Pro mode'}
                accessibilityState={{ selected: mode === m }}
                className={`px-4 py-1.5 ${mode === m ? 'bg-primary' : ''}`}>
                <Text
                  className={`text-sm font-semibold capitalize ${disabled ? 'text-white/40' : 'text-white'}`}>
                  {m}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View className="w-9" />
      </View>

      {mode === 'pro' ? (
        <>
          {/* Right-side controls */}
          <View className="absolute right-3 top-32 gap-3">
            <FlashControl value={flash} onChange={setFlash} />
            <HudButton
              icon={<Grid3x3 size={20} color={HUD.white} />}
              label="Grid"
              active={grid}
              onPress={() => setGrid((g) => !g)}
            />
            <HudButton
              icon={<Ruler size={20} color={HUD.white} />}
              label={sizeGuide === 'auto' ? 'Size' : sizeGuide.toUpperCase()}
              active={sizeGuide !== 'auto'}
              onPress={cycleSizeGuide}
            />
            <HudButton
              icon={<Wand2 size={20} color={HUD.white} />}
              label="Auto snap"
              active={autoCapture}
              onPress={() => setAutoCapture((v) => !v)}
            />
            <HudButton
              icon={<Repeat size={20} color={HUD.white} />}
              label="Continuous"
              active={continuous}
              onPress={() => setContinuous((v) => !v)}
            />
          </View>

          {/* Bottom HUD */}
          <View className="absolute bottom-0 left-0 right-0 pb-10">
            <PageTray pages={session.pages} onPressPage={() => router.push('/scanner/review')} />

            <View className="mt-3 flex-row items-center justify-between px-8">
              <SteadyMeter
                steadiness={steadiness}
                isSteady={isSteady}
                edgeState={visionCameraAvailable ? (edgesStable ? 'locked' : 'searching') : undefined}
              />

              {/* Shutter: tap = single, long-press = burst */}
              <Pressable
                onPress={() => {
                  void captureOne().then(() => {
                    // Single-shot mode: go straight to review after the capture.
                    if (!continuous) router.push('/scanner/review');
                  });
                }}
                onLongPress={() => void captureBurst()}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="Capture"
                className="h-20 w-20 items-center justify-center">
                <View
                  className={`h-16 w-16 rounded-full border-4 border-white ${busy ? 'bg-white/40' : 'bg-white'}`}
                />
              </Pressable>

              <Pressable
                onPress={() => router.push('/scanner/review')}
                disabled={session.pages.length === 0}
                accessibilityRole="button"
                accessibilityLabel="Review pages"
                className={`h-12 w-12 items-center justify-center rounded-full ${
                  session.pages.length > 0 ? 'bg-primary' : 'bg-white/20'
                }`}>
                {session.pages.length > 0 ? (
                  <View className="items-center">
                    <Check size={18} color={HUD.white} />
                    <Text className="text-xs font-bold text-white">{session.pages.length}</Text>
                  </View>
                ) : (
                  <Check size={18} color={HUD.whiteMuted} />
                )}
              </Pressable>
            </View>
            <Text className="mt-2 text-center text-xs text-white/60">
              Tap to capture · hold for burst ×{BURST_COUNT}
            </Text>
          </View>
        </>
      ) : (
        <View className="absolute bottom-16 left-0 right-0 items-center px-8">
          <Button title="Reopen scanner" onPress={() => void launchNativeScanner()} loading={busy} />
          {session.pages.length > 0 ? (
            <Pressable onPress={() => router.push('/scanner/review')} className="mt-3">
              <Text className="font-semibold text-primary">Review {session.pages.length} page(s)</Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}
