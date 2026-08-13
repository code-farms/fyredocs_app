import { Pressable, ScrollView } from 'react-native';
import {
  ArrowUpRight,
  CalendarDays,
  Circle as CircleIcon,
  Droplets,
  Eraser,
  EyeOff,
  Highlighter,
  MousePointer2,
  Pen,
  PenTool,
  Square,
  Stamp as StampIcon,
  StickyNote,
  Strikethrough,
  Type,
  Underline,
} from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';

import type { AnnotationKind } from '@/lib/annotate/model';
import { useColors, withAlpha } from '@/theme/colors';

/**
 * The annotate screen's horizontal tool strip (Phase 7), extracted from
 * annotate/page.tsx as a presentational component (Phase 20) so it can be
 * render-tested: every tool is a labeled button announcing its selected
 * state; the screen owns which tool is active and what selecting one does.
 */

export type Tool = 'select' | 'eraser' | AnnotationKind;

export const TOOLS: { id: Tool; icon: LucideIcon; label: string }[] = [
  { id: 'select', icon: MousePointer2, label: 'Select' },
  { id: 'eraser', icon: Eraser, label: 'Eraser' },
  { id: 'pen', icon: Pen, label: 'Pen' },
  { id: 'highlight', icon: Highlighter, label: 'Highlight' },
  { id: 'underline', icon: Underline, label: 'Underline' },
  { id: 'strike', icon: Strikethrough, label: 'Strike-through' },
  { id: 'arrow', icon: ArrowUpRight, label: 'Arrow' },
  { id: 'rect', icon: Square, label: 'Rectangle' },
  { id: 'ellipse', icon: CircleIcon, label: 'Ellipse' },
  { id: 'text', icon: Type, label: 'Text' },
  { id: 'note', icon: StickyNote, label: 'Sticky note' },
  { id: 'stamp', icon: StampIcon, label: 'Stamp' },
  { id: 'date', icon: CalendarDays, label: 'Date stamp' },
  { id: 'signature', icon: PenTool, label: 'Signature' },
  { id: 'blur', icon: Droplets, label: 'Blur' },
  { id: 'redact', icon: EyeOff, label: 'Redact' },
];

interface ToolStripProps {
  tool: Tool;
  onSelect: (tool: Tool) => void;
}

export const ToolStrip = ({ tool, onSelect }: ToolStripProps) => {
  const colors = useColors();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="gap-1 px-3 py-2"
      className="max-h-16 border-t border-border">
      {TOOLS.map((t) => {
        const active = tool === t.id;
        const Icon = t.icon;
        return (
          <Pressable
            key={t.id}
            onPress={() => onSelect(t.id)}
            accessibilityRole="button"
            accessibilityLabel={t.label}
            accessibilityState={{ selected: active }}
            className="items-center justify-center rounded-xl px-3 py-2"
            style={{ backgroundColor: active ? withAlpha(colors.primary, 0.15) : 'transparent' }}>
            <Icon size={20} color={active ? colors.primary : colors.mutedForeground} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
};
