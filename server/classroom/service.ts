import { supabaseAdmin } from "../supabase";
import {
  getActiveMembership,
  isValidUuid,
  permissionsForRole,
  requireClassroomLecturer,
  requireClassroomMember,
  requireClassroomOwner,
  requireDb,
} from "./authz";
import type {
  ActivityItem,
  AttendanceRecord,
  ChatMessage,
  Classroom,
  ClassroomFile,
  ClassroomMember,
  ClassroomMemberRole,
  ClassroomVisibility,
  CodeFile,
  Invitation,
  PracticalSession,
} from "./types";

interface UserProfileInfo {
  id: string;
  name: string;
  email: string | null;
  lenoryId: string | null;
  avatarUrl: string | null;
}

async function getUserProfilesMap(userIds: string[]): Promise<Map<string, UserProfileInfo>> {
  const map = new Map<string, UserProfileInfo>();
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return map;

  const db = requireDb();
  const { data, error } = await db
    .from("users")
    .select("id, email, first_name, last_name, profile_image_url, lenory_id")
    .in("id", uniqueIds);

  if (!error && data) {
    for (const row of data as any[]) {
      const fullName = [row.first_name, row.last_name].filter(Boolean).join(" ").trim();
      const name = fullName || (row.email ? String(row.email).split("@")[0] : "User");
      map.set(row.id, {
        id: row.id,
        name,
        email: row.email || null,
        lenoryId: row.lenory_id || null,
        avatarUrl: row.profile_image_url || null,
      });
    }
  }
  return map;
}

async function getSingleUserProfile(userId: string, fallbackEmail?: string): Promise<UserProfileInfo> {
  const map = await getUserProfilesMap([userId]);
  const existing = map.get(userId);
  let lenoryId = existing?.lenoryId || null;
  let email = existing?.email || fallbackEmail || null;
  let name = existing?.name || (email ? email.split("@")[0] : "User");

  if (!lenoryId && supabaseAdmin?.auth?.admin) {
    try {
      const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
      const authUser = data?.user;
      if (authUser) {
        if (!email && authUser.email) email = authUser.email;
        lenoryId = authUser.user_metadata?.lenory_id || null;
        if (!existing?.name || existing.name === "User") {
          const metaName =
            authUser.user_metadata?.full_name ||
            authUser.user_metadata?.name ||
            [authUser.user_metadata?.firstName, authUser.user_metadata?.lastName].filter(Boolean).join(" ");
          if (metaName) name = metaName.trim();
        }
      }
    } catch {}
  }

  return {
    id: userId,
    name,
    email,
    lenoryId,
    avatarUrl: existing?.avatarUrl || null,
  };
}

