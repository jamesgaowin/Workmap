import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#2253C5',
          hover: '#1a4499',
        },
      },
      boxShadow: {
        card: '2px 4px 18px 0 rgba(0,0,0,0.08)',
        platform: '0 1px 2px 0 rgba(0,0,0,0.12)',
      },
    },
  },
  plugins: [],
} satisfies Config;
