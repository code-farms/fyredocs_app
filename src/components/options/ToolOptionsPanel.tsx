import { useState } from 'react';
import { Image, Switch, Text, View } from 'react-native';

import { PdfPermissionToggles, ToolDefinition } from '@/types';
import { signatureDataUrl, type SavedSignature } from '@/lib/annotate/signatures';
import { isFlagEnabled } from '@/lib/flags';
import { DEFAULT_PDF_PERMISSIONS, pageNumberPosition } from '@/lib/jobOptions';
import { STAMP_MAX_TEXT_CHARS } from '@/config/stampLimits';
import { toAbsoluteUri } from '@/lib/library/files';
import { toast } from '@/lib/toast';
import { HUD } from '@/theme/colors';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { SignatureSheet } from '@/components/annotate/SignatureSheet';

type Options = Record<string, unknown>;

interface Props {
  tool: ToolDefinition;
  value: Options;
  onChange: (patch: Options) => void;
}

const Label = ({ children }: { children: string }) => (
  <Text className="mb-2 mt-4 text-sm font-medium text-foreground">{children}</Text>
);

/** The inert converter body — shared by 'convert-info' and the flag-off
 *  fallback of 'image-to-pdf' (a killed writer must also kill its options). */
const ConvertInfo = ({ tool }: { tool: ToolDefinition }) => (
  <View className="mt-2 rounded-xl bg-muted p-3">
    <Text className="text-sm text-muted-foreground">
      Output format: {tool.outputFormat?.toUpperCase() ?? 'PDF'}. No extra options needed.
    </Text>
  </View>
);

const PPT_MODE_DESCRIPTIONS: Record<'editable' | 'image', string> = {
  editable:
    'Recommended. Text becomes text boxes you can edit. The layout can shift slightly and missing fonts are replaced. Scanned pages and Hindi or other Indian-language text come out as image slides.',
  image: 'Each page becomes a picture on its slide — looks exactly like the PDF, but the text cannot be edited.',
};

/**
 * sign-pdf options (Phase 7): pick/draw a signature (stored PNGs via the
 * signatures store), anchor position, target page. Named component so the
 * sheet/preview hooks stay out of the parent's hook-free switch. Writes
 * {signatureData, position, page} — mirrored by validateSignOptions in
 * job-service and signPDF in organize-pdf.
 */
const SignOptions = ({ value, set }: { value: Options; set: (patch: Options) => void }) => {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [preview, setPreview] = useState<SavedSignature | null>(null);

  const choose = async (sig: SavedSignature) => {
    setSheetOpen(false);
    try {
      set({ signatureData: await signatureDataUrl(sig) });
      setPreview(sig);
    } catch {
      toast.error("Couldn't load that signature — try again.");
    }
  };

  return (
    <View>
      <Label>Signature</Label>
      {preview ? (
        <View
          className="items-center rounded-2xl border border-border py-2"
          style={{ backgroundColor: HUD.white }}>
          <Image
            source={{ uri: toAbsoluteUri(preview.relPath) }}
            style={{ width: 200, height: 200 * preview.aspect }}
            resizeMode="contain"
          />
        </View>
      ) : null}
      <View className={preview ? 'mt-2' : undefined}>
        <Button
          title={preview ? 'Change signature' : 'Add signature'}
          variant={preview ? 'outline' : 'gradient'}
          onPress={() => setSheetOpen(true)}
        />
      </View>
      <Label>Position on page</Label>
      <Segmented
        value={(value.position as string) ?? 'br'}
        onChange={(v) => set({ position: v })}
        options={[
          { label: 'Top left', value: 'tl' },
          { label: 'Top center', value: 'tc' },
          { label: 'Top right', value: 'tr' },
          { label: 'Center', value: 'c' },
          { label: 'Bottom left', value: 'bl' },
          { label: 'Bottom center', value: 'bc' },
          { label: 'Bottom right', value: 'br' },
        ]}
      />
      <Label>Page (blank = last page)</Label>
      <Input
        value={value.page && Number(value.page) > 0 ? String(value.page) : ''}
        onChangeText={(t) => set({ page: Number.parseInt(t, 10) > 0 ? Number.parseInt(t, 10) : 0 })}
        keyboardType="number-pad"
        placeholder="Last page"
      />
      {sheetOpen ? (
        <SignatureSheet visible onClose={() => setSheetOpen(false)} onSelect={(sig) => void choose(sig)} />
      ) : null}
    </View>
  );
};

