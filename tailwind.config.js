/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: {
          bg: 'var(--bg-primary)',
          panel: 'var(--bg-panel)',
          elevated: 'var(--bg-elevated)',
          hover: 'var(--bg-hover)',
          text: 'var(--text-primary)',
          muted: 'var(--text-secondary)',
          accent: 'var(--accent)',
          accentSoft: 'var(--accent-soft)',
          accentText: 'var(--accent-contrast)',
          border: 'var(--border-subtle)',
          borderStrong: 'var(--border-strong)',
        },
      },
      fontFamily: {
        sans: ['"Golos Text"', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        literata: ['Literata', 'Georgia', 'serif'],
        lora: ['Lora', 'Georgia', 'serif'],
        ptserif: ['"PT Serif"', 'Georgia', 'serif'],
        merriweather: ['Merriweather', 'Georgia', 'serif'],
      },
      boxShadow: {
        warm: 'var(--shadow-soft)',
        floating: 'var(--shadow-floating)',
        book: 'var(--shadow-book)',
      },
    },
  },
  plugins: [],
};
