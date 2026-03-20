import { defineConfig, loadEnv } from "vite";
import mkcert from "vite-plugin-mkcert";
import { createRequire } from "module";
import fs from "fs";
import path from "path";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  const port = Number(env.VITE_DEV_SERVER_PORT) || 5173;
  const infinityTarget = env.VITE_INFINITY_TARGET;

  const manifestContent = {
    images: {},
    translations: {},
    plugins: [
      {
        src: `https://localhost:${port}`,
        sandboxValues: ["allow-same-origin", "allow-downloads", "allow-popups"],
        id: "webapp3-plugin-static-content-sharing",
      },
    ],
  };
  const manifest = JSON.stringify(manifestContent);

  if (mode === "development") {
    if (!infinityTarget) {
      console.error(
        "\n❌ Configuration Error: Missing Pexip Infinity URL ❌\n",
      );
      console.error(
        "To run the dev server, create a .env file in the project root with:\n",
      );
      console.error(
        "VITE_INFINITY_TARGET=https://your-pexip-infinity-server.com\n",
      );
      console.error(
        "See .env.example for reference or README.md for details.\n",
      );
      throw new Error("VITE_INFINITY_TARGET is not defined in .env file");
    }
  }

  return {
    base: "./",
    build: {
      target: "esnext",
      assetsInlineLimit: 0,
      rollupOptions: {
        input: ["./index.html", "./widget.html", "./popout.html"],
        onwarn(warning, warn) {
          if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.message.includes('"use client"')) {
            return;
          }
          warn(warning);
        },
        output: {
          entryFileNames: `assets/[name].js`,
          assetFileNames: (assetInfo) => {
            // Rename .mjs worker files to .js to avoid MIME type issues
            if (assetInfo.name && assetInfo.name.endsWith(".mjs")) {
              return "assets/[name]-[hash].js";
            }
            return "assets/[name]-[hash][extname]";
          },
        },
      },
    },
    plugins: [
      mkcert(),
      // Inline manifest.json: serve in dev
      {
        name: "inline-manifest",
        apply: "serve", // only during dev
        configureServer(server) {
          server.middlewares.use(
            "/webapp3/branding/manifest.json",
            (req, res) => {
              res.setHeader("Content-Type", "application/json");
              res.end(manifest);
            },
          );
          // Set correct MIME type for .mjs files
          server.middlewares.use((req, res, next) => {
            if (req.url && req.url.endsWith(".mjs")) {
              res.setHeader("Content-Type", "application/javascript");
            }
            next();
          });
        },
      },
      // Copy pdf.worker as .js into the build output
      {
        name: "copy-pdf-worker",
        apply: "build",
        writeBundle(options) {
          const require = createRequire(import.meta.url);
          const workerSrc = require.resolve("pdfjs-dist/build/pdf.worker.min.mjs");
          const outDir = options.dir || path.resolve("dist");
          fs.copyFileSync(workerSrc, path.join(outDir, "pdf.worker.min.js"));
        },
      },
    ],

    server: {
      open: "/webapp3/",
      allowedHosts: ["localhost"],
      port: port,
      proxy: {
        "/api": {
          target: infinityTarget,
          changeOrigin: true,
          secure: false,
        },
        "/webapp3": {
          target: infinityTarget,
          changeOrigin: true,
          secure: false,
        },
      },
    },
  };
});
