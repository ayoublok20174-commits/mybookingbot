import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Required by @opennextjs/cloudflare — without this file the build stops
// and asks an interactive question, which breaks automated deploys.
export default defineCloudflareConfig();
