import { Router } from "express";
import { db, usersTable, testsTable, paragraphsTable } from "@workspace/db";
import { eq, ilike, sql, desc } from "drizzle-orm";
import { requireAuth, requireAdmin, AuthRequest } from "../middlewares/auth.js";
import { logger } from "../lib/logger.js";

const router = Router();

router.use(requireAuth, requireAdmin);

router.get("/stats", async (_req, res) => {
  try {
    const [usersCount] = await db.select({ count: sql<number>`count(*)` }).from(usersTable);
    const [testsCount] = await db.select({ count: sql<number>`count(*)` }).from(testsTable);
    const [parasCount] = await db.select({ count: sql<number>`count(*)` }).from(paragraphsTable);
    const [avgWpmRow] = await db.select({ avg: sql<number>`AVG(${testsTable.wpm})` }).from(testsTable);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [activeRow] = await db.select({ count: sql<number>`count(distinct ${testsTable.userId})` })
      .from(testsTable).where(sql`${testsTable.createdAt} >= ${today}`);

    res.json({
      totalUsers: Number(usersCount.count),
      totalTests: Number(testsCount.count),
      totalParagraphs: Number(parasCount.count),
      avgWpm: Math.round(Number(avgWpmRow.avg ?? 0) * 10) / 10,
      activeToday: Number(activeRow.count),
    });
  } catch (err) {
    logger.error({ err }, "Admin stats error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/users", async (req: AuthRequest, res) => {
  try {
    const { search } = req.query as { search?: string };
    const limit = Math.min(Number(req.query.limit ?? 20), 100);
    const offset = Number(req.query.offset ?? 0);

    let rows = await db.select({
      id: usersTable.id,
      username: usersTable.username,
      email: usersTable.email,
      role: usersTable.role,
      level: usersTable.level,
      isBanned: usersTable.isBanned,
      bestWpm: usersTable.bestWpm,
      createdAt: usersTable.createdAt,
      totalTests: sql<number>`(SELECT count(*) FROM ${testsTable} WHERE ${testsTable.userId} = ${usersTable.id})`,
    }).from(usersTable).orderBy(desc(usersTable.createdAt)).limit(limit).offset(offset);

    if (search) {
      const s = search.toLowerCase();
      rows = rows.filter(u => u.username.toLowerCase().includes(s) || u.email.toLowerCase().includes(s));
    }

    res.json(rows.map(u => ({ ...u, totalTests: Number(u.totalTests) })));
  } catch (err) {
    logger.error({ err }, "Admin list users error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.patch("/users/:id/ban", async (req, res) => {
  try {
    const { banned } = req.body;
    await db.update(usersTable).set({ isBanned: banned }).where(eq(usersTable.id, Number(req.params.id)));
    res.json({ message: banned ? "User banned" : "User unbanned" });
  } catch (err) {
    logger.error({ err }, "Ban user error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.delete("/users/:id", async (req, res) => {
  try {
    await db.delete(usersTable).where(eq(usersTable.id, Number(req.params.id)));
    res.json({ message: "User deleted" });
  } catch (err) {
    logger.error({ err }, "Delete user error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
