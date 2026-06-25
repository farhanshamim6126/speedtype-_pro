import { Router } from "express";
import { db, testsTable, usersTable } from "@workspace/db";
import { eq, and, gte, sql, desc } from "drizzle-orm";
import { requireAuth, AuthRequest } from "../middlewares/auth.js";
import { logger } from "../lib/logger.js";

const router = Router();

router.get("/", requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);

    const tests = await db.select().from(testsTable).where(eq(testsTable.userId, userId));
    const totalTests = tests.length;
    const totalWords = tests.reduce((sum, t) => sum + Math.round(t.wpm * (t.duration / 60)), 0);
    const totalTime = tests.reduce((sum, t) => sum + t.duration, 0);
    const avgWpm = totalTests > 0 ? tests.reduce((sum, t) => sum + t.wpm, 0) / totalTests : 0;
    const avgAccuracy = totalTests > 0 ? tests.reduce((sum, t) => sum + t.accuracy, 0) / totalTests : 0;

    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const monthAgo = new Date();
    monthAgo.setMonth(monthAgo.getMonth() - 1);

    const weeklyTests = tests.filter(t => new Date(t.createdAt) >= weekAgo).length;
    const monthlyTests = tests.filter(t => new Date(t.createdAt) >= monthAgo).length;

    res.json({
      totalTests,
      totalWords,
      totalTime,
      bestWpm: user.bestWpm ?? 0,
      bestAccuracy: user.bestAccuracy ?? 0,
      avgWpm: Math.round(avgWpm * 10) / 10,
      avgAccuracy: Math.round(avgAccuracy * 10) / 10,
      streak: user.streak,
      level: user.level,
      weeklyTests,
      monthlyTests,
    });
  } catch (err) {
    logger.error({ err }, "Stats error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/chart", requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const period = (req.query.period as string) ?? "week";

    const startDate = new Date();
    const days = period === "week" ? 7 : 30;
    startDate.setDate(startDate.getDate() - days);

    const tests = await db.select().from(testsTable)
      .where(and(eq(testsTable.userId, userId), gte(testsTable.createdAt, startDate)))
      .orderBy(desc(testsTable.createdAt));

    const byDay: Map<string, { wpmSum: number; accSum: number; count: number }> = new Map();

    for (let i = 0; i < days; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().split("T")[0];
      byDay.set(key, { wpmSum: 0, accSum: 0, count: 0 });
    }

    for (const t of tests) {
      const key = new Date(t.createdAt).toISOString().split("T")[0];
      const entry = byDay.get(key);
      if (entry) {
        entry.wpmSum += t.wpm;
        entry.accSum += t.accuracy;
        entry.count += 1;
      }
    }

    const result = Array.from(byDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, { wpmSum, accSum, count }]) => ({
        date,
        wpm: count > 0 ? Math.round(wpmSum / count) : 0,
        accuracy: count > 0 ? Math.round((accSum / count) * 10) / 10 : 0,
      }));

    res.json(result);
  } catch (err) {
    logger.error({ err }, "Stats chart error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
