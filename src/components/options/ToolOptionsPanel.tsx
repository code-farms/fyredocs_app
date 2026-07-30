import { Switch, Text, View } from 'react-native';

import { ToolDefinition } from '@/types';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';

type Options = Record<string, unknown>;

interface Props {
  tool: ToolDefinition;
  value: Options;
  onChange: (patch: Options) => void;
}

const Label = ({ children }: { children: string }) => (
  <Text className="mb-2 mt-4 text-sm font-medium text-foreground">{children}</Text>
);

/**
 * Renders the configure-stage controls for a tool, keyed by `tool.optionsPanel`.
 * The value object is merged into the job payload by useJob's normalizeOptions.
 */
/**
 * Renders the options UI for a tool and emits patches to the parent.
 *
 * ONE HALF OF AN UNENFORCED CROSS-FILE CONTRACT. The patches produced here are
 * untyped `Record<string, unknown>` values, and their keys must match exactly what
 * normalizeOptions in src/hooks/useJob.ts reads for the same tool. Nothing checks
 * that — not TypeScript, not a test. A key renamed on one side is silently dropped
 * on the other, and the failure surfaces as a tool ignoring an option the user
 * clearly set, or as a job failing at processing time.
 *
 * If you change an option for a tool, change it in BOTH files. The web app has its
 * own separate copy of the same pairing, which can also drift.
 */
