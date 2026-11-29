import { defineConfig } from "vite-plus";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {},
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      workbox: {
        // The speech-commands model is served from this app so voice commands
        // work offline; its weight shards have no file extension. The bundled
        // Free HK Kai web font is cached too, so Chinese renders offline.
        globPatterns: ["**/*.{js,css,html,svg,png,ico,json,webmanifest,ttf}", "models/**/*"],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
      manifest: {
        name: "Self Dictation",
        short_name: "Dictation",
        description: "Hear it, write it. Works offline, no account, no server.",
        theme_color: "#101014",
        background_color: "#101014",
        display: "standalone",
        // No orientation lock: a tablet held sideways is a perfectly good way
        // to dictate, and portrait-only makes the installed app refuse it.
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          {
            src: "/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
    }),
  ],
});
