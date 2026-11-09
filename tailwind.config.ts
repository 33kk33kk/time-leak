import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ["var(--font-display)", "Arial Narrow", "sans-serif"],
        body: ["var(--font-body)", "Hiragino Sans", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      colors: {
        ink: {
          950: "#1a1511",
          900: "#2a221c",
          800: "#3d342c",
          700: "#56493d",
        },
        life: {
          DEFAULT: "#b4142a",
          dim: "#7d0d1c",
          glow: "#d6455a",
        },
      },
    },
  },
  plugins: [],
};

export default config;
