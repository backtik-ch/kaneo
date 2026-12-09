import { cn } from "@/lib/cn";

export function boardCardClass(
  completed: boolean,
  dragging: boolean,
  focused = false,
) {
  return cn(
    "group relative flex flex-col rounded-[10px] border p-3 transition-[background-color,border-color,box-shadow,scale] duration-150 ease-out",
    completed
      ? "border-board-card-done-border bg-board-card-done"
      : "border-board-card-border bg-board-card shadow-board-card",
    dragging
      ? "border-board-card-border-hover bg-board-card shadow-[0_8px_24px_rgb(0_0_0/0.12)]"
      : !focused && "hover:border-board-card-border-hover",
  );
}

export function boardCardNumberClass(completed: boolean) {
  return cn(
    "truncate font-mono text-[11px] leading-3.5",
    completed ? "text-board-id-done" : "text-board-id",
  );
}

export function boardCardTitleClass(completed: boolean) {
  return cn(
    "line-clamp-3 break-words text-[13px] leading-[18px]",
    completed ? "text-board-title-done" : "font-medium text-board-title",
  );
}
