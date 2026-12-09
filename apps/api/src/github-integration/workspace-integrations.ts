import { and, eq, isNull, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import * as v from "valibot";
import db from "../database";
import { integrationTable, projectTable } from "../database/schema";
import {
  apiRouter,
  type BaseVariables,
  createRoute,
  errorResponse,
  jsonResponse,
  z,
} from "../openapi";
import {
  defaultGitHubConfig,
  githubConfigSchema,
  hasVerifiedGitHubBinding,
} from "../plugins/github/config";
import { isProjectAccessRestricted } from "../project-access/is-project-access-restricted";
import { requireUserSession } from "../utils/require-user-session";
import { requireWorkspacePermission } from "../utils/require-workspace-permission";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import { verifyRepositoryOwner } from "./controllers/verify-repository-owner";
import listUserRepositories from "./controllers/list-user-repositories";
import {
  deleteResultSchema,
  githubIntegrationSchema,
  githubRepositoryListSchema,
} from "./response";
import {
  createGitHubBody,
  repositoryPageQuery,
  updateGitHubBody,
} from "./schema";

const workspaceParams = z.object({ workspaceId: z.string().min(1) });
const integrationParams = workspaceParams.extend({
  integrationId: z.string().min(1),
});
const projectId = z.string().min(1).nullable().optional();
const workspaceIntegration = z
  .object({
    ...githubIntegrationSchema.shape,
    projectId: z.string().nullable(),
    workspaceId: z.string(),
  })
  .openapi("WorkspaceGitHubIntegration");
const management = [
  workspaceAccess.fromParam("workspaceId"),
  requireWorkspacePermission({ workspace: ["manage_settings"] }),
] as const;
const errors = {
  400: errorResponse("Invalid integration or project"),
  403: errorResponse(
    "Workspace integration management requires access to all projects",
  ),
  404: errorResponse("Integration not found"),
  409: errorResponse("Integration changed; refresh before retrying"),
} as const;

const listRoute = createRoute({
  method: "get",
  path: "/workspace/{workspaceId}",
  tags: ["GitHub"],
  operationId: "listWorkspaceGitHubIntegrations",
  summary: "List shared GitHub integrations",
  middleware: [...management] as const,
  request: { params: workspaceParams },
  responses: {
    200: jsonResponse("Shared integrations", z.array(workspaceIntegration)),
    ...errors,
  },
});
const repositoriesRoute = createRoute({
  method: "get",
  path: "/workspace/{workspaceId}/repositories",
  tags: ["GitHub"],
  operationId: "listWorkspaceGitHubRepositories",
  summary: "List GitHub repositories available to connect",
  middleware: [requireUserSession, ...management] as const,
  request: { params: workspaceParams, query: repositoryPageQuery },
  responses: {
    200: jsonResponse("Available repositories", githubRepositoryListSchema),
    ...errors,
  },
});
const connectRoute = createRoute({
  method: "post",
  path: "/workspace/{workspaceId}",
  tags: ["GitHub"],
  operationId: "connectWorkspaceGitHubIntegration",
  summary: "Connect or re-verify a shared GitHub repository",
  middleware: [requireUserSession, ...management] as const,
  request: {
    params: workspaceParams,
    body: {
      required: true,
      content: {
        "application/json": { schema: createGitHubBody.extend({ projectId }) },
      },
    },
  },
  responses: {
    200: jsonResponse("Shared integration", workspaceIntegration),
    ...errors,
  },
});
const updateRoute = createRoute({
  method: "patch",
  path: "/workspace/{workspaceId}/{integrationId}",
  tags: ["GitHub"],
  operationId: "updateWorkspaceGitHubIntegration",
  summary: "Update a shared GitHub integration",
  middleware: [...management] as const,
  request: {
    params: integrationParams,
    body: {
      required: true,
      content: {
        "application/json": { schema: updateGitHubBody.extend({ projectId }) },
      },
    },
  },
  responses: {
    200: jsonResponse("Shared integration", workspaceIntegration),
    ...errors,
  },
});
const deleteRoute = createRoute({
  method: "delete",
  path: "/workspace/{workspaceId}/{integrationId}",
  tags: ["GitHub"],
  operationId: "deleteWorkspaceGitHubIntegration",
  summary: "Disconnect a shared GitHub repository",
  middleware: [...management] as const,
  request: { params: integrationParams },
  responses: {
    200: jsonResponse("Disconnected integration", deleteResultSchema),
    ...errors,
  },
});

async function checkAccess(workspaceId: string, userId: string) {
  if (await isProjectAccessRestricted(workspaceId, userId)) {
    throw new HTTPException(403, {
      message: "Shared integrations require access to all workspace projects",
    });
  }
}

async function checkProject(workspaceId: string, id?: string | null) {
  if (!id) return;
  const project = await db.query.projectTable.findFirst({
    where: and(
      eq(projectTable.id, id),
      eq(projectTable.workspaceId, workspaceId),
      isNull(projectTable.archivedAt),
    ),
  });
  if (!project)
    throw new HTTPException(400, {
      message: "Select an active project in this workspace",
    });
}

function scope(workspaceId: string, id?: string) {
  return and(
    eq(integrationTable.type, "github"),
    eq(integrationTable.workspaceId, workspaceId),
    id ? eq(integrationTable.id, id) : undefined,
  );
}

function configOf(raw: string) {
  try {
    const config = v.safeParse(githubConfigSchema, JSON.parse(raw));
    return config.success ? config.output : null;
  } catch {
    return null;
  }
}

function responseFor(
  row: typeof integrationTable.$inferSelect,
  workspaceId: string,
) {
  const config = configOf(row.config);
  if (!config) return null;
  return {
    id: row.id,
    workspaceId,
    projectId: row.projectId,
    repositoryOwner: config.repositoryOwner,
    repositoryName: config.repositoryName,
    installationId: config.installationId,
    branchPattern: config.branchPattern,
    commentTaskLinkOnGitHubIssue: config.commentTaskLinkOnGitHubIssue !== false,
    isActive: row.isActive,
    requiresVerification: !hasVerifiedGitHubBinding(config),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function requiredResponse(
  row: typeof integrationTable.$inferSelect | undefined,
  workspaceId: string,
) {
  if (!row)
    throw new HTTPException(409, {
      message: "Integration changed; refresh before retrying",
    });
  const result = responseFor(row, workspaceId);
  if (!result)
    throw new HTTPException(409, {
      message: "The stored integration configuration is invalid",
    });
  return result;
}

export const workspaceGithub = apiRouter<
  BaseVariables & { workspaceId: string }
>()
  .openapi(listRoute, async (c) => {
    const workspaceId = c.get("workspaceId");
    await checkAccess(workspaceId, c.get("userId"));
    const rows = await db.query.integrationTable.findMany({
      where: scope(workspaceId),
      orderBy: (table, { asc }) => [asc(table.createdAt), asc(table.id)],
    });
    return c.json(
      rows.flatMap((row) => responseFor(row, workspaceId) ?? []),
      200,
    );
  })
  .openapi(repositoriesRoute, async (c) => {
    const userId = c.get("userId");
    await checkAccess(c.get("workspaceId"), userId);
    const { search, ...page } = c.req.valid("query");
    return c.json(
      await listUserRepositories(userId, page, search || undefined),
      200,
    );
  })
  .openapi(connectRoute, async (c) => {
    const workspaceId = c.get("workspaceId");
    const userId = c.get("userId");
    const body = c.req.valid("json");
    await checkAccess(workspaceId, userId);
    await checkProject(workspaceId, body.projectId);
    const binding = await verifyRepositoryOwner(
      userId,
      body.repositoryOwner,
      body.repositoryName,
    );
    const integration = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`workspace-github:${workspaceId}`}, 0))`,
      );
      const rows = await tx.query.integrationTable.findMany({
        where: scope(workspaceId),
      });
      const existing = rows.find((row) => {
        const config = configOf(row.config);
        if (!config) return false;
        return config.repositoryId !== undefined
          ? config.repositoryId === binding.repositoryId
          : config.repositoryOwner.toLowerCase() ===
              binding.repositoryOwner.toLowerCase() &&
              config.repositoryName.toLowerCase() ===
                binding.repositoryName.toLowerCase();
      });
      const config = JSON.stringify({
        ...defaultGitHubConfig,
        ...(existing ? configOf(existing.config) : null),
        ...binding,
      });
      const [saved] = existing
        ? await tx
            .update(integrationTable)
            .set({
              config,
              isActive: true,
              ...(body.projectId !== undefined
                ? { projectId: body.projectId }
                : {}),
            })
            .where(
              and(
                eq(integrationTable.id, existing.id),
                eq(integrationTable.config, existing.config),
              ),
            )
            .returning()
        : await tx
            .insert(integrationTable)
            .values({
              workspaceId,
              projectId: body.projectId ?? null,
              type: "github",
              config,
              isActive: true,
            })
            .returning();
      return requiredResponse(saved, workspaceId);
    });
    return c.json(integration, 200);
  })
  .openapi(updateRoute, async (c) => {
    const { workspaceId, integrationId } = c.req.valid("param");
    await checkAccess(workspaceId, c.get("userId"));
    const body = c.req.valid("json");
    await checkProject(workspaceId, body.projectId);
    const row = await db.query.integrationTable.findFirst({
      where: scope(workspaceId, integrationId),
    });
    if (!row)
      throw new HTTPException(404, { message: "Integration not found" });
    const config = configOf(row.config);
    if (!config)
      throw new HTTPException(409, {
        message: "The stored integration configuration is invalid",
      });
    if (body.isActive === true && !hasVerifiedGitHubBinding(config)) {
      throw new HTTPException(409, {
        message: "Re-verify this repository before enabling the integration",
      });
    }
    const [saved] = await db
      .update(integrationTable)
      .set({
        ...(body.projectId !== undefined ? { projectId: body.projectId } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.commentTaskLinkOnGitHubIssue === undefined
          ? {}
          : {
              config: JSON.stringify({
                ...config,
                commentTaskLinkOnGitHubIssue: body.commentTaskLinkOnGitHubIssue,
              }),
            }),
        updatedAt: new Date(),
      })
      .where(
        and(
          scope(workspaceId, integrationId),
          eq(integrationTable.config, row.config),
        ),
      )
      .returning();
    return c.json(requiredResponse(saved, workspaceId), 200);
  })
  .openapi(deleteRoute, async (c) => {
    const { workspaceId, integrationId } = c.req.valid("param");
    await checkAccess(workspaceId, c.get("userId"));
    const [deleted] = await db
      .delete(integrationTable)
      .where(scope(workspaceId, integrationId))
      .returning({ id: integrationTable.id });
    if (!deleted)
      throw new HTTPException(404, { message: "Integration not found" });
    return c.json(
      { success: true, message: "GitHub integration deleted" },
      200,
    );
  });
