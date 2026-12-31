import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

const config: Config = {
  darkMode: ['class'],
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    container: {
      center: true,
      padding: '2rem',
      screens: { '2xl': '1400px' },
    },
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        'border-2': 'hsl(var(--border-2))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        // surfaces / ink steps portate din prototip
        // `surface` = tokenul unic pentru suprafete in cod (bg-surface)
        surface: 'hsl(var(--card))',
        'surface-2': 'hsl(var(--surface-2))',
        'surface-3': 'hsl(var(--surface-3))',
        ink: 'hsl(var(--foreground))',
        'ink-2': 'hsl(var(--ink-2))',
        'muted-2': 'hsl(var(--muted-2))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        // `card` ramane DOAR pentru contractul shadcn (components.json):
        // nu folosi `bg-card` in cod (regula ESLint), foloseste `bg-surface`
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        // paleta de brand ATELIER: nuc (walnut), salvie, chihlimbar, alama, carmin, info
        walnut: {
          DEFAULT: 'hsl(var(--walnut))',
          deep: 'hsl(var(--walnut-deep))',
          soft: 'hsl(var(--walnut-soft))',
        },
        sage: {
          DEFAULT: 'hsl(var(--sage))',
          soft: 'hsl(var(--sage-soft))',
          // salvie pentru text; `sage` ramane pentru bare, puncte si iconite
          ink: 'hsl(var(--sage-ink))',
        },
        amber: {
          DEFAULT: 'hsl(var(--amber))',
          soft: 'hsl(var(--amber-soft))',
        },
        brass: {
          DEFAULT: 'hsl(var(--brass))',
          2: 'hsl(var(--brass-2))',
          // alama pentru text (kicker, cifre decorative): treapta inchisa, lizibila pe ivoriu
          ink: 'hsl(var(--brass-ink))',
        },
        crimson: {
          DEFAULT: 'hsl(var(--crimson))',
          soft: 'hsl(var(--crimson-soft))',
        },
        info: {
          DEFAULT: 'hsl(var(--info))',
          soft: 'hsl(var(--info-soft))',
        },
        // marginea campurilor (input, select, textarea); cardurile raman pe border / border-2
        field: 'hsl(var(--field))',
        'on-walnut': 'hsl(var(--on-walnut))',
        // panglici de plan (TierBadge)
        tier: {
          'platinum-from': 'hsl(var(--tier-platinum-from))',
          'platinum-to': 'hsl(var(--tier-platinum-to))',
          'platinum-fg': 'hsl(var(--tier-platinum-fg))',
          'gold-from': 'hsl(var(--tier-gold-from))',
          'gold-to': 'hsl(var(--tier-gold-to))',
          'gold-fg': 'hsl(var(--tier-gold-fg))',
          'silver-from': 'hsl(var(--tier-silver-from))',
          'silver-to': 'hsl(var(--tier-silver-to))',
          'silver-fg': 'hsl(var(--tier-silver-fg))',
        },
      },
      // scala tipografica mica (restul: xs 12, sm 14, base 16, lg 18, xl 20, 2xl 24, 3xl 30 din Tailwind)
      fontSize: {
        micro: ['10px', { lineHeight: '15px' }],
        meta: ['11px', { lineHeight: '16px' }],
        ui: ['13px', { lineHeight: '18px' }],
        lead: ['15px', { lineHeight: '22px' }],
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        serif: ['var(--font-serif)', 'Georgia', 'serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        // croiala calma: rotunjire mica, nu bombata.
        // card = rounded-xl (14px); tile in interiorul unui card = rounded-lg;
        // control = rounded-md; pastila = rounded-full
        xl: '14px',
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      boxShadow: {
        // lumina calda de galerie: umbre moi, adanci
        sm: '0 1px 2px rgba(46,33,20,0.05), 0 1px 1px rgba(46,33,20,0.03)',
        DEFAULT: '0 6px 20px -6px rgba(46,33,20,0.12), 0 2px 6px -2px rgba(46,33,20,0.06)',
        lg: '0 28px 60px -18px rgba(46,33,20,0.22), 0 8px 18px -8px rgba(46,33,20,0.10)',
        sheet: '0 14px 30px -12px rgba(46,33,20,0.18)',
        glow: '0 0 0 1px rgba(26,23,20,0.04)',
        // adancitura: note, citate, scena unei poze, optiunea aleasa (pe bg-surface-2, fara chenar)
        well: 'inset 0 1px 2px rgba(46,33,20,0.07)',
      },
      transitionTimingFunction: {
        ease: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
      },
      keyframes: {
        pageIn: {
          from: { opacity: '0', transform: 'translateY(9px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        // foaia care urca de jos (Sheet, IdeaViewer) si fereastra de pe ecranele late
        sheetIn: { from: { transform: 'translateY(100%)' } },
        riseIn: { from: { opacity: '0', transform: 'translateY(10px) scale(0.985)' } },
      },
      animation: {
        // FARA fill-mode "both": pastra transform-ul pe element si dupa animatie,
        // iar un stramos cu transform devine containing block pentru position:fixed
        // — lightbox-urile se ancorau la inceputul documentului (U3, PO r4)
        pageIn: 'pageIn 420ms cubic-bezier(0.22, 0.61, 0.36, 1)',
        sheetIn: 'sheetIn 240ms cubic-bezier(0.22, 0.61, 0.36, 1)',
        riseIn: 'riseIn 200ms cubic-bezier(0.22, 0.61, 0.36, 1)',
      },
    },
  },
  plugins: [animate],
};

export default config;
