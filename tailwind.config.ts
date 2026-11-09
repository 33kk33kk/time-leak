import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      colors: {
        ink: {
          950: "#0a0c0f",
          900: "#12161c",
          800: "#1c232d",
          700: "#2a3340",
        },
        life: {
          DEFAULT: "#e8c468",
          dim: "#a8893a",
          glow: "#f3d98a",
        },
      },
    },
  },
  plugins: [],
};

export default config;
