import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Loader2, WandSparkles, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import getColumns from "@/fetchers/column/get-columns";
import type { ImportTasksFromTextResponse } from "@/fetchers/task/import-tasks-from-text";
import useImportTasks from "@/hooks/mutations/task/use-import-tasks";
import useImportTasksFromText from "@/hooks/mutations/task/use-import-tasks-from-text";
import { toast } from "@/lib/toast";

export default function AiTaskImportButton() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [plan, setPlan] = useState<ImportTasksFromTextResponse | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );
  const { mutateAsync: analyzeNotes, isPending: isAnalyzing } =
    useImportTasksFromText();
  const { mutateAsync: importTasksMutation, isPending: isImporting } =
    useImportTasks();
  const importingRef = useRef(false);

  const isPending = isAnalyzing || isImporting;
  const selectedProjectOption = plan?.availableProjects.find(
    (project) => project.projectId === (selectedProjectId ?? plan.projectId),
  );

  const handleAnalyze = async () => {
    if (isAnalyzing) return;
    if (notes.trim().length < 10) {
      toast.error("Add a bit more detail before importing");
      return;
    }

    const loadingId = toast.loading("Analyzing notes...");
    try {
      const result = await analyzeNotes(notes);
      setPlan(result);
      setSelectedProjectId(result.projectId);
    } catch (error) {
      toast.error("Analysis failed. Check Gemini config or input text.");
      console.error(error);
    } finally {
      toast.dismiss(loadingId);
    }
  };

  const handleRemoveTask = (index: number) => {
    if (!plan) return;
    const updatedTasks = plan.tasks.filter((_, i) => i !== index);
    setPlan({ ...plan, tasks: updatedTasks });
  };

  const handleConfirmImport = async () => {
    if (!plan || isImporting || importingRef.current) return;
    importingRef.current = true;

    const finalProjectId = selectedProjectId ?? plan.projectId;
    const selectedProject =
      plan.availableProjects.find(
        (project) => project.projectId === finalProjectId,
      ) ?? null;
    const workspaceId = selectedProject?.workspaceId ?? plan.workspaceId;
    const projectId = selectedProject?.projectId ?? plan.projectId;

    const loadingId = toast.loading("Importing tasks...");
    try {
      const columns = await getColumns(projectId);
      const valid = new Set(columns.map(({ slug }) => slug));
      const defaultStatus =
        columns.find(({ slug }) => slug === "to-do")?.slug ?? columns[0]?.slug;
      const tasks = plan.tasks.map((task) => ({
        ...task,
        status: valid.has(task.status)
          ? task.status
          : (defaultStatus ?? task.status),
      }));
      const result = await importTasksMutation({ projectId, tasks });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["project", projectId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["my-assigned-tasks"],
        }),
      ]);
      toast.success(`${result.results.successful} task(s) imported`);

      if (result.results.failed > 0) {
        toast.error(`${result.results.failed} task(s) failed during import`);
      }

      setOpen(false);
      setNotes("");
      setPlan(null);
      setSelectedProjectId(null);

      navigate({
        to: "/dashboard/workspace/$workspaceId/project/$projectId/board",
        params: {
          workspaceId,
          projectId,
        },
      });
    } catch (error) {
      toast.error("Import failed. Check Gemini config or input text.");
      console.error(error);
    } finally {
      importingRef.current = false;
      toast.dismiss(loadingId);
    }
  };

  return (
    <>
      <Button
        size="xs"
        variant="secondary"
        className="h-7 gap-1.5"
        onClick={() => setOpen(true)}
      >
        <WandSparkles className="size-3.5" />
        Import AI
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Import Tasks With AI</DialogTitle>
            <DialogDescription>
              Paste your notes. OpenAI will propose workspace/project and task
              cards, then you confirm before import.
            </DialogDescription>
          </DialogHeader>

          {!plan ? (
            <div className="px-6 pb-2">
              <Textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Example: Build hospital onboarding portal. Backend: auth API, patient CRUD, audit logs. Frontend: dashboard, forms, validation..."
                className="min-h-56"
              />
            </div>
          ) : (
            <div className="space-y-3 px-6 pb-2">
              <div className="rounded-lg border border-border bg-card p-3 text-sm">
                <div>
                  <span className="text-muted-foreground">Workspace: </span>
                  <span className="font-medium">{plan.workspaceName}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Project: </span>
                  <span className="font-medium">
                    {plan.projectName} ({plan.projectSlug})
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Tasks: </span>
                  <span className="font-medium">{plan.tasks.length}</span>
                </div>
                <div className="mt-3">
                  <span className="mb-1 block text-muted-foreground text-xs">
                    Corriger le projet si besoin
                  </span>
                  <Select
                    value={selectedProjectId ?? plan.projectId}
                    onValueChange={setSelectedProjectId}
                  >
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue placeholder="Sélectionner un projet">
                        {selectedProjectOption
                          ? `${selectedProjectOption.workspaceName} / ${selectedProjectOption.projectName} (${selectedProjectOption.projectSlug})`
                          : undefined}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {plan.availableProjects.map((project) => (
                        <SelectItem
                          key={project.projectId}
                          value={project.projectId}
                        >
                          {project.workspaceName} / {project.projectName} (
                          {project.projectSlug})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="max-h-84 space-y-2 overflow-auto pr-1">
                {plan.tasks.map((task, index) => (
                  <div
                    key={`${task.title}-${task.status}-${task.priority ?? "low"}-${task.description ?? ""}`}
                    className="group relative rounded-lg border border-border bg-background p-3"
                  >
                    <button
                      type="button"
                      onClick={() => handleRemoveTask(index)}
                      className="absolute top-2 right-2 flex h-5 w-5 items-center justify-center rounded-sm opacity-0 transition-opacity hover:bg-muted group-hover:opacity-100"
                    >
                      <X className="size-3.5 text-muted-foreground" />
                    </button>
                    <div className="pr-6 text-sm font-medium">{task.title}</div>
                    <div className="mt-1 line-clamp-3 text-xs text-muted-foreground">
                      {task.description || "No description"}
                    </div>
                    <div className="mt-2 flex gap-2 text-[11px] text-muted-foreground">
                      <span>Status: {task.status}</span>
                      <span>Priority: {task.priority || "low"}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="ghost"
              className="border border-border"
              onClick={() => {
                setOpen(false);
                setPlan(null);
                setSelectedProjectId(null);
              }}
              disabled={isPending}
            >
              Cancel
            </Button>
            {plan ? (
              <Button
                variant="secondary"
                onClick={() => setPlan(null)}
                disabled={isPending}
              >
                Back
              </Button>
            ) : null}
            <Button
              onClick={plan ? handleConfirmImport : handleAnalyze}
              disabled={isPending || (plan !== null && plan.tasks.length === 0)}
            >
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {plan ? "Importing..." : "Analyzing..."}
                </>
              ) : plan ? (
                "Confirm Import"
              ) : (
                "Generate Preview"
              )}
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}
