import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import {
  type ProjectRoute,
  type ProjectView,
  TASK_LAYOUTS,
} from "./project-views";
import { useGoToProjectView } from "./use-go-to-project-view";

type LayoutSwitchProps = {
  workspaceId: string;
  projectId: string;
  currentRoute: ProjectRoute;
  currentView: ProjectView;
};

export function LayoutSwitch({
  workspaceId,
  projectId,
  currentRoute,
  currentView,
}: LayoutSwitchProps) {
  const goToView = useGoToProjectView({ workspaceId, projectId, currentRoute });
  return (
    <LayoutChoices
      choices={TASK_LAYOUTS}
      value={currentView}
      onChange={goToView}
    />
  );
}

export function LayoutChoices<T extends string>({
  choices,
  value,
  onChange,
}: {
  choices: ReadonlyArray<{ id: T; labelKey: string; icon: LucideIcon }>;
  value: T;
  onChange: (value: T) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t("tasks:display.layout")}
      className={cn(
        "grid gap-1 rounded-lg border border-border/80 bg-background p-1 dark:bg-input/32",
        choices.length === 2 ? "grid-cols-2" : "grid-cols-4",
      )}
    >
      {choices.map((layout) => {
        const Icon = layout.icon;
        const active = layout.id === value;
        return (
          <button
            key={layout.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(layout.id)}
            className={cn(
              "flex h-13 flex-col items-center justify-center gap-1 rounded-[calc(var(--radius-lg)-5px)] text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-accent text-foreground"
                : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {t(layout.labelKey)}
          </button>
        );
      })}
    </div>
  );
}
