/** @type {import('tailwindcss').Config} */
// Wraps a CSS custom property so Tailwind can still apply opacity modifiers to it.
// The <alpha-value> placeholder is substituted by Tailwind at build time, which is
// why the variables in src/global.css store bare HSL components ("222 47% 11%")
// rather than a complete hsl() colour — a full colour string cannot take an alpha
// channel this way.
//
// THREE-WAY SYNC: a token must exist in all of src/global.css (the values),
// this file (the Tailwind mapping), and src/theme/colors.ts (for code that needs a
// colour outside a className, such as chart props and native components). Adding it
// to only some of the three leaves it working in some places and undefined in
// others. The css ↔ colors.ts half is enforced by
// src/theme/__tests__/tokenSync.test.ts; keep this file's mapping in step by hand.
// Exception: UI drawn over camera frames/photos uses the static HUD palette in
// src/theme/colors.ts — those colors are theme-independent by design.
const withOpacity = (v) => `hsl(var(${v}) / <alpha-value>)`;

module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        background: withOpacity('--background'),
        foreground: withOpacity('--foreground'),
        card: {
          DEFAULT: withOpacity('--card'),
          foreground: withOpacity('--card-foreground'),
        },
        popover: {
          DEFAULT: withOpacity('--popover'),
          foreground: withOpacity('--popover-foreground'),
        },
        primary: {
          DEFAULT: withOpacity('--primary'),
          foreground: withOpacity('--primary-foreground'),
          hover: withOpacity('--primary-hover'),
        },
        secondary: {
          DEFAULT: withOpacity('--secondary'),
          foreground: withOpacity('--secondary-foreground'),
        },
        muted: {
          DEFAULT: withOpacity('--muted'),
          foreground: withOpacity('--muted-foreground'),
        },
        accent: {
          DEFAULT: withOpacity('--accent'),
          foreground: withOpacity('--accent-foreground'),
        },
        border: withOpacity('--border'),
        input: withOpacity('--input'),
        ring: withOpacity('--ring'),
        destructive: {
          DEFAULT: withOpacity('--destructive'),
          foreground: withOpacity('--destructive-foreground'),
          subtle: withOpacity('--destructive-subtle'),
          'subtle-foreground': withOpacity('--destructive-subtle-foreground'),
        },
        success: {
          DEFAULT: withOpacity('--success'),
          foreground: withOpacity('--success-foreground'),
          subtle: withOpacity('--success-subtle'),
          'subtle-foreground': withOpacity('--success-subtle-foreground'),
        },
        warning: {
          DEFAULT: withOpacity('--warning'),
          foreground: withOpacity('--warning-foreground'),
          subtle: withOpacity('--warning-subtle'),
          'subtle-foreground': withOpacity('--warning-subtle-foreground'),
        },
        info: {
          DEFAULT: withOpacity('--info'),
          foreground: withOpacity('--info-foreground'),
          subtle: withOpacity('--info-subtle'),
          'subtle-foreground': withOpacity('--info-subtle-foreground'),
        },
        brand: {
          50: withOpacity('--brand-50'),
          100: withOpacity('--brand-100'),
          200: withOpacity('--brand-200'),
          300: withOpacity('--brand-300'),
          400: withOpacity('--brand-400'),
          500: withOpacity('--brand-500'),
          600: withOpacity('--brand-600'),
          700: withOpacity('--brand-700'),
          800: withOpacity('--brand-800'),
          900: withOpacity('--brand-900'),
          950: withOpacity('--brand-950'),
        },
        category: {
          organize: withOpacity('--cat-organize'),
          'organize-subtle': withOpacity('--cat-organize-subtle'),
          optimize: withOpacity('--cat-optimize'),
          'optimize-subtle': withOpacity('--cat-optimize-subtle'),
          'convert-to': withOpacity('--cat-convert-to'),
          'convert-to-subtle': withOpacity('--cat-convert-to-subtle'),
          'convert-from': withOpacity('--cat-convert-from'),
          'convert-from-subtle': withOpacity('--cat-convert-from-subtle'),
          libreoffice: withOpacity('--cat-libreoffice'),
          'libreoffice-subtle': withOpacity('--cat-libreoffice-subtle'),
          edit: withOpacity('--cat-edit'),
          'edit-subtle': withOpacity('--cat-edit-subtle'),
          security: withOpacity('--cat-security'),
          'security-subtle': withOpacity('--cat-security-subtle'),
        },
      },
      borderRadius: {
        sm: 'calc(var(--radius) - 4px)',
        md: 'calc(var(--radius) - 2px)',
        lg: 'var(--radius)',
        xl: 'calc(var(--radius) + 4px)',
        '2xl': 'calc(var(--radius) + 8px)',
      },
    },
  },
  plugins: [],
};
