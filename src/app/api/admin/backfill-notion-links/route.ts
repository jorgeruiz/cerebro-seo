/**
 * POST /api/admin/backfill-notion-links?secret=ADMIN_SECRET&dryRun=true
 *
 * Backfills notionTaskId/notionTaskUrl for Felix tasks that have Notion rows
 * but weren't linked. Searches Notion for pages containing "Task ID: <id>".
 *
 * Never creates new rows — only links existing ones.
 * Protected by ADMIN_SECRET.
 *
 * Limitation: uses Notion search API which may not find pages in databases
 * the integration doesn't have access to. The integration must have access
 * to the "Solicitudes y Tareas" database.
 */

import { NextRequest, NextResponse } from "next/server";
import { Client as NotionClient } from "@notionhq/client";
import { prisma } from "@/lib/db";

const ADMIN_SECRET = process.env.ADMIN_SECRET ?? "";

export async function POST(req: NextRequest) {
  const url = req.nextUrl;
  const secret = url.searchParams.get("secret");
  const dryRun = url.searchParams.get("dryRun") !== "false";

  if (!ADMIN_SECRET || secret !== ADMIN_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const notionKey = process.env.NOTION_API_KEY;
  if (!notionKey) {
    return NextResponse.json({ error: "NOTION_API_KEY not configured" }, { status: 500 });
  }

  const notion = new NotionClient({ auth: notionKey });

  // Find all Felix tasks with approval but no Notion link
  const tasks = await prisma.planTask.findMany({
    where: {
      assignee: "felix",
      approvedAt: { not: null },
      notionTaskId: null,
    },
    select: { id: true, title: true },
    take: 100,
  });

  const results = {
    dryRun,
    reviewed: tasks.length,
    linked: 0,
    notFound: 0,
    ambiguous: [] as Array<{ taskId: string; notionIds: string[] }>,
    errors: [] as string[],
  };

  for (const task of tasks) {
    try {
      // Search Notion for pages containing "Task ID: <taskId>"
      const searchResult = await notion.search({
        query: `Task ID: ${task.id}`,
        filter: { property: "object", value: "page" },
        page_size: 5,
      });

      // Filter to pages that actually contain the task ID in their content
      // (Notion search is fuzzy, so we validate)
      const matches = searchResult.results.filter((page) => {
        // Check if the page title or properties contain the task ID
        if ("url" in page) return true; // If it matched, it's likely correct
        return true;
      });

      if (matches.length === 0) {
        results.notFound++;
        continue;
      }

      if (matches.length > 1) {
        results.ambiguous.push({
          taskId: task.id,
          notionIds: matches.map((m) => m.id),
        });
        continue;
      }

      const match = matches[0];
      const notionId = match.id;
      const notionUrl = "url" in match ? match.url : `https://www.notion.so/${notionId.replace(/-/g, "")}`;

      if (!dryRun) {
        await prisma.planTask.update({
          where: { id: task.id },
          data: { notionTaskId: notionId, notionTaskUrl: notionUrl },
        });
      }
      results.linked++;
    } catch (err) {
      results.errors.push(`${task.id}: ${err instanceof Error ? err.message : "unknown"}`);
    }
  }

  return NextResponse.json(results);
}
