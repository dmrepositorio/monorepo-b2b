import type { Config } from 'tailwindcss';

/**
 * Tokens copiados do DESIGN-SYSTEM.md — não são aproximações.
 * `loja` (1150px) é o breakpoint em que o desenho desktop entra;
 * abaixo disso é o mesmo desenho empilhado, não um redesenho.
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    screens: {
      sm: '640px',
      md: '768px',
      lg: '1024px',
      loja: '1150px',
      xl: '1280px',
      '2xl': '1536px',
    },
    extend: {
      colors: {
        // Cor principal da marca (painel → Marca); padrão #EB5A0E. As
        // variações saem dela: com o laranja padrão dão os mesmos tons de antes.
        accent: {
          DEFAULT: 'rgb(var(--cor-primaria) / <alpha-value>)',
          // brightness(.94) — o hover do botão preenchido.
          hover: 'color-mix(in srgb, rgb(var(--cor-primaria)) 94%, black)',
          soft: 'color-mix(in srgb, rgb(var(--cor-primaria)) 10%, white)',
          ink: 'color-mix(in srgb, rgb(var(--cor-primaria)) 82%, black)',
        },
        bg: '#F2F1ED',
        card: '#FFFFFF',
        line: {
          DEFAULT: '#E7E4DD',
          strong: '#E0DDD4',
          soft: '#EFEDE7',
        },
        ink: {
          DEFAULT: '#171A1E',
          2: '#3A3F45',
        },
        muted: {
          DEFAULT: '#8A8578',
          2: '#98917F',
          3: '#948E82',
        },
        disabled: '#C9C4BA',
        // Cor escura da marca (cabeçalho e rodapé); padrão #1D2127.
        dark: {
          DEFAULT: 'rgb(var(--cor-escura) / <alpha-value>)',
          2: 'color-mix(in srgb, rgb(var(--cor-escura)) 70%, black)',
          3: 'color-mix(in srgb, rgb(var(--cor-escura)) 73%, black)',
        },
        success: {
          DEFAULT: '#0F8A4D',
          2: '#0FA45C',
        },
        danger: {
          DEFAULT: '#E0343C',
          soft: '#FDECEC',
        },
        warn: {
          DEFAULT: '#C28A08',
          bg: '#FDF6E7',
          line: '#F0DCB0',
        },
        warm: {
          1: '#F7F6F2',
          2: '#F3F1EB',
          3: '#EDEBE4',
          4: '#FBFAF7',
          5: '#FAF9F6',
        },
        'plate-blue': '#1D46C8',
        whatsapp: '#25D366',
      },
      fontFamily: {
        sans: ['var(--font-archivo)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-ibm-plex-mono)', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        control: '10px',
        'control-lg': '12px',
        card: '16px',
        'card-lg': '20px',
        pill: '999px',
      },
      boxShadow: {
        card: '0 14px 30px rgba(23,26,30,0.08)',
        accent: '0 8px 18px rgb(var(--cor-primaria) / 0.3)',
        'accent-sm': '0 6px 14px rgb(var(--cor-primaria) / 0.25)',
        fab: '0 12px 26px rgba(37,211,102,0.4)',
        float: '0 10px 24px rgba(23,26,30,0.12)',
      },
      maxWidth: {
        container: '1240px',
      },
      height: {
        header: '72px',
        control: '46px',
        'control-lg': '48px',
        'control-sm': '40px',
        'control-row': '38px',
        stepper: '34px',
      },
      spacing: {
        header: '72px',
      },
    },
  },
  plugins: [],
};

export default config;