/**
 * protect-pdf options (Phase 16): open password + confirm, advisory
 * permission toggles, and an optional distinct permissions (owner) password.
 * Writes {password, confirmPassword, ownerPassword, permissions} — jobOptions'
 * password-protect case decides the wire shape (legacy vs the
 * userPassword/ownerPassword split).
 */
const ProtectOptions = ({ value, set }: { value: Options; set: (patch: Options) => void }) => {
  const permissions = (value.permissions as PdfPermissionToggles | undefined) ?? DEFAULT_PDF_PERMISSIONS;
  const toggle = (key: keyof PdfPermissionToggles) => (v: boolean) =>
    set({ permissions: { ...permissions, [key]: v } });

  const row = (label: string, key: keyof PdfPermissionToggles) => (
    <View className="mt-3 flex-row items-center justify-between">
      <Text className="text-sm font-medium text-foreground">{label}</Text>
      <Switch value={permissions[key]} onValueChange={toggle(key)} />
    </View>
  );

  return (
    <View>
      <Label>Password to open</Label>
      <Input value={(value.password as string) ?? ''} onChangeText={(t) => set({ password: t })} secureTextEntry />
      <Label>Confirm password</Label>
      <Input value={(value.confirmPassword as string) ?? ''} onChangeText={(t) => set({ confirmPassword: t })} secureTextEntry />
      <Label>Permissions</Label>
      {row('Allow printing', 'allowPrint')}
      {row('Allow copying text', 'allowCopy')}
      {row('Allow changes', 'allowModify')}
      {row('Allow comments & form filling', 'allowAnnotate')}
      {row('Allow page reorganization', 'allowAssemble')}
      <Label>Permissions password (optional)</Label>
      <Input
        value={(value.ownerPassword as string) ?? ''}
        onChangeText={(t) => set({ ownerPassword: t })}
        secureTextEntry
        placeholder="Same as open password"
      />
      <Text className="mt-2 text-xs text-muted-foreground">
        Permissions are advisory — PDF apps can choose to ignore them. Only the open password
        actually stops someone from opening the file.
      </Text>
    </View>
  );
};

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
      // OCR scope is English and Hindi; "Both" runs one mixed-language pass
      // (tesseract -l eng+hin). Mirrors job-service's ocrLanguages.
      return (
        <View>
          <Label>Language</Label>
          <Segmented
            value={(value.language as string) || 'eng'}
            onChange={(v) => set({ language: v })}
            options={[
              { label: 'English', value: 'eng' },
              { label: 'हिन्दी', value: 'hin' },
              { label: 'Both', value: 'eng+hin' },
            ]}
          />
          <Label>DPI (optional, 72–600)</Label>
          <Input value={(value.dpi as string) ?? ''} onChangeText={(t) => set({ dpi: t })} keyboardType="number-pad" placeholder="150" />
        </View>
      );

    case 'sign':
      return <SignOptions value={value} set={set} />;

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
          <Input
            value={(value.text as string) ?? ''}
            onChangeText={(t) => set({ text: t, type: 'text' })}
            placeholder="CONFIDENTIAL"
            maxLength={STAMP_MAX_TEXT_CHARS}
          />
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
      return <ProtectOptions value={value} set={set} />;

    case 'unlock':
      return (
        <View>
          <Label>PDF password (optional)</Label>
          <Input
            value={(value.password as string) ?? ''}
            onChangeText={(t) => set({ password: t })}
            placeholder="Leave blank to remove print/copy restrictions"
            secureTextEntry
          />
          <Text className="mt-2 text-xs text-muted-foreground">
            Leave blank to remove print/copy restrictions. Enter the password only if the PDF asks for one when opening.
          </Text>
        </View>
      );

    case 'page-numbers':
      return (
        <View>
          <Label>Position</Label>
          <Segmented
            value={pageNumberPosition(value.position as string | undefined)}
            onChange={(v) => set({ position: v })}
            options={[
              { label: 'Bottom center', value: 'bc' },
              { label: 'Bottom right', value: 'br' },
              { label: 'Top center', value: 'tc' },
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
      return <ConvertInfo tool={tool} />;

    case 'pdf-to-ppt': {
      // Same modes and copy as the web's PptModeOptionsPanel.
      const mode = value.mode === 'image' ? 'image' : 'editable';
      return (
        <View>
          <Label>Slides</Label>
          <Segmented
            value={mode}
            onChange={(v) => set({ mode: v })}
            options={[
              { label: 'Editable text', value: 'editable' },
              { label: 'Exact look', value: 'image' },
            ]}
          />
          <Text className="mt-2 text-sm text-muted-foreground">{PPT_MODE_DESCRIPTIONS[mode]}</Text>
        </View>
      );
    }

    // Phase 14: consumed ON-DEVICE by the tool screen's pdf-lib build — these
    // keys never reach the server (normalizeOptions returns undefined for
    // image-to-pdf). Flag off → the writer is dead, so its options hide too.
    case 'image-to-pdf': {
      if (!isFlagEnabled('onDevicePdfWriter')) return <ConvertInfo tool={tool} />;
      return (
        <View>
          <Label>Page size</Label>
          <Segmented
            value={(value.pageSize as string) ?? 'auto'}
            onChange={(v) => set({ pageSize: v })}
            options={[
              { label: 'Auto', value: 'auto' },
              { label: 'A4', value: 'a4' },
              { label: 'Letter', value: 'letter' },
              { label: 'Legal', value: 'legal' },
            ]}
          />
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
          <Label>Orientation</Label>
          <Segmented
            value={(value.orientation as string) ?? 'auto'}
            onChange={(v) => set({ orientation: v })}
            options={[
              { label: 'Auto', value: 'auto' },
              { label: 'Portrait', value: 'portrait' },
              { label: 'Landscape', value: 'landscape' },
            ]}
          />
          <Label>Image quality</Label>
          <Segmented
            value={(value.quality as string) ?? 'high'}
            onChange={(v) => set({ quality: v })}
            options={[
              { label: 'Standard', value: 'standard' },
              { label: 'High', value: 'high' },
              { label: 'Maximum', value: 'max' },
            ]}
          />
          <Text className="mt-2 text-xs text-muted-foreground">
            Built on this device — works offline. Quality applies to photos; PNGs are kept
            lossless.
          </Text>
          <Label>Password (optional)</Label>
          <Input
            value={(value.password as string) ?? ''}
            onChangeText={(t) => set({ password: t })}
            secureTextEntry
            placeholder="No password"
          />
          {(value.password as string) ? (
            <>
              <Label>Confirm password</Label>
              <Input
                value={(value.confirmPassword as string) ?? ''}
                onChangeText={(t) => set({ confirmPassword: t })}
                secureTextEntry
              />
              <Text className="mt-2 text-xs text-muted-foreground">
                Adding a password uses the server — it needs a connection.
              </Text>
            </>
          ) : null}
        </View>
      );
    }

    default:
      if (tool.bespoke) {
        // Only edit-pdf remains bespoke: its on-canvas editing lives in the
        // Annotate flow (open a document in the library and tap Annotate).
        return (
          <View className="mt-2 rounded-xl bg-muted p-3">
            <Text className="text-sm text-muted-foreground">
              On mobile, {tool.name.toLowerCase()} lives in the Annotate editor: open the document
              from Files and tap Annotate on its preview.
            </Text>
          </View>
        );
      }
      return null;
  }
};
