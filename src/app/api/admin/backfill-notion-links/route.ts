/**
 * POST /api/admin/backfill-notion-links?secret=ADMIN_SECRET&dryRun=true
 *
 * Backfills notionTaskId/notionTaskUrl for Felix tasks that have Notion rows
 * but weren't linked. Searches Notion for pages containing "Task ID: <id>".
 *
 * Validates that the page actually contains the exact Task ID before linking.
 * Never creates new rows — only links existing ones.
 * Protected by ADMIN_SECRET.
 */

import { NextRequest, NextResponse } from "next/server";
import { Client as NotionClient } from "@notionhq/client";
import { prisma } from "@/lib/db";
import { pageContainsText } from "@/lib/notion-task-sync";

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
    noMatch: 0,
    ambiguous: [] as Array<{ taskId: string; notionIds: string[] }>,
    errors: [] as string[],
  };

  for (const task of tasks) {
    try {
      const searchResult = await notion.search({
        query: `Task ID: ${task.id}`,
        filter: { property: "object", value: "page" },
        page_size: 5,
      });

      if (searchResult.results.length === 0) {
        results.notFound++;
        continue;
      }

      // Validate each result actually contains the exact Task ID
      const validated: Array<{ id: string; url: string }> = [];
      for (const page of searchResult.results) {
        const pageId = page.id;
        const contains = await pageContainsText(pageId, `Task ID: ${task.id}`);
        if (contains) {
          const pageUrl = "url" in page ? page.url : `https://www.notion.so/${pageId.replace(/-/g, "")}`;
          validated.push({ id: pageId, url: pageUrl });
        }
      }

      if (validated.length === 0) {
        results.noMatch++;
        continue;
      }

      if (validated.length > 1) {
        results.ambiguous.push({
          taskId: task.id,
          notionIds: validated.map((v) => v.id),
        });
        continue;
      }

      const match = validated[0];
      if (!dryRun) {
        await prisma.planTask.update({
          where: { id: task.id },
          data: { notionTaskId: match.id, notionTaskUrl: match.url },
        });
      }
      results.linked++;
    } catch (err) {
      results.errors.push(`${task.id}: ${err instanceof Error ? err.message : "unknown"}`);
    }
  }

  return NextResponse.json(results);
}
