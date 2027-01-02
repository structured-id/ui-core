// JavaScript, not TypeScript: Node loads it from node_modules while it reads
// an application's build configuration.
import { readFileSync } from "node:fs";

const FILE = "push-worker.js";
const source = () => readFileSync(new URL(FILE, import.meta.url));

/** @returns {import("vite").Plugin} */
export function accountPushWorker() {
  return {
    name: "account-push-worker",
    configureServer(server) {
      const path = `${server.config.base}${FILE}`;
      server.middlewares.use((request, response, next) => {
        if (request.url?.split("?")[0] !== path) return next();
        response.setHeader("Content-Type", "text/javascript");
        response.end(source());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: FILE, source: source() });
    },
  };
}
