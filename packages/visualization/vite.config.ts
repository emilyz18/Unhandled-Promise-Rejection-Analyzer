import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

function analysisApi(): Plugin {
  return {
    name: "analysis-api",
    configureServer(server) {
      server.middlewares.use("/api/analyze", async (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("Method not allowed");
          return;
        }

        // Read request body
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(chunk as Buffer);
        }
        const body = Buffer.concat(chunks).toString("utf-8");

        try {
          const { analyzeSource } = await import("@promise-analyzer/analysis");
          const result = analyzeSource(body);
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(result));
        } catch (err: unknown) {
          console.error("[analysis-api]", err);
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          const message = err instanceof Error ? err.message : String(err);
          res.end(JSON.stringify({ error: message }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), analysisApi()],
});
