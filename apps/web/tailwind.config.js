/** @type {import('tailwindcss').Config} */

/**
 * Cor a partir de uma variável CSS com suporte a opacidade (`bg-primary/90`).
 * As variáveis do painel são cores prontas (hex ou color-mix), não canais.
 */
const cor = (nome) =>
  `color-mix(in srgb, var(${nome}) calc(<alpha-value> * 100%), transparent)`;

module.exports = {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Tokens do shadcn/ui (#34); definidos em src/styles.css.
        background: cor('--ui-background'),
        foreground: cor('--ui-foreground'),
        card: { DEFAULT: cor('--ui-card'), foreground: cor('--ui-foreground') },
        popover: { DEFAULT: cor('--ui-card'), foreground: cor('--ui-foreground') },
        primary: { DEFAULT: cor('--ui-primary'), foreground: cor('--ui-primary-foreground') },
        secondary: { DEFAULT: cor('--ui-secondary'), foreground: cor('--ui-foreground') },
        muted: { DEFAULT: cor('--ui-muted'), foreground: cor('--ui-muted-foreground') },
        accent: { DEFAULT: cor('--ui-accent'), foreground: cor('--ui-foreground') },
        destructive: { DEFAULT: cor('--ui-destructive'), foreground: '#ffffff' },
        success: cor('--ui-success'),
        border: cor('--ui-border'),
        input: cor('--ui-border'),
        ring: cor('--ui-ring'),
        // Cor principal da marca (Configurações → Marca); padrão #FF7704.
        // A variável é posta em src/lib/marca.ts.
        social: {
          orange: 'rgb(var(--marca-primaria, 255 119 4) / <alpha-value>)',
          'orange-hover': 'color-mix(in srgb, rgb(var(--marca-primaria, 255 119 4)) 88%, white)',
          'orange-dark': 'color-mix(in srgb, rgb(var(--marca-primaria, 255 119 4)) 88%, black)',
          'orange-tint': 'color-mix(in srgb, rgb(var(--marca-primaria, 255 119 4)) 12%, white)',
          red: '#DF1E26',
          ink: '#111827',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};
