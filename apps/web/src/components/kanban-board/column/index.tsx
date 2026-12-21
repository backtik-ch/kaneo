import { useDroppable } from "@dnd-kit/core";
import { Plus } from "lucide-react";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import CreateTaskModal from "@/components/shared/modals/create-task-modal";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useWorkspacePermission } from "@/hooks/use-workspace-permission";
import type { ProjectWithTasks } from "@/types/project";
import { columnKey } from "../column-key";
import {
  guardBoardContextMenu,
  openBoardContextMenu,
} from "../guard-board-context-menu";
import { BoardLane } from "../board-layout";
import ColumnDropzone from "./column-dropzone";
import { ColumnHeader } from "./column-header";
import { ColumnSortHint } from "./column-sort-hint";

type ColumnProps = {
  projectId: string;
  workspaceId: string;
  archiveTasks: ProjectWithTasks["columns"][number]["tasks"];
  column: ProjectWithTasks["columns"][number];
  activeTaskId: string | null;
  sortHint?: string;
  disableDragDrop?: boolean;
  disableSorting?: boolean;
  disableCollectionActions?: boolean;
  animateEntries?: boolean;
};

function Column({
  projectId,
  workspaceId,
  column,
  archiveTasks,
  activeTaskId,
  sortHint,
  disableDragDrop = false,
  disableSorting = false,
  disableCollectionActions = false,
  animateEntries = true,
}: ColumnProps) {
  const { t } = useTranslation();
  const { canCreateTasks } = useWorkspacePermission();
  const canCreate = canCreateTasks();
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const { setNodeRef, isOver } = useDroppable({
    id: columnKey(column),
    data: { type: "column", column },
  });
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(
    null,
  );

  return (
    <>
      <ContextMenu disabled={!canCreate}>
        <ContextMenuTrigger
          asChild
          onContextMenu={guardBoardContextMenu}
          onKeyDown={canCreate ? openBoardContextMenu : undefined}
          onTouchStart={guardBoardContextMenu}
        >
          <BoardLane
            laneRef={setNodeRef}
            scrollRef={setScrollElement}
            isOver={isOver && !disableDragDrop}
            label={column.name}
            tabIndex={canCreate ? 0 : undefined}
            header={
              <ColumnHeader
                workspaceId={workspaceId}
                onCreateTask={() => setIsTaskModalOpen(true)}
                projectId={projectId}
                column={column}
                archiveTasks={archiveTasks}
                disableCollectionActions={disableCollectionActions}
              />
            }
            footer={sortHint && <ColumnSortHint label={sortHint} />}
          >
            <ColumnDropzone
              scrollElement={scrollElement}
              column={column}
              activeTaskId={activeTaskId}
              disableDragDrop={disableDragDrop}
              disableSorting={disableSorting}
              animateEntries={animateEntries}
            />
          </BoardLane>
        </ContextMenuTrigger>
        {canCreate && (
          <ContextMenuContent>
            <ContextMenuItem onClick={() => setIsTaskModalOpen(true)}>
              <Plus />
              {t("tasks:kanban.addTask")}
            </ContextMenuItem>
          </ContextMenuContent>
        )}
      </ContextMenu>
      <CreateTaskModal
        open={isTaskModalOpen}
        onClose={() => setIsTaskModalOpen(false)}
        projectId={projectId}
        status={column.id}
        initialColumnId={column.columnId ?? null}
      />
    </>
  );
}

export default memo(Column);
