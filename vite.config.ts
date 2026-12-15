import { defineConfig } from "vite";

// Small client entries; HTML is written by scripts/prerender.ts after the build.
export default defineConfig({
  publicDir: "public",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    cssCodeSplit: false,
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: { home: "src/client/home.ts", main: "src/client/main.ts", y: "src/client/y.ts", keepsake: "src/client/keepsake.ts" },
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: (info) => ((info.names?.[0] ?? info.name ?? "").endsWith(".css") ? "assets/app.css" : "assets/[name]-[hash][extname]"),
      },
    },
  },
});
