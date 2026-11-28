import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// Las páginas que Next.js prepara al compilar (portada, login y el armazón del
// panel) se sirven desde los archivos estáticos de Cloudflare. No hace falta
// crear ningún almacén aparte.
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
});
