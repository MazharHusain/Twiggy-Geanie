import express, { type Express } from "express";
import { getHealth } from "@twiggy/core";

export function createApp(): Express {
  const app = express();
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json(getHealth("twiggy-server"));
  });

  return app;
}

const isEntrypoint = process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"));
if (isEntrypoint) {
  const port = Number(process.env.PORT ?? 3001);
  createApp().listen(port, () => {
    console.log(`Twiggy server listening on port ${port}`);
  });
}
