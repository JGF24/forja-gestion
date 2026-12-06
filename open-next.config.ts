import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// Las páginas que Next.js prepara al compilar (portada, login y el armazón del
// panel) se sirven desde los archivos estáticos de Cloudflare. Esa caché es de
// solo lectura: no revalida y no hace falta R2 ni Durable Objects. Una página
// con caducidad (por ejemplo `cacheLife("hours")`) se queda colgada al intentar
// reescribirla cuando expira. La portada no caduca; ver `planesDePortada`.
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
});
