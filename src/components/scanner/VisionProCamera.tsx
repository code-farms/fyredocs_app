import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { scheduleOnRN } from 'react-native-worklets';
import type { Frame } from 'react-native-vision-camera';

import { LiveDetection, detectQuadInLuma, subsampleLuma } from '@/lib/scanner/detectLive';
import { orientQuadToUp, orientedDims } from '@/lib/scanner/frameTransform';
import { Quad } from '@/lib/scanner/quad';
import { getVisionCamera } from '@/lib/scanner/vision';
import { captureJpegQuality, getPreferences } from '@/lib/preferences';
import { FlashSetting } from '@/components/scanner/FlashControl';
import { LiveQuadOverlay } from '@/components/scanner/LiveQuadOverlay';

/**
 * Pro-mode camera backed by VisionCamera v5: preview + full-res photo capture
 * + a YUV frame stream feeding the on-device edge detector (the TS port of
 * the backend's Hough pipeline in src/lib/scanner/detectLive.ts).
 *
 * Only mount this when `visionCameraAvailable` — in Expo Go the scanner
 * screen falls back to its original expo-camera view.
 *
 * Detection runs inside the frame worklet on the camera's own thread;
 * `dropFramesWhileBusy` keeps the pipeline healthy while a detection is in
 * flight (the preview is a separate output stream, so it never stutters), and
 * an every-Nth-frame skip caps the duty cycle. Results hop to the React
 * thread via scheduleOnRN at ~6 Hz — cheap enough that no shared-value
 * plumbing across runtimes is warranted.
 */

/** One detection in upright space plus the frame geometry it maps against. */
export interface LiveDetectionEvent extends LiveDetection {
  frameWidth: number;
  frameHeight: number;
  /** Wall-clock ms when the detection landed on the React thread. */
  at: number;
}

export interface VisionProCameraRef {
  /** Captures a full-res photo and returns its temp-file URI (or null if busy/failed). */
  capture(flash: FlashSetting): Promise<{ uri: string; width: number; height: number } | null>;
}

interface Props {
  active: boolean;
  flash: FlashSetting;
  /** Fired for every completed detection — drives auto-capture and seeding. */
  onDetection?: (event: LiveDetectionEvent) => void;
}

/** Process every Nth frame — with ~30fps input this yields ≤6 detections/sec. */
const FRAME_SKIP = 5;
/** Working width for the detector, matching the tuned constants in detectLive.ts. */
const DETECT_WIDTH = 240;
/** Exponential smoothing factor per detection — higher follows faster. */
const SMOOTHING = 0.45;

const smoothQuad = (prev: Quad | null, next: Quad): Quad => {
  if (!prev) return next;
  const mix = (a: number, b: number) => a + (b - a) * SMOOTHING;
  const pt = (key: keyof Quad) => ({
    x: mix(prev[key].x, next[key].x),
    y: mix(prev[key].y, next[key].y),
  });
  return { tl: pt('tl'), tr: pt('tr'), br: pt('br'), bl: pt('bl') };
};

