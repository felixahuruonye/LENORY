// server/storage.ts
// Database integration blueprint reference: javascript_database
// Replit Auth integration blueprint reference: javascript_log_in_with_replit
import {
  users, courses, lessons, liveSessions, transcripts, quizzes, quizAttempts,
  chatMessages, chatSessions, memoryEntries, purchases, analyticsEvents,
  fileUploads, studyPlans, userProgress,
  codeSnippets, examResults, generatedWebsites, learningHistory,
  generatedImages, topicExplanations, notifications, voiceConversations,
  documentUploads, liveAiFeatures, cbtExams, cbtQuestions, cbtSessions,
  cbtAnswers, cbtExamHistory, cbtAnalytics, cbtQuestionLicensing,
  generatedLessons,
  type User, type UpsertUser, type Course, type InsertCourse,
  type Lesson, type InsertLesson, type LiveSession, type InsertLiveSession,
  type Transcript, type InsertTranscript, type Quiz, type InsertQuiz,
  type QuizAttempt, type InsertQuizAttempt, type ChatMessage, type InsertChatMessage,
  type ChatSession, type InsertChatSession, type MemoryEntry, type InsertMemoryEntry,
  type Purchase, type InsertPurchase, type AnalyticsEvent, type InsertAnalyticsEvent,
  type FileUpload, type InsertFileUpload,
  type StudyPlan, type InsertStudyPlan,
  type UserProgress, type InsertUserProgress, type CodeSnippet, type InsertCodeSnippet,
  type ExamResult, type InsertExamResult, type GeneratedWebsite, type InsertGeneratedWebsite,
  type LearningHistory, type InsertLearningHistory, type GeneratedImage, type InsertGeneratedImage,
  type TopicExplanation, type InsertTopicExplanation, type Notification, type InsertNotification,
  type VoiceConversation, type InsertVoiceConversation, type DocumentUpload, type InsertDocumentUpload,
  type LiveAiFeature, type InsertLiveAiFeature, type CbtExam, type InsertCbtExam,
  type CbtQuestion, type CbtSession, type InsertCbtSession,
  type CbtAnswer, type InsertCbtAnswer,
  
  type Recording, type InsertRecording, type GeneratedLesson, type InsertGeneratedLesson,
} from "@shared/schema";
import { db, supabaseDb } from "./db";
import { eq, desc, and, gt } from "drizzle-orm";
import { nanoid } from "nanoid";

// ─── NEW: INTEGRATION TYPES ───────────────────────────────────────────────
export interface IntegrationToken {
  id: string;
  userId: string;
  provider: 'google' | 'github';
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
  scope?: string;
  userLogin?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SyncedFile {
  id: string;
  userId: string;
  sourceType: 'google_drive' | 'google_docs' | 'github';
  externalId: string;
  externalParentId?: string;
  name: string;
  type: 'file' | 'folder';
  mimeType?: string;
  size?: number;
  content?: string;
  metadata?: Record<string, any>;
  syncedAt: Date;
}

export interface IStorage {
  // User operations
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUsers(): Promise<User[]>;
  upsertUser(user: UpsertUser): Promise<User>;
  updateUser(id: string, updates: any): Promise<User | undefined>;

  // Course operations
  getCourse(id: string): Promise<Course | undefined>;
  getCoursesByTeacher(teacherId: string): Promise<Course[]>;
  getAllCourses(): Promise<Course[]>;
  createCourse(course: InsertCourse): Promise<Course>;
  updateCourse(id: string, updates: Partial<InsertCourse>): Promise<Course | undefined>;

  // Lesson operations
  getLesson(id: string): Promise<Lesson | undefined>;
  getLessonsByCourse(courseId: string): Promise<Lesson[]>;
  createLesson(lesson: InsertLesson): Promise<Lesson>;

  // Live session operations
  getLiveSession(id: string): Promise<LiveSession | undefined>;
  getLiveSessionsByHost(hostId: string): Promise<LiveSession[]>;
  getLiveSessionsByTeacher(teacherId: string): Promise<LiveSession[]>;
  createLiveSession(session: InsertLiveSession): Promise<LiveSession>;
  updateLiveSession(id: string, updates: Partial<InsertLiveSession>): Promise<LiveSession | undefined>;

  // Transcript operations
  getTranscript(id: string): Promise<Transcript | undefined>;
  getTranscriptsBySession(sessionId: string): Promise<Transcript[]>;
  createTranscript(transcript: InsertTranscript): Promise<Transcript>;

  // Quiz operations
  getQuiz(id: string): Promise<Quiz | undefined>;
  getQuizzesByCourse(courseId: string): Promise<Quiz[]>;
  createQuiz(quiz: InsertQuiz): Promise<Quiz>;

  // Quiz attempt operations
  getQuizAttempt(id: string): Promise<QuizAttempt | undefined>;
  getQuizAttemptsByStudent(studentId: string): Promise<QuizAttempt[]>;
  createQuizAttempt(attempt: InsertQuizAttempt): Promise<QuizAttempt>;

  // Chat message operations
  getChatMessagesByUser(userId: string, limit?: number): Promise<ChatMessage[]>;
  getChatMessagesBySession(sessionId: string, limit?: number): Promise<ChatMessage[]>;
  getChatMessagesBySessionAfter(sessionId: string, after: Date): Promise<ChatMessage[]>;
  createChatMessage(message: InsertChatMessage): Promise<ChatMessage>;
  deleteChatMessagesByUser(userId: string): Promise<void>;

  // Chat session operations
  getChatSession(id: string): Promise<ChatSession | undefined>;
  getChatSessionsByUser(userId: string): Promise<ChatSession[]>;
  createChatSession(session: InsertChatSession): Promise<ChatSession>;
  updateChatSession(id: string, updates: Partial<InsertChatSession>): Promise<ChatSession | undefined>;
  deleteChatSession(id: string): Promise<void>;

  // Memory entry operations
  getMemoryEntriesByUser(userId: string): Promise<MemoryEntry[]>;
  createMemoryEntry(entry: InsertMemoryEntry): Promise<MemoryEntry>;
  deleteMemoryEntry(userId: string, id: string): Promise<boolean>;

  // Purchase operations
  getPurchase(id: string): Promise<Purchase | undefined>;
  getPurchasesByBuyer(buyerId: string): Promise<Purchase[]>;
  getPurchasesByUser(userId: string): Promise<Purchase[]>;
  createPurchase(purchase: InsertPurchase): Promise<Purchase>;
  updatePurchaseStatus(id: string, status: string): Promise<Purchase | undefined>;

  // Analytics operations
  createAnalyticsEvent(event: InsertAnalyticsEvent): Promise<AnalyticsEvent>;

  // File upload operations
  getFileUpload(id: string): Promise<FileUpload | undefined>;
  getFileUploadsByUser(userId: string): Promise<FileUpload[]>;
  createFileUpload(upload: InsertFileUpload): Promise<FileUpload>;
  updateFileUploadStatus(id: string, status: string, extractedText?: string): Promise<FileUpload | undefined>;
  deleteFileUpload(id: string): Promise<void>;

  // Study plan operations
  getStudyPlan(id: string): Promise<StudyPlan | undefined>;
  getStudyPlansByUser(userId: string): Promise<StudyPlan[]>;
  createStudyPlan(plan: InsertStudyPlan): Promise<StudyPlan>;
  updateStudyPlan(id: string, updates: Partial<InsertStudyPlan>): Promise<StudyPlan | undefined>;

  // User progress operations
  getUserProgress(userId: string, subject: string): Promise<UserProgress | undefined>;
  getUserProgressByUser(userId: string): Promise<UserProgress[]>;
  createUserProgress(progress: InsertUserProgress): Promise<UserProgress>;
  updateUserProgress(id: string, updates: Partial<InsertUserProgress>): Promise<UserProgress | undefined>;

  // Code snippet operations
  getCodeSnippet(id: string): Promise<CodeSnippet | undefined>;
  getCodeSnippetsByUser(userId: string): Promise<CodeSnippet[]>;
  createCodeSnippet(snippet: InsertCodeSnippet): Promise<CodeSnippet>;
  updateCodeSnippet(id: string, updates: Partial<InsertCodeSnippet>): Promise<CodeSnippet | undefined>;

  // Exam result operations
  getExamResult(id: string): Promise<ExamResult | undefined>;
  getExamResultsByUser(userId: string): Promise<ExamResult[]>;
  createExamResult(result: InsertExamResult): Promise<ExamResult>;

  // Generated website operations
  getGeneratedWebsite(id: string): Promise<GeneratedWebsite | undefined>;
  getGeneratedWebsitesByUser(userId: string): Promise<GeneratedWebsite[]>;
  createGeneratedWebsite(website: InsertGeneratedWebsite): Promise<GeneratedWebsite>;
  updateGeneratedWebsite(id: string, updates: Partial<InsertGeneratedWebsite>): Promise<GeneratedWebsite | undefined>;
  deleteGeneratedWebsite(id: string): Promise<void>;
  toggleFavoriteWebsite(id: string, isFavorite: boolean): Promise<GeneratedWebsite | undefined>;
  incrementViewCount(id: string): Promise<GeneratedWebsite | undefined>;

  // Learning history operations
  createLearningHistory(history: InsertLearningHistory): Promise<LearningHistory>;
  getLearningHistoryByUser(userId: string, limit?: number): Promise<LearningHistory[]>;
  getLearningHistoryBySubject(userId: string, subject: string): Promise<LearningHistory[]>;

  // Generated image operations
  createGeneratedImage(image: InsertGeneratedImage): Promise<GeneratedImage>;
  getGeneratedImagesByUser(userId: string): Promise<GeneratedImage[]>;
  getGeneratedImagesByTopic(userId: string, topic: string): Promise<GeneratedImage[]>;
  deleteGeneratedImage(userId: string, imageId: string): Promise<void>;

  // Topic explanation operations
  createTopicExplanation(explanation: InsertTopicExplanation): Promise<TopicExplanation>;
  getTopicExplanation(userId: string, subject: string, topic: string): Promise<TopicExplanation | undefined>;
  getTopicExplanationsByUser(userId: string): Promise<TopicExplanation[]>;

  // Notification operations
  createNotification(notification: InsertNotification): Promise<Notification>;
  getNotificationsByUser(userId: string, limit?: number): Promise<Notification[]>;
  getNotification(id: string): Promise<Notification | undefined>;
  markNotificationAsRead(id: string): Promise<Notification | undefined>;
  deleteNotification(id: string): Promise<void>;

  // LIVE AI operations
  createVoiceConversation(conversation: InsertVoiceConversation): Promise<VoiceConversation>;
  getVoiceConversationsByUser(userId: string): Promise<VoiceConversation[]>;
  createDocumentUpload(doc: InsertDocumentUpload): Promise<DocumentUpload>;
  updateDocumentUpload(id: string, updates: Partial<DocumentUpload>): Promise<DocumentUpload | undefined>;
  getDocumentUploadsByUser(userId: string): Promise<DocumentUpload[]>;
  createLiveAiFeature(feature: InsertLiveAiFeature): Promise<LiveAiFeature>;
  getLiveAiFeaturesByUser(userId: string): Promise<LiveAiFeature[]>;

  // Recording operations
  createRecording(recording: InsertRecording): Promise<Recording>;
  getRecordingsByUser(userId: string): Promise<Recording[]>;
  deleteRecording(id: string): Promise<void>;

  // Generated Lesson operations
  createGeneratedLesson(lesson: InsertGeneratedLesson): Promise<GeneratedLesson>;
  getGeneratedLessonsByUser(userId: string): Promise<GeneratedLesson[]>;
  deleteGeneratedLesson(id: string): Promise<void>;

  // Project Workspace operations
  getProjectsByUser(userId: string): Promise<any[]>;
  createProject(project: any): Promise<any>;
  updateProject(id: string, updates: any): Promise<any>;
  deleteProject(id: string): Promise<void>;
  getFilesByProject(projectId: string): Promise<any[]>;
  createFile(file: any): Promise<any>;
  deleteFile(id: string): Promise<void>;
  getTasksByProject(projectId: string): Promise<any[]>;
  createTask(task: any): Promise<any>;
  updateTask(id: string, updates: any): Promise<any>;
  deleteTask(id: string): Promise<void>;

