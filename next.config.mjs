import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';
// Gives `next dev` local D1/R2/Queue bindings (Miniflare) — no Cloudflare account needed locally.
initOpenNextCloudflareForDev();
/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: { serverComponentsExternalPackages: ['mammoth'] },
  // /dashboard/whatsapp is served by the whatsapp-settings route
  // (the literal folder name collided with OpenNext asset routing on Workers).
  async rewrites() {
    return [{ source: '/dashboard/whatsapp', destination: '/dashboard/whatsapp-settings' }];
  },
};
export default nextConfig;