export const VisionProCamera = forwardRef<VisionProCameraRef, Props>(
  ({ active, flash, onDetection }, ref) => {
    // Safe: this component is only rendered when visionCameraAvailable.
    const vc = getVisionCamera();
    const { Camera, useCameraDevice, useFrameOutput, usePhotoOutput, CommonResolutions } = vc;

    const device = useCameraDevice('back');
    const [viewSize, setViewSize] = useState({ width: 0, height: 0 });
    const [detection, setDetection] = useState<LiveDetectionEvent | null>(null);
    const smoothedRef = useRef<Quad | null>(null);

    const handleDetection = useCallback(
      (quadEvent: Omit<LiveDetectionEvent, 'at'>) => {
        const event: LiveDetectionEvent = { ...quadEvent, at: Date.now() };
        // The overlay gets an exponentially smoothed quad so the polygon
        // glides instead of jittering between detector runs; consumers
        // (stability tracking, capture seeding) get the RAW detection —
        // smoothing would understate drift and bias the auto-capture gate.
        if (event.confidence > 0) {
          smoothedRef.current = smoothQuad(smoothedRef.current, event.quad);
          setDetection({ ...event, quad: smoothedRef.current });
        } else {
          smoothedRef.current = null;
          setDetection(event);
        }
        onDetection?.(event);
      },
      [onDetection]
    );

    // Full-res photos at 4:3 — the same aspect as the frame stream below, so
    // a quad detected live lines up with the captured pixels. The quality
    // pref (Phase 8) only picks WITHIN the 4:3 family for that reason; the
    // JPEG factor here must match the EXIF-bake re-encode in
    // ScanSessionContext (captureJpegQuality), or this setting is capped there.
    const cameraQuality = getPreferences().cameraQuality;
    const photoOutput = usePhotoOutput({
      targetResolution:
        cameraQuality === 'standard'
          ? CommonResolutions.FHD_4_3
          : cameraQuality === 'max'
            ? CommonResolutions.HIGHEST_4_3
            : CommonResolutions.UHD_4_3,
      quality: captureJpegQuality(cameraQuality),
      qualityPrioritization: 'balanced',
    });

    const onFrame = useMemo(() => {
      // Captured once when the worklet is installed on the camera runtime;
      // mutations persist there across frames, giving us a frame counter
      // without cross-runtime state.
      const state = { count: 0 };
      return (frame: Frame) => {
        'worklet';
        try {
          state.count = (state.count + 1) % FRAME_SKIP;
          if (state.count !== 0) return;
          if (!frame.isValid || !frame.isPlanar) return;
          const planes = frame.getPlanes();
          if (planes.length === 0) return;

          // YUV Y-plane is the grayscale image — the detector's first
          // pipeline stage for free. Y-plane pixel stride is 1 by contract
          // (YUV_420_888 / NV12); rows may be padded, hence bytesPerRow.
          const y = planes[0];
          const luma = new Uint8Array(y.getPixelBuffer());
          const small = subsampleLuma(luma, y.width, y.height, y.bytesPerRow, 1, DETECT_WIDTH);
          const result = detectQuadInLuma(small.luma, small.width, small.height);

          const quad = orientQuadToUp(result.quad, frame.orientation, frame.isMirrored);
          const dims = orientedDims(frame.width, frame.height, frame.orientation);
          scheduleOnRN(handleDetection, {
            quad,
            confidence: result.confidence,
            frameWidth: dims.width,
            frameHeight: dims.height,
          });
        } finally {
          // Mandatory: an undisposed frame stalls the camera pipeline.
          frame.dispose();
        }
      };
    }, [handleDetection]);

    // Low-res YUV stream for detection only — the detector subsamples to
    // 240px anyway, so VGA in means less bandwidth and a cheaper GPU→CPU pull.
    const frameOutput = useFrameOutput({
      targetResolution: CommonResolutions.VGA_4_3,
      pixelFormat: 'yuv',
      dropFramesWhileBusy: true,
      onFrame,
      onFrameDropped: () => {
        // Expected while a detection is in flight — swallow the default warning.
      },
    });

    useImperativeHandle(
      ref,
      () => ({
        async capture(flashSetting: FlashSetting) {
          // Torch mode keeps the lamp lit via the torchMode prop — the
          // capture itself must not fire the flash again.
          const flashMode =
            flashSetting === 'torch' ? 'off' : flashSetting === 'auto' ? 'auto' : flashSetting;
          const photo = await photoOutput.capturePhoto({ flashMode, enableShutterSound: false }, {});
          try {
            const path = await photo.saveToTemporaryFileAsync();
            return {
              uri: path.startsWith('file://') ? path : `file://${path}`,
              width: photo.width,
              height: photo.height,
            };
          } finally {
            photo.dispose();
          }
        },
      }),
      [photoOutput]
    );

    if (!device) return <View style={StyleSheet.absoluteFill} className="bg-black" />;

    return (
      <View
        style={StyleSheet.absoluteFill}
        onLayout={(e) => setViewSize(e.nativeEvent.layout)}>
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={active}
          outputs={[photoOutput, frameOutput]}
          torchMode={flash === 'torch' ? 'on' : 'off'}
          resizeMode="cover"
        />
        <LiveQuadOverlay
          detection={detection}
          frameWidth={detection?.frameWidth ?? 0}
          frameHeight={detection?.frameHeight ?? 0}
          viewWidth={viewSize.width}
          viewHeight={viewSize.height}
        />
      </View>
    );
  }
);

VisionProCamera.displayName = 'VisionProCamera';