export const ToolOptionsPanel = ({ tool, value, onChange }: Props) => {
  const set = (patch: Options) => onChange({ ...value, ...patch });

  switch (tool.optionsPanel) {
    case 'compress':
      return (
        <View>
          <Label>Compression level</Label>
          <Segmented
            value={(value.quality as string) ?? 'medium'}
            onChange={(v) => set({ quality: v })}
            options={[
              { label: 'Low', value: 'low' },
              { label: 'Medium', value: 'medium' },
              { label: 'High', value: 'high' },
              { label: 'Extreme', value: 'extreme' },
            ]}
          />
        </View>
      );

    case 'ocr':
      // Language is pinned to English: the OCR service only ships the English
      // pack today, and its API boundary rejects anything else. Reintroduce a
      // picker when more packs land server-side.
      return (
        <View>
          <Label>Language</Label>
          <Text className="text-sm text-foreground">English</Text>
          <Text className="mt-0.5 text-xs text-muted-foreground">More languages are coming soon.</Text>
          <Label>DPI (optional, 72–600)</Label>
          <Input value={(value.dpi as string) ?? ''} onChangeText={(t) => set({ dpi: t })} keyboardType="number-pad" placeholder="150" />
        </View>
      );

    case 'image-export': {
      // Keys mirror job-service's validatePdfToImageOptions (format/dpi) —
      // same unenforced cross-file contract as every panel here.
      const format = (value.format as string) ?? 'png';
      const dpi = (value.dpi as string) ?? '150';
      return (
        <View>
          <Label>Image format</Label>
          <Segmented
            value={format}
            onChange={(v) => set({ format: v })}
            options={[
              { label: 'PNG', value: 'png' },
              { label: 'JPG', value: 'jpg' },
              { label: 'TIFF', value: 'tiff' },
            ]}
          />
          <Label>Quality</Label>
          <Segmented
            value={dpi}
            onChange={(v) => set({ dpi: v })}
            options={[
              { label: 'Standard (150 dpi)', value: '150' },
              { label: 'High (300 dpi)', value: '300' },
              { label: 'Print (600 dpi)', value: '600' },
            ]}
          />
          <Text className="mt-2 text-xs text-muted-foreground">
            Multi-page PDFs download as a ZIP of images; single pages come back as one image.
          </Text>
        </View>
      );
    }

    case 'split': {
      const mode = (value.mode as string) ?? 'all';
      return (
        <View>
          <Label>Split mode</Label>
          <Segmented
            value={mode}
            onChange={(v) => set({ mode: v })}
            options={[
              { label: 'All pages', value: 'all' },
              { label: 'Range', value: 'range' },
              { label: 'Every N', value: 'extract' },
              { label: 'Into N', value: 'equal' },
            ]}
          />
          {mode === 'range' ? (
            <>
              <Label>Page range</Label>
              <Input value={(value.range as string) ?? ''} onChangeText={(t) => set({ range: t })} placeholder="1-3,5,7-9" />
            </>
          ) : null}
          {mode === 'extract' || mode === 'equal' ? (
            <>
              <Label>{mode === 'extract' ? 'Pages per chunk' : 'Number of parts'}</Label>
              <Input
                value={value.span != null ? String(value.span) : ''}
                onChangeText={(t) => set({ span: Number(t) || undefined })}
                keyboardType="number-pad"
              />
            </>
          ) : null}
        </View>
      );
    }

    case 'page-selection':
      return (
        <View>
          <Label>Pages</Label>
          <Input value={(value.pages as string) ?? ''} onChangeText={(t) => set({ pages: t })} placeholder="2,4,6-8" />
        </View>
      );

    case 'reorder':
      return (
        <View>
          <Label>New page order</Label>
          <Input value={(value.order as string) ?? ''} onChangeText={(t) => set({ order: t })} placeholder="3,1,2,5,4" />
        </View>
      );

    case 'rotate':
      return (
        <View>
          <Label>Rotation</Label>
          <Segmented
            value={(value.rotation as number) ?? 90}
            onChange={(v) => set({ rotation: v })}
            options={[
              { label: '90°', value: 90 },
              { label: '180°', value: 180 },
              { label: '270°', value: 270 },
            ]}
          />
          <Label>Apply to pages</Label>
          <Input value={(value.applyToPages as string) ?? 'all'} onChangeText={(t) => set({ applyToPages: t })} placeholder="all or 1-3,5" />
        </View>
      );

    case 'watermark':
      return (
        <View>
          <Label>Watermark text</Label>
          <Input value={(value.text as string) ?? ''} onChangeText={(t) => set({ text: t, type: 'text' })} placeholder="CONFIDENTIAL" />
          <Label>Position</Label>
          <Segmented
            value={(value.position as string) ?? 'diagonal'}
            onChange={(v) => set({ position: v })}
            options={[
              { label: 'Center', value: 'center' },
              { label: 'Diagonal', value: 'diagonal' },
              { label: 'Tiled', value: 'tiled' },
            ]}
          />
          <Label>Opacity (%)</Label>
          <Input
            value={value.opacity != null ? String(value.opacity) : '50'}
            onChangeText={(t) => set({ opacity: Number(t) || 50 })}
            keyboardType="number-pad"
          />
        </View>
      );

    case 'password':
      return (
        <View>
          <Label>Password</Label>
          <Input value={(value.password as string) ?? ''} onChangeText={(t) => set({ password: t })} secureTextEntry />
          <Label>Confirm password</Label>
          <Input value={(value.confirmPassword as string) ?? ''} onChangeText={(t) => set({ confirmPassword: t })} secureTextEntry />
        </View>
      );

    case 'unlock':
      return (
        <View>
          <Label>Document password</Label>
          <Input value={(value.password as string) ?? ''} onChangeText={(t) => set({ password: t })} secureTextEntry />
        </View>
      );

    case 'page-numbers':
      return (
        <View>
          <Label>Position</Label>
          <Segmented
            value={(value.position as string) ?? 'bottom-center'}
            onChange={(v) => set({ position: v })}
            options={[
              { label: 'Bottom center', value: 'bottom-center' },
              { label: 'Bottom right', value: 'bottom-right' },
              { label: 'Top center', value: 'top-center' },
            ]}
          />
          <Label>Start number</Label>
          <Input
            value={value.startNumber != null ? String(value.startNumber) : '1'}
            onChangeText={(t) => set({ startNumber: Number(t) || 1 })}
            keyboardType="number-pad"
          />
        </View>
      );

    case 'scan':
      return (
        <View>
          <View className="mt-4 flex-row items-center justify-between">
            <Text className="text-sm font-medium text-foreground">Make searchable (OCR)</Text>
            <Switch value={!!value.ocr} onValueChange={(v) => set({ ocr: v })} />
          </View>
          {value.ocr ? (
            <>
              <Label>OCR language</Label>
              <Input value={(value.language as string) ?? 'eng'} onChangeText={(t) => set({ language: t })} autoCapitalize="none" />
            </>
          ) : null}
          <Label>Margins (needs a fixed page size)</Label>
          <Segmented
            value={(value.margin as string) ?? 'none'}
            onChange={(v) => set({ margin: v })}
            options={[
              { label: 'None', value: 'none' },
              { label: 'Small', value: 'small' },
              { label: 'Normal', value: 'normal' },
              { label: 'Large', value: 'large' },
            ]}
          />
        </View>
      );

    // Keys mirror useJob's normalizeOptions 'pdf-metadata' case and
    // job-service's validation — the unenforced cross-file contract above.
    case 'metadata':
      return (
        <View>
          <Label>Title</Label>
          <Input value={(value.title as string) ?? ''} onChangeText={(t) => set({ title: t })} />
          <Label>Author</Label>
          <Input value={(value.author as string) ?? ''} onChangeText={(t) => set({ author: t })} />
          <Label>Subject</Label>
          <Input value={(value.subject as string) ?? ''} onChangeText={(t) => set({ subject: t })} />
          <Label>Keywords</Label>
          <Input
            value={(value.keywords as string) ?? ''}
            onChangeText={(t) => set({ keywords: t })}
            placeholder="comma, separated"
            autoCapitalize="none"
          />
        </View>
      );

    case 'convert-info':
      return (
        <View className="mt-2 rounded-xl bg-muted p-3">
          <Text className="text-sm text-muted-foreground">
            Output format: {tool.outputFormat?.toUpperCase() ?? 'PDF'}. No extra options needed.
          </Text>
        </View>
      );

    default:
      if (tool.bespoke) {
        return (
          <View className="mt-2 rounded-xl bg-muted p-3">
            <Text className="text-sm text-muted-foreground">
              This tool needs on-canvas editing that isn&apos;t available on mobile yet. Use the web app for{' '}
              {tool.name.toLowerCase()}.
            </Text>
          </View>
        );
      }
      return null;
  }
};
