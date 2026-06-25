import { Router } from "express";
import { db, paragraphsTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { requireAuth, requireAdmin, AuthRequest } from "../middlewares/auth.js";
import { logger } from "../lib/logger.js";

const router = Router();

router.get("/random", async (req, res) => {
  try {
    const { category } = req.query as { category?: string };
    let query = db.select().from(paragraphsTable);
    if (category && category !== "all") {
      const rows = await db.select().from(paragraphsTable).where(eq(paragraphsTable.category, category));
      if (rows.length === 0) {
        const allRows = await db.select().from(paragraphsTable);
        const random = allRows[Math.floor(Math.random() * allRows.length)];
        res.json(random);
        return;
      }
      const random = rows[Math.floor(Math.random() * rows.length)];
      res.json(random);
      return;
    }
    const rows = await db.select().from(paragraphsTable).orderBy(sql`RANDOM()`).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: "No paragraphs found" });
      return;
    }
    res.json(rows[0]);
  } catch (err) {
    logger.error({ err }, "Get random paragraph error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { category, difficulty } = req.query as { category?: string; difficulty?: string };
    let rows = await db.select().from(paragraphsTable);
    if (category) rows = rows.filter(p => p.category === category);
    if (difficulty) rows = rows.filter(p => p.difficulty === difficulty);
    res.json(rows);
  } catch (err) {
    logger.error({ err }, "List paragraphs error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const { text, category, difficulty } = _req.body;
    const [para] = await db.insert(paragraphsTable).values({ text, category, difficulty }).returning();
    res.status(201).json(para);
  } catch (err) {
    logger.error({ err }, "Create paragraph error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.put("/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { text, category, difficulty } = req.body;
    const [para] = await db.update(paragraphsTable)
      .set({ text, category, difficulty })
      .where(eq(paragraphsTable.id, Number(req.params.id)))
      .returning();
    if (!para) { res.status(404).json({ error: "Not found" }); return; }
    res.json(para);
  } catch (err) {
    logger.error({ err }, "Update paragraph error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.delete("/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    await db.delete(paragraphsTable).where(eq(paragraphsTable.id, Number(req.params.id)));
    res.json({ message: "Deleted" });
  } catch (err) {
    logger.error({ err }, "Delete paragraph error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
