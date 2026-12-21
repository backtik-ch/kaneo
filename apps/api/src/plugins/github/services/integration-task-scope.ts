import { and, eq, isNull, or, sql } from "drizzle-orm";
import db from "../../../database";
import {
  externalLinkTable,
  integrationTable,
  projectTable,
  taskTable,
} from "../../../database/schema";
import { activeIntegrationCondition } from "../../active-integration-condition";

export type IntegrationTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];
export type IntegrationDatabase = typeof db | IntegrationTransaction;
type IntegrationScope = {
  id: string;
  projectId: string;
  project?: { workspaceId: string } | null;
};

export async function integrationForTask<
  T extends {
    projectId: string | null;
    workspaceId?: string | null;
    type: string;
  },
>(
  integration: T | null | undefined,
  taskId: string,
  database: IntegrationDatabase = db,
) {
  if (!integration) return null;
  if (integration.type !== "github" || !integration.workspaceId) {
    return integration.projectId
      ? { ...integration, projectId: integration.projectId }
      : null;
  }
  const workspaceId = integration.workspaceId;
  const [scoped] = await database
    .select({ projectId: taskTable.projectId })
    .from(taskTable)
    .innerJoin(projectTable, eq(projectTable.id, taskTable.projectId))
    .where(
      and(eq(taskTable.id, taskId), eq(projectTable.workspaceId, workspaceId)),
    );
  return scoped ? { ...integration, projectId: scoped.projectId } : null;
}

// Key-share protects the project/workspace key while allowing task-number
// allocation. Task locks protect their project until related writes commit.
export async function withIntegrationTask<T>(
  taskId: string | null,
  integration: IntegrationScope,
  apply: (
    database: IntegrationTransaction,
    afterCommit: (effect: () => Promise<void>) => void,
  ) => Promise<T>,
  expectedBinding?: {
    config?: string;
    type?: string;
    validate?: (binding: { config: string; type: string }) => boolean;
  },
): Promise<T | undefined> {
  const effects: Array<() => Promise<void>> = [];
  const result = await db.transaction(async (tx) => {
    if (taskId === null) {
      const [binding] = await tx
        .select({ id: integrationTable.id })
        .from(integrationTable)
        .where(
          and(
            eq(integrationTable.id, integration.id),
            activeIntegrationCondition(),
          ),
        )
        .for("no key update");
      if (!binding) return undefined;
    }
    const [project] = await tx
      .select({ id: projectTable.id })
      .from(projectTable)
      .innerJoin(
        integrationTable,
        or(
          and(
            isNull(integrationTable.workspaceId),
            eq(integrationTable.projectId, projectTable.id),
          ),
          and(
            eq(integrationTable.type, "github"),
            eq(integrationTable.workspaceId, projectTable.workspaceId),
          ),
        ),
      )
      .where(
        and(
          eq(integrationTable.id, integration.id),
          eq(projectTable.id, integration.projectId),
          integration.project
            ? eq(projectTable.workspaceId, integration.project.workspaceId)
            : undefined,
        ),
      )
      .for("key share", { of: [projectTable, integrationTable] });
    if (!project) return undefined;
    if (expectedBinding) {
      const [binding] = await tx
        .select({
          config: integrationTable.config,
          type: integrationTable.type,
        })
        .from(integrationTable)
        .where(
          and(
            eq(integrationTable.id, integration.id),
            expectedBinding.config === undefined
              ? undefined
              : eq(integrationTable.config, expectedBinding.config),
            expectedBinding.type === undefined
              ? undefined
              : eq(integrationTable.type, expectedBinding.type),
            activeIntegrationCondition(),
          ),
        )
        .for("share");
      if (
        !binding ||
        (expectedBinding.validate && !expectedBinding.validate(binding))
      )
        return undefined;
    }
    if (taskId !== null) {
      const [task] = await tx
        .select({ id: taskTable.id })
        .from(taskTable)
        .where(
          and(
            eq(taskTable.id, taskId),
            eq(taskTable.projectId, integration.projectId),
          ),
        )
        .for("no key update");
      if (!task) return undefined;
    }
    return apply(tx, (effect) => effects.push(effect));
  });
  for (const effect of effects) await effect();
  return result;
}

export function linkedTaskScope(taskId: string, projectId: string) {
  return and(eq(taskTable.id, taskId), eq(taskTable.projectId, projectId));
}

export function externalLinkScope() {
  return sql`exists (
    select 1 from ${taskTable} scoped_task
    join ${projectTable} scoped_project on scoped_project.id = scoped_task.project_id
    join ${integrationTable} scoped_integration on (
      (scoped_integration.workspace_id is null and scoped_integration.project_id = scoped_task.project_id)
      or (scoped_integration.type = 'github' and scoped_integration.workspace_id = scoped_project.workspace_id)
    )
    where scoped_task.id = ${externalLinkTable.taskId} and scoped_integration.id = ${externalLinkTable.integrationId}
  )`;
}

export async function integrationTaskRevision(
  taskId: string,
  projectId: string,
  database: IntegrationDatabase = db,
) {
  const [task] = await database
    .select({ revision: sql<string>`${taskTable}.xmin::text` })
    .from(taskTable)
    .where(linkedTaskScope(taskId, projectId));
  return task?.revision;
}
