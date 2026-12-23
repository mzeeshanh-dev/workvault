import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  // Dark mode only: colors below are the single (dark) theme.
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./hooks/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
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

