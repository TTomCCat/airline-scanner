// App icons for the installable app: `npx pwa-assets-generator` → public/*.png + favicon.ico
import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    // Android "maskable" and iPhone icons get a solid yellow background around the logo
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background: '#ffc61a' } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background: '#ffc61a' } },
  },
  images: ['public/logo.svg'],
});
