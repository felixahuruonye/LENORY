/**
 * Client-side Supabase Database typing for tables used by supabaseDb.ts.
 * Column sets follow existing client insert/update/select usage.
 */
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type GenericTable = {
  Row: { [key: string]: Json | undefined };
  Insert: { [key: string]: Json | undefined };
  Update: { [key: string]: Json | undefined };
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      chat_sessions: GenericTable;
      chat_messages: GenericTable;
      notifications: GenericTable;
      study_plans: GenericTable;
      user_settings: GenericTable;
      knowledge_base_folders: GenericTable;
      knowledge_base_files: GenericTable;
      exam_results: GenericTable;
      generated_images: GenericTable;
      generated_lessons: GenericTable;
      generated_websites: GenericTable;
      learning_history: GenericTable;
      memory_entries: GenericTable;
      pricing_tiers: GenericTable;
      project_tasks: GenericTable;
      projects: GenericTable;
      subscriptions: GenericTable;
      user_progress: GenericTable;
      users: GenericTable;
    };
    Views: { [_ in never]: never };
    Functions: { [_ in never]: never };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
}
