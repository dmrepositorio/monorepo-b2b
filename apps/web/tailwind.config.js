/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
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
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
