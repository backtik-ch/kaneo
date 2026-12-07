import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { WORKFLOW_EVENTS } from "@/components/project/automations/workflow-events";
import { Button } from "@/components/ui/button";
import getColumns from "@/fetchers/column/get-columns";
import upsertWorkflowRule from "@/fetchers/workflow-rule/upsert-workflow-rule";
import {
  useCreateWorkspaceGithubIntegration,
  useDeleteWorkspaceGithubIntegration,
  useUpdateWorkspaceGithubIntegration,
} from "@/hooks/mutations/github-integration/use-workspace-github-integrations";
import useImportGithubIssues from "@/hooks/mutations/github-integration/use-import-github-issues";
import { useGetColumns } from "@/hooks/queries/column/use-get-columns";
import useListWorkspaceGithubIntegrations from "@/hooks/queries/github-integration/use-list-workspace-github-integrations";
import useGetProjects from "@/hooks/queries/project/use-get-projects";
import { toast } from "@/lib/toast";
import { GithubLinkAccountButton } from "./github-link-account-button";
import { GithubRepositoryPicker } from "./github-repository-picker";
import { useGithubAppInfo } from "./use-github-app-info";

const pickerClass = "rounded-md border bg-background p-1.5 text-sm";

export function WorkspaceGithubSettings({
  workspaceId,
}: {
  workspaceId: string;
}) {
  const { t } = useTranslation();
  const cache = useQueryClient();
  const integrations = useListWorkspaceGithubIntegrations(workspaceId);
  const { data: projects = [] } = useGetProjects({ workspaceId });
  const { data: app } = useGithubAppInfo(true);
  const connect = useCreateWorkspaceGithubIntegration();
  const update = useUpdateWorkspaceGithubIntegration();
  const disconnect = useDeleteWorkspaceGithubIntegration();
  const imports = useImportGithubIssues();
  const [browse, setBrowse] = useState(false);
  const [repo, setRepo] = useState<{ owner: string; name: string } | null>(
    null,
  );
  const [defaultProject, setDefaultProject] = useState("");
  const [pendingDisconnect, setPendingDisconnect] = useState<string | null>(
    null,
  );
  const [automationEvent, setAutomationEvent] = useState<
    (typeof WORKFLOW_EVENTS)[number]
  >(WORKFLOW_EVENTS[0]);
  const [automationColumn, setAutomationColumn] = useState("");
  const [savingRules, setSavingRules] = useState(false);
  const [importProjects, setImportProjects] = useState<Record<string, string>>(
    {},
  );
  const boundProjects = new Set(
    integrations.data?.flatMap((item) => item.projectId ?? []),
  );
  const targetProjects = projects.filter((project) =>
    boundProjects.has(project.id),
  );
  const baseProjectId = targetProjects[0]?.id ?? "";
  const { data: columns = [] } = useGetColumns(baseProjectId);
  const error = (reason: unknown) =>
    toast.error(
      reason instanceof Error
        ? reason.message
        : t("settings:workspaceGitHub.error"),
    );

  const saveRules = async () => {
    if (!automationColumn || savingRules) return;
    setSavingRules(true);
    try {
      const matching = await Promise.all(
        targetProjects.map(async (project) => {
          const available =
            project.id === baseProjectId
              ? columns
              : await getColumns(project.id);
          return {
            projectId: project.id,
            column: available.find(({ slug }) => slug === automationColumn),
          };
        }),
      );
      const writes = matching.flatMap(({ projectId, column }) =>
        column
          ? [
              upsertWorkflowRule(projectId, {
                integrationType: "github",
                eventType: automationEvent,
                columnId: column.id,
              }),
            ]
          : [],
      );
      await Promise.all(writes);
      await cache.invalidateQueries({ queryKey: ["workflow-rules"] });
      toast.success(
        t("settings:workspaceGitHub.rulesSaved", { count: writes.length }),
      );
    } catch (reason) {
      error(reason);
    } finally {
      setSavingRules(false);
    }
  };

  const updateProject = (integrationId: string, projectId: string) => {
    update.mutate(
      { workspaceId, integrationId, json: { projectId: projectId || null } },
      { onError: error },
    );
  };

  return (
    <div className="space-y-4">
      {app?.accountConnected === false && app.accountLinkingAvailable && (
        <GithubLinkAccountButton />
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!repo) return;
          connect.mutate(
            {
              workspaceId,
              data: {
                repositoryOwner: repo.owner,
                repositoryName: repo.name,
                projectId: defaultProject || null,
              },
            },
            { onSuccess: () => setRepo(null), onError: error },
          );
        }}
      >
        <Button type="button" variant="outline" onClick={() => setBrowse(true)}>
          {repo
            ? `${repo.owner}/${repo.name}`
            : t("settings:repositoryBrowser.title")}
        </Button>
        <label className="grid gap-1 text-sm">
          {t("settings:workspaceGitHub.defaultProject")}
          <select
            className={pickerClass}
            value={defaultProject}
            onChange={(event) => setDefaultProject(event.target.value)}
          >
            <option value="">
              {t("settings:workspaceGitHub.noDefaultProject")}
            </option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" disabled={!repo} loading={connect.isPending}>
          {t("settings:workspaceGitHub.connect")}
        </Button>
      </form>
      <GithubRepositoryPicker
        projectId=""
        workspaceId={workspaceId}
        open={browse}
        onOpenChange={setBrowse}
        onSelectRepository={setRepo}
        selectedRepository={repo ? `${repo.owner}/${repo.name}` : undefined}
      />

      {integrations.isError && (
        <p role="alert" className="text-sm">
          {integrations.error.message}
        </p>
      )}
      <ul className="grid gap-2">
        {integrations.data?.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-end gap-2 rounded-md border p-3 text-sm"
          >
            <span className="w-full font-medium">
              {item.repositoryOwner}/{item.repositoryName}
            </span>
            <label className="grid gap-1">
              {t("settings:workspaceGitHub.defaultProject")}
              <select
                className={pickerClass}
                value={item.projectId ?? ""}
                disabled={update.isPending}
                onChange={(event) => updateProject(item.id, event.target.value)}
              >
                <option value="">
                  {t("settings:workspaceGitHub.noDefaultProject")}
                </option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            {item.requiresVerification ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={connect.isPending}
                onClick={() =>
                  connect.mutate(
                    {
                      workspaceId,
                      data: {
                        repositoryOwner: item.repositoryOwner,
                        repositoryName: item.repositoryName,
                      },
                    },
                    { onError: error },
                  )
                }
              >
                {t("settings:githubIntegration.reconnect")}
              </Button>
            ) : (
              <>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={item.isActive === true}
                    disabled={update.isPending}
                    onChange={(event) =>
                      update.mutate(
                        {
                          workspaceId,
                          integrationId: item.id,
                          json: { isActive: event.target.checked },
                        },
                        { onError: error },
                      )
                    }
                  />
                  {t("settings:workspaceGitHub.active")}
                </label>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={item.commentTaskLinkOnGitHubIssue !== false}
                    disabled={update.isPending}
                    onChange={(event) =>
                      update.mutate(
                        {
                          workspaceId,
                          integrationId: item.id,
                          json: {
                            commentTaskLinkOnGitHubIssue: event.target.checked,
                          },
                        },
                        { onError: error },
                      )
                    }
                  />
                  {t("settings:workspaceGitHub.commentIssue")}
                </label>
                <label className="grid gap-1">
                  {t("settings:workspaceGitHub.importProject")}
                  <select
                    className={pickerClass}
                    value={importProjects[item.id] ?? item.projectId ?? ""}
                    onChange={(event) =>
                      setImportProjects((previous) => ({
                        ...previous,
                        [item.id]: event.target.value,
                      }))
                    }
                  >
                    <option value="">
                      {t("settings:workspaceGitHub.noDefaultProject")}
                    </option>
                    {projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={imports.isPending}
                  disabled={
                    !item.isActive ||
                    !(importProjects[item.id] ?? item.projectId)
                  }
                  onClick={() => {
                    const projectId = importProjects[item.id] ?? item.projectId;
                    if (!projectId) return;
                    imports.mutate(
                      { projectId, integrationId: item.id },
                      {
                        onSuccess: (result) =>
                          toast.success(
                            t("settings:workspaceGitHub.issuesImported", {
                              count: result.imported,
                            }),
                          ),
                        onError: error,
                      },
                    );
                  }}
                >
                  {t("settings:workspaceGitHub.importIssues")}
                </Button>
              </>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={disconnect.isPending}
              onClick={() => {
                if (pendingDisconnect !== item.id) {
                  setPendingDisconnect(item.id);
                  return;
                }
                disconnect.mutate(
                  { workspaceId, integrationId: item.id },
                  {
                    onSuccess: () => setPendingDisconnect(null),
                    onError: error,
                  },
                );
              }}
            >
              {t(
                pendingDisconnect === item.id
                  ? "settings:workspaceGitHub.confirmDisconnect"
                  : "settings:workspaceGitHub.disconnect",
              )}
            </Button>
          </li>
        ))}
      </ul>

      {targetProjects.length > 0 && columns.length > 0 && (
        <section className="flex flex-wrap items-end gap-2">
          <h3 className="w-full font-medium">
            {t("settings:workspaceGitHub.automationTitle")}
          </h3>
          <label className="grid gap-1 text-sm">
            {t("settings:workspaceGitHub.event")}
            <select
              className={pickerClass}
              value={automationEvent}
              onChange={(event) => {
                const matched = WORKFLOW_EVENTS.find(
                  (value) => value === event.target.value,
                );
                if (matched) setAutomationEvent(matched);
              }}
            >
              {WORKFLOW_EVENTS.map((event) => (
                <option key={event} value={event}>
                  {t(`settings:workspaceGitHub.events.${event}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            {t("settings:workspaceGitHub.column")}
            <select
              className={pickerClass}
              value={automationColumn}
              onChange={(event) => setAutomationColumn(event.target.value)}
            >
              <option value="" />
              {columns.map(({ id, name, slug }) => (
                <option key={id} value={slug}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            variant="outline"
            disabled={!automationColumn}
            loading={savingRules}
            onClick={() => void saveRules()}
          >
            {t("settings:workspaceGitHub.applyRules")}
          </Button>
        </section>
      )}
    </div>
  );
}
