import { defineConfig } from "vite"
import tailwind from "@tailwindcss/vite"

export default defineConfig({
  cacheDir: "../.runtime/vite",
  build: {
    rollupOptions: { output: {
      manualChunks(id) {
        if (id.includes('/three/build/')) return 'three'
      }
    } },
  },
  plugins: [tailwind()],
  esbuild: { jsx: "automatic" },
  server: {
    host: "127.0.0.1",
    proxy: { "/api": process.env.AEGIS_DEV_API || "http://127.0.0.1:8000" },
  },
})
