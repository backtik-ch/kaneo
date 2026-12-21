import { cva } from "class-variance-authority";
import type { ComponentPropsWithRef, ReactNode, Ref } from "react";
import { cn } from "@/lib/cn";
import { getColumnIcon } from "@/lib/column";
import { useBackgroundStore } from "@/store/background";

const columnVariants = cva(
  "group relative flex h-full min-h-0 w-full flex-col rounded-xl transition-colors duration-150",
  {
    defaultVariants: {
      isDropzoneOver: false,
      backgroundImage: false,
    },
    variants: {
      isDropzoneOver: {
        true: "",
        false: "",
      },
      backgroundImage: {
        true: "before:content-[''] before:absolute before:inset-0 before:rounded-[calc(var(--radius-xl)-1px)] before:pointer-events-none",
        false: "",
      },
    },
    compoundVariants: [
      {
        isDropzoneOver: false,
        backgroundImage: false,
        class: "bg-board-lane",
      },
      {
        isDropzoneOver: true,
        backgroundImage: false,
        class: "bg-board-lane ring-2 ring-board-card-ring",
      },
      {
        isDropzoneOver: false,
        backgroundImage: true,
        class:
          "border border-border/70 bg-background shadow-md before:bg-muted before:dark:bg-card",
      },
      {
        isDropzoneOver: true,
        backgroundImage: true,
        class:
          "border border-border/70 bg-background ring-2 ring-focus/60 before:bg-accent/60",
      },
    ],
  },
);

export function BoardColumns({
  children,
  isDragging,
}: {
  children: ReactNode;
  isDragging: boolean;
}) {
  const { background } = useBackgroundStore();
  return (
    <div
      className={cn(
        "flex h-full w-full flex-col",
        !background && "bg-linear-to-b from-muted/20 to-background",
      )}
    >
      <div
        className={cn(
          "min-h-0 flex-1 scroll-px-4 overflow-x-auto [-webkit-overflow-scrolling:touch]",
          !isDragging && "snap-x snap-mandatory sm:snap-none",
        )}
      >
        <div className="flex h-full min-w-max gap-4 px-4 py-4 md:px-5">
          {children}
        </div>
      </div>
    </div>
  );
}

export function BoardLane({
  laneRef,
  label,
  scrollRef,
  isOver,
  header,
  footer,
  children,
  ...triggerProps
}: ComponentPropsWithRef<"div"> & {
  label?: string;
  laneRef: Ref<HTMLDivElement>;
  scrollRef?: Ref<HTMLDivElement>;
  isOver: boolean;
  header: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { background } = useBackgroundStore();
  return (
    <div
      {...triggerProps}
      role={label ? "region" : undefined}
      aria-label={label}
      className="h-full max-w-96 min-w-[min(20rem,calc(100vw-4.5rem))] shrink-0 flex-1 snap-start"
    >
      <div
        ref={laneRef}
        className={columnVariants({
          isDropzoneOver: isOver,
          backgroundImage: !!background,
        })}
      >
        <div className="shrink-0 pt-1 pr-2 pl-3">{header}</div>
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-1.5 pt-1.5 pb-1.5 [-webkit-overflow-scrolling:touch]"
        >
          {children}
        </div>
        {footer}
      </div>
    </div>
  );
}

export function BoardLaneTitle({
  slug,
  label,
  count,
  isFinal,
  icon,
}: {
  slug: string;
  label: string;
  count: number;
  isFinal?: boolean;
  icon?: string | null;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="text-chip-icon">
        {getColumnIcon(slug, isFinal, icon)}
      </span>
      <span className="truncate font-medium text-[13px] text-board-title leading-5">
        {label}
      </span>
      <span className="text-board-id text-xs tabular-nums">{count}</span>
    </div>
  );
}