  // CBT Exam operations
  createCbtExamHistory(exam: any): Promise<any>;
  getCbtExamHistoryByUser(userId: string): Promise<any[]>;
  deleteCbtExamHistory(id: string): Promise<void>;
  updateCbtAnalytics(userId: string, topic: string, isStrong: boolean): Promise<any>;
  getCbtAnalyticsByUser(userId: string): Promise<any>;
  createCbtQuestion(question: any): Promise<any>;
  createCbtQuestionLicensing(licensing: any): Promise<any>;
  getCbtQuestionLicensing(questionId: string): Promise<any>;

  // CBT Mode operations
  getCbtExam(id: string): Promise<CbtExam | undefined>;
  getAllCbtExams(): Promise<CbtExam[]>;
  createCbtExam(exam: InsertCbtExam): Promise<CbtExam>;
  getCbtQuestions(examId: string): Promise<CbtQuestion[]>;
  createCbtSession(session: InsertCbtSession): Promise<CbtSession>;
  getCbtSession(id: string): Promise<CbtSession | undefined>;
  getCbtSessionsByUser(userId: string): Promise<CbtSession[]>;
  updateCbtSession(id: string, updates: Partial<InsertCbtSession>): Promise<CbtSession | undefined>;
  createCbtAnswer(answer: InsertCbtAnswer): Promise<CbtAnswer>;
  getCbtAnswersBySession(sessionId: string): Promise<CbtAnswer[]>;

  // ─── KNOWLEDGE BASE OPERATIONS ─────────────────────────────────────────────
  getKBFolders(userId: string): Promise<any[]>;
  getKBFolder(id: string): Promise<any>;
  getKBFolderByShareCode(code: string): Promise<any>;
  createKBFolder(folder: any): Promise<any>;
  updateKBFolder(id: string, updates: any): Promise<any>;
  deleteKBFolder(id: string): Promise<void>;
  
  getKBFiles(folderId: string): Promise<any[]>;
  getKBFile(id: string): Promise<any>;
  createKBFile(file: any): Promise<any>;
  updateKBFile(id: string, updates: any): Promise<any>;
  deleteKBFile(id: string): Promise<void>;
  
  getKBFolderCredits(folderId: string): Promise<any>;
  deductKBCredits(folderId: string, amount: number, description: string): Promise<number>;
  addKBCredits(folderId: string, amount: number, description: string): Promise<number>;
  createKBCreditTransaction(tx: any): Promise<any>;
  getKBCreditTransactions(folderId: string): Promise<any[]>;
  
  createKBShareLog(log: any): Promise<any>;
  
  getGuideProgress(userId: string, feature: string): Promise<any>;
  updateGuideProgress(userId: string, feature: string, step: number, completed: boolean): Promise<any>;

  // ─── WEBSITE BUILDER OPERATIONS ──────────────────────────────────────────
  getAppProjects(userId: string): Promise<any[]>;
  getAppProject(id: string): Promise<any>;
  createAppProject(project: any): Promise<any>;
  updateAppProject(id: string, updates: any): Promise<any>;
  deleteAppProject(id: string): Promise<void>;
  getFavoriteAppProjects(userId: string): Promise<any[]>;

  getTemplates(category?: string): Promise<any[]>;
  createTemplate(template: any): Promise<any>;

  createDeployment(deployment: any): Promise<any>;
  getDeployments(projectId: string): Promise<any[]>;

  // ─── NEW: INTEGRATION METHODS ──────────────────────────────────────────────
  getIntegrationToken(userId: string, provider: 'google' | 'github'): Promise<IntegrationToken | null>;
  saveIntegrationToken(token: IntegrationToken): Promise<IntegrationToken>;
  deleteIntegrationToken(userId: string, provider: 'google' | 'github'): Promise<void>;

  getSyncedFiles(userId: string, sourceType?: string): Promise<SyncedFile[]>;
  saveSyncedFile(file: SyncedFile): Promise<SyncedFile>;
  getSyncedFileByExternalId(userId: string, externalId: string): Promise<SyncedFile | null>;
  deleteSyncedFile(id: string): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  // User operations
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  }

  async getUsers(): Promise<User[]> {
    return await db.select().from(users);
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    const [user] = await db.insert(users).values(userData).onConflictDoUpdate({
      target: users.id,
      set: { ...userData, updatedAt: new Date() },
    }).returning();
    return user;
  }

  async updateUser(id: string, updates: any): Promise<User | undefined> {
    const [updated] = await db.update(users).set({ ...updates, updatedAt: new Date() }).where(eq(users.id, id)).returning();
    return updated;
  }

  // Course operations
  async getCourse(id: string): Promise<Course | undefined> {
    const [course] = await db.select().from(courses).where(eq(courses.id, id));
    return course;
  }

  async getCoursesByTeacher(teacherId: string): Promise<Course[]> {
    return await db.select().from(courses).where(eq(courses.teacherId, teacherId));
  }

  async getAllCourses(): Promise<Course[]> {
    return await db.select().from(courses).where(eq(courses.isPublished, true));
  }

  async createCourse(course: InsertCourse): Promise<Course> {
    const [newCourse] = await db.insert(courses).values(course).returning();
    return newCourse;
  }

  async updateCourse(id: string, updates: Partial<InsertCourse>): Promise<Course | undefined> {
    const [updated] = await db.update(courses).set({ ...updates, updatedAt: new Date() }).where(eq(courses.id, id)).returning();
    return updated;
  }

  // Lesson operations
  async getLesson(id: string): Promise<Lesson | undefined> {
    const [lesson] = await db.select().from(lessons).where(eq(lessons.id, id));
    return lesson;
  }

  async getLessonsByCourse(courseId: string): Promise<Lesson[]> {
    return await db.select().from(lessons).where(eq(lessons.courseId, courseId));
  }

  async createLesson(lesson: InsertLesson): Promise<Lesson> {
    const [newLesson] = await db.insert(lessons).values(lesson).returning();
    return newLesson;
  }

  // Live session operations
  async getLiveSession(id: string): Promise<LiveSession | undefined> {
    const [session] = await db.select().from(liveSessions).where(eq(liveSessions.id, id));
    return session;
  }

  async getLiveSessionsByHost(hostId: string): Promise<LiveSession[]> {
    return await db.select().from(liveSessions).where(eq(liveSessions.hostId, hostId)).orderBy(desc(liveSessions.startedAt));
  }

  async getLiveSessionsByTeacher(teacherId: string): Promise<LiveSession[]> {
    return await this.getLiveSessionsByHost(teacherId);
  }

  async createLiveSession(session: InsertLiveSession): Promise<LiveSession> {
    const [newSession] = await db.insert(liveSessions).values(session).returning();
    return newSession;
  }

  async updateLiveSession(id: string, updates: Partial<InsertLiveSession>): Promise<LiveSession | undefined> {
    const [updated] = await db.update(liveSessions).set(updates).where(eq(liveSessions.id, id)).returning();
    return updated;
  }

  // Transcript operations
  async getTranscript(id: string): Promise<Transcript | undefined> {
    const [transcript] = await db.select().from(transcripts).where(eq(transcripts.id, id));
    return transcript;
  }

  async getTranscriptsBySession(sessionId: string): Promise<Transcript[]> {
    return await db.select().from(transcripts).where(eq(transcripts.sessionId, sessionId));
  }

  async createTranscript(transcript: InsertTranscript): Promise<Transcript> {
    const [newTranscript] = await db.insert(transcripts).values(transcript).returning();
    return newTranscript;
  }

