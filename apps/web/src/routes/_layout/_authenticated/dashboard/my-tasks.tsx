import {
  closestCorners,
  DndContext,
  DragOverlay,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useQueries } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  CalendarDays,
  ChevronRight,
  CircleCheck,
  Folder,
  GripVertical,
  Layers,
} from "lucide-react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import Layout from "@/components/common/layout";
import {
  TaskViewHeader,
  TaskViewToolbar,
} from "@/components/common/task-view-layout";
import {
  BoardColumns,
  BoardLane,
  BoardLaneTitle,
} from "@/components/kanban-board/board-layout";
import {
  boardCardClass,
  boardCardNumberClass,
  boardCardTitleClass,
} from "@/components/kanban-board/task-card/task-card-style";
import { DueDateText } from "@/components/my-work/due-date-text";
import PageTitle from "@/components/page-title";
import { BoardLoadError } from "@/components/project/board-load-error";
import { BoardSkeleton } from "@/components/project/board-skeleton";
import { DisplayMenu } from "@/components/project/display/display-menu";
import { DisplaySection } from "@/components/project/display/display-section";
import { ActiveFiltersBar } from "@/components/project/task-filters/active-filters-bar";
import { FilterMenu } from "@/components/project/task-filters/filter-menu";
import type {
  FilterOption,
  FilterSubject,
} from "@/components/project/task-filters/filter-subject";
import { operatorLabels } from "@/components/project/task-filters/operator-labels";
import { useFilterShortcuts } from "@/components/project/task-filters/use-filter-shortcuts";
import { ProjectSearch } from "@/components/project/toolbar/project-search";
import { TaskCount } from "@/components/project/toolbar/task-count";
import { LayoutChoices } from "@/components/project/views/layout-switch";
import { TASK_LAYOUTS } from "@/components/project/views/project-views";
import { PriorityGlyph } from "@/components/task-chips/priority-glyph";
import { taskChipClass } from "@/components/task-chips/task-chip-class";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import getColumns from "@/fetchers/column/get-columns";
import type { MyAssignedTask } from "@/fetchers/task/get-my-assigned-tasks";
import getMyCapabilities from "@/fetchers/workspace/get-my-capabilities";
import { useUpdateTaskStatus } from "@/hooks/mutations/task/use-update-task-status";
import { useGetMyAssignedTasks } from "@/hooks/queries/task/use-get-my-assigned-tasks";
import { cn } from "@/lib/cn";
import { getColumnIcon } from "@/lib/column";
import { getPriorityLabel, getStatusLabel } from "@/lib/i18n/domain";
import { toast } from "@/lib/toast";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/my-tasks",
)({
  component: AllMyTasksRoute,
});

type ViewMode = "board" | "list";
type SortMode = "updated" | "due" | "priority";
type FilterKey = "workspace" | "project" | "priority";
type Filter = { selected: string[]; negated: boolean };
const EMPTY_FILTER: Filter = { selected: [], negated: false };
const EMPTY_FILTERS: Record<FilterKey, Filter> = {
  workspace: EMPTY_FILTER,
  project: EMPTY_FILTER,
  priority: EMPTY_FILTER,
};
const BUCKETS = [
  "planned",
  "to-do",
  "in-progress",
  "in-review",
  "done",
] as const;
type Bucket = (typeof BUCKETS)[number];
const PRIORITIES = ["urgent", "high", "medium", "low", "no-priority"];
const PRIORITY_ORDER = new Map(
  PRIORITIES.map((priority, index) => [priority, index]),
);
const NO_TASKS: MyAssignedTask[] = [];
const LAYOUTS = TASK_LAYOUTS.filter(
  (layout): layout is typeof layout & { id: ViewMode } =>
    layout.id === "board" || layout.id === "list",
);

function matches(value: string, { selected, negated }: Filter) {
  return !selected.length || selected.includes(value) !== negated;
}

function bucketFor(status: string, isFinal?: boolean | null): Bucket {
  const slug = status.toLowerCase();
  if (isFinal) return "done";
  if (/backlog|planned/.test(slug)) return "planned";
  if (/review|qa|test/.test(slug)) return "in-review";
  if (/progress|doing|develop|wip/.test(slug)) return "in-progress";
  if (isFinal == null && /done|closed|complete/.test(slug)) return "done";
  return "to-do";
}

