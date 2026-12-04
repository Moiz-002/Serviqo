/** @type {import('tailwindcss').Config} */

// Every colour resolves to a CSS variable from src/app/globals.css.
// `green` is the brand palette (800 = primary, 500 = leaf). Tailwind's other
// default palettes are remapped onto the same primitives so stray utility
// classes (slate, emerald, amber …) still land on-brand.
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const scale = (name, extra = {}) => ({
  ...Object.fromEntries(STEPS.map((step) => [step, `var(--${name}-${step})`])),
  ...extra,
});

const green = scale('green');
const neutral = scale('neutral', { 0: 'var(--neutral-0)', 25: 'var(--neutral-25)', 75: 'var(--neutral-75)' });
const red = scale('red');
const yellow = scale('yellow');
const blue = scale('blue');
const purple = scale('purple');

module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        green,
        brand: green,
        emerald: green,
        lime: green,
        neutral,
        slate: neutral,
        gray: neutral,
        zinc: neutral,
        stone: neutral,
        red,
        rose: red,
        yellow,
        amber: yellow,
        orange: yellow,
        blue,
        teal: blue,
        cyan: blue,
        sky: blue,
        indigo: blue,
        purple,
        violet: purple,
        fuchsia: purple,
        pink: purple,
        star: 'var(--star)',
        text: {
          DEFAULT: 'var(--color-text-primary)',
          primary: 'var(--color-text-primary)',
          secondary: 'var(--color-text-secondary)',
          tertiary: 'var(--color-text-tertiary)',
          disabled: 'var(--color-text-disabled)',
          inverse: 'var(--color-text-inverse)',
          accent: 'var(--color-text-accent)',
          brand: 'var(--color-text-brand)',
        },

        primary: scale('green', {
          DEFAULT: 'var(--color-primary)',
          hover: 'var(--color-primary-hover)',
          active: 'var(--color-primary-active)',
          light: 'var(--color-primary-light)',
          subtle: 'var(--color-primary-subtle)',
          fg: 'var(--color-primary-foreground)',
        }),
        accent: scale('green', {
          DEFAULT: 'var(--color-accent)',
          hover: 'var(--color-accent-hover)',
          active: 'var(--color-accent-active)',
          light: 'var(--color-accent-light)',
          subtle: 'var(--color-accent-subtle)',
          fg: 'var(--color-accent-foreground)',
        }),
        secondary: blue,

        background: 'var(--color-background)',
        surface: {
          DEFAULT: 'var(--color-surface)',
          raised: 'var(--color-surface-raised)',
          inverse: 'var(--color-surface-inverse)',
          page: 'var(--color-background)',
        },
        border: {
          DEFAULT: 'var(--color-border)',
          strong: 'var(--color-border-strong)',
          focus: 'var(--color-border-focus)',
          brand: 'var(--color-border-brand)',
          accent: 'var(--color-border-accent)',
        },
        success: {
          DEFAULT: 'var(--color-success)',
          light: 'var(--color-success-light)',
          subtle: 'var(--color-success-light)',
          strong: 'var(--color-success-strong)',
          fg: 'var(--color-success-foreground)',
        },
        warning: {
          DEFAULT: 'var(--color-warning)',
          light: 'var(--color-warning-light)',
          subtle: 'var(--color-warning-light)',
          strong: 'var(--color-warning-strong)',
          fg: 'var(--color-warning-foreground)',
        },
        error: {
          DEFAULT: 'var(--color-error)',
          hover: 'var(--color-error-hover)',
          light: 'var(--color-error-light)',
          subtle: 'var(--color-error-light)',
          strong: 'var(--color-error-strong)',
          fg: 'var(--color-error-foreground)',
        },
        info: {
          DEFAULT: 'var(--color-info)',
          light: 'var(--color-info-light)',
          subtle: 'var(--color-info-light)',
          strong: 'var(--color-info-strong)',
          fg: 'var(--color-info-foreground)',
        },
      },

      fontFamily: {
        sans: ['var(--font-sans)'],
        urdu: ['var(--font-urdu)'],
      },

      borderRadius: {
        xs: 'var(--radius-xs)',
        sm: 'var(--radius-sm)',
        DEFAULT: 'var(--radius-md)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
        '2xl': 'var(--radius-2xl)',
        '3xl': 'var(--radius-3xl)',
        full: 'var(--radius-full)',
      },

      boxShadow: {
        soft: 'var(--shadow-soft)',
        medium: 'var(--shadow-medium)',
        strong: 'var(--shadow-strong)',
        DEFAULT: 'var(--shadow-soft)',
        sm: 'var(--shadow-soft)',
        md: 'var(--shadow-medium)',
        lg: 'var(--shadow-medium)',
        xl: 'var(--shadow-strong)',
        '2xl': 'var(--shadow-strong)',
        'glow-accent': 'var(--shadow-medium)',
        'glow-primary': 'var(--shadow-medium)',
      },
    },
  },
  plugins: [],
};
