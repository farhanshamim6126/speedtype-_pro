import { Router } from "express";
import { db, testsTable, usersTable, paragraphsTable, achievementsTable, userAchievementsTable } from "@workspace/db";
import { eq, desc, and, sql } from "drizzle-orm";
import { requireAuth, AuthRequest } from "../middlewares/auth.js";
import { logger } from "../lib/logger.js";

const router = Router();

const LEVEL_THRESHOLDS = [0, 20, 35, 50, 65, 75, 85, 95, 110, 130];

function getLevel(bestWpm: number): number {
  let level = 1;
  for (let i = LEVEL_THRESHOLDS.length - 1; i >= 0; i--) {
    if (bestWpm >= LEVEL_THRESHOLDS[i]) { level = i + 1; break; }
  }
  return Math.min(level, 10);
}

async function checkAchievements(userId: number, wpm: number, accuracy: number, totalTests: number, streak: number): Promise<string[]> {
  const unlocked = await db.select({ key: userAchievementsTable.achievementKey })
    .from(userAchievementsTable).where(eq(userAchievementsTable.userId, userId));
  const unlockedKeys = new Set(unlocked.map(u => u.key));

  const toUnlock: string[] = [];

  const checks: { key: string; condition: boolean }[] = [
    { key: "wpm_30", condition: wpm >= 30 },
    { key: "wpm_50", condition: wpm >= 50 },
    { key: "wpm_75", condition: wpm >= 75 },
    { key: "wpm_100", condition: wpm >= 100 },
    { key: "tests_1", condition: totalTests >= 1 },
    { key: "tests_10", condition: totalTests >= 10 },
    { key: "tests_50", condition: totalTests >= 50 },
    { key: "tests_100", condition: totalTests >= 100 },
    { key: "acc_95", condition: accuracy >= 95 },
    { key: "acc_99", condition: accuracy >= 99 },
    { key: "streak_3", condition: streak >= 3 },
    { key: "streak_7", condition: streak >= 7 },
    { key: "streak_30", condition: streak >= 30 },
  ];

  for (const check of checks) {
    if (check.condition && !unlockedKeys.has(check.key)) {
      toUnlock.push(check.key);
    }
  }

  if (toUnlock.length > 0) {
    await db.insert(userAchievementsTable).values(
      toUnlock.map(key => ({ userId, achievementKey: key }))
    );
  }

  return toUnlock;
}

router.post("/", requireAuth, async (req: AuthRequest, res) => {
  try {
    const { wpm, cpm, accuracy, errors, duration, paragraphId } = req.body;
    const userId = req.userId!;

    const [test] = await db.insert(testsTable).values({
      userId, paragraphId, wpm, cpm, accuracy, errors, duration,
    }).returning();

    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);

    const totalTests = await db.select({ count: sql<number>`count(*)` })
      .from(testsTable).where(eq(testsTable.userId, userId));
    const count = Number(totalTests[0]?.count ?? 0);

    const today = new Date().toISOString().split("T")[0];
    let newStreak = user.streak;
    if (user.lastActiveDate !== today) {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yStr = yesterday.toISOString().split("T")[0];
      newStreak = user.lastActiveDate === yStr ? user.streak + 1 : 1;
    }

    const newBestWpm = Math.max(user.bestWpm ?? 0, wpm);
    const newBestAccuracy = Math.max(user.bestAccuracy ?? 0, accuracy);
    const newLevel = getLevel(newBestWpm);
    const levelUp = newLevel > user.level;

    await db.update(usersTable).set({
      bestWpm: newBestWpm,
      bestAccuracy: newBestAccuracy,
      level: newLevel,
      streak: newStreak,
      lastActiveDate: today,
    }).where(eq(usersTable.id, userId));

    const newAchievementKeys = await checkAchievements(userId, wpm, accuracy, count, newStreak);

    let newAchievements: any[] = [];
    if (newAchievementKeys.length > 0) {
      const allAchs = await db.select().from(achievementsTable);
      const userAchs = await db.select().from(userAchievementsTable).where(eq(userAchievementsTable.userId, userId));
      newAchievements = newAchievementKeys.map(key => {
        const ach = allAchs.find(a => a.key === key);
        const ua = userAchs.find(a => a.achievementKey === key);
        return { ...ach, unlockedAt: ua?.unlockedAt ?? null };
      });
    }

    const para = paragraphId
      ? await db.select().from(paragraphsTable).where(eq(paragraphsTable.id, paragraphId)).limit(1)
      : [];

    res.status(201).json({
      test: { ...test, category: para[0]?.category ?? null },
      newAchievements,
      levelUp,
    });
  } catch (err) {
    logger.error({ err }, "Submit test error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/", requireAuth, async (req: AuthRequest, res) => {
  try {
    const limit = Math.min(Number(req.query.limit ?? 20), 100);
    const offset = Number(req.query.offset ?? 0);

    const rows = await db
      .select({
        id: testsTable.id,
        wpm: testsTable.wpm,
        cpm: testsTable.cpm,
        accuracy: testsTable.accuracy,
        errors: testsTable.errors,
        duration: testsTable.duration,
        createdAt: testsTable.createdAt,
        category: paragraphsTable.category,
      })
      .from(testsTable)
      .leftJoin(paragraphsTable, eq(testsTable.paragraphId, paragraphsTable.id))
      .where(eq(testsTable.userId, req.userId!))
      .orderBy(desc(testsTable.createdAt))
      .limit(limit)
      .offset(offset);

    res.json(rows);
  } catch (err) {
    logger.error({ err }, "Get test history error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
