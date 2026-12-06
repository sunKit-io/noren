import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import vinext from 'vinext'

export default defineConfig({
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
