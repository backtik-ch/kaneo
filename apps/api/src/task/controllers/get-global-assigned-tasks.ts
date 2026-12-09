import { and, desc, eq, isNull, ne } from "drizzle-orm";
import db from "../../database";
import {
  columnTable,
  projectTable,
  taskTable,
  workspaceTable,
  workspaceUserTable,
} from "../../database/schema";
import { projectAccessCondition } from "../../project-access/project-access-condition";

export default async function getGlobalAssignedTasks(
  userId: string,
  canReadWorkspace: (workspaceId: string) => Promise<boolean>,
) {
  const rows = await db
    .select({
      id: taskTable.id,
      title: taskTable.title,
      description: taskTable.description,
      status: taskTable.status,
      priority: taskTable.priority,
      number: taskTable.number,
      projectId: taskTable.projectId,
      columnId: taskTable.columnId,
      dueDate: taskTable.dueDate,
      createdAt: taskTable.createdAt,
      updatedAt: taskTable.updatedAt,
      workspaceId: workspaceTable.id,
      workspaceName: workspaceTable.name,
      projectName: projectTable.name,
      projectSlug: projectTable.slug,
      columnName: columnTable.name,
      columnSlug: columnTable.slug,
      columnIsFinal: columnTable.isFinal,
    })
    .from(taskTable)
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .innerJoin(workspaceTable, eq(projectTable.workspaceId, workspaceTable.id))
    .innerJoin(
      workspaceUserTable,
      and(
        eq(workspaceUserTable.workspaceId, workspaceTable.id),
        eq(workspaceUserTable.userId, userId),
      ),
    )
    .leftJoin(
      columnTable,
      and(
        eq(taskTable.columnId, columnTable.id),
        eq(taskTable.projectId, columnTable.projectId),
      ),
    )
    .where(
      and(
        eq(taskTable.userId, userId),
        isNull(projectTable.archivedAt),
        isNull(workspaceTable.archivedAt),
        ne(taskTable.status, "archived"),
        projectAccessCondition(userId, projectTable.id),
      ),
    )
    .orderBy(desc(taskTable.updatedAt));
  const workspaceIds = [...new Set(rows.map(({ workspaceId }) => workspaceId))];
  const allowed = new Set(
    await Promise.all(
      workspaceIds.map(async (id) =>
        (await canReadWorkspace(id)) ? id : null,
      ),
    ),
  );
  return rows
    .filter(({ workspaceId }) => allowed.has(workspaceId))
    .map((row) => ({
      ...row,
      dueDate: row.dueDate?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
}
