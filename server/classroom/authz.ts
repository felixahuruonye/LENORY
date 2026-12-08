import { supabaseDb } from "../db";
import type { ClassroomMemberRole, ClassroomPermissions } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export function requireDb() {
  if (!supabaseDb) {
    const err: any = new Error("Database not configured");
    err.status = 503;
    throw err;
  }
  return supabaseDb;
}

export function permissionsForRole(role: ClassroomMemberRole): ClassroomPermissions {
  const isLecturer = role === "owner" || role === "co-lecturer";
  const isOwner = role === "owner";
  return {
    canManageClassroom: isLecturer,
    canDeleteClassroom: isOwner,
    canInviteMembers: isLecturer,
    canRemoveMembers: isLecturer,
    canManageSessions: isLecturer,
    canPublishCode: isLecturer,
    canPostAnnouncements: isLecturer,
    canViewUnpublishedCode: isLecturer,
  };
}

export interface MembershipContext {
  classroomId: string;
  userId: string;
  role: ClassroomMemberRole;
  permissions: ClassroomPermissions;
}

export async function getActiveMembership(
  classroomId: string,
  userId: string
): Promise<MembershipContext | null> {
  const db = requireDb();
  const { data, error } = await db
    .from("classroom_members")
    .select("classroom_id, user_id, role, status")
    .eq("classroom_id", classroomId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to verify classroom membership: ${error.message}`);
  }
  if (!data) return null;

  const role = data.role as ClassroomMemberRole;
  return {
    classroomId: data.classroom_id,
    userId: data.user_id,
    role,
    permissions: permissionsForRole(role),
  };
}

export async function requireClassroomMember(
  classroomId: string,
  userId: string
): Promise<MembershipContext> {
  if (!isValidUuid(classroomId)) {
    const err: any = new Error("Invalid classroom id");
    err.status = 400;
    throw err;
  }

  const db = requireDb();
  const { data: classroom, error: cErr } = await db
    .from("classrooms")
    .select("id, status")
    .eq("id", classroomId)
    .maybeSingle();

  if (cErr) throw new Error(cErr.message);
  if (!classroom || classroom.status === "archived") {
    const err: any = new Error("Classroom not found");
    err.status = 404;
    throw err;
  }

  const membership = await getActiveMembership(classroomId, userId);
  if (!membership) {
    const err: any = new Error("Forbidden: active classroom membership required");
    err.status = 403;
    throw err;
  }
  return membership;
}

export async function requireClassroomLecturer(
  classroomId: string,
  userId: string
): Promise<MembershipContext> {
  const membership = await requireClassroomMember(classroomId, userId);
  if (membership.role !== "owner" && membership.role !== "co-lecturer") {
    const err: any = new Error("Forbidden: lecturer access required");
    err.status = 403;
    throw err;
  }
  return membership;
}

export async function requireClassroomOwner(
  classroomId: string,
  userId: string
): Promise<MembershipContext> {
  const membership = await requireClassroomMember(classroomId, userId);
  if (membership.role !== "owner") {
    const err: any = new Error("Forbidden: classroom owner access required");
    err.status = 403;
    throw err;
  }
  return membership;
}

export async function getSessionWithMembership(
  sessionId: string,
  userId: string
): Promise<{ session: any; membership: MembershipContext }> {
  if (!isValidUuid(sessionId)) {
    const err: any = new Error("Invalid session id");
    err.status = 400;
    throw err;
  }

  const db = requireDb();
  const { data: session, error } = await db
    .from("classroom_sessions")
    .select("*")
    .eq("id", sessionId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!session) {
    const err: any = new Error("Session not found");
    err.status = 404;
    throw err;
  }

  const membership = await requireClassroomMember(session.classroom_id, userId);
  return { session, membership };
}
