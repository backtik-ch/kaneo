import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import AiTaskImportButton from "@/components/common/header/ai-task-import-button";
import Layout from "@/components/common/layout";
import { ShortcutKeys } from "@/components/shortcuts/shortcut-keys";
import { SidebarTrigger } from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { useBackgroundStore } from "@/store/background";

export function TaskViewHeader({
  children,
  showImport = true,
}: {
  children: ReactNode;
  showImport?: boolean;
}) {
  const { t } = useTranslation();
  const { background } = useBackgroundStore();
  return (
    <Layout.Header
      className={cn("h-11 border-border/80 px-2", {
        "bg-card/90 backdrop-blur": !!background,
      })}
    >
      <div className="flex w-full min-w-0 items-center gap-2">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <SidebarTrigger className="-ml-1 h-7 w-7 shrink-0 cursor-pointer text-foreground/85 hover:text-foreground" />
            </TooltipTrigger>
            <TooltipContent>
              <p className="flex items-center gap-2 text-[10px]">
                {t("navigation:settingsLayout.toggleSidebar")}
                <ShortcutKeys id="toggleSidebar" />
              </p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>

        <div className="h-4 w-px shrink-0 bg-border/80" />

        {children}
        {showImport && (
          <div className="ml-auto shrink-0">
            <AiTaskImportButton />
          </div>
        )}
      </div>
    </Layout.Header>
  );
}

export function TaskViewToolbar({
  scope,
  summary,
  actions,
  filterBar,
}: {
  scope?: ReactNode;
  summary?: ReactNode;
  actions?: ReactNode;
  filterBar?: ReactNode;
}) {
  const { background } = useBackgroundStore();
  return (
    <TooltipProvider>
      <div
        className={cn(
          "flex h-11 shrink-0 items-center gap-2.5 border-border/80 border-b px-2 sm:px-3",
          { "bg-card/80 backdrop-blur": !!background },
        )}
      >
        {scope}
        {summary}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {actions}
        </div>
      </div>
      <div className={cn({ "bg-card/80 backdrop-blur": !!background })}>
        {filterBar}
      </div>
    </TooltipProvider>
  );
}
