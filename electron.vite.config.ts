import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    entry: 'src/main/main.ts',
    build: {
      outDir: 'out/main',
      minify: 'esbuild',
      sourcemap: false,
      rollupOptions: {
        output: {
          // package.json "main": "out/main/index.js" ile eşleşmeli
          entryFileNames: 'index.js',
        },
      },
    },
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
      },
    },
  },

  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: 'out/preload',
      minify: 'esbuild',
      sourcemap: false,
      rollupOptions: {
        input: {
          // Renderer preload (Ana BrowserWindow — React TitleBar)
          index: resolve(__dirname, 'src/main/preload.ts'),
          // YTM preload (BrowserView — YouTube Music)
          ytm: resolve(__dirname, 'src/main/preload-ytm.ts'),
          // Mini Player preload (Mini Player BrowserWindow)
          mini: resolve(__dirname, 'src/main/preload-mini.ts'),
        },
      },
    },
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
      },
    },
  },

  renderer: {
    root: 'src/renderer',
    build: {
      outDir: 'out/renderer',
      // Production: minify for smaller bundle
      minify: 'esbuild',
      // Source maps for debugging (disabled in prod for size)
      sourcemap: false,
      rollupOptions: {
        input: {
          // Ana pencere (React TitleBar)
          index: resolve(__dirname, 'src/renderer/index.html'),
          // Mini Player (Vanilla TS — ayrı HTML sayfası)
          miniPlayer: resolve(__dirname, 'src/renderer/miniPlayer/index.html'),
        },
        output: {
          // Code splitting: vendor libs (react, lucide) ayrı chunk'a
          manualChunks: {
            'vendor-react': ['react', 'react-dom'],
            'vendor-icons': ['lucide-react'],
          },
        },
      },
      // Chunk size warning threshold (KB)
      chunkSizeWarningLimit: 800,
    },
    plugins: [react()],
    publicDir: resolve(__dirname, 'assets'),
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
        '@renderer': resolve('src/renderer'),
        '@fonts': resolve('assets/fonts'),
      },
    },
  },
})
