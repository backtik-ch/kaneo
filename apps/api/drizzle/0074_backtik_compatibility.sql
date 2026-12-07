ALTER TABLE "integration" ADD COLUMN IF NOT EXISTS "workspace_id" text;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'integration'::regclass
      AND conname = 'integration_workspace_id_workspace_id_fk'
  ) THEN
    ALTER TABLE "integration" ADD CONSTRAINT "integration_workspace_id_workspace_id_fk"
      FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id")
      ON DELETE cascade ON UPDATE cascade;
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "integration_workspaceId_idx" ON "integration" USING btree ("workspace_id");
--> statement-breakpoint
ALTER TABLE "integration" ALTER COLUMN "project_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "integration" DROP CONSTRAINT IF EXISTS "integration_project_type_unique";
--> statement-breakpoint
DROP INDEX IF EXISTS "integration_project_type_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "integration_project_type_unique_non_github" ON "integration" USING btree ("project_id", "type") WHERE "type" <> 'github';
--> statement-breakpoint
-- Keep existing links intact. Stop with a diagnostic if legacy data violates the hierarchy.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM task_relation WHERE relation_type = 'subtask' GROUP BY target_task_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Task hierarchy migration stopped: some tasks have multiple parents. Review task_relation before retrying.';
  END IF;
  IF EXISTS (SELECT 1 FROM task_relation r JOIN task p ON p.id = r.source_task_id JOIN task c ON c.id = r.target_task_id WHERE r.relation_type = 'subtask' AND p.project_id <> c.project_id) THEN
    RAISE EXCEPTION 'Task hierarchy migration stopped: parent and child tasks belong to different projects. Review task_relation before retrying.';
  END IF;
  IF EXISTS (
    WITH RECURSIVE paths AS (
      SELECT source_task_id AS ancestor, target_task_id AS descendant FROM task_relation WHERE relation_type = 'subtask'
      UNION
      SELECT p.ancestor, r.target_task_id FROM paths p JOIN task_relation r ON r.source_task_id = p.descendant WHERE r.relation_type = 'subtask'
    ) SELECT 1 FROM paths WHERE ancestor = descendant
  ) THEN
    RAISE EXCEPTION 'Task hierarchy migration stopped: a cycle exists. Review task_relation before retrying.';
  END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "task_relation_single_parent_idx" ON "task_relation" USING btree ("target_task_id") WHERE "task_relation"."relation_type" = 'subtask';