  // Quiz operations
  async getQuiz(id: string): Promise<Quiz | undefined> {
    const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, id));
    return quiz;
  }

  async getQuizzesByCourse(courseId: string): Promise<Quiz[]> {
    return await db.select().from(quizzes).where(eq(quizzes.courseId, courseId));
  }

  async createQuiz(quiz: InsertQuiz): Promise<Quiz> {
    const [newQuiz] = await db.insert(quizzes).values(quiz).returning();
    return newQuiz;
  }

  // Quiz attempt operations
  async getQuizAttempt(id: string): Promise<QuizAttempt | undefined> {
    const [attempt] = await db.select().from(quizAttempts).where(eq(quizAttempts.id, id));
    return attempt;
  }

  async getQuizAttemptsByStudent(studentId: string): Promise<QuizAttempt[]> {
    return await db.select().from(quizAttempts).where(eq(quizAttempts.studentId, studentId));
  }

  async createQuizAttempt(attempt: InsertQuizAttempt): Promise<QuizAttempt> {
    const [newAttempt] = await db.insert(quizAttempts).values(attempt).returning();
    return newAttempt;
  }

  // Chat message operations
  async getChatMessagesByUser(userId: string, limit: number = 50): Promise<ChatMessage[]> {
    return await db.select().from(chatMessages).where(eq(chatMessages.userId, userId)).orderBy(chatMessages.createdAt).limit(limit);
  }

  async getChatMessagesBySession(sessionId: string, limit?: number): Promise<ChatMessage[]> {
    if (limit && limit > 0) {
      const rows = await db.select().from(chatMessages)
        .where(eq(chatMessages.sessionId, sessionId))
        .orderBy(desc(chatMessages.createdAt))
        .limit(limit);
      return rows.reverse();
    }
    return await db.select().from(chatMessages).where(eq(chatMessages.sessionId, sessionId)).orderBy(chatMessages.createdAt);
  }

  async getChatMessagesBySessionAfter(sessionId: string, after: Date): Promise<ChatMessage[]> {
    return await db.select().from(chatMessages)
      .where(and(eq(chatMessages.sessionId, sessionId), gt(chatMessages.createdAt, after)))
      .orderBy(chatMessages.createdAt);
  }

  async createChatMessage(message: InsertChatMessage): Promise<ChatMessage> {
    const [newMessage] = await db.insert(chatMessages).values(message).returning();
    return newMessage;
  }

  async deleteChatMessagesByUser(userId: string): Promise<void> {
    await db.delete(chatMessages).where(eq(chatMessages.userId, userId));
  }

  // Chat session operations
  async getChatSession(id: string): Promise<ChatSession | undefined> {
    const [session] = await db.select().from(chatSessions).where(eq(chatSessions.id, id));
    return session;
  }

  async getChatSessionsByUser(userId: string): Promise<ChatSession[]> {
    return await db.select().from(chatSessions).where(eq(chatSessions.userId, userId)).orderBy(desc(chatSessions.updatedAt));
  }

  async createChatSession(session: InsertChatSession): Promise<ChatSession> {
    const [newSession] = await db.insert(chatSessions).values(session).returning();
    return newSession;
  }

  async updateChatSession(id: string, updates: Partial<InsertChatSession>): Promise<ChatSession | undefined> {
    const [updated] = await db.update(chatSessions).set({ ...updates, updatedAt: new Date() }).where(eq(chatSessions.id, id)).returning();
    return updated;
  }

  async deleteChatSession(id: string): Promise<void> {
    await db.delete(chatSessions).where(eq(chatSessions.id, id));
  }

  // Memory entry operations
  async getMemoryEntriesByUser(userId: string): Promise<MemoryEntry[]> {
    return await db.select().from(memoryEntries).where(eq(memoryEntries.userId, userId)).orderBy(desc(memoryEntries.createdAt));
  }

  async createMemoryEntry(entry: InsertMemoryEntry): Promise<MemoryEntry> {
    const [newEntry] = await db.insert(memoryEntries).values(entry).returning();
    return newEntry;
  }

  async deleteMemoryEntry(userId: string, id: string): Promise<boolean> {
    const rows = await db.delete(memoryEntries).where(and(eq(memoryEntries.id, id), eq(memoryEntries.userId, userId))).returning();
    return rows.length > 0;
  }

  // Purchase operations
  async getPurchase(id: string): Promise<Purchase | undefined> {
    const [purchase] = await db.select().from(purchases).where(eq(purchases.id, id));
    return purchase;
  }

  async getPurchasesByBuyer(buyerId: string): Promise<Purchase[]> {
    return await db.select().from(purchases).where(eq(purchases.buyerId, buyerId));
  }

  async getPurchasesByUser(userId: string): Promise<Purchase[]> {
    return await this.getPurchasesByBuyer(userId);
  }

  async createPurchase(purchase: InsertPurchase): Promise<Purchase> {
    const [newPurchase] = await db.insert(purchases).values(purchase).returning();
    return newPurchase;
  }

  async updatePurchaseStatus(id: string, status: string): Promise<Purchase | undefined> {
    const [updated] = await db.update(purchases).set({ paymentStatus: status as any }).where(eq(purchases.id, id)).returning();
    return updated;
  }

  // Analytics operations
  async createAnalyticsEvent(event: InsertAnalyticsEvent): Promise<AnalyticsEvent> {
    const [newEvent] = await db.insert(analyticsEvents).values(event).returning();
    return newEvent;
  }

  // File upload operations
  async getFileUpload(id: string): Promise<FileUpload | undefined> {
    const [upload] = await db.select().from(fileUploads).where(eq(fileUploads.id, id));
    return upload;
  }

  async getFileUploadsByUser(userId: string): Promise<FileUpload[]> {
    return await db.select().from(fileUploads).where(eq(fileUploads.userId, userId));
  }

  async createFileUpload(upload: InsertFileUpload): Promise<FileUpload> {
    const [newUpload] = await db.insert(fileUploads).values(upload).returning();
    return newUpload;
  }

  async updateFileUploadStatus(id: string, status: string, extractedText?: string): Promise<FileUpload | undefined> {
    const updateData: any = { processingStatus: status };
    if (extractedText) updateData.extractedText = extractedText;
    const [updated] = await db.update(fileUploads).set(updateData).where(eq(fileUploads.id, id)).returning();
    return updated;
  }

  async deleteFileUpload(id: string): Promise<void> {
    await db.delete(fileUploads).where(eq(fileUploads.id, id));
  }

  // Study plan operations
  async getStudyPlan(id: string): Promise<StudyPlan | undefined> {
    const [plan] = await db.select().from(studyPlans).where(eq(studyPlans.id, id));
    return plan;
  }

  async getStudyPlansByUser(userId: string): Promise<StudyPlan[]> {
    return await db.select().from(studyPlans).where(eq(studyPlans.userId, userId));
  }

  async createStudyPlan(plan: InsertStudyPlan): Promise<StudyPlan> {
    const [newPlan] = await db.insert(studyPlans).values(plan).returning();
    return newPlan;
  }

  async updateStudyPlan(id: string, updates: Partial<InsertStudyPlan>): Promise<StudyPlan | undefined> {
    const [updated] = await db.update(studyPlans).set({ ...updates, updatedAt: new Date() }).where(eq(studyPlans.id, id)).returning();
    return updated;
  }

  // User progress operations
  async getUserProgress(userId: string, subject: string): Promise<UserProgress | undefined> {
    const [progress] = await db.select().from(userProgress).where(and(eq(userProgress.userId, userId), eq(userProgress.subject, subject)));
    return progress;
  }

  async getUserProgressByUser(userId: string): Promise<UserProgress[]> {
    return await db.select().from(userProgress).where(eq(userProgress.userId, userId));
  }

  async createUserProgress(progress: InsertUserProgress): Promise<UserProgress> {
    const [newProgress] = await db.insert(userProgress).values(progress).returning();
    return newProgress;
  }

  async updateUserProgress(id: string, updates: Partial<InsertUserProgress>): Promise<UserProgress | undefined> {
    const [updated] = await db.update(userProgress).set({ ...updates, updatedAt: new Date() }).where(eq(userProgress.id, id)).returning();
    return updated;
  }

  // Code snippet operations
  async getCodeSnippet(id: string): Promise<CodeSnippet | undefined> {
    const [snippet] = await db.select().from(codeSnippets).where(eq(codeSnippets.id, id));
    return snippet;
  }

  async getCodeSnippetsByUser(userId: string): Promise<CodeSnippet[]> {
    return await db.select().from(codeSnippets).where(eq(codeSnippets.userId, userId));
  }

  async createCodeSnippet(snippet: InsertCodeSnippet): Promise<CodeSnippet> {
    const [newSnippet] = await db.insert(codeSnippets).values(snippet).returning();
    return newSnippet;
  }

  async updateCodeSnippet(id: string, updates: Partial<InsertCodeSnippet>): Promise<CodeSnippet | undefined> {
    const [updated] = await db.update(codeSnippets).set({ ...updates, updatedAt: new Date() }).where(eq(codeSnippets.id, id)).returning();
    return updated;
  }

  // Exam result operations
  async getExamResult(id: string): Promise<ExamResult | undefined> {
    const [result] = await db.select().from(examResults).where(eq(examResults.id, id));
    return result;
  }

  async getExamResultsByUser(userId: string): Promise<ExamResult[]> {
    return await db.select().from(examResults).where(eq(examResults.userId, userId)).orderBy(desc(examResults.createdAt));
  }

  async createExamResult(result: InsertExamResult): Promise<ExamResult> {
    const [newResult] = await db.insert(examResults).values(result).returning();
    return newResult;
  }

  // Generated website operations
  async getGeneratedWebsite(id: string): Promise<GeneratedWebsite | undefined> {
    const [website] = await db.select().from(generatedWebsites).where(eq(generatedWebsites.id, id));
    return website;
  }
  async getGeneratedWebsitesByUser(userId: string): Promise<GeneratedWebsite[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb.from('generated_websites').select('*').eq('user_id', userId).order('created_at', { ascending: false });
        if (!error && data) return data as any;
        console.error("getGeneratedWebsitesByUser supabase error:", error);
      } catch (e) { console.error("getGeneratedWebsitesByUser error:", e); }
    }
    return [];
  }

  async createGeneratedWebsite(website: InsertGeneratedWebsite): Promise<GeneratedWebsite> {
    const [newWebsite] = await db.insert(generatedWebsites).values(website).returning();
    return newWebsite;
  }

  async updateGeneratedWebsite(id: string, updates: Partial<InsertGeneratedWebsite>): Promise<GeneratedWebsite | undefined> {
    const [updated] = await db.update(generatedWebsites).set({ ...updates, updatedAt: new Date() }).where(eq(generatedWebsites.id, id)).returning();
    return updated;
  }

  async deleteGeneratedWebsite(id: string): Promise<void> {
    await db.delete(generatedWebsites).where(eq(generatedWebsites.id, id));
  }

  async toggleFavoriteWebsite(id: string, isFavorite: boolean): Promise<GeneratedWebsite | undefined> {
    const [updated] = await db.update(generatedWebsites).set({ isFavorite, updatedAt: new Date() }).where(eq(generatedWebsites.id, id)).returning();
    return updated;
  }

  async incrementViewCount(id: string): Promise<GeneratedWebsite | undefined> {
    const website = await this.getGeneratedWebsite(id);
    if (!website) return undefined;
    const [updated] = await db.update(generatedWebsites).set({ viewCount: (website.viewCount || 0) + 1, updatedAt: new Date() }).where(eq(generatedWebsites.id, id)).returning();
    return updated;
  }

  // Learning history operations
  async createLearningHistory(history: InsertLearningHistory): Promise<LearningHistory> {
    const [newHistory] = await db.insert(learningHistory).values(history).returning();
    return newHistory;
  }

  async getLearningHistoryByUser(userId: string, limit?: number): Promise<LearningHistory[]> {
    const query = db.select().from(learningHistory).where(eq(learningHistory.userId, userId)).orderBy(desc(learningHistory.createdAt));
    if (limit) return await query.limit(limit);
    return await query;
  }

  async getLearningHistoryBySubject(userId: string, subject: string): Promise<LearningHistory[]> {
    return await db.select().from(learningHistory).where(and(eq(learningHistory.userId, userId), eq(learningHistory.subject, subject))).orderBy(desc(learningHistory.createdAt));
  }

  // Generated image operations
  async createGeneratedImage(image: InsertGeneratedImage): Promise<GeneratedImage> {
    const now = new Date().toISOString();
    const row: Record<string, any> = {
      id: (image as any).id || nanoid(),
      user_id: image.userId,
      prompt: image.prompt,
      image_url: image.imageUrl,
      related_topic: (image as any).relatedTopic || null,
      tags: (image as any).tags || null,
      provider: (image as any).provider || null,
      created_at: now,
    };
    if (supabaseDb) {
      let { data, error } = await supabaseDb.from('generated_images').insert(row).select().single();
      if (error && /column .*provider.* does not exist/i.test(error.message || "")) {
        // The `provider` column requires a one-time migration (see the
        // comment on generatedImages in shared/schema.ts for the SQL) — if
        // it hasn't been run yet, don't let that break image saving
        // entirely. Retry once without it.
        console.warn("generated_images.provider column missing — insert retried without it. Run the ALTER TABLE from shared/schema.ts to enable it.");
        const { provider, ...rowWithoutProvider } = row;
        ({ data, error } = await supabaseDb.from('generated_images').insert(rowWithoutProvider).select().single());
      }
      if (error) { console.error('createGeneratedImage error:', error); throw new Error(`Failed to save generated image: ${error.message}`); }
      return { id: data.id, userId: data.user_id, prompt: data.prompt, imageUrl: data.image_url, relatedTopic: data.related_topic, tags: data.tags, provider: data.provider, createdAt: data.created_at } as GeneratedImage;
    }
    return { id: row.id, userId: image.userId, prompt: image.prompt, imageUrl: image.imageUrl, relatedTopic: (image as any).relatedTopic || null, tags: (image as any).tags || null, provider: (image as any).provider || null, createdAt: new Date() } as unknown as GeneratedImage;
  }

  async getGeneratedImagesByUser(userId: string): Promise<GeneratedImage[]> {
    if (!supabaseDb) return [];
    const { data, error } = await supabaseDb.from('generated_images').select('*').eq('user_id', userId).order('created_at', { ascending: false });
    if (error) { console.error('getGeneratedImagesByUser error:', error); return []; }
    return (data || []).map((d: any) => ({ id: d.id, userId: d.user_id, prompt: d.prompt, imageUrl: d.image_url, relatedTopic: d.related_topic, tags: d.tags, createdAt: d.created_at })) as GeneratedImage[];
  }

  async getGeneratedImagesByTopic(userId: string, topic: string): Promise<GeneratedImage[]> {
    if (!supabaseDb) return [];
    const { data, error } = await supabaseDb.from('generated_images').select('*').eq('user_id', userId).eq('related_topic', topic).order('created_at', { ascending: false });
    if (error) { console.error('getGeneratedImagesByTopic error:', error); return []; }
    return (data || []).map((d: any) => ({ id: d.id, userId: d.user_id, prompt: d.prompt, imageUrl: d.image_url, relatedTopic: d.related_topic, tags: d.tags, createdAt: d.created_at })) as GeneratedImage[];
  }

  async deleteGeneratedImage(userId: string, imageId: string): Promise<void> {
    await db.delete(generatedImages).where(and(eq(generatedImages.userId, userId), eq(generatedImages.id, imageId)));
  }

  // Topic explanation operations
  async createTopicExplanation(explanation: InsertTopicExplanation): Promise<TopicExplanation> {
    const [newExplanation] = await db.insert(topicExplanations).values(explanation).returning();
    return newExplanation;
  }

  async getTopicExplanation(userId: string, subject: string, topic: string): Promise<TopicExplanation | undefined> {
    const [explanation] = await db.select().from(topicExplanations).where(and(eq(topicExplanations.userId, userId), eq(topicExplanations.subject, subject), eq(topicExplanations.topic, topic)));
    return explanation;
  }

  async getTopicExplanationsByUser(userId: string): Promise<TopicExplanation[]> {
    return await db.select().from(topicExplanations).where(eq(topicExplanations.userId, userId)).orderBy(desc(topicExplanations.createdAt));
  }

  // Notification operations
  async createNotification(notification: InsertNotification): Promise<Notification> {
    const [newNotification] = await db.insert(notifications).values(notification).returning();
    return newNotification;
  }

  async getNotificationsByUser(userId: string, limit: number = 50): Promise<Notification[]> {
    return await db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)).limit(limit);
  }

  async getNotification(id: string): Promise<Notification | undefined> {
    const [notification] = await db.select().from(notifications).where(eq(notifications.id, id));
    return notification;
  }

  async markNotificationAsRead(id: string): Promise<Notification | undefined> {
    const [notification] = await db.update(notifications).set({ read: true }).where(eq(notifications.id, id)).returning();
    return notification;
  }

  async deleteNotification(id: string): Promise<void> {
    await db.delete(notifications).where(eq(notifications.id, id));
  }

  // LIVE AI operations
  async createVoiceConversation(conversation: InsertVoiceConversation): Promise<VoiceConversation> {
    // The Drizzle-compatible db object is a mock in this deployment. Use the
    // existing server-only Supabase client so the inserted row and UUID are real.
    if (!supabaseDb) throw new Error("Supabase storage is unavailable; voice session was not created.");
    const { data, error } = await supabaseDb
      .from("voice_conversations")
      .insert({
        user_id: conversation.userId,
        subject: conversation.subject ?? null,
        initial_prompt: conversation.initialPrompt ?? null,
        turn_count: conversation.turnCount ?? 0,
        audio_segments: conversation.audioSegments ?? null,
        current_phase: conversation.currentPhase ?? null,
        last_activity_at: conversation.lastActivityAt ?? null,
        is_active: conversation.isActive ?? false,
      })
      .select("*")
      .single();
    if (error || !data) {
      console.error("[storage] createVoiceConversation failed:", error?.message || "No row returned");
      throw new Error("Supabase could not create the Live AI voice session.");
    }
    return {
      id: data.id,
      userId: data.user_id,
      subject: data.subject,
      initialPrompt: data.initial_prompt,
      turnCount: data.turn_count,
      audioSegments: data.audio_segments,
      currentPhase: data.current_phase,
      lastActivityAt: data.last_activity_at ? new Date(data.last_activity_at) : null,
      isActive: data.is_active,
      createdAt: new Date(data.created_at),
      updatedAt: new Date(data.updated_at),
    } as VoiceConversation;
  }

  async getVoiceConversationsByUser(userId: string): Promise<VoiceConversation[]> {
    if (!supabaseDb) throw new Error("Supabase storage is unavailable.");
    const { data, error } = await supabaseDb
      .from("voice_conversations")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Could not load Live AI voice sessions.");
    return (data || []).map((row: any) => ({
      id: row.id,
      userId: row.user_id,
      subject: row.subject,
      initialPrompt: row.initial_prompt,
      turnCount: row.turn_count,
      audioSegments: row.audio_segments,
      currentPhase: row.current_phase,
      lastActivityAt: row.last_activity_at ? new Date(row.last_activity_at) : null,
      isActive: row.is_active,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    })) as VoiceConversation[];
  }

  async createDocumentUpload(doc: InsertDocumentUpload): Promise<DocumentUpload> {
    const [newDoc] = await db.insert(documentUploads).values(doc).returning();
    return newDoc;
  }

  async updateDocumentUpload(id: string, updates: Partial<DocumentUpload>): Promise<DocumentUpload | undefined> {
    const [updated] = await db.update(documentUploads).set(updates).where(eq(documentUploads.id, id)).returning();
    return updated;
  }

  async getDocumentUploadsByUser(userId: string): Promise<DocumentUpload[]> {
    return await db.select().from(documentUploads).where(eq(documentUploads.userId, userId)).orderBy(desc(documentUploads.createdAt));
  }

  async createLiveAiFeature(feature: InsertLiveAiFeature): Promise<LiveAiFeature> {
    const [newFeature] = await db.insert(liveAiFeatures).values(feature).returning();
    return newFeature;
  }

  async getLiveAiFeaturesByUser(userId: string): Promise<LiveAiFeature[]> {
    return await db.select().from(liveAiFeatures).where(eq(liveAiFeatures.userId, userId)).orderBy(desc(liveAiFeatures.createdAt));
  }

  // CBT Mode operations
  async getCbtExam(id: string): Promise<CbtExam | undefined> {
    const [exam] = await db.select().from(cbtExams).where(eq(cbtExams.id, id));
    return exam;
  }

  async getAllCbtExams(): Promise<CbtExam[]> {
    return await db.select().from(cbtExams);
  }

  async createCbtExam(exam: InsertCbtExam): Promise<CbtExam> {
    const [newExam] = await db.insert(cbtExams).values(exam).returning();
    return newExam;
  }

  async getCbtQuestions(examId: string): Promise<CbtQuestion[]> {
    return await db.select().from(cbtQuestions).where(eq(cbtQuestions.examId, examId));
  }

  async createCbtSession(session: InsertCbtSession): Promise<CbtSession> {
    const [newSession] = await db.insert(cbtSessions).values(session).returning();
    return newSession;
  }

  async getCbtSession(id: string): Promise<CbtSession | undefined> {
    const [session] = await db.select().from(cbtSessions).where(eq(cbtSessions.id, id));
    return session;
  }

  async getCbtSessionsByUser(userId: string): Promise<CbtSession[]> {
    return await db.select().from(cbtSessions).where(eq(cbtSessions.userId, userId)).orderBy(desc(cbtSessions.startedAt));
  }

  async updateCbtSession(id: string, updates: Partial<InsertCbtSession>): Promise<CbtSession | undefined> {
    const [updated] = await db.update(cbtSessions).set(updates).where(eq(cbtSessions.id, id)).returning();
    return updated;
  }

  async createCbtAnswer(answer: InsertCbtAnswer): Promise<CbtAnswer> {
    const [newAnswer] = await db.insert(cbtAnswers).values(answer).returning();
    return newAnswer;
  }

  async getCbtAnswersBySession(sessionId: string): Promise<CbtAnswer[]> {
    return await db.select().from(cbtAnswers).where(eq(cbtAnswers.sessionId, sessionId));
  }

  // CBT Exam History operations
  async createCbtExamHistory(exam: any): Promise<any> {
    const [newExam] = await db.insert(cbtExamHistory).values(exam).returning();
    return newExam;
  }

  async getCbtExamHistoryByUser(userId: string): Promise<any[]> {
    return await db.select().from(cbtExamHistory).where(eq(cbtExamHistory.userId, userId)).orderBy(desc(cbtExamHistory.createdAt));
  }

  async deleteCbtExamHistory(id: string): Promise<void> {
    await db.delete(cbtExamHistory).where(eq(cbtExamHistory.id, id));
  }

  // CBT Analytics operations
  async updateCbtAnalytics(userId: string, topic: string, isStrong: boolean): Promise<any> {
    const existing = await db.select().from(cbtAnalytics).where(and(eq(cbtAnalytics.userId, userId), eq(cbtAnalytics.topic, topic)));
    if (existing.length > 0) {
      const [updated] = await db.update(cbtAnalytics).set({ isStrong, updatedAt: new Date() }).where(and(eq(cbtAnalytics.userId, userId), eq(cbtAnalytics.topic, topic))).returning();
      return updated;
    } else {
      const [newAnalytics] = await db.insert(cbtAnalytics).values({ userId, topic, isStrong }).returning();
      return newAnalytics;
    }
  }

  async getCbtAnalyticsByUser(userId: string): Promise<any> {
    return await db.select().from(cbtAnalytics).where(eq(cbtAnalytics.userId, userId));
  }

  // CBT Question operations
  async createCbtQuestion(question: any): Promise<any> {
    const [newQuestion] = await db.insert(cbtQuestions).values(question).returning();
    return newQuestion;
  }

  async createCbtQuestionLicensing(licensing: any): Promise<any> {
    const [newLicensing] = await db.insert(cbtQuestionLicensing).values(licensing).returning();
    return newLicensing;
  }

  async getCbtQuestionLicensing(questionId: string): Promise<any> {
    const [licensing] = await db.select().from(cbtQuestionLicensing).where(eq(cbtQuestionLicensing.questionId, questionId));
    return licensing;
  }

  // Recording operations
  async createRecording(recording: InsertRecording): Promise<Recording> {
    const row = {
      id: (recording as any).id || nanoid(),
      user_id: recording.userId,
      session_id: (recording as any).sessionId || null,
      title: recording.title,
      audio_data: recording.audioData,
      transcript: recording.transcript,
      duration: recording.duration,
      created_at: new Date().toISOString(),
    };
    if (supabaseDb) {
      const { data, error } = await supabaseDb.from('recordings').insert(row).select().single();
      if (error) { console.error('createRecording error:', error); throw new Error(`Failed to save recording: ${error.message}`); }
      return { id: data.id, userId: data.user_id, sessionId: data.session_id, title: data.title, audioData: data.audio_data, transcript: data.transcript, duration: data.duration, createdAt: data.created_at } as Recording;
    }
    return { ...row, userId: row.user_id, sessionId: row.session_id, audioData: row.audio_data, createdAt: new Date() } as unknown as Recording;
  }

  async getRecordingsByUser(userId: string): Promise<Recording[]> {
    if (!supabaseDb) return [];
    const { data, error } = await supabaseDb.from('recordings').select('*').eq('user_id', userId).order('created_at', { ascending: false });
    if (error) { console.error('getRecordingsByUser error:', error); return []; }
    return (data || []).map((d: any) => ({ id: d.id, userId: d.user_id, sessionId: d.session_id, title: d.title, audioData: d.audio_data, transcript: d.transcript, duration: d.duration, createdAt: d.created_at })) as Recording[];
  }

  async deleteRecording(id: string): Promise<void> {
    if (supabaseDb) {
      const { error } = await supabaseDb.from('recordings').delete().eq('id', id);
      if (error) console.error('deleteRecording error:', error);
    }
  }

  // Generated Lesson operations
  async createGeneratedLesson(lesson: InsertGeneratedLesson): Promise<GeneratedLesson> {
    const [newLesson] = await db.insert(generatedLessons).values(lesson).returning();
    return newLesson;
  }

  async getGeneratedLessonsByUser(userId: string): Promise<GeneratedLesson[]> {
    return await db.select().from(generatedLessons).where(eq(generatedLessons.userId, userId)).orderBy(desc(generatedLessons.createdAt));
  }

  async deleteGeneratedLesson(id: string): Promise<void> {
    await db.delete(generatedLessons).where(eq(generatedLessons.id, id));
  }

  // ─── KNOWLEDGE BASE OPERATIONS ─────────────────────────────────────────────
  
  async getKBFolders(userId: string): Promise<any[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('kb_folders')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });
        if (!error && data) {
          // Compute real storage usage + file counts from the actual files table,
          // instead of trusting a stored counter that never got updated.
          const { data: allFiles } = await supabaseDb
            .from('kb_files')
            .select('folder_id, file_size')
            .in('folder_id', data.map((f: any) => f.id));
          const usageByFolder: Record<string, { size: number; count: number }> = {};
          (allFiles || []).forEach((f: any) => {
            if (!usageByFolder[f.folder_id]) usageByFolder[f.folder_id] = { size: 0, count: 0 };
            usageByFolder[f.folder_id].size += f.file_size || 0;
            usageByFolder[f.folder_id].count += 1;
          });
          return data.map((folder: any) => ({
            ...folder,
            storage_used: usageByFolder[folder.id]?.size || 0,
            file_count: usageByFolder[folder.id]?.count || 0,
          }));
        }
      } catch (e) {
        console.error("getKBFolders error:", e);
      }
    }
    return [];
  }

  async getKBFolder(id: string): Promise<any> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('kb_folders')
          .select('*')
          .eq('id', id)
          .single();
        if (!error && data) return data;
      } catch (e) {
        console.error("getKBFolder error:", e);
      }
    }
    return null;
  }

  async getKBFolderByShareCode(code: string): Promise<any> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('kb_folders')
          .select('*')
          .eq('share_code', code)
          .single();
        if (!error && data) return data;
      } catch (e) {
        console.error("getKBFolderByShareCode error:", e);
      }
    }
    return null;
  }

  async createKBFolder(folder: any): Promise<any> {
    const id = nanoid();
    const now = new Date().toISOString();
    const folderData = {
      id,
      user_id: folder.user_id,
      name: folder.name,
      description: folder.description || null,
      storage_used: 0,
      storage_limit: folder.storage_limit || 104857600,
      credits_allocated: folder.credits_allocated || 10,
      credits_used: 0,
      is_archived: false,
      created_at: now,
      updated_at: now,
    };

    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('kb_folders')
          .insert(folderData)
          .select()
          .single();
        if (!error && data) return data;
        console.error("createKBFolder error:", error);
      } catch (e) {
        console.error("createKBFolder error:", e);
      }
    }
    return folderData;
  }

  async updateKBFolder(id: string, updates: any): Promise<any> {
    if (supabaseDb) {
      try {
        const updateData = { ...updates, updated_at: new Date().toISOString() };
        const { data, error } = await supabaseDb
          .from('kb_folders')
          .update(updateData)
          .eq('id', id)
          .select()
          .single();
        if (!error && data) return data;
        console.error("updateKBFolder error:", error);
      } catch (e) {
        console.error("updateKBFolder error:", e);
      }
    }
    return null;
  }

  async deleteKBFolder(id: string): Promise<void> {
    if (supabaseDb) {
      try {
        await supabaseDb.from('kb_files').delete().eq('folder_id', id);
        await supabaseDb.from('kb_folders').delete().eq('id', id);
      } catch (e) {
        console.error("deleteKBFolder error:", e);
      }
    }
  }

  async getKBFiles(folderId: string): Promise<any[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('kb_files')
          .select('*')
          .eq('folder_id', folderId)
          .order('created_at', { ascending: false });
        if (!error && data) return data;
      } catch (e) {
        console.error("getKBFiles error:", e);
      }
    }
    return [];
  }

  async getKBFile(id: string): Promise<any> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('kb_files')
          .select('*')
          .eq('id', id)
          .single();
        if (!error && data) return data;
      } catch (e) {
        console.error("getKBFile error:", e);
      }
    }
    return null;
  }

  async createKBFile(file: any): Promise<any> {
    const id = nanoid();
    const now = new Date().toISOString();
    const fileData = {
      id,
      folder_id: file.folder_id,
      name: file.name,
      file_type: file.file_type || 'unknown',
      source_type: file.source_type || 'upload',
      external_id: file.external_id || null,
      file_size: file.file_size || 0,
      extracted_text: file.extracted_text || null,
      full_text_url: file.full_text_url || null,
      mime_type: file.mime_type || null,
      processed: file.processed || false,
      created_at: now,
      updated_at: now,
    };

    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('kb_files')
          .insert(fileData)
          .select()
          .single();
        if (!error && data) return data;
        console.error("createKBFile error:", error);
      } catch (e) {
        console.error("createKBFile error:", e);
      }
    }
    return fileData;
  }

  async updateKBFile(id: string, updates: any): Promise<any> {
    if (supabaseDb) {
      try {
        const updateData: any = { updated_at: new Date().toISOString() };
        if (updates.name !== undefined) updateData.name = updates.name;
        if (updates.extracted_text !== undefined) updateData.extracted_text = updates.extracted_text;
        if (updates.file_size !== undefined) updateData.file_size = updates.file_size;
        if (updates.file_type !== undefined) updateData.file_type = updates.file_type;
        if (updates.mime_type !== undefined) updateData.mime_type = updates.mime_type;
        const { data, error } = await supabaseDb
          .from("kb_files")
          .update(updateData)
          .eq("id", id)
          .select()
          .single();
        if (!error && data) return data;
        console.error("updateKBFile error:", error);
      } catch (e) {
        console.error("updateKBFile error:", e);
      }
    }
    return null;
  }

  async deleteKBFile(id: string): Promise<void> {
    if (supabaseDb) {
      try {
        await supabaseDb.from('kb_files').delete().eq('id', id);
      } catch (e) {
        console.error("deleteKBFile error:", e);
      }
    }
  }

  async getKBFolderCredits(folderId: string): Promise<any> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('kb_folders')
          .select('credits_allocated, credits_used')
          .eq('id', folderId)
          .single();
        if (!error && data) {
          return {
            balance: data.credits_allocated - data.credits_used,
            allocated: data.credits_allocated,
            used: data.credits_used,
          };
        }
      } catch (e) {
        console.error("getKBFolderCredits error:", e);
      }
    }
    return { balance: 0, allocated: 0, used: 0 };
  }

  async deductKBCredits(folderId: string, amount: number, description: string): Promise<number> {
    if (supabaseDb) {
      try {
        const folder = await this.getKBFolder(folderId);
        if (!folder) return 0;

        const newUsed = (folder.credits_used || 0) + amount;
        const { data, error } = await supabaseDb
          .from('kb_folders')
          .update({ credits_used: newUsed, updated_at: new Date().toISOString() })
          .eq('id', folderId)
          .select()
          .single();
        
        if (!error && data) {
          await this.createKBCreditTransaction({
            folder_id: folderId,
            user_id: folder.user_id,
            amount: -amount,
            type: 'used',
            description: description || `Deducted ${amount} credits`,
            balance_after: data.credits_allocated - data.credits_used,
          });
          return data.credits_allocated - data.credits_used;
        }
      } catch (e) {
        console.error("deductKBCredits error:", e);
      }
    }
    return 0;
  }

  async addKBCredits(folderId: string, amount: number, description: string): Promise<number> {
    if (supabaseDb) {
      try {
        const folder = await this.getKBFolder(folderId);
        if (!folder) return 0;

        const newAllocated = (folder.credits_allocated || 0) + amount;
        const { data, error } = await supabaseDb
          .from('kb_folders')
          .update({ credits_allocated: newAllocated, updated_at: new Date().toISOString() })
          .eq('id', folderId)
          .select()
          .single();
        
        if (!error && data) {
          await this.createKBCreditTransaction({
            folder_id: folderId,
            user_id: folder.user_id,
            amount: amount,
            type: 'topup',
            description: description || `Added ${amount} credits`,
            balance_after: data.credits_allocated - data.credits_used,
          });
          return data.credits_allocated - data.credits_used;
        }
      } catch (e) {
        console.error("addKBCredits error:", e);
      }
    }
    return 0;
  }

  async createKBCreditTransaction(tx: any): Promise<any> {
    const id = nanoid();
    const now = new Date().toISOString();
    const txData = {
      id,
      folder_id: tx.folder_id,
      user_id: tx.user_id,
      amount: tx.amount,
      type: tx.type,
      description: tx.description || null,
      balance_after: tx.balance_after || 0,
      created_at: now,
    };

    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('kb_credit_transactions')
          .insert(txData)
          .select()
          .single();
        if (!error && data) return data;
      } catch (e) {
        console.error("createKBCreditTransaction error:", e);
      }
    }
    return txData;
  }

  async getKBCreditTransactions(folderId: string): Promise<any[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('kb_credit_transactions')
          .select('*')
          .eq('folder_id', folderId)
          .order('created_at', { ascending: false });
        if (!error && data) return data;
      } catch (e) {
        console.error("getKBCreditTransactions error:", e);
      }
    }
    return [];
  }

  async createKBShareLog(log: any): Promise<any> {
    const id = nanoid();
    const now = new Date().toISOString();
    const logData = {
      id,
      folder_id: log.folder_id,
      shared_by: log.shared_by,
      shared_to: log.shared_to || null,
      share_method: log.share_method || 'link',
      created_at: now,
    };

    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('kb_share_logs')
          .insert(logData)
          .select()
          .single();
        if (!error && data) return data;
      } catch (e) {
        console.error("createKBShareLog error:", e);
      }
    }
    return logData;
  }

  async getGuideProgress(userId: string, feature: string): Promise<any> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('guide_progress')
          .select('*')
          .eq('user_id', userId)
          .eq('feature', feature)
          .single();
        if (!error && data) return data;
      } catch (e) {
        if ((e as any)?.code !== 'PGRST116') {
          console.error("getGuideProgress error:", e);
        }
      }
    }
    return null;
  }

  async updateGuideProgress(userId: string, feature: string, step: number, completed: boolean): Promise<any> {
    const now = new Date().toISOString();
    
    if (supabaseDb) {
      try {
        const existing = await this.getGuideProgress(userId, feature);
        
        if (existing) {
          const { data, error } = await supabaseDb
            .from('guide_progress')
            .update({
              current_step: step,
              completed: completed,
              last_seen: now,
            })
            .eq('id', existing.id)
            .select()
            .single();
          if (!error && data) return data;
        } else {
          const id = nanoid();
          const { data, error } = await supabaseDb
            .from('guide_progress')
            .insert({
              id,
              user_id: userId,
              feature: feature,
              current_step: step,
              completed: completed,
              last_seen: now,
              created_at: now,
            })
            .select()
            .single();
          if (!error && data) return data;
        }
      } catch (e) {
        console.error("updateGuideProgress error:", e);
      }
    }
    return null;
  }

  // ─── WEBSITE BUILDER OPERATIONS ──────────────────────────────────────────

  async getAppProjects(userId: string): Promise<any[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('app_projects')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });
        if (!error && data) {
          return data.map((p: any) => ({ ...p, is_favorite: false }));
        }
      } catch (e) {
        console.error("getAppProjects error:", e);
      }
    }
    return [];
  }

  async getAppProject(id: string): Promise<any> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('app_projects')
          .select('*')
          .eq('id', id)
          .single();
        if (!error && data) return data;
      } catch (e) {
        console.error("getAppProject error:", e);
      }
    }
    return null;
  }

  async createAppProject(project: any): Promise<any> {
    const id = nanoid();
    const now = new Date().toISOString();
    const row = {
      id,
      user_id: project.user_id,
      title: project.title || "Untitled",
      description: project.description || null,
      html_code: project.html_code || '',
      css_code: project.css_code || '',
      js_code: project.js_code || '',
      framework: project.framework || 'html-css-js',
      is_template: project.is_template || false,
      is_published: project.is_published || false,
      view_count: 0,
      favorite_count: 0,
      created_at: now,
      updated_at: now,
    };

    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('app_projects')
          .insert(row)
          .select()
          .single();
        if (!error && data) return data;
        console.error("createAppProject error:", error);
      } catch (e) {
        console.error("createAppProject error:", e);
      }
    }
    return row;
  }

  async updateAppProject(id: string, updates: any): Promise<any> {
    if (supabaseDb) {
      try {
        const updateData = { ...updates, updated_at: new Date().toISOString() };
        const { data, error } = await supabaseDb
          .from('app_projects')
          .update(updateData)
          .eq('id', id)
          .select()
          .single();
        if (!error && data) return data;
        console.error("updateAppProject error:", error);
      } catch (e) {
        console.error("updateAppProject error:", e);
      }
    }
    return null;
  }

  async deleteAppProject(id: string): Promise<void> {
    if (supabaseDb) {
      try {
        await supabaseDb.from('app_projects').delete().eq('id', id);
      } catch (e) {
        console.error("deleteAppProject error:", e);
      }
    }
  }

  async getFavoriteAppProjects(userId: string): Promise<any[]> {
    if (!userId.trim()) return [];
    // The current app_projects schema has no per-user favorites relation yet.
    return [];
  }

  async getTemplates(category?: string): Promise<any[]> {
    if (supabaseDb) {
      try {
        let query = supabaseDb
          .from('templates')
          .select('*, users!creator_id(first_name, last_name, email)')
          .eq('is_public', true);
        if (category && category !== 'all') {
          query = query.eq('category', category);
        }
        const { data, error } = await query.order('uses_count', { ascending: false });
        if (!error && data) return data;
      } catch (e) {
        console.error("getTemplates error:", e);
      }
    }
    return [];
  }

  async createTemplate(template: any): Promise<any> {
    const id = nanoid();
    const now = new Date().toISOString();
    const row = {
      id,
      creator_id: template.creator_id,
      title: template.title,
      description: template.description || null,
      category: template.category || 'general',
      html_code: template.html_code || '',
      css_code: template.css_code || '',
      js_code: template.js_code || '',
      preview_image_url: template.preview_image_url || null,
      is_public: template.is_public || false,
      uses_count: 0,
      earned_credits: 0,
      created_at: now,
      updated_at: now,
    };

    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('templates')
          .insert(row)
          .select()
          .single();
        if (!error && data) return data;
        console.error("createTemplate error:", error);
      } catch (e) {
        console.error("createTemplate error:", e);
      }
    }
    return row;
  }

  async createDeployment(deployment: any): Promise<any> {
    const id = nanoid();
    const now = new Date().toISOString();
    const row = {
      id,
      project_id: deployment.project_id,
      platform: deployment.platform || 'vercel',
      url: deployment.url || null,
      status: deployment.status || 'pending',
      error_message: deployment.error_message || null,
      created_at: now,
      updated_at: now,
    };

    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('deployments')
          .insert(row)
          .select()
          .single();
        if (!error && data) return data;
        console.error("createDeployment error:", error);
      } catch (e) {
        console.error("createDeployment error:", e);
      }
    }
    return row;
  }

  async getDeployments(projectId: string): Promise<any[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('deployments')
          .select('*')
          .eq('project_id', projectId)
          .order('created_at', { ascending: false });
        if (!error && data) return data;
      } catch (e) {
        console.error("getDeployments error:", e);
      }
    }
    return [];
  }

  // ─── Project workspace operations (in-memory cache) ────────────────────────
  private projectCache = new Map<string, any>();
  private projectFileCache = new Map<string, any>();
  private projectTaskCache = new Map<string, any>();
  private projectIdCounter = 0;

  async getProjectsByUser(userId: string): Promise<any[]> {
    return Array.from(this.projectCache.values()).filter((p: any) => p.userId === userId);
  }

  async createProject(project: any): Promise<any> {
    const id = `proj_${++this.projectIdCounter}_${Date.now()}`;
    const fullProject = { id, ...project, createdAt: new Date(), updatedAt: new Date() };
    this.projectCache.set(id, fullProject);
    return fullProject;
  }

  async updateProject(id: string, updates: any): Promise<any> {
    const project = this.projectCache.get(id);
    if (project) {
      const updated = { ...project, ...updates, updatedAt: new Date() };
      this.projectCache.set(id, updated);
      return updated;
    }
    return undefined;
  }

  async deleteProject(id: string): Promise<void> {
    this.projectCache.delete(id);
  }

  async getFilesByProject(projectId: string): Promise<any[]> {
    return Array.from(this.projectFileCache.values()).filter((f: any) => f.projectId === projectId);
  }

  async createFile(file: any): Promise<any> {
    const id = `file_${++this.projectIdCounter}_${Date.now()}`;
    const fullFile = { id, ...file, createdAt: new Date() };
    this.projectFileCache.set(id, fullFile);
    return fullFile;
  }

  async deleteFile(id: string): Promise<void> {
    this.projectFileCache.delete(id);
  }

  async getTasksByProject(projectId: string): Promise<any[]> {
    return Array.from(this.projectTaskCache.values()).filter((t: any) => t.projectId === projectId);
  }

  async createTask(task: any): Promise<any> {
    const id = `task_${++this.projectIdCounter}_${Date.now()}`;
    const fullTask = { id, ...task, createdAt: new Date() };
    this.projectTaskCache.set(id, fullTask);
    return fullTask;
  }

  async updateTask(id: string, updates: any): Promise<any> {
    const task = this.projectTaskCache.get(id);
    if (task) {
      const updated = { ...task, ...updates, updatedAt: new Date() };
      this.projectTaskCache.set(id, updated);
      return updated;
    }
    return undefined;
  }

  async deleteTask(id: string): Promise<void> {
    this.projectTaskCache.delete(id);
  }

  // ─── NEW: INTEGRATION METHOD IMPLEMENTATIONS ──────────────────────────────
  // These are the default (in-memory) implementations, used as a fallback.
  // They are overridden in SupabaseStorage for persistent storage.

  private integrationTokens: IntegrationToken[] = [];
  private syncedFiles: SyncedFile[] = [];

  async getIntegrationToken(userId: string, provider: 'google' | 'github'): Promise<IntegrationToken | null> {
    const token = this.integrationTokens.find(
      t => t.userId === userId && t.provider === provider
    );
    return token || null;
  }

  async saveIntegrationToken(token: IntegrationToken): Promise<IntegrationToken> {
    this.integrationTokens = this.integrationTokens.filter(
      t => !(t.userId === token.userId && t.provider === token.provider)
    );
    this.integrationTokens.push(token);
    return token;
  }

  async deleteIntegrationToken(userId: string, provider: 'google' | 'github'): Promise<void> {
    this.integrationTokens = this.integrationTokens.filter(
      t => !(t.userId === userId && t.provider === provider)
    );
  }

  async getSyncedFiles(userId: string, sourceType?: string): Promise<SyncedFile[]> {
    let files = this.syncedFiles.filter(f => f.userId === userId);
    if (sourceType) {
      files = files.filter(f => f.sourceType === sourceType);
    }
    return files;
  }

  async saveSyncedFile(file: SyncedFile): Promise<SyncedFile> {
    this.syncedFiles = this.syncedFiles.filter(
      f => !(f.userId === file.userId && f.externalId === file.externalId && f.sourceType === file.sourceType)
    );
    this.syncedFiles.push(file);
    return file;
  }

  async getSyncedFileByExternalId(userId: string, externalId: string): Promise<SyncedFile | null> {
    const file = this.syncedFiles.find(
      f => f.userId === userId && f.externalId === externalId
    );
    return file || null;
  }

  async deleteSyncedFile(id: string): Promise<void> {
    this.syncedFiles = this.syncedFiles.filter(f => f.id !== id);
  }
}

