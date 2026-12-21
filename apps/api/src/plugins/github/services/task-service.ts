import type { InferSelectModel } from "drizzle-orm";
import { and, eq, isNull } from "drizzle-orm";
import type { ExternalActor } from "../../../activity/external-actor";
import db from "../../../database";
import {
  columnTable,
  externalLinkTable,
  integrationTable,
  projectTable,
  taskTable,
} from "../../../database/schema";
import { type GitHubConfig, hasVerifiedGitHubBinding } from "../config";
import { extractTaskLinks } from "../utils/task-references";

import type { IntegrationDatabase } from "./integration-task-scope";
import { activeIntegrationCondition } from "../../active-integration-condition";
import { recordTaskMutation } from "../../../task/controllers/task-mutation-effects";

export type TaskRow = InferSelectModel<typeof taskTable>;

export type UpdateTaskStatusResult =
  | { applied: false }
  | { applied: true; before: TaskRow; after: TaskRow };

const NON_COLUMN_STATUSES = new Set(["planned", "archived"]);

export async function findTaskByNumber(
  projectId: string,
  taskNumber: number,
  database: Pick<typeof db, "query"> = db,
) {
  return database.query.taskTable.findFirst({
    where: and(
      eq(taskTable.projectId, projectId),
      eq(taskTable.number, taskNumber),
    ),
  });
}

export async function findTaskByLink(
  projectId: string,
  texts: (string | null | undefined)[],
  database: Pick<typeof db, "query"> = db,
) {
  const links = extractTaskLinks(...texts);
  const link = links.length === 1 ? links[0] : undefined;
  if (link?.projectId !== projectId) return;

  return database.query.taskTable.findFirst({
    where: and(
      eq(taskTable.projectId, projectId),
      eq(taskTable.id, link.taskId),
    ),
  });
}

export async function findTaskById(
  taskId: string,
  database: Pick<typeof db, "query"> = db,
) {
  return database.query.taskTable.findFirst({
    where: eq(taskTable.id, taskId),
  });
}

export async function updateTaskStatus(
  taskId: string,
  newStatus: string,
  database: IntegrationDatabase = db,
  externalActor?: ExternalActor,
): Promise<UpdateTaskStatusResult> {
  const task = await database.query.taskTable.findFirst({
    where: eq(taskTable.id, taskId),
  });

  if (!task) {
    return { applied: false };
  }

  let columnId: string | null = null;

  const column = await database.query.columnTable.findFirst({
    where: and(
      eq(columnTable.projectId, task.projectId),
      eq(columnTable.slug, newStatus),
    ),
  });

  if (column) {
    columnId = column.id;
  } else if (!NON_COLUMN_STATUSES.has(newStatus)) {
    console.warn(
      `[GitHub] Skipping status update for task ${taskId}: column "${newStatus}" not found in project ${task.projectId}`,
    );
    return { applied: false };
  }

  const applyUpdate = async (
    executor: Parameters<typeof recordTaskMutation>[0],
  ): Promise<UpdateTaskStatusResult> => {
    const [after] = await executor
      .update(taskTable)
      .set({ status: newStatus, columnId })
      .where(
        and(eq(taskTable.id, taskId), eq(taskTable.projectId, task.projectId)),
      )
      .returning();

    if (!after) {
      return { applied: false };
    }

    await recordTaskMutation(executor, task, { status: newStatus }, undefined, {
      externalActor,
    });

    return { applied: true, before: task, after };
  };

  if (database === db) {
    return db.transaction(applyUpdate);
  }

  return applyUpdate(database as Parameters<typeof recordTaskMutation>[0]);
}

export async function isTaskInFinalState(
  task: {
    projectId: string;
    status: string;
    columnId: string | null;
  },
  database: Pick<typeof db, "query"> = db,
): Promise<boolean> {
  if (task.columnId) {
    const columnById = await database.query.columnTable.findFirst({
      where: and(
        eq(columnTable.id, task.columnId),
        eq(columnTable.projectId, task.projectId),
      ),
    });

    if (columnById) {
      return columnById.isFinal;
    }
  }

  const columnByStatus = await database.query.columnTable.findFirst({
    where: and(
      eq(columnTable.projectId, task.projectId),
      eq(columnTable.slug, task.status),
    ),
  });

  if (columnByStatus) {
    return columnByStatus.isFinal;
  }

  return task.status === "done";
}

export async function getIntegrationWithProject(integrationId: string) {
  return db.query.integrationTable.findFirst({
    where: eq(integrationTable.id, integrationId),
    with: {
      project: true,
    },
  });
}

export type GitHubWebhookSource = {
  installation?: { id: number };
  repository: { id: number };
  issue?: { number: number };
  pull_request?: { number: number };
};

export async function findAllIntegrationsByRepo(
  source: GitHubWebhookSource,
  allWorkspaceProjects = false,
) {
  const installationId = source.installation?.id;
  const repositoryId = source.repository.id;
  if (
    !Number.isSafeInteger(installationId) ||
    !Number.isSafeInteger(repositoryId)
  )
    return [];
  const rows = await db.query.integrationTable.findMany({
    where: and(
      eq(integrationTable.type, "github"),
      activeIntegrationCondition(),
    ),
    with: { project: true },
  });
  const matches = rows.filter((integration) => {
    try {
      const config = JSON.parse(integration.config) as GitHubConfig;
      return (
        hasVerifiedGitHubBinding(config) &&
        config.installationId === installationId &&
        config.repositoryId === repositoryId
      );
    } catch {
      return false;
    }
  });
  const scoped = await Promise.all(
    matches.map(async (integration) => {
      const workspaceId = integration.workspaceId;
      const defaultProject =
        integration.project &&
        (!workspaceId || integration.project.workspaceId === workspaceId)
          ? integration.project
          : null;
      const candidate = (project: typeof projectTable.$inferSelect) => ({
        ...integration,
        project,
        projectId: project.id,
        defaultProjectId: defaultProject?.id,
      });
      if (!workspaceId)
        return defaultProject ? [candidate(defaultProject)] : [];
      if (allWorkspaceProjects) {
        const projects = await db.query.projectTable.findMany({
          where: and(
            eq(projectTable.workspaceId, workspaceId),
            isNull(projectTable.archivedAt),
          ),
        });
        return projects.map(candidate);
      }

      // A linked issue/PR follows its task. A new issue uses the default project.
      const linkedNumber = source.issue?.number ?? source.pull_request?.number;
      if (linkedNumber !== undefined) {
        const [link] = await db
          .select({ project: projectTable })
          .from(externalLinkTable)
          .innerJoin(taskTable, eq(taskTable.id, externalLinkTable.taskId))
          .innerJoin(projectTable, eq(projectTable.id, taskTable.projectId))
          .where(
            and(
              eq(externalLinkTable.integrationId, integration.id),
              eq(
                externalLinkTable.resourceType,
                source.issue ? "issue" : "pull_request",
              ),
              eq(externalLinkTable.externalId, String(linkedNumber)),
              eq(projectTable.workspaceId, workspaceId),
              isNull(projectTable.archivedAt),
            ),
          )
          .limit(1);
        if (link) return [candidate(link.project)];
      }
      return defaultProject ? [candidate(defaultProject)] : [];
    }),
  );
  return scoped.flat();
}
