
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
    server: {
      allowedHosts: (env.TRIP_RECORD_ALLOWED_HOSTS || '').split(',').map(host => host.trim()).filter(Boolean),
      fs: {
        // The dev server must never serve local accounts or Web Push keys.
        deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.server-data/**', '**/web-push*.json*'],
      },
    },
    preview: { strictPort: true },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    plugins: [
      tripRecordStoragePlugin({
        pushSubject: env.WEB_PUSH_SUBJECT || env.TRIP_RECORD_HTTPS_ORIGIN,
        rttRefreshToken: env.RTT_REFRESH_TOKEN,
        transitousApiUrl: env.TRANSITOUS_API_URL,
        transitousContact: env.TRANSITOUS_CONTACT,
        rttWithoutLocalAuth: env.VITE_DISABLE_SERVER_STORAGE === 'true'
          || Boolean(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY),
      }),
      react(),
    ],
  };
});
