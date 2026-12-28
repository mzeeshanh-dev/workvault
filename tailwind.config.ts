import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  // The app is dark only; the landing page (`lp-*` colours) has light and dark themes.
  content: [
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Landing page (src/components/landing): themed through CSS variables on `.lp`, light and dark.
        lp: {
          bg: "rgb(var(--lp-bg) / <alpha-value>)",
          surface: "rgb(var(--lp-surface) / <alpha-value>)",
          sunken: "rgb(var(--lp-sunken) / <alpha-value>)",
          ink: "rgb(var(--lp-ink) / <alpha-value>)",
          muted: "rgb(var(--lp-muted) / <alpha-value>)",
          subtle: "rgb(var(--lp-subtle) / <alpha-value>)",
          line: "rgb(var(--lp-line) / <alpha-value>)",
          accent: "rgb(var(--lp-accent) / <alpha-value>)",
          "accent-fill": "rgb(var(--lp-accent-fill) / <alpha-value>)",
          "on-accent": "rgb(var(--lp-on-accent) / <alpha-value>)",
          sage: "rgb(var(--lp-sage) / <alpha-value>)",
          warn: "rgb(var(--lp-warn) / <alpha-value>)",
        },
        background: "#101310",
        surface: {
          DEFAULT: "#181D19",
          elevated: "#202620",
          subtle: "#141714",
        },
        border: {
          DEFAULT: "#303830",
          light: "#3d473d",
        },
        foreground: {
          DEFAULT: "#F1F0E8",
          muted: "#A0A69B",
          subtle: "#6f756b",
        },
        primary: {
          DEFAULT: "#D97745",
          hover: "#E98958",
          subtle: "#2a1e17",
          foreground: "#FFFFFF",
        },
        secondary: {
          DEFAULT: "#8DA58B",
          foreground: "#101310",
        },
        success: {
          DEFAULT: "#91B68A",
          subtle: "#1b281a",
        },
        warning: {
          DEFAULT: "#D6AA55",
          subtle: "#2d2514",
        },
        danger: {
          DEFAULT: "#CF6D62",
          subtle: "#2c1715",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "Cambria", "serif"],
        mono: ["var(--font-mono)", "JetBrains Mono", "Fira Code", "Consolas", "monospace"],
      },
      borderRadius: {
        lg: "0.5rem",
        md: "0.375rem",
        sm: "0.25rem",
      },
    },
  },
  plugins: [],
};

export default config;