async function resolveUserIdByEmailOrLenoryId(email?: string | null, lenoryId?: string | null): Promise<string | null> {
  const db = requireDb();

  if (email) {
    const normalizedEmail = email.trim().toLowerCase();
    const { data } = await db
      .from("users")
      .select("id")
      .ilike("email", normalizedEmail)
      .maybeSingle();
    if (data?.id) return data.id;
  }

  if (lenoryId) {
    const normalizedLenoryId = lenoryId.trim().toUpperCase();
    const { data } = await db
      .from("users")
      .select("id")
      .ilike("lenory_id", normalizedLenoryId)
      .maybeSingle();
    if (data?.id) return data.id;

    if (supabaseAdmin?.auth?.admin) {
      try {
        let page = 1;
        const perPage = 1000;
        while (true) {
          const { data: listData, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
          if (error || !listData?.users?.length) break;
          const match = listData.users.find(
            (u: any) => String(u.user_metadata?.lenory_id || "").toUpperCase() === normalizedLenoryId
          );
          if (match?.id) return match.id;
          if (listData.users.length < perPage) break;
          page++;
        }
      } catch {}
    }
  }

  return null;
}

function mapClassroom(row: any, role?: ClassroomMemberRole, memberCount?: number, studentCount?: number): Classroom {
  return {
    id: row.id,
    name: row.name,
    subject: row.subject,
    courseCode: row.course_code ?? null,
    description: row.description ?? "",
    institution: row.institution ?? null,
    imageUrl: row.image_url ?? null,
    visibility: row.visibility,
    lecturerId: row.lecturer_id,
    lecturerName: row.lecturer_name,
    status: row.status,
    ...(role ? { role } : {}),
    ...(memberCount !== undefined ? { memberCount } : {}),
    ...(studentCount !== undefined ? { studentCount } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSession(row: any, classroomName?: string): PracticalSession {
  return {
    id: row.id,
    classroomId: row.classroom_id,
    ...(classroomName !== undefined ? { classroomName } : {}),
    title: row.title,
    subject: row.subject,
    status: row.status,
    scheduledAt: row.scheduled_at,
    startedAt: row.started_at ?? null,
    endedAt: row.ended_at ?? null,
    currentFile: row.current_file ?? null,
    recordingEnabled: Boolean(row.recording_enabled),
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

function mapInvitation(row: any, classroom?: any): Invitation {
  return {
    id: row.id,
    classroomId: row.classroom_id,
    ...(classroom ? {
      classroomName: classroom.name,
      subject: classroom.subject,
      lecturerName: classroom.lecturer_name,
    } : {}),
    invitedByUserId: row.invited_by_user_id,
    invitedUserId: row.invited_user_id ?? null,
    invitedEmail: row.invited_email ?? null,
    invitedLenoryId: row.invited_lenory_id ?? null,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

function mapCodeFile(row: any): CodeFile {
  return {
    id: row.id,
    sessionId: row.session_id,
    path: row.path,
    name: row.name,
    language: row.language || "plaintext",
    content: row.content ?? "",
    isPublished: Boolean(row.is_published),
    version: Number(row.version || 1),
    updatedAt: row.updated_at,
  };
}

function mapChatMessage(row: any): ChatMessage {
  return {
    id: row.id,
    sessionId: row.session_id,
    userId: row.user_id,
    userName: row.user_name,
    role: row.role,
    content: row.content,
    isAnnouncement: Boolean(row.is_announcement),
    createdAt: row.created_at,
  };
}

function mapClassroomFile(row: any): ClassroomFile {
  return {
    id: row.id,
    classroomId: row.classroom_id,
    uploadedBy: row.uploaded_by,
    name: row.name,
    fileType: row.file_type || "file",
    fileSize: row.file_size ?? null,
    fileUrl: row.file_url ?? null,
    mimeType: row.mime_type ?? null,
    createdAt: row.created_at,
  };
}

function mapActivity(row: any, classroomName?: string): ActivityItem {
  return {
    id: row.id,
    classroomId: row.classroom_id,
    ...(classroomName !== undefined ? { classroomName } : {}),
    sessionId: row.session_id ?? null,
    actorId: row.actor_id,
    actorName: row.actor_name,
    type: row.type,
    message: row.message,
    metadata: row.metadata || {},
    createdAt: row.created_at,
  };
}

async function recordActivity(params: {
  classroomId: string;
  sessionId?: string | null;
  actorId: string;
  actorName: string;
  type: string;
  message: string;
  metadata?: Record<string, any>;
}): Promise<void> {
  try {
    const db = requireDb();
    await db.from("classroom_activities").insert({
      classroom_id: params.classroomId,
      session_id: params.sessionId ?? null,
      actor_id: params.actorId,
      actor_name: params.actorName,
      type: params.type,
      message: params.message,
      metadata: params.metadata || {},
    });
  } catch (err: any) {
    console.warn("[classroom] failed to record activity:", err?.message);
  }
}

// ─── Classrooms ───────────────────────────────────────────────────────────────

export async function listUserClassrooms(userId: string): Promise<Classroom[]> {
  const db = requireDb();
  const { data: memberships, error: mErr } = await db
    .from("classroom_members")
    .select("classroom_id, role")
    .eq("user_id", userId)
    .eq("status", "active");

  if (mErr) throw new Error(mErr.message);
  if (!memberships || memberships.length === 0) return [];

  const roleByClassroom = new Map<string, ClassroomMemberRole>();
  const classroomIds: string[] = [];
  for (const m of memberships as any[]) {
    roleByClassroom.set(m.classroom_id, m.role as ClassroomMemberRole);
    classroomIds.push(m.classroom_id);
  }

  const { data: classrooms, error: cErr } = await db
    .from("classrooms")
    .select("*")
    .in("id", classroomIds)
    .eq("status", "active")
    .order("created_at", { ascending: false });

  if (cErr) throw new Error(cErr.message);
  if (!classrooms || classrooms.length === 0) return [];

  const activeIds = (classrooms as any[]).map((c) => c.id);
  const { data: allMembers } = await db
    .from("classroom_members")
    .select("classroom_id, role")
    .in("classroom_id", activeIds)
    .eq("status", "active");

  const counts = new Map<string, { total: number; students: number }>();
  for (const m of (allMembers || []) as any[]) {
    const cur = counts.get(m.classroom_id) || { total: 0, students: 0 };
    cur.total += 1;
    if (m.role === "student") cur.students += 1;
    counts.set(m.classroom_id, cur);
  }

  return (classrooms as any[]).map((c) => {
    const cnt = counts.get(c.id) || { total: 1, students: 0 };
    return mapClassroom(c, roleByClassroom.get(c.id), cnt.total, cnt.students);
  });
}

export async function createClassroom(
  userId: string,
  userEmail: string | undefined,
  input: {
    name: string;
    subject: string;
    courseCode?: string | null;
    description?: string;
    institution?: string | null;
    imageUrl?: string | null;
    visibility?: ClassroomVisibility;
  }
): Promise<Classroom> {
  const db = requireDb();
  const profile = await getSingleUserProfile(userId, userEmail);
  const visibility: ClassroomVisibility =
    input.visibility && ["private", "invite-only", "public"].includes(input.visibility)
      ? input.visibility
      : "invite-only";

  const { data: created, error: cErr } = await db
    .from("classrooms")
    .insert({
      name: input.name.trim(),
      subject: input.subject.trim(),
      course_code: input.courseCode ? input.courseCode.trim() : null,
      description: (input.description || "").trim(),
      institution: input.institution ? input.institution.trim() : null,
      image_url: input.imageUrl ? input.imageUrl.trim() : null,
      visibility,
      lecturer_id: userId,
      lecturer_name: profile.name,
      status: "active",
    })
    .select()
    .single();

  if (cErr || !created) {
    throw new Error(cErr?.message || "Failed to create classroom");
  }

  const { error: mErr } = await db.from("classroom_members").insert({
    classroom_id: created.id,
    user_id: userId,
    role: "owner",
    status: "active",
  });

  if (mErr) {
    await db.from("classrooms").delete().eq("id", created.id);
    throw new Error(`Failed to register classroom owner: ${mErr.message}`);
  }

  await recordActivity({
    classroomId: created.id,
    actorId: userId,
    actorName: profile.name,
    type: "classroom_created",
    message: `Created classroom "${created.name}"`,
  });

  return mapClassroom(created, "owner", 1, 0);
}

export async function getClassroomDetails(classroomId: string, userId: string): Promise<Classroom> {
  const membership = await requireClassroomMember(classroomId, userId);
  const db = requireDb();

  const { data: classroom, error } = await db
    .from("classrooms")
    .select("*")
    .eq("id", classroomId)
    .single();

  if (error || !classroom) {
    const err: any = new Error("Classroom not found");
    err.status = 404;
    throw err;
  }

  const { data: members } = await db
    .from("classroom_members")
    .select("role")
    .eq("classroom_id", classroomId)
    .eq("status", "active");

  const total = (members || []).length;
  const students = (members || []).filter((m: any) => m.role === "student").length;

  return mapClassroom(classroom, membership.role, total, students);
}

export async function updateClassroom(
  classroomId: string,
  userId: string,
  updates: {
    name?: string;
    subject?: string;
    courseCode?: string | null;
    description?: string;
    institution?: string | null;
    imageUrl?: string | null;
    visibility?: ClassroomVisibility;
  }
): Promise<Classroom> {
  const membership = await requireClassroomLecturer(classroomId, userId);
  const db = requireDb();

  const patch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (typeof updates.name === "string" && updates.name.trim()) patch.name = updates.name.trim();
  if (typeof updates.subject === "string" && updates.subject.trim()) patch.subject = updates.subject.trim();
  if (updates.courseCode !== undefined) patch.course_code = updates.courseCode ? updates.courseCode.trim() : null;
  if (updates.description !== undefined) patch.description = String(updates.description || "").trim();
  if (updates.institution !== undefined) patch.institution = updates.institution ? updates.institution.trim() : null;
  if (updates.imageUrl !== undefined) patch.image_url = updates.imageUrl ? updates.imageUrl.trim() : null;
  if (updates.visibility && ["private", "invite-only", "public"].includes(updates.visibility)) {
    patch.visibility = updates.visibility;
  }

  const { data, error } = await db
    .from("classrooms")
    .update(patch)
    .eq("id", classroomId)
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Failed to update classroom");
  }

  return mapClassroom(data, membership.role);
}

export async function archiveClassroom(classroomId: string, userId: string): Promise<void> {
  await requireClassroomOwner(classroomId, userId);
  const db = requireDb();

  const { error } = await db
    .from("classrooms")
    .update({ status: "archived", updated_at: new Date().toISOString() })
    .eq("id", classroomId);

  if (error) throw new Error(error.message);
}

// ─── Membership & Members ─────────────────────────────────────────────────────

export async function getMembershipSummary(classroomId: string, userId: string) {
  const membership = await requireClassroomMember(classroomId, userId);
  return {
    role: membership.role,
    permissions: membership.permissions,
  };
}

export async function listClassroomMembers(classroomId: string, userId: string): Promise<ClassroomMember[]> {
  await requireClassroomMember(classroomId, userId);
  const db = requireDb();

  const { data, error } = await db
    .from("classroom_members")
    .select("*")
    .eq("classroom_id", classroomId)
    .eq("status", "active")
    .order("joined_at", { ascending: true });

  if (error) throw new Error(error.message);
  const rows = (data || []) as any[];
  const profiles = await getUserProfilesMap(rows.map((r) => r.user_id));

  return rows.map((r) => {
    const p = profiles.get(r.user_id);
    return {
      id: r.id,
      classroomId: r.classroom_id,
      userId: r.user_id,
      name: p?.name || "Member",
      email: p?.email || null,
      lenoryId: p?.lenoryId || null,
      avatarUrl: p?.avatarUrl || null,
      role: r.role as ClassroomMemberRole,
      status: r.status,
      joinedAt: r.joined_at,
    };
  });
}

export async function removeClassroomMember(
  classroomId: string,
  actorUserId: string,
  memberIdOrUserId: string
): Promise<void> {
  const actorMembership = await requireClassroomLecturer(classroomId, actorUserId);
  const db = requireDb();

  let targetQuery = db
    .from("classroom_members")
    .select("*")
    .eq("classroom_id", classroomId)
    .eq("status", "active");

  if (isValidUuid(memberIdOrUserId)) {
    targetQuery = targetQuery.or(`id.eq.${memberIdOrUserId},user_id.eq.${memberIdOrUserId}`);
  } else {
    targetQuery = targetQuery.eq("user_id", memberIdOrUserId);
  }

  const { data: target, error: tErr } = await targetQuery.maybeSingle();
  if (tErr) throw new Error(tErr.message);
  if (!target) {
    const err: any = new Error("Member not found");
    err.status = 404;
    throw err;
  }

  if (target.role === "owner") {
    const err: any = new Error("Cannot remove classroom owner");
    err.status = 400;
    throw err;
  }

  if (target.role === "co-lecturer" && actorMembership.role !== "owner") {
    const err: any = new Error("Only the classroom owner can remove a co-lecturer");
    err.status = 403;
    throw err;
  }

  const { error } = await db
    .from("classroom_members")
    .update({ status: "removed" })
    .eq("id", target.id);

  if (error) throw new Error(error.message);

  // Drop open attendance on currently live sessions so removed students
  // do not remain in the session attendance list when the session ends.
  try {
    const { data: liveSessions } = await db
      .from("classroom_sessions")
      .select("id")
      .eq("classroom_id", classroomId)
      .eq("status", "live");
    const liveIds = ((liveSessions || []) as any[]).map((s) => s.id).filter(Boolean);
    if (liveIds.length > 0) {
      await db
        .from("classroom_attendance")
        .delete()
        .eq("user_id", target.user_id)
        .in("session_id", liveIds)
        .is("left_at", null);
    }
  } catch (e: any) {
    console.warn("[classroom] failed to clear live attendance for removed member:", e?.message || e);
  }

  const actorProfile = await getSingleUserProfile(actorUserId);
  await recordActivity({
    classroomId,
    actorId: actorUserId,
    actorName: actorProfile.name,
    type: "member_removed",
    message: `Removed a member from the classroom`,
    metadata: { removedUserId: target.user_id },
  });
}

// ─── Invitations ──────────────────────────────────────────────────────────────

export async function listUserInvitations(userId: string, userEmail?: string): Promise<Invitation[]> {
  const db = requireDb();
  const profile = await getSingleUserProfile(userId, userEmail);

  const orFilters: string[] = [`invited_user_id.eq.${userId}`];
  if (profile.email) {
    orFilters.push(`invited_email.ilike.${profile.email.trim().toLowerCase()}`);
  }
  if (profile.lenoryId) {
    orFilters.push(`invited_lenory_id.ilike.${profile.lenoryId.trim().toUpperCase()}`);
  }

  const { data, error } = await db
    .from("classroom_invitations")
    .select("*")
    .or(orFilters.join(","))
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  const rows = (data || []) as any[];
  if (rows.length === 0) return [];

  const classroomIds = Array.from(new Set(rows.map((r) => r.classroom_id)));
  const { data: classrooms } = await db
    .from("classrooms")
    .select("id, name, subject, lecturer_name, status")
    .in("id", classroomIds);

  const classroomMap = new Map<string, any>();
  for (const c of (classrooms || []) as any[]) {
    classroomMap.set(c.id, c);
  }

  const now = Date.now();
  return rows
    .filter((r) => classroomMap.get(r.classroom_id)?.status !== "archived")
    .map((r) => {
      const effectiveRow =
        r.status === "pending" && r.expires_at && Date.parse(r.expires_at) <= now
          ? { ...r, status: "expired" }
          : r;
      return mapInvitation(effectiveRow, classroomMap.get(r.classroom_id));
    });
}

export async function listClassroomInvitations(classroomId: string, userId: string): Promise<Invitation[]> {
  await requireClassroomLecturer(classroomId, userId);
  const db = requireDb();

  const { data, error } = await db
    .from("classroom_invitations")
    .select("*")
    .eq("classroom_id", classroomId)
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map((r) => mapInvitation(r));
}

export async function createClassroomInvitation(
  classroomId: string,
  actorUserId: string,
  actorEmail: string | undefined,
  input: { email?: string; lenoryId?: string }
): Promise<Invitation> {
  await requireClassroomLecturer(classroomId, actorUserId);
  const db = requireDb();

  const invitedEmail = input.email ? input.email.trim().toLowerCase() : null;
  const invitedLenoryId = input.lenoryId ? input.lenoryId.trim().toUpperCase() : null;

  if (!invitedEmail && !invitedLenoryId) {
    const err: any = new Error("Either email or lenoryId is required");
    err.status = 400;
    throw err;
  }

  const invitedUserId = await resolveUserIdByEmailOrLenoryId(invitedEmail, invitedLenoryId);

  if (invitedUserId) {
    const existingMember = await getActiveMembership(classroomId, invitedUserId);
    if (existingMember) {
      const err: any = new Error("User is already an active member of this classroom");
      err.status = 409;
      throw err;
    }
  }

  const { data: pendingInvites } = await db
    .from("classroom_invitations")
    .select("*")
    .eq("classroom_id", classroomId)
    .eq("status", "pending");

  const now = Date.now();
  const duplicate = (pendingInvites || []).find((inv: any) => {
    if (inv.expires_at && Date.parse(inv.expires_at) <= now) return false;
    if (invitedUserId && inv.invited_user_id === invitedUserId) return true;
    if (invitedEmail && inv.invited_email && inv.invited_email.toLowerCase() === invitedEmail) return true;
    if (invitedLenoryId && inv.invited_lenory_id && inv.invited_lenory_id.toUpperCase() === invitedLenoryId) return true;
    return false;
  });

  if (duplicate) {
    return mapInvitation(duplicate);
  }

  const { data: created, error } = await db
    .from("classroom_invitations")
    .insert({
      classroom_id: classroomId,
      invited_by_user_id: actorUserId,
      invited_user_id: invitedUserId,
      invited_email: invitedEmail,
      invited_lenory_id: invitedLenoryId,
      status: "pending",
    })
    .select()
    .single();

  if (error || !created) {
    throw new Error(error?.message || "Failed to create invitation");
  }

  const actorProfile = await getSingleUserProfile(actorUserId, actorEmail);
  await recordActivity({
    classroomId,
    actorId: actorUserId,
    actorName: actorProfile.name,
    type: "member_invited",
    message: `Invited ${invitedEmail || invitedLenoryId} to the classroom`,
  });

  if (invitedEmail) {
    try {
      const { data: classroomRow } = await db
        .from("classrooms")
        .select("name, lecturer_name")
        .eq("id", classroomId)
        .maybeSingle();
      await sendClassroomInvitationEmail({
        to: invitedEmail,
        classroomName: classroomRow?.name || "a LENORY Classroom",
        lecturerName: classroomRow?.lecturer_name || actorProfile.name,
        classroomId,
      });
    } catch (e: any) {
      console.warn("[classroom] invitation email skipped:", e?.message || e);
    }
  }

  return mapInvitation(created);
}

async function getAuthorizedInvitation(invitationId: string, userId: string, userEmail?: string) {
  if (!isValidUuid(invitationId)) {
    const err: any = new Error("Invalid invitation id");
    err.status = 400;
    throw err;
  }
  const db = requireDb();
  const { data: inv, error } = await db
    .from("classroom_invitations")
    .select("*")
    .eq("id", invitationId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!inv) {
    const err: any = new Error("Invitation not found");
    err.status = 404;
    throw err;
  }

  const profile = await getSingleUserProfile(userId, userEmail);
  const matchesUserId = inv.invited_user_id && inv.invited_user_id === userId;
  const matchesEmail =
    inv.invited_email &&
    profile.email &&
    inv.invited_email.toLowerCase() === profile.email.trim().toLowerCase();
  const matchesLenoryId =
    inv.invited_lenory_id &&
    profile.lenoryId &&
    inv.invited_lenory_id.toUpperCase() === profile.lenoryId.trim().toUpperCase();

  if (!matchesUserId && !matchesEmail && !matchesLenoryId) {
    const err: any = new Error("Forbidden: this invitation is not addressed to you");
    err.status = 403;
    throw err;
  }

  return { inv, profile };
}

export async function acceptInvitation(invitationId: string, userId: string, userEmail?: string): Promise<Invitation> {
  const db = requireDb();
  const { inv, profile } = await getAuthorizedInvitation(invitationId, userId, userEmail);

  if (inv.status !== "pending") {
    const err: any = new Error(`Invitation has already been ${inv.status}`);
    err.status = 409;
    throw err;
  }

  if (inv.expires_at && Date.parse(inv.expires_at) <= Date.now()) {
    await db.from("classroom_invitations").update({ status: "expired" }).eq("id", inv.id);
    const err: any = new Error("Invitation has expired");
    err.status = 410;
    throw err;
  }

  const { data: existingMember } = await db
    .from("classroom_members")
    .select("id, role, status")
    .eq("classroom_id", inv.classroom_id)
    .eq("user_id", userId)
    .maybeSingle();

  if (existingMember) {
    const roleToKeep =
      existingMember.role === "owner" || existingMember.role === "co-lecturer"
        ? existingMember.role
        : "student";
    const { error: uErr } = await db
      .from("classroom_members")
      .update({ status: "active", role: roleToKeep, joined_at: new Date().toISOString() })
      .eq("id", existingMember.id);
    if (uErr) throw new Error(uErr.message);
  } else {
    const { error: iErr } = await db.from("classroom_members").insert({
      classroom_id: inv.classroom_id,
      user_id: userId,
      role: "student",
      status: "active",
    });
    if (iErr) throw new Error(iErr.message);
  }

  const { data: updatedInv, error: invErr } = await db
    .from("classroom_invitations")
    .update({ status: "accepted", invited_user_id: userId })
    .eq("id", inv.id)
    .select()
    .single();

  if (invErr || !updatedInv) {
    throw new Error(invErr?.message || "Failed to update invitation");
  }

  await recordActivity({
    classroomId: inv.classroom_id,
    actorId: userId,
    actorName: profile.name,
    type: "member_joined",
    message: `${profile.name} accepted the classroom invitation`,
  });

  return mapInvitation(updatedInv);
}

export async function declineInvitation(invitationId: string, userId: string, userEmail?: string): Promise<Invitation> {
  const db = requireDb();
  const { inv } = await getAuthorizedInvitation(invitationId, userId, userEmail);

  if (inv.status !== "pending") {
    const err: any = new Error(`Invitation has already been ${inv.status}`);
    err.status = 409;
    throw err;
  }

  const { data: updatedInv, error } = await db
    .from("classroom_invitations")
    .update({ status: "declined", invited_user_id: inv.invited_user_id || userId })
    .eq("id", inv.id)
    .select()
    .single();

  if (error || !updatedInv) {
    throw new Error(error?.message || "Failed to decline invitation");
  }

  return mapInvitation(updatedInv);
}

// ─── Sessions & Attendance ────────────────────────────────────────────────────

export async function listUserSessions(userId: string): Promise<PracticalSession[]> {
  const classrooms = await listUserClassrooms(userId);
  if (classrooms.length === 0) return [];

  const classroomMap = new Map(classrooms.map((c) => [c.id, c]));
  const db = requireDb();

  const { data, error } = await db
    .from("classroom_sessions")
    .select("*")
    .in("classroom_id", Array.from(classroomMap.keys()))
    .order("scheduled_at", { ascending: false });

  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map((s) => mapSession(s, classroomMap.get(s.classroom_id)?.name));
}

export async function listClassroomSessions(classroomId: string, userId: string): Promise<PracticalSession[]> {
  await requireClassroomMember(classroomId, userId);
  const db = requireDb();

  const { data, error } = await db
    .from("classroom_sessions")
    .select("*")
    .eq("classroom_id", classroomId)
    .order("scheduled_at", { ascending: false });

  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map((s) => mapSession(s));
}

export async function createClassroomSession(
  classroomId: string,
  userId: string,
  userEmail: string | undefined,
  input: {
    title: string;
    subject?: string;
    scheduledAt?: string;
    recordingEnabled?: boolean;
  }
): Promise<PracticalSession> {
  await requireClassroomLecturer(classroomId, userId);
  const db = requireDb();

  const { data: classroom } = await db
    .from("classrooms")
    .select("subject")
    .eq("id", classroomId)
    .single();

  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : new Date();
  if (Number.isNaN(scheduledAt.getTime())) {
    const err: any = new Error("Invalid scheduledAt timestamp");
    err.status = 400;
    throw err;
  }

  const { data: created, error } = await db
    .from("classroom_sessions")
    .insert({
      classroom_id: classroomId,
      title: input.title.trim(),
      subject: (input.subject || classroom?.subject || "General").trim(),
      status: "scheduled",
      scheduled_at: scheduledAt.toISOString(),
      recording_enabled: Boolean(input.recordingEnabled),
      created_by: userId,
    })
    .select()
    .single();

  if (error || !created) {
    throw new Error(error?.message || "Failed to create session");
  }

  const profile = await getSingleUserProfile(userId, userEmail);
  await recordActivity({
    classroomId,
    sessionId: created.id,
    actorId: userId,
    actorName: profile.name,
    type: "session_scheduled",
    message: `Scheduled session "${created.title}"`,
  });

  return mapSession(created);
}

export async function getSessionDetails(sessionId: string, userId: string): Promise<PracticalSession> {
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

  await requireClassroomMember(session.classroom_id, userId);
  const { data: classroom } = await db
    .from("classrooms")
    .select("name")
    .eq("id", session.classroom_id)
    .maybeSingle();

  return mapSession(session, classroom?.name);
}

export async function transitionSessionStatus(
  sessionId: string,
  userId: string,
  userEmail: string | undefined,
  action: "start" | "pause" | "end"
): Promise<PracticalSession> {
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

  await requireClassroomLecturer(session.classroom_id, userId);

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const patch: Record<string, any> = {};

  if (action === "start") {
    patch.status = "live";
    if (!session.started_at) patch.started_at = nowIso;
    patch.ended_at = null;
  } else if (action === "pause") {
    patch.status = "paused";
  } else {
    patch.status = "ended";
    patch.ended_at = nowIso;
  }

  const { data: updated, error: uErr } = await db
    .from("classroom_sessions")
    .update(patch)
    .eq("id", sessionId)
    .select()
    .single();

  if (uErr || !updated) {
    throw new Error(uErr?.message || `Failed to ${action} session`);
  }

  if (action === "end") {
    const { data: openRows } = await db
      .from("classroom_attendance")
      .select("id, joined_at")
      .eq("session_id", sessionId)
      .is("left_at", null);

    for (const row of (openRows || []) as any[]) {
      const joinedMs = Date.parse(row.joined_at);
      const durationMinutes = Number.isFinite(joinedMs)
        ? Math.max(0, Math.round((nowMs - joinedMs) / 60000))
        : 0;
      await db
        .from("classroom_attendance")
        .update({ left_at: nowIso, duration_minutes: durationMinutes })
        .eq("id", row.id);
    }
  }

  const profile = await getSingleUserProfile(userId, userEmail);
  await recordActivity({
    classroomId: session.classroom_id,
    sessionId,
    actorId: userId,
    actorName: profile.name,
    type: `session_${action}`,
    message:
      action === "start"
        ? `Started live session "${session.title}"`
        : action === "pause"
          ? `Paused session "${session.title}"`
          : `Ended session "${session.title}"`,
  });

  return mapSession(updated);
}

export async function joinSessionAttendance(
  sessionId: string,
  userId: string,
  userEmail?: string
): Promise<AttendanceRecord> {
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
  const nowIso = new Date().toISOString();

  const { data: record, error: aErr } = await db
    .from("classroom_attendance")
    .upsert(
      {
        session_id: sessionId,
        user_id: userId,
        joined_at: nowIso,
        left_at: null,
        duration_minutes: null,
      },
      { onConflict: "session_id,user_id" }
    )
    .select()
    .single();

  if (aErr || !record) {
    throw new Error(aErr?.message || "Failed to record attendance");
  }

  const profile = await getSingleUserProfile(userId, userEmail);
  return {
    id: record.id,
    sessionId: record.session_id,
    userId: record.user_id,
    userName: profile.name,
    email: profile.email,
    role: membership.role,
    joinedAt: record.joined_at,
    leftAt: record.left_at ?? null,
    durationMinutes: record.duration_minutes ?? null,
  };
}

export async function leaveSessionAttendance(
  sessionId: string,
  userId: string,
  userEmail?: string
): Promise<AttendanceRecord> {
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
  const now = new Date();
  const nowIso = now.toISOString();

  const { data: existing, error: findErr } = await db
    .from("classroom_attendance")
    .select("*")
    .eq("session_id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (findErr) throw new Error(findErr.message);

  let record = existing;
  if (!record) {
    // No open attendance row — create a closed zero-duration record for consistency
    const { data: created, error: cErr } = await db
      .from("classroom_attendance")
      .insert({
        session_id: sessionId,
        user_id: userId,
        joined_at: nowIso,
        left_at: nowIso,
        duration_minutes: 0,
      })
      .select()
      .single();
    if (cErr || !created) throw new Error(cErr?.message || "Failed to record leave");
    record = created;
  } else if (!record.left_at) {
    const joinedMs = Date.parse(record.joined_at);
    const durationSeconds = Number.isFinite(joinedMs)
      ? Math.max(0, Math.floor((now.getTime() - joinedMs) / 1000))
      : 0;
    // Schema stores duration_minutes; also keep second-level accuracy via ceil minutes
    // but compute from seconds as required by product.
    const durationMinutes = Math.max(0, Math.ceil(durationSeconds / 60));
    const { data: updated, error: uErr } = await db
      .from("classroom_attendance")
      .update({
        left_at: nowIso,
        duration_minutes: durationMinutes,
      })
      .eq("id", record.id)
      .select()
      .single();
    if (uErr || !updated) throw new Error(uErr?.message || "Failed to update leave");
    record = updated;
    // Attach exact seconds for API consumers (not a DB column)
    (record as any)._duration_seconds = durationSeconds;
  } else {
    (record as any)._duration_seconds = Number.isFinite(Date.parse(record.joined_at)) && record.left_at
      ? Math.max(0, Math.floor((Date.parse(record.left_at) - Date.parse(record.joined_at)) / 1000))
      : 0;
  }

  const profile = await getSingleUserProfile(userId, userEmail);
  return {
    id: record.id,
    sessionId: record.session_id,
    userId: record.user_id,
    userName: profile.name,
    email: profile.email,
    role: membership.role,
    joinedAt: record.joined_at,
    leftAt: record.left_at ?? null,
    durationMinutes: record.duration_minutes ?? null,
    durationSeconds: (record as any)._duration_seconds ?? (
      record.duration_minutes != null ? record.duration_minutes * 60 : null
    ),
  } as AttendanceRecord;
}

export async function listSessionAttendance(sessionId: string, userId: string): Promise<AttendanceRecord[]> {
  if (!isValidUuid(sessionId)) {
    const err: any = new Error("Invalid session id");
    err.status = 400;
    throw err;
  }
  const db = requireDb();
  const { data: session, error } = await db
    .from("classroom_sessions")
    .select("id, classroom_id")
    .eq("id", sessionId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!session) {
    const err: any = new Error("Session not found");
    err.status = 404;
    throw err;
  }

  await requireClassroomMember(session.classroom_id, userId);

  const { data: attendanceRows, error: aErr } = await db
    .from("classroom_attendance")
    .select("*")
    .eq("session_id", sessionId)
    .order("joined_at", { ascending: true });

  if (aErr) throw new Error(aErr.message);
  const rows = (attendanceRows || []) as any[];
  if (rows.length === 0) return [];

  const profiles = await getUserProfilesMap(rows.map((r) => r.user_id));
  const { data: memberRoles } = await db
    .from("classroom_members")
    .select("user_id, role")
    .eq("classroom_id", session.classroom_id);

  const roleMap = new Map<string, string>();
  for (const m of (memberRoles || []) as any[]) {
    roleMap.set(m.user_id, m.role);
  }

  return rows.map((r) => {
    const p = profiles.get(r.user_id);
    return {
      id: r.id,
      sessionId: r.session_id,
      userId: r.user_id,
      userName: p?.name || "Member",
      email: p?.email || null,
      role: roleMap.get(r.user_id) || "student",
      joinedAt: r.joined_at,
      leftAt: r.left_at ?? null,
      durationMinutes: r.duration_minutes ?? null,
    };
  });
}

// ─── Files, Live Code Sync & Chat ─────────────────────────────────────────────

export async function listClassroomFiles(classroomId: string, userId: string): Promise<ClassroomFile[]> {
  await requireClassroomMember(classroomId, userId);
  const db = requireDb();

  const { data, error } = await db
    .from("classroom_files")
    .select("*")
    .eq("classroom_id", classroomId)
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map(mapClassroomFile);
}

export async function listSessionCodeFiles(
  sessionId: string,
  userId: string
): Promise<{ files: CodeFile[]; currentFile: string | null }> {
  if (!isValidUuid(sessionId)) {
    const err: any = new Error("Invalid session id");
    err.status = 400;
    throw err;
  }
  const db = requireDb();
  const { data: session, error } = await db
    .from("classroom_sessions")
    .select("id, classroom_id, current_file")
    .eq("id", sessionId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!session) {
    const err: any = new Error("Session not found");
    err.status = 404;
    throw err;
  }

  const membership = await requireClassroomMember(session.classroom_id, userId);
  const isLecturer = membership.role === "owner" || membership.role === "co-lecturer";

  let query = db
    .from("classroom_session_files")
    .select("*")
    .eq("session_id", sessionId)
    .order("updated_at", { ascending: false });

  if (!isLecturer) {
    query = query.eq("is_published", true);
  }

  const { data: fileRows, error: fErr } = await query;
  if (fErr) throw new Error(fErr.message);

  const files = ((fileRows || []) as any[]).map(mapCodeFile);
  let currentFile: string | null = session.current_file ?? null;
  if (!isLecturer && currentFile && !files.some((f) => f.path === currentFile)) {
    currentFile = files[0]?.path ?? null;
  }

  return { files, currentFile };
}

export async function upsertSessionCodeFile(
  sessionId: string,
  userId: string,
  userEmail: string | undefined,
  input: {
    path: string;
    name: string;
    language?: string;
    content: string;
    isPublished?: boolean;
  }
): Promise<CodeFile> {
  if (!isValidUuid(sessionId)) {
    const err: any = new Error("Invalid session id");
    err.status = 400;
    throw err;
  }
  const db = requireDb();
  const { data: session, error } = await db
    .from("classroom_sessions")
    .select("id, classroom_id")
    .eq("id", sessionId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!session) {
    const err: any = new Error("Session not found");
    err.status = 404;
    throw err;
  }

  await requireClassroomLecturer(session.classroom_id, userId);

  const cleanPath = input.path.trim().replace(/^\/+/, "");
  if (!cleanPath || cleanPath.includes("..")) {
    const err: any = new Error("Invalid file path");
    err.status = 400;
    throw err;
  }

  const { data: existing } = await db
    .from("classroom_session_files")
    .select("*")
    .eq("session_id", sessionId)
    .eq("path", cleanPath)
    .maybeSingle();

  const nowIso = new Date().toISOString();
  let savedRow: any;

  if (existing) {
    const { data, error: uErr } = await db
      .from("classroom_session_files")
      .update({
        name: input.name.trim(),
        language: (input.language || existing.language || "plaintext").trim(),
        content: input.content,
        is_published: input.isPublished !== undefined ? Boolean(input.isPublished) : Boolean(existing.is_published),
        version: Number(existing.version || 1) + 1,
        updated_at: nowIso,
      })
      .eq("id", existing.id)
      .select()
      .single();
    if (uErr || !data) throw new Error(uErr?.message || "Failed to update session file");
    savedRow = data;
  } else {
    const { data, error: iErr } = await db
      .from("classroom_session_files")
      .insert({
        session_id: sessionId,
        path: cleanPath,
        name: input.name.trim(),
        language: (input.language || "plaintext").trim(),
        content: input.content,
        is_published: Boolean(input.isPublished),
        version: 1,
        updated_at: nowIso,
      })
      .select()
      .single();
    if (iErr || !data) throw new Error(iErr?.message || "Failed to save session file");
    savedRow = data;
  }

  if (savedRow.is_published) {
    const profile = await getSingleUserProfile(userId, userEmail);
    await recordActivity({
      classroomId: session.classroom_id,
      sessionId,
      actorId: userId,
      actorName: profile.name,
      type: "code_published",
      message: `Published file "${savedRow.name}" (v${savedRow.version})`,
    });
  }

  return mapCodeFile(savedRow);
}

export async function syncSessionCurrentFile(
  sessionId: string,
  userId: string,
  currentFile: string | null
): Promise<PracticalSession> {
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

  await requireClassroomLecturer(session.classroom_id, userId);

  const cleanFile = currentFile ? currentFile.trim().replace(/^\/+/, "") : null;
  if (cleanFile && cleanFile.includes("..")) {
    const err: any = new Error("Invalid file path");
    err.status = 400;
    throw err;
  }

  const { data: updated, error: uErr } = await db
    .from("classroom_sessions")
    .update({ current_file: cleanFile })
    .eq("id", sessionId)
    .select()
    .single();

  if (uErr || !updated) {
    throw new Error(uErr?.message || "Failed to sync active file");
  }

  return mapSession(updated);
}

export async function listSessionChatMessages(sessionId: string, userId: string): Promise<ChatMessage[]> {
  if (!isValidUuid(sessionId)) {
    const err: any = new Error("Invalid session id");
    err.status = 400;
    throw err;
  }
  const db = requireDb();
  const { data: session, error } = await db
    .from("classroom_sessions")
    .select("id, classroom_id")
    .eq("id", sessionId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!session) {
    const err: any = new Error("Session not found");
    err.status = 404;
    throw err;
  }

  await requireClassroomMember(session.classroom_id, userId);

  const { data, error: cErr } = await db
    .from("classroom_chat_messages")
    .select("*")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true });

  if (cErr) throw new Error(cErr.message);
  return ((data || []) as any[]).map(mapChatMessage);
}

export async function createSessionChatMessage(
  sessionId: string,
  userId: string,
  userEmail: string | undefined,
  input: { content: string; isAnnouncement?: boolean }
): Promise<ChatMessage> {
  if (!isValidUuid(sessionId)) {
    const err: any = new Error("Invalid session id");
    err.status = 400;
    throw err;
  }
  const db = requireDb();
  const { data: session, error } = await db
    .from("classroom_sessions")
    .select("id, classroom_id")
    .eq("id", sessionId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!session) {
    const err: any = new Error("Session not found");
    err.status = 404;
    throw err;
  }

  const membership = await requireClassroomMember(session.classroom_id, userId);
  const profile = await getSingleUserProfile(userId, userEmail);
  const canAnnounce = permissionsForRole(membership.role).canPostAnnouncements;
  const isAnnouncement = Boolean(input.isAnnouncement) && canAnnounce;

  const { data: created, error: iErr } = await db
    .from("classroom_chat_messages")
    .insert({
      session_id: sessionId,
      user_id: userId,
      user_name: profile.name,
      role: membership.role,
      content: input.content.trim(),
      is_announcement: isAnnouncement,
    })
    .select()
    .single();

  if (iErr || !created) {
    throw new Error(iErr?.message || "Failed to send chat message");
  }

  return mapChatMessage(created);
}

export async function listUserActivities(userId: string, limit = 40): Promise<ActivityItem[]> {
  const classrooms = await listUserClassrooms(userId);
  if (classrooms.length === 0) return [];

  const classroomMap = new Map(classrooms.map((c) => [c.id, c.name]));
  const db = requireDb();

  const { data, error } = await db
    .from("classroom_activities")
    .select("*")
    .in("classroom_id", Array.from(classroomMap.keys()))
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map((a) => mapActivity(a, classroomMap.get(a.classroom_id)));
}


// ─── Public discovery, preview, and join-by-link ─────────────────────────────

async function classroomHasLiveSession(classroomId: string): Promise<boolean> {
  const db = requireDb();
  const { data, error } = await db
    .from("classroom_sessions")
    .select("id")
    .eq("classroom_id", classroomId)
    .eq("status", "live")
    .limit(1);
  if (error) throw new Error(error.message);
  return !!(data && data.length);
}

async function listUpcomingSessionsForClassroom(classroomId: string, limit = 5): Promise<PracticalSession[]> {
  const db = requireDb();
  const { data, error } = await db
    .from("classroom_sessions")
    .select("*")
    .eq("classroom_id", classroomId)
    .in("status", ["scheduled", "live"])
    .order("scheduled_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map((row) => mapSession(row));
}

export async function listPublicClassrooms(userId: string): Promise<any[]> {
  const db = requireDb();
  const { data, error } = await db
    .from("classrooms")
    .select("*")
    .eq("status", "active")
    .eq("visibility", "public")
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  const rows = (data || []) as any[];
  if (!rows.length) return [];

  const ids = rows.map((r) => r.id);
  const { data: members } = await db
    .from("classroom_members")
    .select("classroom_id, user_id, role, status")
    .in("classroom_id", ids)
    .eq("status", "active");

  const memberRows = (members || []) as any[];
  const studentCountByClass = new Map<string, number>();
  const joined = new Set<string>();
  for (const m of memberRows) {
    if (m.role === "student") {
      studentCountByClass.set(m.classroom_id, (studentCountByClass.get(m.classroom_id) || 0) + 1);
    }
    if (m.user_id === userId) joined.add(m.classroom_id);
  }

  const results = [];
  for (const row of rows) {
    const scheduledSessions = await listUpcomingSessionsForClassroom(row.id, 5);
    results.push({
      ...mapClassroom(row, joined.has(row.id) ? (memberRows.find((m) => m.classroom_id === row.id && m.user_id === userId)?.role) : undefined, memberRows.filter((m) => m.classroom_id === row.id).length, studentCountByClass.get(row.id) || 0),
      isJoined: joined.has(row.id),
      studentCount: studentCountByClass.get(row.id) || 0,
      scheduledSessions,
    });
  }
  return results;
}

export async function previewClassroom(classroomId: string, userId: string): Promise<{
  classroom: Classroom;
  scheduledSessions: PracticalSession[];
  isMember: boolean;
}> {
  if (!isValidUuid(classroomId)) {
    const err: any = new Error("Invalid classroom id");
    err.status = 400;
    throw err;
  }
  const db = requireDb();
  const { data: row, error } = await db.from("classrooms").select("*").eq("id", classroomId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row || row.status === "archived") {
    const err: any = new Error("Classroom not found");
    err.status = 404;
    throw err;
  }

  const membership = await getActiveMembership(classroomId, userId);
  const isMember = !!membership;

  // Blocked (removed) during an active live session
  const { data: removedRow } = await db
    .from("classroom_members")
    .select("status")
    .eq("classroom_id", classroomId)
    .eq("user_id", userId)
    .eq("status", "removed")
    .maybeSingle();
  if (removedRow && (await classroomHasLiveSession(classroomId))) {
    const err: any = new Error("You cannot rejoin until the current live session ends");
    err.status = 403;
    throw err;
  }

  // scheduledSessions: public, or already a member (private/invite-only with direct link still get classroom shell;
  // only public or members see session list per product rule — also allow session list for any authenticated
  // user holding the direct link when visibility is public OR member; for private non-members return empty sessions.)
  let scheduledSessions: PracticalSession[] = [];
  if (row.visibility === "public" || isMember) {
    scheduledSessions = await listUpcomingSessionsForClassroom(classroomId, 10);
  }

  const mapped = mapClassroom(row, membership?.role);
  return {
    classroom: mapped,
    scheduledSessions,
    isMember,
  };
}

export async function joinClassroom(
  classroomId: string,
  userId: string,
  userEmail: string | undefined,
  opts: { viaLink?: boolean } = {}
): Promise<Classroom> {
  if (!isValidUuid(classroomId)) {
    const err: any = new Error("Invalid classroom id");
    err.status = 400;
    throw err;
  }
  const db = requireDb();
  const { data: row, error } = await db.from("classrooms").select("*").eq("id", classroomId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row || row.status !== "active") {
    const err: any = new Error("Classroom not found");
    err.status = 404;
    throw err;
  }

  const visibility = row.visibility as string;
  const viaLink = opts.viaLink === true;
  if (visibility !== "public" && !viaLink) {
    const err: any = new Error("This classroom is not open for public join. Use an invitation or join link.");
    err.status = 403;
    throw err;
  }

  const existingActive = await getActiveMembership(classroomId, userId);
  if (existingActive) {
    return mapClassroom(row, existingActive.role);
  }

  const { data: prior } = await db
    .from("classroom_members")
    .select("*")
    .eq("classroom_id", classroomId)
    .eq("user_id", userId)
    .maybeSingle();

  if (prior?.status === "removed" && (await classroomHasLiveSession(classroomId))) {
    const err: any = new Error("You cannot rejoin until the current live session ends");
    err.status = 403;
    throw err;
  }

  if (prior) {
    const { error: upErr } = await db
      .from("classroom_members")
      .update({ status: "active", role: prior.role === "owner" ? "owner" : prior.role === "co-lecturer" ? "co-lecturer" : "student", joined_at: new Date().toISOString() })
      .eq("id", prior.id);
    if (upErr) throw new Error(upErr.message);
  } else {
    const { error: insErr } = await db.from("classroom_members").insert({
      classroom_id: classroomId,
      user_id: userId,
      role: "student",
      status: "active",
    });
    if (insErr) throw new Error(insErr.message);
  }

  const profile = await getSingleUserProfile(userId, userEmail);
  await recordActivity({
    classroomId,
    actorId: userId,
    actorName: profile.name,
    type: "member_joined",
    message: `${profile.name} joined the classroom`,
    metadata: { viaLink, visibility },
  });

  return mapClassroom(row, "student");
}

/** Best-effort invitation email via Resend HTTP API when configured. */
export async function sendClassroomInvitationEmail(opts: {
  to: string;
  classroomName: string;
  lecturerName: string;
  classroomId: string;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY || process.env.SMTP_API_KEY || "";
  const from = process.env.EMAIL_FROM || process.env.RESEND_FROM || process.env.SMTP_FROM || "";
  if (!apiKey || !from || !opts.to) {
    return;
  }
  const joinUrl = `https://lenory-classroom.vercel.app/invitations?join=${encodeURIComponent(opts.classroomId)}`;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [opts.to],
        subject: `You're invited to ${opts.classroomName} on LENORY Classroom`,
        html: `<p>You have been invited to <strong>${escapeHtml(opts.classroomName)}</strong> by ${escapeHtml(opts.lecturerName)}.</p>
<p><a href="${joinUrl}">Join classroom</a></p>
<p>Or open: ${joinUrl}</p>`,
        text: `You have been invited to ${opts.classroomName} by ${opts.lecturerName}.\nJoin: ${joinUrl}\n`,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.warn("[classroom] invitation email failed:", res.status, body.slice(0, 200));
    }
  } catch (e: any) {
    console.warn("[classroom] invitation email error:", e?.message || e);
  }
}

function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