// ─── Supabase-backed Storage ──────────────────────────────────────────────────
class SupabaseStorage extends DatabaseStorage {
  // ── Users ───────────────────────────────────────────────────────────────────
  async getUsers(): Promise<User[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb.from('users').select('*').order('created_at', { ascending: false });
        if (!error && data) return data.map(mapSupabaseUser);
      } catch (e) {}
    }
    return super.getUsers();
  }

  async getUser(id: string): Promise<User | undefined> {
    const STORAGE_ADMIN_EMAIL = "felixahuruonye@gmail.com";
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb.from('users').select('*').eq('id', id).single();
        if (!error && data) {
          const mapped = mapSupabaseUser(data);
          if (mapped?.email === STORAGE_ADMIN_EMAIL) {
            (mapped as any).subscriptionTier = 'pro';
          } else if (
            (mapped as any)?.subscriptionTier &&
            (mapped as any).subscriptionTier !== 'free' &&
            (mapped as any).subscriptionExpiresAt &&
            new Date((mapped as any).subscriptionExpiresAt) < new Date()
          ) {
            // No cron job exists to auto-downgrade expired subscriptions — this
            // was a real gap where a tier could stay "pro"/"premium" forever
            // past its paid period. Enforce it here instead: self-healing on
            // the very next read after expiry, no scheduled job needed.
            (mapped as any).subscriptionTier = 'free';
            this.updateUser(id, { subscriptionTier: 'free', subscriptionExpiresAt: null }).catch(() => {});
          }
          return mapped;
        }
      } catch {}
    }
    return super.getUser(id);
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb.from('users').select('*').eq('email', email).maybeSingle();
        if (!error && data) return mapSupabaseUser(data);
      } catch {}
    }
    return undefined;
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    if (!userData.id) throw new Error("Cannot upsert a user without an id");
    const now = new Date().toISOString();
    if (supabaseDb) {
      try {
        // Preserve existing role + subscription on login sync — never downgrade a paid user.
        const { data: existing, error: lookupError } = await supabaseDb.from('users').select('id,email,first_name,last_name,profile_image_url,role,subscription_tier').eq('id', userData.id).maybeSingle();
        // Never fall through to an insert/upsert if the lookup failed: that
        // could apply schema defaults to an existing account during login.
        if (lookupError) throw lookupError;
        const row: Record<string, unknown> = {
          id: userData.id,
          email: userData.email || existing?.email || '',
          first_name: userData.firstName ?? existing?.first_name ?? null,
          last_name: userData.lastName ?? existing?.last_name ?? null,
          profile_image_url: userData.profileImageUrl ?? existing?.profile_image_url ?? null,
          updated_at: now,
        };
        if (!existing) {
          // Auth metadata is not an authority for privilege or billing tier.
          row.role = 'student';
          row.subscription_tier = 'free';
        }
        // If existing: do NOT touch role or subscription_tier here.
        const { data, error } = await supabaseDb.from('users').upsert(row, { onConflict: 'id' }).select().single();
        if (error) console.error("Failed to upsert user to Supabase:", error.message, error.details, error.hint);
        if (!error && data) return mapSupabaseUser(data);
      } catch (e) {
        console.error("upsertUser Supabase error:", e);
      }
    }
    const existingMem = await this.getUser(userData.id).catch(() => undefined);
    return {
      id: userData.id,
      email: userData.email || existingMem?.email || '',
      firstName: userData.firstName || existingMem?.firstName || null,
      lastName: userData.lastName || existingMem?.lastName || null,
      profileImageUrl: userData.profileImageUrl || existingMem?.profileImageUrl || null,
      role: existingMem?.role || (userData as any).role || 'student',
      schoolId: existingMem?.schoolId ?? null,
      subscriptionTier: existingMem?.subscriptionTier || (userData as any).subscriptionTier || 'free',
      subscriptionExpiresAt: existingMem?.subscriptionExpiresAt ?? null,
      paystackCustomerId: existingMem?.paystackCustomerId ?? null,
      lenoryId: existingMem?.lenoryId ?? null,
      createdAt: existingMem?.createdAt || new Date(now),
      updatedAt: new Date(now),
    } as User;
  }

  async updateUser(id: string, updates: any): Promise<User | undefined> {
    if (supabaseDb) {
      try {
        const row: any = { updated_at: new Date().toISOString() };
        if (updates.firstName !== undefined) row.first_name = updates.firstName;
        if (updates.lastName !== undefined) row.last_name = updates.lastName;
        if (updates.profileImageUrl !== undefined) row.profile_image_url = updates.profileImageUrl;
        if (updates.subscriptionTier !== undefined) row.subscription_tier = updates.subscriptionTier;
        if (updates.subscriptionExpiresAt !== undefined) row.subscription_expires_at = updates.subscriptionExpiresAt;
        if (updates.paystackCustomerId !== undefined) row.paystack_customer_id = updates.paystackCustomerId;
        const { data, error } = await supabaseDb.from('users').update(row).eq('id', id).select().single();
        if (error) console.error("🔥 Failed to update user in Supabase:", error.message, error.details, error.hint);
        if (!error && data) return mapSupabaseUser(data);
      } catch (e) {
        console.error("🔥 updateUser Supabase error:", e);
      }
    }
    return this.getUser(id);
  }

  // ── Chat Sessions ───────────────────────────────────────────────────────────
  async createChatSession(session: InsertChatSession): Promise<ChatSession> {
    const id = nanoid();
    const now = new Date().toISOString();
    const sessionRow = {
      id,
      user_id: session.userId,
      title: session.title || 'New Chat',
      mode: session.mode || 'chat',
      summary: session.summary || '',
      is_bookmarked: (session as any).isBookmarked || false,
      message_count: 0,
      created_at: now,
      updated_at: now,
    };
    if (supabaseDb) {
      try {
        const { error } = await supabaseDb.from('chat_sessions').upsert(sessionRow);
        if (error) console.error("🔥 Failed to save chat session to Supabase:", error.message, error.details, error.hint);
      } catch (e) {
        console.error("🔥 createChatSession Supabase error:", e);
      }
    }
    return {
      id,
      userId: session.userId,
      title: sessionRow.title,
      mode: sessionRow.mode,
      summary: sessionRow.summary,
      messageCount: 0,
      isBookmarked: sessionRow.is_bookmarked,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    } as ChatSession;
  }

  async getChatSessionsByUser(userId: string): Promise<ChatSession[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('chat_sessions').select('*').eq('user_id', userId)
          .order('is_bookmarked', { ascending: false })
          .order('updated_at', { ascending: false });
        if (!error && data) {
          return data.map((s: any) => ({
            id: s.id, userId: s.user_id, title: s.title, mode: s.mode,
            summary: s.summary || '', messageCount: s.message_count || 0,
            isBookmarked: s.is_bookmarked || false,
            createdAt: new Date(s.created_at), updatedAt: new Date(s.updated_at),
          })) as ChatSession[];
        }
      } catch {}
    }
    return [];
  }

  async getChatSession(id: string): Promise<ChatSession | undefined> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb.from('chat_sessions').select('*').eq('id', id).single();
        if (!error && data) {
          return {
            id: data.id, userId: data.user_id, title: data.title, mode: data.mode,
            summary: data.summary || '', messageCount: data.message_count || 0,
            isBookmarked: data.is_bookmarked || false,
            createdAt: new Date(data.created_at), updatedAt: new Date(data.updated_at),
          } as ChatSession;
        }
      } catch {}
    }
    return undefined;
  }

  async updateChatSession(id: string, updates: Partial<InsertChatSession>): Promise<ChatSession | undefined> {
    if (supabaseDb) {
      try {
        const updateData: any = { updated_at: new Date().toISOString() };
        if (updates.title !== undefined) updateData.title = updates.title;
        if (updates.mode !== undefined) updateData.mode = updates.mode;
        if (updates.summary !== undefined) updateData.summary = updates.summary;
        if ((updates as any).isBookmarked !== undefined) updateData.is_bookmarked = (updates as any).isBookmarked;
        const { error } = await supabaseDb.from('chat_sessions').update(updateData).eq('id', id);
        if (error) console.error("🔥 Failed to update chat session in Supabase:", error.message, error.details, error.hint);
      } catch (e) {
        console.error("🔥 updateChatSession Supabase error:", e);
      }
    }
    return this.getChatSession(id);
  }

  async deleteChatSession(id: string): Promise<void> {
    if (supabaseDb) {
      try {
        await supabaseDb.from('chat_sessions').delete().eq('id', id);
        await supabaseDb.from('chat_messages').delete().eq('session_id', id);
      } catch (e) {
        console.error("🔥 deleteChatSession Supabase error:", e);
      }
    }
  }

  // ── Chat Messages ───────────────────────────────────────────────────────────
  async createChatMessage(msg: InsertChatMessage): Promise<ChatMessage> {
    const id = nanoid();
    const now = new Date().toISOString();
    const messageRow = {
      id,
      user_id: msg.userId,
      session_id: msg.sessionId || null,
      role: msg.role,
      content: msg.content,
      attachments: msg.attachments ? JSON.stringify(msg.attachments) : null,
      created_at: now,
    };
    if (supabaseDb) {
      try {
        const { error } = await supabaseDb.from('chat_messages').insert(messageRow);
        if (error) console.error("🔥 Failed to save chat message to Supabase:", error.message, error.details, error.hint);
        if (msg.sessionId) {
          try {
            await supabaseDb.rpc('increment_message_count', { session_id: msg.sessionId });
          } catch (e) {
            console.error("🔥 increment_message_count RPC failed (non-critical):", e);
          }
        }
      } catch (e) {
        console.error("🔥 createChatMessage Supabase error:", e);
      }
    }
    return {
      id,
      userId: msg.userId,
      sessionId: msg.sessionId || null,
      role: msg.role,
      content: msg.content,
      attachments: msg.attachments || null,
      createdAt: new Date(now),
    } as ChatMessage;
  }

  async getChatMessagesBySession(sessionId: string, limit?: number): Promise<ChatMessage[]> {
    if (supabaseDb) {
      try {
        let q = supabaseDb.from('chat_messages').select('*').eq('session_id', sessionId);
        if (limit && limit > 0) {
          // Newest-first with limit, then reverse to chronological order for the model.
          const { data, error } = await q.order('created_at', { ascending: false }).limit(limit);
          if (!error && data) {
            return data.reverse().map((m: any) => ({
              id: m.id, userId: m.user_id, sessionId: m.session_id, role: m.role, content: m.content,
              attachments: m.attachments ? (typeof m.attachments === 'string' ? JSON.parse(m.attachments) : m.attachments) : null,
              createdAt: new Date(m.created_at),
            })) as ChatMessage[];
          }
        } else {
          const { data, error } = await q.order('created_at', { ascending: true });
          if (!error && data) {
            return data.map((m: any) => ({
              id: m.id, userId: m.user_id, sessionId: m.session_id, role: m.role, content: m.content,
              attachments: m.attachments ? (typeof m.attachments === 'string' ? JSON.parse(m.attachments) : m.attachments) : null,
              createdAt: new Date(m.created_at),
            })) as ChatMessage[];
          }
        }
      } catch {}
    }
    return [];
  }

  async getChatMessagesByUser(userId: string, limit = 500): Promise<ChatMessage[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('chat_messages').select('*').eq('user_id', userId)
          .order('created_at', { ascending: false }).limit(limit);
        if (!error && data) {
          return data.map((m: any) => ({
            id: m.id, userId: m.user_id, sessionId: m.session_id, role: m.role, content: m.content,
            attachments: m.attachments ? (typeof m.attachments === 'string' ? JSON.parse(m.attachments) : m.attachments) : null,
            createdAt: new Date(m.created_at),
          })) as ChatMessage[];
        }
      } catch {}
    }
    return [];
  }

  async deleteChatMessagesByUser(userId: string): Promise<void> {
    if (supabaseDb) {
      try {
        await supabaseDb.from('chat_messages').delete().eq('user_id', userId);
      } catch (e) {
        console.error("🔥 deleteChatMessagesByUser Supabase error:", e);
      }
    }
  }

  // ── Generated Lessons ───────────────────────────────────────────────────────
  async createGeneratedLesson(l: InsertGeneratedLesson): Promise<GeneratedLesson> {
    const id = nanoid();
    const now = new Date().toISOString();
    if (supabaseDb) {
      try {
        const { error } = await supabaseDb.from('generated_lessons').insert({
          id,
          user_id: l.userId,
          recording_id: l.recordingId || null,
          title: l.title,
          objectives: l.objectives || [],
          key_points: l.keyPoints || [],
          summary: l.summary || '',
          original_text: l.originalText || null,
          created_at: now,
        });
        if (error) console.error("🔥 Failed to save generated lesson to Supabase:", error.message, error.details, error.hint);
      } catch (e) {
        console.error("🔥 createGeneratedLesson Supabase error:", e);
      }
    }
    return {
      id, userId: l.userId, recordingId: l.recordingId || null, title: l.title,
      objectives: l.objectives || [], keyPoints: l.keyPoints || [], summary: l.summary || '',
      originalText: l.originalText || null, createdAt: new Date(now),
    } as GeneratedLesson;
  }

  async getGeneratedLessonsByUser(userId: string): Promise<GeneratedLesson[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('generated_lessons').select('*').eq('user_id', userId)
          .order('created_at', { ascending: false });
        if (!error && data) {
          return data.map((l: any) => ({
            id: l.id, userId: l.user_id, recordingId: l.recording_id,
            title: l.title, objectives: l.objectives || [],
            keyPoints: l.key_points || [], summary: l.summary || '',
            originalText: l.original_text || null, createdAt: new Date(l.created_at),
          })) as GeneratedLesson[];
        }
      } catch {}
    }
    return [];
  }

  async deleteGeneratedLesson(id: string): Promise<void> {
    if (supabaseDb) {
      try { await supabaseDb.from('generated_lessons').delete().eq('id', id); } catch (e) {
        console.error("🔥 deleteGeneratedLesson Supabase error:", e);
      }
    }
  }

  // ── Memory Entries ──────────────────────────────────────────────────────────
  async createMemoryEntry(entry: InsertMemoryEntry): Promise<MemoryEntry> {
    const id = nanoid();
    const now = new Date().toISOString();
    if (supabaseDb) {
      try {
        const { error } = await supabaseDb.from('memory_entries').insert({
          id,
          user_id: entry.userId,
          type: (entry as any).type || 'note',
          data: (() => { const d = (entry as any).data; const c = (entry as any).content; if (d && typeof d === 'object') return d; if (c !== undefined) return { content: String(c) }; return {}; })(),
          created_at: now,
        });
        if (error) console.error("🔥 Failed to save memory entry to Supabase:", error.message, error.details, error.hint);
      } catch (e) {
        console.error("🔥 createMemoryEntry Supabase error:", e);
      }
    }
    return {
      id, userId: entry.userId, type: (entry as any).type,
      data: (entry as any).data || {}, createdAt: new Date(now),
    } as unknown as MemoryEntry;
  }

  async getMemoryEntriesByUser(userId: string): Promise<MemoryEntry[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('memory_entries').select('*').eq('user_id', userId)
          .order('created_at', { ascending: false });
        if (!error && data) {
          return data.map((m: any) => ({
            id: m.id, userId: m.user_id, type: m.type, subject: (m as any).subject,
            data: (() => { const d=(m as any).data; if (!d) return {}; if (typeof d==='object') return d; try { return JSON.parse(String(d)); } catch { return {content:String(d)}; } })(),
            createdAt: new Date(m.created_at),
          })) as unknown as MemoryEntry[];
        }
      } catch {}
    }
    return [];
  }

  // -- Project Workspace: persistent (survives restarts) ------------------------
  // One workspace document per student stored in memory_entries (type "workspace").
  // Ids carry the owner (kind_<userId>_<rand>) so file/task calls that only know an id can find the right student.
  private wsCache = new Map<string, { ws: { projects: any[]; files: any[]; tasks: any[] }; at: number }>();
  private wsQueue = new Map<string, Promise<any>>();
  private wsOwner(id: string): string | null {
    const m = /^[a-z]+_([^_]+)_/.exec(String(id || ''));
    return m ? m[1] : null;
  }
  private async wsLoad(userId: string): Promise<{ projects: any[]; files: any[]; tasks: any[] }> {
    const hit = this.wsCache.get(userId);
    if (hit && Date.now() - hit.at < 20_000) return hit.ws;
    let ws = { projects: [] as any[], files: [] as any[], tasks: [] as any[] };
    const rows = await this.getMemoryEntriesByUser(userId);
    const row: any = (rows || []).find((r: any) => r.type === 'workspace');
    if (row?.data) ws = { projects: row.data.projects || [], files: row.data.files || [], tasks: row.data.tasks || [] };
    this.wsCache.set(userId, { ws, at: Date.now() });
    return ws;
  }
  /** Serialised read-modify-write so two quick actions never overwrite each other. */
  private wsMutate<T>(userId: string, fn: (ws: { projects: any[]; files: any[]; tasks: any[] }) => T): Promise<T> {
    const prev = this.wsQueue.get(userId) || Promise.resolve();
    const run = prev.catch(() => {}).then(async () => {
      const ws = JSON.parse(JSON.stringify(await this.wsLoad(userId)));
      const result = fn(ws);
      if (JSON.stringify(ws).length > 3_000_000) throw new Error('Workspace is full (3 MB). Delete some files first.');
      const old = (await this.getMemoryEntriesByUser(userId)).filter((r: any) => r.type === 'workspace');
      await this.createMemoryEntry({ userId, type: 'workspace', data: ws as any } as any);
      for (const r of old) await this.deleteMemoryEntry(userId, (r as any).id).catch(() => false);
      this.wsCache.set(userId, { ws, at: Date.now() });
      return result;
    });
    this.wsQueue.set(userId, run.catch(() => {}));
    return run;
  }
  private wsId(kind: string, userId: string) { return `${kind}_${userId}_${nanoid(8)}`; }

  async getProjectsByUser(userId: string): Promise<any[]> {
    return (await this.wsLoad(userId)).projects.filter((p: any) => p.userId === userId);
  }
  async createProject(project: any): Promise<any> {
    const userId = project.userId;
    const now = new Date().toISOString();
    const full = { ...project, id: this.wsId('proj', userId), createdAt: now, updatedAt: now };
    await this.wsMutate(userId, (ws) => { ws.projects.push(full); });
    return full;
  }
  async updateProject(id: string, updates: any): Promise<any> {
    const uid = this.wsOwner(id); if (!uid) return undefined;
    return this.wsMutate(uid, (ws) => {
      const i = ws.projects.findIndex((p: any) => p.id === id);
      if (i < 0) return undefined;
      const { id: _i, userId: _u, ...safe } = updates || {};
      ws.projects[i] = { ...ws.projects[i], ...safe, updatedAt: new Date().toISOString() };
      return ws.projects[i];
    });
  }
  async deleteProject(id: string): Promise<void> {
    const uid = this.wsOwner(id); if (!uid) return;
    await this.wsMutate(uid, (ws) => {
      ws.projects = ws.projects.filter((p: any) => p.id !== id);
      ws.files = ws.files.filter((f: any) => f.projectId !== id);
      ws.tasks = ws.tasks.filter((t: any) => t.projectId !== id);
    });
  }
  async getFilesByProject(projectId: string): Promise<any[]> {
    const uid = this.wsOwner(projectId); if (!uid) return [];
    return (await this.wsLoad(uid)).files.filter((f: any) => f.projectId === projectId);
  }
  async createFile(file: any): Promise<any> {
    const uid = this.wsOwner(file.projectId); if (!uid) throw new Error('Unknown project');
    const full = { ...file, id: this.wsId('file', uid), createdAt: new Date().toISOString() };
    await this.wsMutate(uid, (ws) => {
      if (!ws.projects.some((p: any) => p.id === file.projectId)) throw new Error('Project not found');
      ws.files.push(full);
    });
    return full;
  }
  async deleteFile(id: string): Promise<void> {
    const uid = this.wsOwner(id); if (!uid) return;
    await this.wsMutate(uid, (ws) => { ws.files = ws.files.filter((f: any) => f.id !== id); });
  }
  async getTasksByProject(projectId: string): Promise<any[]> {
    const uid = this.wsOwner(projectId); if (!uid) return [];
    return (await this.wsLoad(uid)).tasks.filter((t: any) => t.projectId === projectId);
  }
  async createTask(task: any): Promise<any> {
    const uid = this.wsOwner(task.projectId); if (!uid) throw new Error('Unknown project');
    const full = { ...task, id: this.wsId('task', uid), createdAt: new Date().toISOString() };
    await this.wsMutate(uid, (ws) => {
      if (!ws.projects.some((p: any) => p.id === task.projectId)) throw new Error('Project not found');
      ws.tasks.push(full);
    });
    return full;
  }
  async updateTask(id: string, updates: any): Promise<any> {
    const uid = this.wsOwner(id); if (!uid) return undefined;
    return this.wsMutate(uid, (ws) => {
      const i = ws.tasks.findIndex((t: any) => t.id === id);
      if (i < 0) return undefined;
      const { id: _i, projectId: _p, ...safe } = updates || {};
      ws.tasks[i] = { ...ws.tasks[i], ...safe, updatedAt: new Date().toISOString() };
      return ws.tasks[i];
    });
  }
  async deleteTask(id: string): Promise<void> {
    const uid = this.wsOwner(id); if (!uid) return;
    await this.wsMutate(uid, (ws) => { ws.tasks = ws.tasks.filter((t: any) => t.id !== id); });
  }

  async deleteMemoryEntry(userId: string, id: string): Promise<boolean> {
    if (!supabaseDb) return false;
    const { data, error } = await supabaseDb.from('memory_entries').delete().eq('id', id).eq('user_id', userId).select('id');
    if (error) { console.error('deleteMemoryEntry failed:', error.message); return false; }
    return (data || []).length > 0;
  }

  // ── File Uploads ────────────────────────────────────────────────────────────
  async createFileUpload(upload: InsertFileUpload): Promise<FileUpload> {
    const id = nanoid();
    const now = new Date().toISOString();
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb.from('document_uploads').insert({
          id,
          user_id: upload.userId,
          file_name: upload.fileName,
          file_type: upload.fileType,
          file_size: upload.fileSize,
          file_url: upload.fileUrl,
          extracted_text: upload.extractedText || null,
          is_processing: upload.processingStatus === 'pending',
          created_at: now,
        }).select().single();
        if (error) console.error("🔥 Failed to save file upload to Supabase:", error.message, error.details, error.hint);
        if (!error && data) return mapDocumentUploadRow(data);
      } catch (e) {
        console.error("🔥 createFileUpload Supabase error:", e);
      }
    }
    return {
      id, userId: upload.userId, fileName: upload.fileName, fileType: upload.fileType,
      fileSize: upload.fileSize, fileUrl: upload.fileUrl, extractedText: upload.extractedText || null,
      processingStatus: upload.processingStatus || 'pending', createdAt: new Date(now),
    } as FileUpload;
  }

  async getFileUploadsByUser(userId: string): Promise<FileUpload[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('document_uploads').select('*').eq('user_id', userId)
          .order('created_at', { ascending: false });
        if (!error && data) return data.map(mapDocumentUploadRow);
      } catch {}
    }
    return [];
  }

  async getFileUpload(id: string): Promise<FileUpload | undefined> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb.from('document_uploads').select('*').eq('id', id).single();
        if (!error && data) return mapDocumentUploadRow(data);
      } catch {}
    }
    return undefined;
  }

  async updateFileUploadStatus(id: string, status: string, extractedText?: string): Promise<FileUpload | undefined> {
    if (supabaseDb) {
      try {
        const updateData: any = { is_processing: status === 'pending' };
        if (extractedText) updateData.extracted_text = extractedText;
        const { data, error } = await supabaseDb.from('document_uploads').update(updateData).eq('id', id).select().single();
        if (error) console.error("🔥 Failed to update file upload in Supabase:", error.message, error.details, error.hint);
        if (!error && data) return mapDocumentUploadRow(data);
      } catch (e) {
        console.error("🔥 updateFileUploadStatus Supabase error:", e);
      }
    }
    return this.getFileUpload(id);
  }

  async deleteFileUpload(id: string): Promise<void> {
    if (supabaseDb) {
      try {
        await supabaseDb.from('document_uploads').delete().eq('id', id);
      } catch (e) {
        console.error("🔥 deleteFileUpload Supabase error:", e);
      }
    }
  }

  // ── Exam Results & User Progress ────────────────────────────────────────────
  async getExamResultsByUser(userId: string): Promise<ExamResult[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('exam_results').select('*').eq('user_id', userId)
          .order('created_at', { ascending: false });
        if (!error && data) return data as any;
        if (error) console.error("🔥 getExamResultsByUser Supabase error:", error.message);
      } catch (e) {
        console.error("🔥 getExamResultsByUser Supabase error:", e);
      }
    }
    return [];
  }

  async getUserProgressByUser(userId: string): Promise<UserProgress[]> {
    if (supabaseDb) {
      try {
        const { data, error } = await supabaseDb
          .from('user_progress').select('*').eq('user_id', userId);
        if (!error && data) return data as any;
        if (error) console.error("🔥 getUserProgressByUser Supabase error:", error.message);
      } catch (e) {
        console.error("🔥 getUserProgressByUser Supabase error:", e);
      }
    }
    return [];
  }

  // ─── KNOWLEDGE BASE OVERRIDES (Supabase-first) ─────────────────────────────
  // All KB methods already use supabaseDb directly in DatabaseStorage,
  // so they don't need to be overridden here unless we want to change behavior.

  // ─── NEW: SUPABASE INTEGRATION METHOD IMPLEMENTATIONS ──────────────────────
  // These override the in-memory methods from DatabaseStorage.

  async getIntegrationToken(userId: string, provider: 'google' | 'github'): Promise<IntegrationToken | null> {
    if (!supabaseDb) return null;
    try {
      const { data, error } = await supabaseDb
        .from('integration_tokens')
        .select('*')
        .eq('user_id', userId)
        .eq('provider', provider)
        .maybeSingle();
      if (error) {
        console.error("getIntegrationToken error:", error);
        return null;
      }
      if (!data) return null;
      return {
        id: data.id,
        userId: data.user_id,
        provider: data.provider,
        accessToken: data.access_token,
        refreshToken: data.refresh_token || undefined,
        expiresAt: data.expires_at ? new Date(data.expires_at) : undefined,
        scope: data.scope || undefined,
        createdAt: new Date(data.created_at),
        updatedAt: new Date(data.updated_at),
      };
    } catch (e) {
      console.error("getIntegrationToken error:", e);
      return null;
    }
  }

  async saveIntegrationToken(token: IntegrationToken): Promise<IntegrationToken> {
    if (!supabaseDb) return token;
    try {
      const row = {
        id: token.id,
        user_id: token.userId,
        provider: token.provider,
        access_token: token.accessToken,
        refresh_token: token.refreshToken || null,
        expires_at: token.expiresAt ? token.expiresAt.toISOString() : null,
        scope: token.scope || null,
        created_at: token.createdAt.toISOString(),
        updated_at: token.updatedAt.toISOString(),
      };
      const { error } = await supabaseDb.from('integration_tokens').upsert(row, { onConflict: 'id' });
      if (error) {
        console.error("saveIntegrationToken error:", error);
        return token;
      }
      return token;
    } catch (e) {
      console.error("saveIntegrationToken error:", e);
      return token;
    }
  }

  async deleteIntegrationToken(userId: string, provider: 'google' | 'github'): Promise<void> {
    if (!supabaseDb) return;
    try {
      const { error } = await supabaseDb
        .from('integration_tokens')
        .delete()
        .eq('user_id', userId)
        .eq('provider', provider);
      if (error) console.error("deleteIntegrationToken error:", error);
    } catch (e) {
      console.error("deleteIntegrationToken error:", e);
    }
  }

  async getSyncedFiles(userId: string, sourceType?: string): Promise<SyncedFile[]> {
    if (!supabaseDb) return [];
    try {
      let query = supabaseDb
        .from('synced_files')
        .select('*')
        .eq('user_id', userId);
      if (sourceType) {
        query = query.eq('source_type', sourceType);
      }
      const { data, error } = await query.order('synced_at', { ascending: false });
      if (error) {
        console.error("getSyncedFiles error:", error);
        return [];
      }
      if (!data) return [];
      return data.map((f: any) => ({
        id: f.id,
        userId: f.user_id,
        sourceType: f.source_type,
        externalId: f.external_id,
        externalParentId: f.external_parent_id || undefined,
        name: f.name,
        type: f.type,
        mimeType: f.mime_type || undefined,
        size: f.size || undefined,
        content: f.content || undefined,
        metadata: f.metadata || undefined,
        syncedAt: new Date(f.synced_at),
      }));
    } catch (e) {
      console.error("getSyncedFiles error:", e);
      return [];
    }
  }

  async saveSyncedFile(file: SyncedFile): Promise<SyncedFile> {
    if (!supabaseDb) return file;
    try {
      const row = {
        id: file.id,
        user_id: file.userId,
        source_type: file.sourceType,
        external_id: file.externalId,
        external_parent_id: file.externalParentId || null,
        name: file.name,
        type: file.type,
        mime_type: file.mimeType || null,
        size: file.size || null,
        content: file.content || null,
        metadata: file.metadata || null,
        synced_at: file.syncedAt.toISOString(),
      };
      const { error } = await supabaseDb.from('synced_files').upsert(row, { onConflict: 'id' });
      if (error) {
        console.error("saveSyncedFile error:", error);
        return file;
      }
      return file;
    } catch (e) {
      console.error("saveSyncedFile error:", e);
      return file;
    }
  }

  async getSyncedFileByExternalId(userId: string, externalId: string): Promise<SyncedFile | null> {
    if (!supabaseDb) return null;
    try {
      const { data, error } = await supabaseDb
        .from('synced_files')
        .select('*')
        .eq('user_id', userId)
        .eq('external_id', externalId)
        .maybeSingle();
      if (error) {
        console.error("getSyncedFileByExternalId error:", error);
        return null;
      }
      if (!data) return null;
      return {
        id: data.id,
        userId: data.user_id,
        sourceType: data.source_type,
        externalId: data.external_id,
        externalParentId: data.external_parent_id || undefined,
        name: data.name,
        type: data.type,
        mimeType: data.mime_type || undefined,
        size: data.size || undefined,
        content: data.content || undefined,
        metadata: data.metadata || undefined,
        syncedAt: new Date(data.synced_at),
      };
    } catch (e) {
      console.error("getSyncedFileByExternalId error:", e);
      return null;
    }
  }

  async deleteSyncedFile(id: string): Promise<void> {
    if (!supabaseDb) return;
    try {
      const { error } = await supabaseDb
        .from('synced_files')
        .delete()
        .eq('id', id);
      if (error) console.error("deleteSyncedFile error:", error);
    } catch (e) {
      console.error("deleteSyncedFile error:", e);
    }
  }
}

