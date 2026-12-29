import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const python = resolve(
  process.platform === "win32" ? "../.venv/Scripts/python.exe" : "../.venv/bin/python",
);

/** Resolve the configured local API port for the development proxy. */
function backendOrigin() {
  const port = execFileSync(python, ["-B", "-c", "from settings import PORT; print(PORT)"], {
    cwd: "..",
    encoding: "utf8",
  }).trim();
  return `http://127.0.0.1:${port}`;
}

export default defineConfig(({ command }) => {
  const target = command === "serve" ? backendOrigin() : "http://127.0.0.1:8765";
  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      proxy: {
        "/api": {
          target,
          changeOrigin: true,
          configure(proxy) {
            proxy.on("proxyReq", (request, incoming) => {
              if (incoming.headers.origin === "http://127.0.0.1:5173") {
                request.setHeader("Origin", target);
              }
            });
          },
        },
        "/ledger.csv": { target, changeOrigin: true },
        "/review.csv": { target, changeOrigin: true },
      },
    },
  };
});
