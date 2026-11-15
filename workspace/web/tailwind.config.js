/** @type {import('tailwindcss').Config} */
// Art direction: Mission Control x Gold Sun. Near-black, cream and one gold; Instrument Serif headlines,
// IBM Plex Sans text, IBM Plex Mono for data only (Amiri / IBM Plex Sans Arabic for Arabic).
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
        // Done reads as cream: the gold is kept for what matters (a lit ray, a key word, a button).
        ok: '#F4F1E8',
      },
      fontFamily: {
        pixel: ['"Press Start 2P"', 'monospace'],
        display: ['"Instrument Serif"', 'Amiri', 'Georgia', 'serif'],
        sans: ['"IBM Plex Sans"', '"IBM Plex Sans Arabic"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
