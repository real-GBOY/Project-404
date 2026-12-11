/** @type {import('tailwindcss').Config} */
// Same tokens as the AURIC website (Auric/tailwind.config.js) so the two read as one brand. Every colour is a theme
// variable (RGB channels in src/index.css), so the same classes render the dark theme and the light one, and opacity
// modifiers (bg-cream/10) still work. Gold has two roles: `text-gold` is a deeper gold in the light theme so text stays
// readable on paper, while gold fills and borders keep the bright brand gold in both themes.
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: v('ink'),
        bg: v('bg'),
        surface: v('surface'),
        'surface-2': v('surface-2'),
        cream: v('cream'),
        sand: v('sand'),
        gold: v('gold'),
        'gold-hi': v('gold-hi'),
        'gold-deep': v('gold-deep'),
        muted: v('muted'),
        copy: v('copy'),
        dim: v('dim'),
        charcoal: v('charcoal'),
        ok: v('ok'),
        danger: v('danger'),
      },
      backgroundColor: { gold: v('gold-fill'), 'gold-hi': v('gold-fill-hi') },
      borderColor: { gold: v('gold-fill') },
      fontFamily: {
        pixel: ['"Press Start 2P"', 'monospace'],
        display: ['Unbounded', 'sans-serif'],
        sans: ['Geist', 'system-ui', 'sans-serif'],
        mono: ['"Geist Mono"', 'monospace'],
      },
    },
  },
  plugins: [],
};
