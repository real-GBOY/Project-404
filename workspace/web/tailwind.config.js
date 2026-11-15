/** @type {import('tailwindcss').Config} */
// Same tokens as the AURIC website (Auric/tailwind.config.js) so the two read as one brand.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#0A0A0B',
        bg: '#121214',
        surface: '#19191B',
        'surface-2': '#202023',
        cream: '#F4F1E8',
        sand: '#D9D4C7',
        gold: '#DCA733',
        'gold-hi': '#E6B545',
        'gold-deep': '#7A5A12',
        muted: '#96928A',
        copy: '#B3AFA6',
        dim: '#8A867E',
        charcoal: '#3A3A3F',
        ok: '#7FD18B',
      },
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
