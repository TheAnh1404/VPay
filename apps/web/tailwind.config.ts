import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-be-vietnam-pro)", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains-mono)", "ui-monospace", "monospace"],
      },
      colors: {
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        /* VPay Stitch Semantic Tokens */
        surface: {
          DEFAULT: "#f8f9ff",
          lowest: "#ffffff",
          low: "#eff4ff",
          container: "#e9eefa",
          high: "#e3e8f4",
          highest: "#dde3ee",
          dim: "#d5dae6",
        },
        vpay: {
          ink: "#161c24",
          charcoal: "#151719",
          muted: "#44474a",
          outline: "#c5c6ca",
          lime: "#e5ef43",
          "lime-container": "#e2ec40",
          "lime-ink": "#1b1d00",
          emerald: "#16865b",
          "emerald-deep": "#005235",
          "emerald-soft": "#93f6c3",
          danger: "#ba1a1a",
          "danger-soft": "#ffdad6",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      boxShadow: {
        card: "0 1px 2px 0 rgba(21, 23, 25, 0.04), 0 4px 14px -2px rgba(22, 28, 36, 0.05)",
        elevated:
          "0 8px 24px -4px rgba(21, 23, 25, 0.08), 0 2px 6px -1px rgba(22, 28, 36, 0.04)",
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