function taskBucket(task: MyAssignedTask) {
  return bucketFor(task.columnSlug ?? task.status, task.columnIsFinal);
}

function taskNumber(task: MyAssignedTask) {
  return task.number === null
    ? task.projectSlug
    : `${task.projectSlug}-${task.number}`;
}

function taskSource(task: MyAssignedTask) {
  return `${task.workspaceName} / ${task.projectName}`;
}

function filterOptions(entries: Array<[string, string]>): FilterOption[] {
  return Array.from(new Map(entries), ([value, label]) => ({
    value,
    label,
  })).sort((a, b) => a.label.localeCompare(b.label));
}

const getBucketCoordinates: KeyboardCoordinateGetter = (
  event,
  { context: { active, collisionRect, droppableRects, over } },
) => {
  if (event.code !== "ArrowLeft" && event.code !== "ArrowRight") return;
  event.preventDefault();
  if (!collisionRect) return;

  const buckets = BUCKETS.filter((bucket) => droppableRects.has(bucket));
  const current = buckets.findIndex(
    (bucket) => bucket === (over?.id ?? active?.data.current?.bucket),
  );
  if (current < 0) return;

  const next = current + (event.code === "ArrowRight" ? 1 : -1);
  const target = droppableRects.get(buckets[next]);
  if (!target) return;
  return {
    x: target.left + (target.width - collisionRect.width) / 2,
    y: target.top + (target.height - collisionRect.height) / 2,
  };
};

function AssignedLink({
  task,
  className,
  children,
}: {
  task: MyAssignedTask;
  className: string;
  children: ReactNode;
}) {
  return (
    <Link
      to="/dashboard/workspace/$workspaceId/project/$projectId/task/$taskId"
      params={{
        workspaceId: task.workspaceId,
        projectId: task.projectId,
        taskId: task.id,
      }}
      className={className}
    >
      {children}
    </Link>
  );
}

function CardDetails({ task }: { task: MyAssignedTask }) {
  const completed = taskBucket(task) === "done";
  return (
    <>
      <div className="flex h-4.5 min-w-0 items-center justify-between gap-2">
        <span className={boardCardNumberClass(completed)}>
          {taskNumber(task)}
        </span>
        <span
          className="truncate text-board-id text-xs"
          title={taskSource(task)}
        >
          {taskSource(task)}
        </span>
      </div>
      <div className={cn(boardCardTitleClass(completed), "mt-1")}>
        {task.title}
      </div>
      {!completed && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1 empty:hidden">
          {task.priority && task.priority !== "no-priority" && (
            <span
              className={cn(
                taskChipClass,
                "w-5.5 justify-center px-0 [&_svg]:size-3.5",
              )}
              title={getPriorityLabel(task.priority)}
            >
              <PriorityGlyph priority={task.priority} />
            </span>
          )}
          {task.dueDate && (
            <span className={taskChipClass}>
              <CalendarDays className="text-chip-icon" />
              <DueDateText dueDate={task.dueDate} />
            </span>
          )}
        </div>
      )}
    </>
  );
}

function AssignedCard({
  task,
  canMove,
}: {
  task: MyAssignedTask;
  canMove: boolean;
}) {
  const { t } = useTranslation();
  const bucket = taskBucket(task);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } =
    useDraggable({
      id: task.id,
      disabled: !canMove,
      data: { bucket },
    });

  return (
    <div
      ref={setNodeRef}
      className={cn("relative", isDragging && "opacity-60")}
    >
      <AssignedLink
        task={task}
        className={cn(
          boardCardClass(bucket === "done", isDragging),
          "outline-none focus-visible:border-board-card-focus",
          canMove && "pr-8",
        )}
      >
        <CardDetails task={task} />
      </AssignedLink>
      {canMove && (
        <Button
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={t("workspace:allMyTasks.moveTask", { title: task.title })}
          variant="ghost"
          size="icon-xs"
          className="absolute top-2 right-1 z-10 cursor-grab touch-none text-chip-icon active:cursor-grabbing"
        >
          <GripVertical />
        </Button>
      )}
    </div>
  );
}

