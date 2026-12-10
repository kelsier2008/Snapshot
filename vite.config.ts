import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // NEXT_PUBLIC_* lets the Vercel ⇄ Supabase integration's variables work without renaming.
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  define: { __SNAPROOM_ON_VERCEL__: JSON.stringify(Boolean(process.env.VERCEL)) },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('konva')) return 'canvas'
          if (id.includes('@supabase')) return 'supabase'
          if (id.includes('framer-motion') || id.includes('motion-dom')) return 'motion'
        },
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as never)
