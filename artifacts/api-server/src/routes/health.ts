import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

const router: IRouter = Router();

router.get("/healthz", async (_req, res) => {
  try {
    await db.execute(sql`SELECT 1`);
    res.json({
      status: "ok",
      database: "connected",
      uptimeSeconds: Math.round(process.uptime()),
    });
  } catch {
    res.status(503).json({
      status: "degraded",
      database: "disconnected",
    });
  }
});

router.get("/sitemap.xml", (req, res) => {
  const origin = `${req.protocol}://${req.get("host")}`;
  const routes = [
    { path: "/", freq: "weekly", priority: "1.0" },
    { path: "/services", freq: "weekly", priority: "0.9" },
    { path: "/book", freq: "weekly", priority: "0.9" },
    { path: "/about", freq: "monthly", priority: "0.8" },
    { path: "/gallery", freq: "weekly", priority: "0.8" },
    { path: "/faq", freq: "monthly", priority: "0.7" },
    { path: "/contact", freq: "monthly", priority: "0.7" },
    { path: "/booking-policy", freq: "yearly", priority: "0.4" },
    { path: "/privacy-policy", freq: "yearly", priority: "0.4" },
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes
  .map(
    (r) => `  <url>
    <loc>${origin}${r.path}</loc>
    <changefreq>${r.freq}</changefreq>
    <priority>${r.priority}</priority>
  </url>`,
  )
  .join("\n")}
</urlset>`;

  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.send(xml);
});

export default router;