// ─── Helper functions ──────────────────────────────────────────────────────────
function mapDocumentUploadRow(data: any): FileUpload {
  return {
    id: data.id,
    userId: data.user_id,
    fileName: data.file_name,
    fileType: data.file_type,
    fileSize: data.file_size,
    fileUrl: data.file_url,
    extractedText: data.extracted_text || null,
    processingStatus: data.is_processing ? 'pending' : 'completed',
    createdAt: data.created_at ? new Date(data.created_at) : new Date(),
  } as FileUpload;
}

function mapSupabaseUser(data: any): User {
  return {
    id: data.id,
    email: data.email,
    firstName: data.first_name || null,
    lastName: data.last_name || null,
    profileImageUrl: data.profile_image_url || null,
    role: data.role || 'student',
    schoolId: data.school_id || null,
    subscriptionTier: data.subscription_tier || 'free',
    subscriptionExpiresAt: data.subscription_expires_at ? new Date(data.subscription_expires_at) : null,
    paystackCustomerId: data.paystack_customer_id || null,
    lenoryId: data.lenory_id || null,
    createdAt: data.created_at ? new Date(data.created_at) : new Date(),
    updatedAt: data.updated_at ? new Date(data.updated_at) : new Date(),
  } as User;
}

export async function initSupabaseSchema() {
  if (!supabaseDb) return;
  try {
    const { error } = await supabaseDb.from('users').select('id').limit(1);
    if (!error) {
      console.log('✅ Supabase users table is ready');
    } else {
      console.log('ℹ️ Supabase users table note:', error.message?.substring(0, 80));
      console.log('  → To enable full persistence: run the SQL from /api/admin/init-db in Supabase dashboard');
    }
  } catch {}
}

export const storage = new SupabaseStorage();
console.log('✅ Storage initialized (Supabase + Database hybrid)');
