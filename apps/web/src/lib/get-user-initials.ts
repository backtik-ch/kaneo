import { getInitials } from "./get-initials";

export function getUserInitials(name?: string | null): string {
  const parts = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  const first = parts[0];
  const last = parts.at(-1);
  return getInitials(
    first && last && parts.length > 1 ? `${first} ${last}` : first,
    "?",
  );
}
