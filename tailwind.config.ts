import type { Config } from 'tailwindcss';
import defaultTheme from 'tailwindcss/defaultTheme';

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      screens: {
        'mobile-landscape': {
          raw: '(orientation: landscape) and (max-height: 700px)',
        },
      },
      fontFamily: {
        primary: ['"Microsoft YaHei UI"', '"Microsoft YaHei"', ...defaultTheme.fontFamily.sans],
        book: ['"Microsoft YaHei UI"', '"Microsoft YaHei"', ...defaultTheme.fontFamily.sans],
        'music-display': ['"Microsoft YaHei UI"', '"Microsoft YaHei"', ...defaultTheme.fontFamily.sans],
        'music-body': ['"Microsoft YaHei UI"', '"Microsoft YaHei"', ...defaultTheme.fontFamily.sans],
        'music-mono': defaultTheme.fontFamily.mono,
      },
      colors: {
        canvas: 'var(--app-bg)',
        panel: 'var(--app-surface)',
        raised: 'var(--app-surface-raised)',
        line: 'var(--app-border)',
        ink: 'var(--app-text)',
        muted: 'var(--app-muted)',
        accent: 'rgb(var(--accent-rgb) / <alpha-value>)',
        'on-accent': 'var(--app-accent-ink)',
        brass: {
          50: '#fbf5eb', 100: '#f5e8d2', 200: '#eed5ad', 300: '#e7be82',
          400: '#d5a65e', 500: '#aa7633', 600: '#8b5c23', 700: '#714719',
          800: '#583c1d', 900: '#402f20', 950: '#251b12',
        },
        library: {
          paper: '#f5f6f8', card: '#ffffff', edge: '#d8dee7', ink: '#202a36',
          muted: '#596879', chip: '#ffffff', ochre: '#8b5c23',
          'ochre-hover': '#704718', 'ochre-tint': '#f5e8d2',
          night: '#101722', 'night-card': '#182231', 'night-edge': '#2b3748',
          'night-ink': '#edf1f5', 'night-muted': '#a6b1c0',
          'night-ochre': '#d5a65e', 'night-ochre-tint': '#352e26',
        },
        music: {
          paper: '#f5f6f8', card: '#ffffff', 'card-2': '#eef1f5', edge: '#d8dee7',
          ink: '#202a36', 'ink-soft': '#415268', muted: '#596879', art: '#dfe6ee',
          graphite: '#596879', accent: '#8b5c23', theme: '#8b5c23',
          'theme-hover': '#704718', chip: '#ffffff', night: '#101722',
          'night-card': '#182231', 'night-card-2': '#202c3d', 'night-edge': '#2b3748',
          'night-ink': '#edf1f5', 'night-ink-soft': '#c9d1df', 'night-muted': '#a6b1c0',
          'night-art': '#283548', 'night-graphite': '#a6b1c0', 'night-accent': '#d5a65e',
          'night-theme': '#d5a65e', 'night-theme-hover': '#e5b96f',
        },
        primary: {
          50: '#f0f9ff',
          100: '#e0f2fe',
          200: '#bae6fd',
          300: '#7dd3fc',
          400: '#38bdf8',
          500: '#0ea5e9',
          600: '#0284c7',
          700: '#0369a1',
          800: '#075985',
          900: '#0c4a6e',
        },
        dark: '#222222',
      },
      keyframes: {
        flicker: {
          '0%, 19.999%, 22%, 62.999%, 64%, 64.999%, 70%, 100%': {
            opacity: '0.99',
            filter:
              'drop-shadow(0 0 1px rgba(252, 211, 77)) drop-shadow(0 0 15px rgba(245, 158, 11)) drop-shadow(0 0 1px rgba(252, 211, 77))',
          },
          '20%, 21.999%, 63%, 63.999%, 65%, 69.999%': {
            opacity: '0.4',
            filter: 'none',
          },
        },
        shimmer: {
          '0%': {
            backgroundPosition: '-700px 0',
          },
          '100%': {
            backgroundPosition: '700px 0',
          },
        },
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(10px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        slideDown: {
          '0%': { transform: 'translateY(-10px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        slideInFromRight: {
          '0%': { transform: 'translateX(100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
      },
      animation: {
        flicker: 'flicker 3s linear infinite',
        shimmer: 'shimmer 1.3s linear infinite',
        'fade-in': 'fadeIn 0.3s ease-in-out',
        'slide-up': 'slideUp 0.3s ease-in-out',
        'slide-down': 'slideDown 0.3s ease-in-out',
        'slide-in-from-right': 'slideInFromRight 0.3s ease-out',
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
        'gradient-conic':
          'conic-gradient(from 180deg at 50% 50%, var(--tw-gradient-stops))',
        // 黑胶盘面：细密的同心圆纹路打底（压出来的槽），上面叠几道深浅不一的
        // 弧形，拼出"反光在盘上走"的错觉。两层写进同一个值里——它们是同一条
        // background-image 的两个图层，拆成两个 bg-* 类只会互相顶掉。
        //
        // 盘面是烧焦的深棕而不是纯黑：压在暖色的套面旁边，纯黑会读成"一块洞"。
        // 两档取自乙的 --app-disc-lo / --app-disc-hi。
        'music-vinyl':
          'repeating-radial-gradient(circle, transparent 0 2px, rgba(255,255,255,0.05) 2px 3px), conic-gradient(from 40deg, #170f08 0%, #412c17 12%, #1c1208 24%, #120b05 40%, #3a2714 56%, #180f07 72%, #452f18 88%, #170f08 100%)',
      },
    },
  },
  plugins: [require('@tailwindcss/forms'), require('@tailwindcss/typography')],
} satisfies Config;

export default config;
