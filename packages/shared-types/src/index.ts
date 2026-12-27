export type UserRole = "student" | "content_manager" | "support" | "finance" | "super_admin";
export interface StudentProfile { uid: string; displayName: string; email?: string; createdAt: string; schemaVersion: number; }
export interface CourseSummary { id: string; name: string; level: "UG" | "PG"; active: boolean; }