function AssignedLane({
  bucket,
  label,
  count,
  children,
}: {
  bucket: Bucket;
  label: string;
  count: number;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: bucket });
  return (
    <BoardLane
      laneRef={setNodeRef}
      isOver={isOver}
      header={
        <div className="flex h-8 items-center">
          <BoardLaneTitle
            slug={bucket}
            label={label}
            count={count}
            isFinal={bucket === "done"}
          />
        </div>
      }
    >
      <div className="flex flex-col gap-1.5">{children}</div>
    </BoardLane>
  );
}

function AssignedListSection({
  bucket,
  label,
  tasks,
}: {
  bucket: Bucket;
  label: string;
  tasks: MyAssignedTask[];
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(true);
  return (
    <section className="overflow-auto border-border/50 border-b">
      <div className="flex items-center justify-between border-border/50 border-b bg-muted/60 px-4 py-2">
        <button
          type="button"
          aria-expanded={expanded}
          className="touch-hitbox relative flex items-center gap-2 text-sm font-medium"
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronRight
            className={cn(
              "size-3 transition-transform",
              expanded && "rotate-90",
            )}
          />
          {getColumnIcon(bucket, bucket === "done")}
          <span>{label}</span>
          <span className="text-muted-foreground text-xs tabular-nums">
            {tasks.length}
          </span>
        </button>
      </div>
      {expanded && (
        <div className="bg-card">
          {tasks.map((task) => (
            <AssignedLink
              key={task.id}
              task={task}
              className="flex h-10 min-w-0 items-center gap-3 border-border/50 border-b px-3.5 outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent/60"
            >
              <span className="flex size-5.5 shrink-0 items-center justify-center [&_svg]:size-3.5">
                <PriorityGlyph priority={task.priority} />
              </span>
              <span className="w-16 shrink-0 truncate font-mono text-board-id text-xs">
                {taskNumber(task)}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium text-[13px]">
                {task.title}
              </span>
              <span
                className="max-w-[28%] truncate text-muted-foreground text-xs"
                title={taskSource(task)}
              >
                {taskSource(task)}
              </span>
              <DueDateText dueDate={task.dueDate} className="shrink-0" />
            </AssignedLink>
          ))}
          {!tasks.length && (
            <div className="px-4 py-6 text-center text-muted-foreground text-xs">
              {t("tasks:listView.noTasks")}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function AllMyTasksRoute() {
  return (
    <Layout>
      <AllMyTasksPage />
    </Layout>
  );
}

function AllMyTasksPage() {
  const { t } = useTranslation();
  const { data, isLoading, isFetching, isError, refetch } =
    useGetMyAssignedTasks();
  const { mutateAsync: updateStatus, isPending: updating } =
    useUpdateTaskStatus();
  const tasks = data ?? NO_TASKS;
  const [view, setView] = useState<ViewMode>("board");
  const [sort, setSort] = useState<SortMode>("updated");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [showDone, setShowDone] = useState(false);
  const [showBacklog, setShowBacklog] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const completedId = useId();
  const backlogId = useId();
  const workspaces = useMemo(
    () =>
      filterOptions(
        tasks.map((task) => [task.workspaceId, task.workspaceName]),
      ),
    [tasks],
  );
  const projects = useMemo(
    () =>
      filterOptions(
        tasks
          .filter((task) => matches(task.workspaceId, filters.workspace))
          .map((task) => [task.projectId, task.projectName]),
      ),
    [tasks, filters.workspace],
  );

  const capabilities = useQueries({
    queries: workspaces.map(({ value }) => ({
      queryKey: ["workspace-capabilities", value],
      queryFn: () => getMyCapabilities(value),
      staleTime: 5 * 60 * 1000,
    })),
  });
  const editable = new Set(
    workspaces
      .filter((_, index) => capabilities[index]?.data?.updateTasks)
      .map(({ value }) => value),
  );
  const projectIds = [
    ...new Set(
      tasks
        .filter((task) => editable.has(task.workspaceId))
        .map((task) => task.projectId),
    ),
  ];
  const columnQueries = useQueries({
    queries: projectIds.map((id) => ({
      queryKey: ["columns", id],
      queryFn: () => getColumns(id),
    })),
  });
  const columns = new Map(
    projectIds.map((id, index) => [id, columnQueries[index]?.data]),
  );

  const setFilter = (key: FilterKey, filter: Filter) =>
    setFilters((previous) => ({
      ...previous,
      [key]: filter,
      ...(key === "workspace" && { project: EMPTY_FILTER }),
    }));
  const clearFilters = () => setFilters(EMPTY_FILTERS);
  const makeSubject = (
    id: FilterKey,
    label: string,
    icon: ReactNode,
    options: FilterOption[],
  ): FilterSubject => {
    const { selected, negated } = filters[id];
    return {
      id,
      label,
      icon,
      kind: "core",
      options,
      selected,
      negated,
      operators: operatorLabels("is", selected.length, t),
      emptyLabel: t("tasks:boardFilters.noValuesUsedYet"),
      onToggle: (value) => {
        const next = selected.includes(value)
          ? selected.filter((item) => item !== value)
          : [...selected, value];
        setFilter(id, { selected: next, negated: next.length > 0 && negated });
      },
      onNegate: (value) => setFilter(id, { selected, negated: value }),
      onClear: () => setFilter(id, EMPTY_FILTER),
    };
  };
  const subjects = [
    makeSubject(
      "workspace",
      t("navigation:workspaceSwitcher.workspaces"),
      <Layers />,
      workspaces,
    ),
    makeSubject(
      "project",
      t("workspace:myTasks.groupBy.project"),
      <Folder />,
      projects,
    ),
    makeSubject(
      "priority",
      t("tasks:priority.label"),
      <PriorityGlyph priority="high" />,
      PRIORITIES.map((value) => ({
        value,
        label: getPriorityLabel(value),
        icon: <PriorityGlyph priority={value} />,
      })),
    ),
  ];
  const activeFilters = subjects.filter(
    ({ selected }) => selected.length > 0,
  ).length;
  useFilterShortcuts(subjects, clearFilters);

  const visibleBuckets = BUCKETS.filter(
    (bucket) =>
      (showDone || bucket !== "done") && (showBacklog || bucket !== "planned"),
  );
  const query = search.trim().toLowerCase();
  const shown = tasks
    .filter(
      (task) =>
        visibleBuckets.includes(taskBucket(task)) &&
        matches(task.workspaceId, filters.workspace) &&
        matches(task.projectId, filters.project) &&
        matches(task.priority ?? "no-priority", filters.priority) &&
        (!query ||
          `${task.title} ${taskNumber(task)} ${taskSource(task)}`
            .toLowerCase()
            .includes(query)),
    )
    .sort((a, b) => {
      if (sort === "due") {
        const date = (task: MyAssignedTask) =>
          task.dueDate ? Date.parse(task.dueDate) : Number.POSITIVE_INFINITY;
        return date(a) - date(b);
      }
      if (sort === "priority") {
        const rank = (task: MyAssignedTask) =>
          PRIORITY_ORDER.get(task.priority ?? "no-priority") ??
          PRIORITIES.length;
        return rank(a) - rank(b);
      }
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    });
  const activeTask = shown.find((task) => task.id === activeId);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 10 },
    }),
    useSensor(KeyboardSensor, { coordinateGetter: getBucketCoordinates }),
  );

  async function onDragEnd({ active, over }: DragEndEvent) {
    setActiveId(null);
    const task = shown.find(({ id }) => id === active.id);
    const bucket = BUCKETS.find((item) => item === over?.id);
    if (
      !task ||
      !bucket ||
      bucket === taskBucket(task) ||
      !editable.has(task.workspaceId)
    )
      return;
    const projectColumns = columns.get(task.projectId);
    if (!projectColumns) return;

    const candidates = projectColumns.filter(
      (column) => bucketFor(column.slug, column.isFinal) === bucket,
    );
    const status =
      candidates.find((column) => column.slug === bucket)?.slug ??
      candidates[0]?.slug ??
      (bucket === "planned" ? bucket : undefined);
    if (!status) {
      toast.error(t("workspace:allMyTasks.noTargetColumn"));
      return;
    }
    try {
      await updateStatus({ id: task.id, projectId: task.projectId, status });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("workspace:allMyTasks.moveError"),
      );
    }
  }

  const title = t("navigation:sidebar.allMyTasks");
  const label = (bucket: Bucket) =>
    bucket === "planned" ? t("tasks:view.backlog") : getStatusLabel(bucket);
  const sortItems: { value: SortMode; label: string }[] = [
    { value: "updated", label: t("workspace:allMyTasks.lastUpdated") },
    { value: "due", label: t("tasks:sort.fields.dueDate") },
    { value: "priority", label: t("tasks:sort.fields.priority") },
  ];

  return (
    <>
      <PageTitle title={title} />
      <TaskViewHeader>
        <h1 className="min-w-0 truncate px-1 font-medium text-[13px] text-foreground/85">
          {title}
        </h1>
      </TaskViewHeader>
      <TaskViewToolbar
        summary={<TaskCount shown={shown.length} total={tasks.length} />}
        filterBar={
          <ActiveFiltersBar subjects={subjects} onClear={clearFilters} />
        }
        actions={
          <>
            <ProjectSearch value={search} onChange={setSearch} />
            <FilterMenu subjects={subjects} activeCount={activeFilters} />
            <DisplayMenu>
              <DisplaySection>
                <LayoutChoices
                  choices={LAYOUTS}
                  value={view}
                  onChange={setView}
                />
              </DisplaySection>
              <DisplaySection>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm">{t("tasks:display.sortBy")}</span>
                  <Select
                    items={sortItems}
                    value={sort}
                    onValueChange={(value) => {
                      if (value) setSort(value);
                    }}
                  >
                    <SelectTrigger
                      aria-label={t("tasks:display.sortBy")}
                      size="sm"
                      className="w-auto"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {sortItems.map(({ value, label }) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor={completedId} className="text-sm">
                    {t("workspace:allMyTasks.showCompleted")}
                  </label>
                  <Switch
                    id={completedId}
                    checked={showDone}
                    onCheckedChange={setShowDone}
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor={backlogId} className="text-sm">
                    {t("workspace:allMyTasks.showBacklog")}
                  </label>
                  <Switch
                    id={backlogId}
                    checked={showBacklog}
                    onCheckedChange={setShowBacklog}
                  />
                </div>
              </DisplaySection>
            </DisplayMenu>
          </>
        }
      />
      <Layout.Content>
        <div className="relative flex h-full min-h-0 flex-col overflow-hidden bg-background">
          {isLoading ? (
            <BoardSkeleton />
          ) : isError && !data ? (
            <BoardLoadError
              isRetrying={isFetching}
              onRetry={() => void refetch()}
            />
          ) : !shown.length && (activeFilters > 0 || !!query) ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CircleCheck />
                </EmptyMedia>
                <EmptyTitle>{t("tasks:filterBar.noMatches")}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : view === "board" ? (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCorners}
              accessibility={{
                screenReaderInstructions: {
                  draggable: t("tasks:board.keyboardInstructions"),
                },
              }}
              onDragStart={({ active }) => setActiveId(String(active.id))}
              onDragEnd={onDragEnd}
              onDragCancel={() => setActiveId(null)}
            >
              {!tasks.length && (
                <p className="sr-only">{t("workspace:myWork.empty")}</p>
              )}
              <BoardColumns isDragging={activeId !== null}>
                {visibleBuckets.map((bucket) => {
                  const items = shown.filter(
                    (task) => taskBucket(task) === bucket,
                  );
                  return (
                    <AssignedLane
                      key={bucket}
                      bucket={bucket}
                      label={label(bucket)}
                      count={items.length}
                    >
                      {items.map((task) => (
                        <AssignedCard
                          key={task.id}
                          task={task}
                          canMove={
                            !updating &&
                            columns.get(task.projectId) !== undefined &&
                            editable.has(task.workspaceId)
                          }
                        />
                      ))}
                    </AssignedLane>
                  );
                })}
              </BoardColumns>
              <DragOverlay>
                {activeTask && (
                  <div
                    className={cn(
                      boardCardClass(taskBucket(activeTask) === "done", true),
                      "ring-2 ring-ring/35",
                    )}
                  >
                    <CardDetails task={activeTask} />
                  </div>
                )}
              </DragOverlay>
            </DndContext>
          ) : (
            <div className="h-full w-full overflow-auto bg-muted/20">
              {visibleBuckets.map((bucket) => (
                <AssignedListSection
                  key={bucket}
                  bucket={bucket}
                  label={label(bucket)}
                  tasks={shown.filter((task) => taskBucket(task) === bucket)}
                />
              ))}
            </div>
          )}
        </div>
      </Layout.Content>
    </>
  );
}
