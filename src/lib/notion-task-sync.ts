/**
 * Notion task sync — read status and update tasks in "Solicitudes y Tareas".
 * Uses NOTION_API_KEY directly (not the Cerebro WEB bridge).
 */

import { Client as NotionClient } from "@notionhq/client";

function getNotionClient(): NotionClient | null {
  const key = process.env.NOTION_API_KEY;
  if (!key) return null;
  return new NotionClient({ auth: key });
}

/**
 * Read the Status property of a Notion page.
 */
export async function getNotionTaskStatus(
  pageId: string
): Promise<{ status: string | null; assignPersonIds: string[]; lastEditedTime: string | null } | null> {
  const notion = getNotionClient();
  if (!notion) return null;

  try {
    const page = await notion.pages.retrieve({ page_id: pageId });
    if (!("properties" in page)) return null;

    const props = page.properties;

    // Status property (type: status)
    let status: string | null = null;
    const statusProp = props["Status"];
    if (statusProp && statusProp.type === "status" && statusProp.status) {
      status = statusProp.status.name;
    }

    // Assign property (type: people)
    const assignPersonIds: string[] = [];
    const assignProp = props["Assign"];
    if (assignProp && assignProp.type === "people") {
      for (const person of assignProp.people) {
        assignPersonIds.push(person.id);
      }
    }

    const lastEditedTime = "last_edited_time" in page ? page.last_edited_time : null;

    return { status, assignPersonIds, lastEditedTime };
  } catch (err) {
    console.error(`[notion-task-sync] Failed to read page ${pageId}:`, err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Update the Status of a Notion page and optionally add a note to Comentarios.
 */
export async function updateNotionTaskStatus(
  pageId: string,
  status: string,
  note?: string
): Promise<boolean> {
  const notion = getNotionClient();
  if (!notion) return false;

  try {
    await notion.pages.update({
      page_id: pageId,
      properties: {
        Status: { status: { name: status } },
      },
    });

    // Add note as a comment if provided
    if (note) {
      try {
        await notion.comments.create({
          parent: { page_id: pageId },
          rich_text: [{ type: "text", text: { content: note } }],
        });
      } catch {
        // Comments API may not be available; silently skip
        console.warn(`[notion-task-sync] Could not add comment to ${pageId}`);
      }
    }

    return true;
  } catch (err) {
    console.error(`[notion-task-sync] Failed to update page ${pageId}:`, err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Write "Aprobado por" (person) and "Fecha aprobación" (date) on a Notion page.
 * Idempotent: only writes if the values differ.
 */
export async function writeNotionApproval(
  pageId: string,
  approverNotionId: string,
  approvedAt: string
): Promise<boolean> {
  const notion = getNotionClient();
  if (!notion) return false;

  try {
    // Read current values first
    const page = await notion.pages.retrieve({ page_id: pageId });
    if (!("properties" in page)) return false;

    const currentApprover = page.properties["Aprobado por"];
    const currentDate = page.properties["Fecha aprobación"];

    // Check if already set correctly
    const alreadySet =
      currentApprover?.type === "people" &&
      currentApprover.people.some((p) => p.id === approverNotionId) &&
      currentDate?.type === "date" &&
      currentDate.date?.start;

    if (alreadySet) return true;

    await notion.pages.update({
      page_id: pageId,
      properties: {
        "Aprobado por": {
          people: [{ id: approverNotionId }],
        },
        "Fecha aprobación": {
          date: { start: approvedAt },
        },
      },
    });

    return true;
  } catch (err) {
    console.error(`[notion-task-sync] Failed to write approval on ${pageId}:`, err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Read text blocks of a Notion page to check for a specific string.
 * Used by backfill to validate Task ID matches.
 */
export async function pageContainsText(
  pageId: string,
  searchText: string
): Promise<boolean> {
  const notion = getNotionClient();
  if (!notion) return false;

  try {
    // Check in properties first (Texto, Comentarios, Tarea)
    const page = await notion.pages.retrieve({ page_id: pageId });
    if (!("properties" in page)) return false;

    for (const prop of Object.values(page.properties)) {
      if (prop.type === "rich_text") {
        const text = prop.rich_text.map((t) => t.plain_text).join("");
        if (text.includes(searchText)) return true;
      }
      if (prop.type === "title") {
        const text = prop.title.map((t) => t.plain_text).join("");
        if (text.includes(searchText)) return true;
      }
    }

    // Check in page content blocks
    const blocks = await notion.blocks.children.list({ block_id: pageId, page_size: 50 });
    for (const block of blocks.results) {
      if ("type" in block) {
        const b = block as Record<string, unknown>;
        const blockType = b.type as string;
        const blockData = b[blockType] as { rich_text?: Array<{ plain_text: string }> } | undefined;
        if (blockData?.rich_text) {
          const text = blockData.rich_text.map((t) => t.plain_text).join("");
          if (text.includes(searchText)) return true;
        }
      }
    }

    return false;
  } catch {
    return false;
  }
}
