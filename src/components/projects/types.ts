import { User } from "@/lib/types";

export type ViewMode = "grid" | "list";

export interface UsageStats {
  charsUsed: number;
  projectsCount: number;
}

// Instead of extracting ReturnType from contexts which causes circular dependencies or complex imports,
// we just define them as they are used in the components.
export type Translations = any;
export type Locale = "ar" | "en" | string;
export type AuthUser = User | null;
