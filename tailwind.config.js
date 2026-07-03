/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        // Semantic tokens (mirrors the web app's DESIGN.md vocabulary).
        background: '#ffffff',
        foreground: '#0f172a',
        card: '#ffffff',
        border: '#e2e8f0',
        input: '#e2e8f0',
        muted: '#f1f5f9',
        'muted-foreground': '#64748b',
        primary: '#6366f1',
        'primary-foreground': '#ffffff',
        secondary: '#f1f5f9',
        'secondary-foreground': '#0f172a',
        destructive: '#ef4444',
        'destructive-foreground': '#ffffff',
        success: '#16a34a',
        warning: '#d97706',
        // Tool category accents (from the web nav groups).
        'cat-organize': '#6366f1',
        'cat-optimize': '#0ea5e9',
        'cat-convert-to': '#16a34a',
        'cat-convert-from': '#d97706',
        'cat-libreoffice': '#8b5cf6',
        'cat-edit': '#ec4899',
        'cat-security': '#ef4444',
      },
    },
  },
  plugins: [],
};
