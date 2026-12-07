import { beforeEach, describe, expect, it } from "vite-plus/test";
import db, { schema } from "../../apps/api/src/database";
import { createApp } from "../../apps/api/src/index";
import { mockAuthenticatedSession } from "./helpers/auth";
import { resetTestDatabase } from "./helpers/database";
import {
  createProjectFixture,
  createWorkspaceMember,
} from "./helpers/fixtures";

describe("API integration: shared GitHub repositories", () => {
  beforeEach(resetTestDatabase);

  it("lists and maps shared repositories within the authorized workspace", async () => {
    const owner = await createWorkspaceMember({ role: "owner" });
    const outsider = await createWorkspaceMember({ role: "owner" });
    const { project } = await createProjectFixture({
      workspaceId: owner.workspace.id,
    });
    const { project: foreignProject } = await createProjectFixture({
      workspaceId: outsider.workspace.id,
    });
    const config = JSON.stringify({
      repositoryOwner: "fixture",
      repositoryName: "shared-repository",
      installationId: 1,
    });
    const [shared, foreign] = await db
      .insert(schema.integrationTable)
      .values([
        { workspaceId: owner.workspace.id, type: "github", config },
        { workspaceId: outsider.workspace.id, type: "github", config },
      ])
      .returning();

    mockAuthenticatedSession(owner.user);
    const { app } = createApp();
    const path = `/api/github-integration/workspace/${owner.workspace.id}`;
    const patch = (id: string, body: unknown) =>
      app.request(`${path}/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    const list = await app.request(path);
    expect(list.status).toBe(200);
    await expect(list.json()).resolves.toMatchObject([
      { id: shared.id, projectId: null, requiresVerification: true },
    ]);

    expect((await patch(foreign.id, { isActive: false })).status).toBe(404);
    expect(
      (await patch(shared.id, { projectId: foreignProject.id })).status,
    ).toBe(400);
    expect((await patch(shared.id, { isActive: true })).status).toBe(409);

    const mapped = await patch(shared.id, { projectId: project.id });
    expect(mapped.status).toBe(200);
    await expect(mapped.json()).resolves.toMatchObject({
      id: shared.id,
      projectId: project.id,
    });
  });
});
