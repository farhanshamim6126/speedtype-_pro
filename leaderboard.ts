import { Router } from "express";
import { db, usersTable, testsTable } from "@workspace/db";
import { eq, desc, sql, and, gte } from "drizzle-orm";
import { optionalAuth, AuthRequest } from "../middlewares/auth.js";
import { logger } from "../lib/logger.js";

const router = Router();

router.get("/", optionalAuth, async (req: AuthRequest, res) => {
  try {
    const period = (req.query.period as string) ?? "global";
    const limit = Math.min(Number(req.query.limit ?? 20), 100);
    const offset = Number(req.query.offset ?? 0);

    let dateFilter: Date | null = null;
    if (period === "daily") {
      dateFilter = new Date();
      dateFilter.setHours(0, 0, 0, 0);
    } else if (period === "weekly") {
      dateFilter = new Date();
      dateFilter.setDate(dateFilter.getDate() - 7);
    } else if (period === "monthly") {
      dateFilter = new Date();
      dateFilter.setMonth(dateFilter.getMonth() - 1);
    }

    let entries: any[];
    if (period === "global") {
      const rows = await db.select({
        userId: usersTable.id,
        username: usersTable.username,
        wpm: usersTable.bestWpm,
        accuracy: usersTable.bestAccuracy,
        level: usersTable.level,
        streak: usersTable.streak,
      })
        .from(usersTable)
        .where(eq(usersTable.isBanned, false))
        .orderBy(desc(usersTable.bestWpm))
        .limit(limit)
        .offset(offset);

      entries = rows
        .filter(r => r.wpm != null)
        .map((r, i) => ({ rank: offset + i + 1, userId: r.userId, username: r.username, wpm: r.wpm ?? 0, accuracy: r.accuracy ?? 0, level: r.level, streak: r.streak }));
    } else {
      const rows = await db.select({
        userId: testsTable.userId,
        username: usersTable.username,
        level: usersTable.level,
        streak: usersTable.streak,
        wpm: sql<number>`MAX(${testsTable.wpm})`,
        accuracy: sql<number>`AVG(${testsTable.accuracy})`,
      })
        .from(testsTable)
        .innerJoin(usersTable, and(eq(testsTable.userId, usersTable.id), eq(usersTable.isBanned, false)))
        .where(dateFilter ? gte(testsTable.createdAt, dateFilter) : sql`1=1`)
        .groupBy(testsTable.userId, usersTable.username, usersTable.level, usersTable.streak)
        .orderBy(desc(sql`MAX(${testsTable.wpm})`))
        .limit(limit)
        .offset(offset);

      entries = rows.map((r, i) => ({
        rank: offset + i + 1,
        userId: r.userId,
        username: r.username,
        wpm: Number(r.wpm),
        accuracy: Number(r.accuracy),
        level: r.level,
        streak: r.streak,
      }));
    }

    const totalRow = await db.select({ count: sql<number>`count(*)` }).from(usersTable).where(eq(usersTable.isBanned, false));
    const total = Number(totalRow[0]?.count ?? 0);

    let userRank: number | null = null;
    if (req.userId) {
      const userPos = entries.findIndex(e => e.userId === req.userId);
      userRank = userPos >= 0 ? entries[userPos].rank : null;
    }

    res.json({ entries, total, userRank });
  } catch (err) {
    logger.error({ err }, "Leaderboard error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
