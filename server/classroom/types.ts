export type ClassroomVisibility = "private" | "invite-only" | "public";
export type ClassroomStatus = "active" | "archived";
export type ClassroomMemberRole = "owner" | "co-lecturer" | "student";
export type ClassroomMemberStatus = "active" | "removed";
export type InvitationStatus = "pending" | "accepted" | "declined" | "expired";
export type SessionStatus = "scheduled" | "live" | "paused" | "ended";

export interface ClassroomPermissions {
  canManageClassroom: boolean;
  canDeleteClassroom: boolean;
  canInviteMembers: boolean;
  canRemoveMembers: boolean;
  canManageSessions: boolean;
  canPublishCode: boolean;
  canPostAnnouncements: boolean;
  canViewUnpublishedCode: boolean;
}

export interface Classroom {
  id: string;
  name: string;
  subject: string;
  courseCode: string | null;
  description: string;
  institution: string | null;
  imageUrl: string | null;
  visibility: ClassroomVisibility;
  lecturerId: string;
  lecturerName: string;
  status: ClassroomStatus;
  role?: ClassroomMemberRole;
  memberCount?: number;
  studentCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClassroomMember {
  id: string;
  classroomId: string;
  userId: string;
  name: string;
  email: string | null;
  lenoryId: string | null;
  avatarUrl: string | null;
  role: ClassroomMemberRole;
  status: ClassroomMemberStatus;
  joinedAt: string;
}

export interface Invitation {
  id: string;
  classroomId: string;
  classroomName?: string;
  subject?: string;
  lecturerName?: string;
  invitedByUserId: string;
  invitedUserId: string | null;
  invitedEmail: string | null;
  invitedLenoryId: string | null;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
}

export interface PracticalSession {
  id: string;
  classroomId: string;
  classroomName?: string;
  title: string;
  subject: string;
  status: SessionStatus;
  scheduledAt: string;
  startedAt: string | null;
  endedAt: string | null;
  currentFile: string | null;
  recordingEnabled: boolean;
  createdBy: string;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  userId: string;
  userName: string;
  email: string | null;
  role: ClassroomMemberRole | string;
  joinedAt: string;
  leftAt: string | null;
  durationMinutes: number | null;
  durationSeconds?: number | null;
}

export interface CodeFile {
  id: string;
  sessionId: string;
  path: string;
  name: string;
  language: string;
  content: string;
  isPublished: boolean;
  version: number;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  userId: string;
  userName: string;
  role: string;
  content: string;
  isAnnouncement: boolean;
  createdAt: string;
}

export interface ClassroomFile {
  id: string;
  classroomId: string;
  uploadedBy: string;
  name: string;
  fileType: string;
  fileSize: number | null;
  fileUrl: string | null;
  mimeType: string | null;
  createdAt: string;
}

export interface ActivityItem {
  id: string;
  classroomId: string;
  classroomName?: string;
  sessionId: string | null;
  actorId: string;
  actorName: string;
  type: string;
  message: string;
  metadata: Record<string, any>;
  createdAt: string;
}
