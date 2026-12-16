import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import vinext from 'vinext'

// Linked workspace packages live outside Noren. Allow their compiled files during local SSR.
const sharedDist = ['@misebako/ui', '@misebako/sdk', '@misebako/i18n']
  .map(pkg => dirname(fileURLToPath(import.meta.resolve(pkg))))

export default defineConfig({
  server: { fs: { allow: ['.', ...sharedDist] } },
  resolve: {
    dedupe: ['react', 'react-dom', '@mantine/core', '@mantine/hooks'],
  },
  // Server components render Mantine client components (Stack, ColorSchemeScript…),
  // which @vitejs/plugin-rsc loads from Mantine's raw ESM files. If the browser
  // also pre-bundles Mantine (directly or inside @misebako/ui), two copies of
  // MantineProvider's context exist and hydration fails with
  // "MantineProvider was not found in component tree". Keep Mantine unbundled
  // so every client import shares one instance.
  optimizeDeps: {
    exclude: ['@mantine/core', '@mantine/hooks'],
  },
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
})
