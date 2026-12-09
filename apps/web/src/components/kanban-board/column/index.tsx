import { useDroppable } from "@dnd-kit/core";
import { memo, useState } from "react";
import type { ProjectWithTasks } from "@/types/project";
import { BoardLane } from "../board-layout";
import ColumnDropzone from "./column-dropzone";
import { ColumnHeader } from "./column-header";
import { ColumnSortHint } from "./column-sort-hint";

type ColumnProps = {
  projectId: string;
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
  column,
  archiveTasks,
  activeTaskId,
  sortHint,
  disableDragDrop = false,
  disableSorting = false,
  disableCollectionActions = false,
  animateEntries = true,
}: ColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: column.id,
    data: { type: "column", column },
  });
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(
    null,
  );

  return (
    <BoardLane
      laneRef={setNodeRef}
      scrollRef={setScrollElement}
      isOver={isOver}
      header={
        <ColumnHeader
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
  );
}

export default memo(Column);
