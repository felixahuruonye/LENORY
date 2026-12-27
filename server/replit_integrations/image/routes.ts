import type { Express, Request, Response } from "express";

/** Legacy direct-Gemini endpoint bypassed the shared image wallet and is retired. */
export function registerImageRoutes(app: Express): void {
  app.post("/api/generate-image", (_req: Request, res: Response) => {
    return res.status(410).json({
      error: "IMAGE_ROUTE_RETIRED",
      message: "This legacy image endpoint is retired. Use the authenticated LENORY image tools so trial limits, pricing and wallet rules are enforced.",
    });
  });
}
