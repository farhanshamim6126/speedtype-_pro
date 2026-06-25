import { Router } from "express";
import { db, achievementsTable, userAchievementsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth, AuthRequest } from "../middlewares/auth.js";
import { logger } from "../lib/logger.js";

const router = Router();

router.get("/", requireAuth, async (req: AuthRequest, res) => {
  try {
    const allAchs = await db.select().from(achievementsTable);
    const userAchs = await db.select().from(userAchievementsTable).where(eq(userAchievementsTable.userId, req.userId!));

    const result = allAchs.map(ach => {
      const ua = userAchs.find(u => u.achievementKey === ach.key);
      return {
        id: ach.id,
        key: ach.key,
        name: ach.name,
        description: ach.description,
        icon: ach.icon,
        unlockedAt: ua?.unlockedAt ?? null,
      };
    });

    res.json(result);
  } catch (err) {
    logger.error({ err }, "Achievements error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
