import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vite-plus/test";
import { useSidebar } from "@/components/ui/sidebar";
import { Route } from "./my-tasks";

vi.mock("@/components/app-sidebar", () => ({
  AppSidebar: () => <div data-testid="sidebar-state">{useSidebar().state}</div>,
}));
vi.mock("@/components/common/header/ai-task-import-button", () => ({
  default: () => null,
}));
vi.mock("@/components/shortcuts/shortcut-keys", () => ({
  ShortcutKeys: () => null,
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/use-user-preferences-effects", () => ({
  useUserPreferencesEffects: () => {},
}));
vi.mock("@/hooks/queries/workspace/use-active-workspace", () => ({
  default: () => ({ data: undefined }),
}));
vi.mock("@/hooks/queries/task/use-get-my-assigned-tasks", () => ({
  useGetMyAssignedTasks: () => ({ data: [] }),
}));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("opens the global board with the native toolbar and a working sidebar", () => {
  vi.stubGlobal("cookieStore", { set: vi.fn() });
  const client = new QueryClient();
  const Page = Route.options.component;
  if (!Page) throw new Error("Missing route component");

  const page = render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
  try {
    expect(
      screen.getByRole("heading", { name: "navigation:sidebar.allMyTasks" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "common:actions.filter" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "tasks:display.title" }),
    ).toBeVisible();

    const state = screen.getByTestId("sidebar-state");
    const before = state.textContent;
    const sidebar = screen.getByRole("button", {
      name: "common:a11y.toggleSidebar",
    });
    fireEvent.click(sidebar);
    expect(state.textContent).not.toBe(before);
    fireEvent.click(sidebar);
    expect(state.textContent).toBe(before);
  } finally {
    page.unmount();
    vi.unstubAllGlobals();
  }
});
