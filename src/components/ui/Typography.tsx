import { Text as RNText, type TextProps as RNTextProps } from 'react-native';

/**
 * The app's type scale, mirroring the web app's Heading/Text rules
 * (fyredocs_frontend/DESIGN.md): screens compose these instead of hand-rolling
 * `text-2xl font-extrabold` so the scale stays consistent as the app grows.
 *
 * The levels intentionally match what existing screens already hand-roll
 * (h1 = text-2xl font-extrabold, h2 = text-lg font-bold), so migrating a
 * screen is a no-visual-diff swap.
 *
 * Migration rule: a file switches to `Text` from this module wholesale —
 * never import both this Text and react-native's Text in one file.
 *
 * Floor: 12px (`text-xs`). `text-[10px]` / `text-[11px]` are banned —
 * `caption` is the smallest voice, including on the camera HUD.
 */

export type HeadingLevel = 'display' | 'h1' | 'h2' | 'h3' | 'h4';
export type TextVariant = 'body-lg' | 'body' | 'body-sm' | 'caption' | 'overline';
export type TextTone = 'default' | 'muted' | 'subtle';

const HEADING_CLASSES: Record<HeadingLevel, string> = {
  display: 'text-3xl font-extrabold tracking-tight text-foreground',
  h1: 'text-2xl font-extrabold text-foreground',
  h2: 'text-lg font-bold text-foreground',
  h3: 'text-base font-semibold text-foreground',
  h4: 'text-sm font-semibold text-foreground',
};

const VARIANT_CLASSES: Record<TextVariant, string> = {
  'body-lg': 'text-base',
  body: 'text-sm leading-5',
  'body-sm': 'text-[13px] leading-[18px]',
  caption: 'text-xs',
  overline: 'text-xs font-medium uppercase tracking-wider',
};

const TONE_CLASSES: Record<TextTone, string> = {
  default: 'text-foreground',
  muted: 'text-muted-foreground',
  subtle: 'text-muted-foreground/70',
};

/** Pure class mappers — exported for tests and for styling non-Text hosts. */
export const headingClasses = (level: HeadingLevel): string => HEADING_CLASSES[level];
export const textClasses = (variant: TextVariant, tone: TextTone): string =>
  `${VARIANT_CLASSES[variant]} ${TONE_CLASSES[tone]}`;

export interface HeadingProps extends RNTextProps {
  level?: HeadingLevel;
  className?: string;
}

export const Heading = ({ level = 'h1', className = '', ...rest }: HeadingProps) => (
  <RNText
    accessibilityRole="header"
    // Headings scale less than body text: a 2x-scaled display heading wraps
    // into unusable layouts long before it helps readability.
    maxFontSizeMultiplier={1.4}
    {...rest}
    className={`${headingClasses(level)} ${className}`}
  />
);

export interface TextProps extends RNTextProps {
  variant?: TextVariant;
  tone?: TextTone;
  className?: string;
}

export const Text = ({ variant = 'body', tone = 'default', className = '', ...rest }: TextProps) => (
  <RNText
    maxFontSizeMultiplier={1.8}
    {...rest}
    className={`${textClasses(variant, tone)} ${className}`}
  />
);
