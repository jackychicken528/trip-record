
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tripRecordStoragePlugin } from './server/tripRecordStoragePlugin.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  return {
    logLevel: 'error', // Suppress warnings, only show errors
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    plugins: [
      tripRecordStoragePlugin({
        rttRefreshToken: env.RTT_REFRESH_TOKEN,
        rttWithoutLocalAuth: env.VITE_DISABLE_SERVER_STORAGE === 'true'
          || Boolean(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY),
      }),
      react(),
    ],
  };
});
