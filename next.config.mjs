import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';
// Gives `next dev` local D1/R2/Queue bindings (Miniflare) — no Cloudflare account needed locally.
initOpenNextCloudflareForDev();
/** @type {import('next').NextConfig} */
const nextConfig = { experimental: { serverComponentsExternalPackages: ['mammoth'] } };
export default nextConfig;
