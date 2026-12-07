import { and, eq, inArray, or } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  projectTable,
  taskRelationTable,
  taskTable,
} from "../../database/schema";
import { publishEvent } from "../../events";
import { assertProjectAccess } from "../../project-access/assert-project-access";

import { lockTaskHierarchy } from "../hierarchy";

async function createTaskRelation({
  sourceTaskId,
  targetTaskId,
  relationType,
  userId,
  workspaceId,
}: {
  sourceTaskId: string;
  targetTaskId: string;
  relationType: string;
  userId: string;
  workspaceId: string;
}) {
  if (sourceTaskId === targetTaskId) {
    throw new HTTPException(400, {
      message: "Cannot create a relation between a task and itself",
    });
  }

  const { relation, sourceTask } = await db.transaction(async (tx) => {
    const [initialSource] =
      relationType === "subtask"
        ? await tx
            .select({ projectId: taskTable.projectId })
            .from(taskTable)
            .where(eq(taskTable.id, sourceTaskId))
        : [];
    if (initialSource) await lockTaskHierarchy(tx, initialSource.projectId);

    // Serialize relation creation with project moves before validating either
    // workspace. A move must see this relation or this request must see the move.
    await tx
      .select({ id: projectTable.id })
      .from(projectTable)
      .where(
        inArray(
          projectTable.id,
          tx
            .select({ projectId: taskTable.projectId })
            .from(taskTable)
            .where(inArray(taskTable.id, [sourceTaskId, targetTaskId])),
        ),
      )
      .orderBy(projectTable.id)
      .for("share");
    const [sourceTask] = await tx
      .select({
        id: taskTable.id,
        projectId: taskTable.projectId,
        workspaceId: projectTable.workspaceId,
      })
      .from(taskTable)
      .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
      .where(
        and(
          eq(taskTable.id, sourceTaskId),
          eq(projectTable.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!sourceTask) {
      throw new HTTPException(404, { message: "Source task not found" });
    }

    const [targetTask] = await tx
      .select({
        id: taskTable.id,
        projectId: taskTable.projectId,
        workspaceId: projectTable.workspaceId,
      })
      .from(taskTable)
      .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
      .where(
        and(
          eq(taskTable.id, targetTaskId),
          eq(projectTable.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!targetTask) {
      throw new HTTPException(404, { message: "Target task not found" });
    }

    await assertProjectAccess(userId, targetTask.projectId);

    if (relationType === "subtask") {
      if (sourceTask.projectId !== initialSource?.projectId) {
        throw new HTTPException(409, {
          message: "Task changed project; reload before linking it",
        });
      }
      if (sourceTask.projectId !== targetTask.projectId) {
        throw new HTTPException(400, {
          message: "Parent and child tasks must belong to the same project",
        });
      }
      const hierarchy = await tx
        .select({
          sourceTaskId: taskRelationTable.sourceTaskId,
          targetTaskId: taskRelationTable.targetTaskId,
        })
        .from(taskRelationTable)
        .innerJoin(taskTable, eq(taskRelationTable.sourceTaskId, taskTable.id))
        .where(
          and(
            eq(taskRelationTable.relationType, "subtask"),
            eq(taskTable.projectId, sourceTask.projectId),
          ),
        );
      if (hierarchy.some((link) => link.targetTaskId === targetTaskId)) {
        throw new HTTPException(409, {
          message:
            "This task already has a parent; detach it before selecting another parent",
        });
      }
      const parents = new Map(
        hierarchy.map((link) => [link.targetTaskId, link.sourceTaskId]),
      );
      const visited = new Set<string>();
      let ancestor: string | undefined = sourceTaskId;
      while (ancestor) {
        if (ancestor === targetTaskId || visited.has(ancestor)) {
          throw new HTTPException(409, {
            message: "This relation would create a cycle in the task hierarchy",
          });
        }
        visited.add(ancestor);
        ancestor = parents.get(ancestor);
      }
    }

    const existing = await tx
      .select({ id: taskRelationTable.id })
      .from(taskRelationTable)
      .where(
        and(
          eq(taskRelationTable.relationType, relationType),
          or(
            and(
              eq(taskRelationTable.sourceTaskId, sourceTaskId),
              eq(taskRelationTable.targetTaskId, targetTaskId),
            ),
            and(
              eq(taskRelationTable.sourceTaskId, targetTaskId),
              eq(taskRelationTable.targetTaskId, sourceTaskId),
            ),
          ),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      throw new HTTPException(409, {
        message: "This relation already exists",
      });
    }

    const [relation] = await tx
      .insert(taskRelationTable)
      .values({
        sourceTaskId,
        targetTaskId,
        relationType,
      })
      .returning();

    if (!relation) {
      throw new HTTPException(500, {
        message: "Failed to create task relation",
      });
    }

    return { relation, sourceTask };
  });

  await publishEvent("task-relation.created", {
    ...relation,
    taskId: sourceTaskId,
    projectId: sourceTask.projectId,
    userId,
  });

  return relation;
}

export default createTaskRelation;
