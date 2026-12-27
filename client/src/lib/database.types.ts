/**
 * Generated from the active LENORY Supabase project's public schema.
 * Regenerate from Supabase MCP when the database schema changes.
 */
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      action_artifacts: {
        Row: {
          created_at: string
          id: string
          kind: string
          mime_type: string | null
          path: string
          public_url: string | null
          task_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          kind: string
          mime_type?: string | null
          path: string
          public_url?: string | null
          task_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          mime_type?: string | null
          path?: string
          public_url?: string | null
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "action_artifacts_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "action_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      action_browser_slots: {
        Row: {
          closed_at: string | null
          created_at: string
          id: string
          open: boolean
          session_hint: string | null
          session_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          id: string
          open?: boolean
          session_hint?: string | null
          session_id?: string | null
          user_id: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          id?: string
          open?: boolean
          session_hint?: string | null
          session_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      action_events: {
        Row: {
          created_at: string
          detail: string | null
          id: string
          status: string
          task_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          id: string
          status: string
          task_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: string
          status?: string
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "action_events_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "action_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      action_tasks: {
        Row: {
          browser_provider: string | null
          browser_session_id: string | null
          completed_at: string | null
          created_at: string
          description: string
          error: string | null
          id: string
          lease_owner: string | null
          lease_until: string | null
          payload: Json | null
          result: Json | null
          session_id: string | null
          started_at: string | null
          status: string
          tool: string
          updated_at: string
          user_id: string
          workflow_state: Json | null
        }
        ComputedFields: never
        Insert: {
          browser_provider?: string | null
          browser_session_id?: string | null
          completed_at?: string | null
          created_at?: string
          description?: string
          error?: string | null
          id: string
          lease_owner?: string | null
          lease_until?: string | null
          payload?: Json | null
          result?: Json | null
          session_id?: string | null
          started_at?: string | null
          status?: string
          tool?: string
          updated_at?: string
          user_id: string
          workflow_state?: Json | null
        }
        Update: {
          browser_provider?: string | null
          browser_session_id?: string | null
          completed_at?: string | null
          created_at?: string
          description?: string
          error?: string | null
          id?: string
          lease_owner?: string | null
          lease_until?: string | null
          payload?: Json | null
          result?: Json | null
          session_id?: string | null
          started_at?: string | null
          status?: string
          tool?: string
          updated_at?: string
          user_id?: string
          workflow_state?: Json | null
        }
        Relationships: []
      }
      action_usage: {
        Row: {
          created_at: string
          duration_sec: number
          estimated_cost_usd: number
          id: string
          provider: string | null
          session_id: string | null
          task_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_sec?: number
          estimated_cost_usd?: number
          id: string
          provider?: string | null
          session_id?: string | null
          task_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          duration_sec?: number
          estimated_cost_usd?: number
          id?: string
          provider?: string | null
          session_id?: string | null
          task_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      ad_impressions: {
        Row: {
          created_at: string
          id: string
          ip_address: string | null
          meta: NonNullable<Json>
          network: string
          ngn_payout: number
          placement: string
          silver_credited: number
          status: string
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          ip_address?: string | null
          meta?: NonNullable<Json>
          network?: string
          ngn_payout?: number
          placement: string
          silver_credited?: number
          status?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          ip_address?: string | null
          meta?: NonNullable<Json>
          network?: string
          ngn_payout?: number
          placement?: string
          silver_credited?: number
          status?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      ad_revenue_periods: {
        Row: {
          created_at: string
          creator_pool_ngn: number
          finalized: boolean
          id: string
          period_end: string
          period_start: string
          total_revenue_ngn: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          creator_pool_ngn?: number
          finalized?: boolean
          id?: string
          period_end: string
          period_start: string
          total_revenue_ngn?: number
        }
        Update: {
          created_at?: string
          creator_pool_ngn?: number
          finalized?: boolean
          id?: string
          period_end?: string
          period_start?: string
          total_revenue_ngn?: number
        }
        Relationships: []
      }
      admin_commands: {
        Row: {
          command: string
          executed_at: string
          id: string
          parameters: Json | null
          result: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          command: string
          executed_at?: string
          id?: string
          parameters?: Json | null
          result?: string | null
          status?: string | null
        }
        Update: {
          command?: string
          executed_at?: string
          id?: string
          parameters?: Json | null
          result?: string | null
          status?: string | null
        }
        Relationships: []
      }
      admin_notifications: {
        Row: {
          created_at: string
          data: Json | null
          id: string
          message: string
          priority: string | null
          status: string | null
          title: string
          type: string
          user_email: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: Json | null
          id?: string
          message: string
          priority?: string | null
          status?: string | null
          title: string
          type: string
          user_email?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          data?: Json | null
          id?: string
          message?: string
          priority?: string | null
          status?: string | null
          title?: string
          type?: string
          user_email?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      admin_private_messages: {
        Row: {
          admin_id: string | null
          created_at: string | null
          emoji_reactions: Json | null
          id: string
          is_encrypted: boolean | null
          is_from_admin: boolean | null
          message_content: string
          message_type: string | null
          read_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          admin_id?: string | null
          created_at?: string | null
          emoji_reactions?: Json | null
          id?: string
          is_encrypted?: boolean | null
          is_from_admin?: boolean | null
          message_content: string
          message_type?: string | null
          read_at?: string | null
          user_id?: string | null
        }
        Update: {
          admin_id?: string | null
          created_at?: string | null
          emoji_reactions?: Json | null
          id?: string
          is_encrypted?: boolean | null
          is_from_admin?: boolean | null
          message_content?: string
          message_type?: string | null
          read_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      admin_questions: {
        Row: {
          admin_response: string | null
          answered_at: string | null
          asked_at: string
          id: string
          question: string
          status: string
          user_email: string
          user_id: string
          user_uuid: string | null
        }
        ComputedFields: never
        Insert: {
          admin_response?: string | null
          answered_at?: string | null
          asked_at?: string
          id?: string
          question: string
          status?: string
          user_email: string
          user_id: string
          user_uuid?: string | null
        }
        Update: {
          admin_response?: string | null
          answered_at?: string | null
          asked_at?: string
          id?: string
          question?: string
          status?: string
          user_email?: string
          user_id?: string
          user_uuid?: string | null
        }
        Relationships: []
      }
      admin_settings: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          setting_key: string
          setting_type: string | null
          setting_value: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          setting_key: string
          setting_type?: string | null
          setting_value?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          setting_key?: string
          setting_type?: string | null
          setting_value?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      admin_user_messages: {
        Row: {
          created_at: string | null
          id: string
          is_from_admin: boolean | null
          message: string
          reaction: string | null
          read_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          is_from_admin?: boolean | null
          message: string
          reaction?: string | null
          read_at?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          is_from_admin?: boolean | null
          message?: string
          reaction?: string | null
          read_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      ads_attachments: {
        Row: {
          ad_id: string | null
          attached_at: string | null
          id: string
          post_id: string
          revenue_generated: number | null
        }
        ComputedFields: never
        Insert: {
          ad_id?: string | null
          attached_at?: string | null
          id?: string
          post_id: string
          revenue_generated?: number | null
        }
        Update: {
          ad_id?: string | null
          attached_at?: string | null
          id?: string
          post_id?: string
          revenue_generated?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ads_attachments_ad_id_fkey"
            columns: ["ad_id"]
            isOneToOne: false
            referencedRelation: "ads_table"
            referencedColumns: ["id"]
          },
        ]
      }
      ads_table: {
        Row: {
          ad_type: string
          ad_unit_id: string | null
          code_snippet: string | null
          created_at: string | null
          id: string
          media_url: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          ad_type: string
          ad_unit_id?: string | null
          code_snippet?: string | null
          created_at?: string | null
          id?: string
          media_url?: string | null
          status?: string | null
        }
        Update: {
          ad_type?: string
          ad_unit_id?: string | null
          code_snippet?: string | null
          created_at?: string | null
          id?: string
          media_url?: string | null
          status?: string | null
        }
        Relationships: []
      }
      analytics_events: {
        Row: {
          created_at: string
          event_data: Json | null
          event_type: string
          id: string
          school_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_data?: Json | null
          event_type: string
          id?: string
          school_id?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          event_data?: Json | null
          event_type?: string
          id?: string
          school_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "analytics_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "analytics_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      api_usage_events: {
        Row: {
          created_at: string
          endpoint: string | null
          id: string
          provider: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          endpoint?: string | null
          id?: string
          provider: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          endpoint?: string | null
          id?: string
          provider?: string
          user_id?: string | null
        }
        Relationships: []
      }
      app_projects: {
        Row: {
          created_at: string | null
          css_code: string | null
          description: string | null
          favorite_count: number | null
          framework: string | null
          html_code: string | null
          id: string
          is_published: boolean | null
          is_template: boolean | null
          js_code: string | null
          title: string
          updated_at: string | null
          user_id: string
          view_count: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          css_code?: string | null
          description?: string | null
          favorite_count?: number | null
          framework?: string | null
          html_code?: string | null
          id?: string
          is_published?: boolean | null
          is_template?: boolean | null
          js_code?: string | null
          title: string
          updated_at?: string | null
          user_id: string
          view_count?: number | null
        }
        Update: {
          created_at?: string | null
          css_code?: string | null
          description?: string | null
          favorite_count?: number | null
          framework?: string | null
          html_code?: string | null
          id?: string
          is_published?: boolean | null
          is_template?: boolean | null
          js_code?: string | null
          title?: string
          updated_at?: string | null
          user_id?: string
          view_count?: number | null
        }
        Relationships: []
      }
      balance_history: {
        Row: {
          amount: number
          balance_type: string
          change_type: string
          created_at: string
          description: string | null
          id: string
          previous_amount: number
          reference_id: string | null
          reference_type: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_type: string
          change_type: string
          created_at?: string
          description?: string | null
          id?: string
          previous_amount?: number
          reference_id?: string | null
          reference_type?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          balance_type?: string
          change_type?: string
          created_at?: string
          description?: string | null
          id?: string
          previous_amount?: number
          reference_id?: string | null
          reference_type?: string | null
          user_id?: string
        }
        Relationships: []
      }
      blocked_users: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
          id: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
          id?: string
          reason?: string | null
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
          id?: string
          reason?: string | null
        }
        Relationships: []
      }
      bot_settings: {
        Row: {
          api_key: string | null
          assignment: string | null
          description: string | null
          enabled: boolean
          id: string
          model: string | null
          name: string
          system_prompt: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          api_key?: string | null
          assignment?: string | null
          description?: string | null
          enabled?: boolean
          id: string
          model?: string | null
          name: string
          system_prompt?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          api_key?: string | null
          assignment?: string | null
          description?: string | null
          enabled?: boolean
          id?: string
          model?: string | null
          name?: string
          system_prompt?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      cached_offers: {
        Row: {
          active: boolean
          click_url_template: string
          country_targeting: string | null
          description: string | null
          external_offer_id: string
          fetched_at: string
          id: string
          image_url: string | null
          network_id: string
          offer_type: string
          payout_usd: number | null
          title: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          click_url_template: string
          country_targeting?: string | null
          description?: string | null
          external_offer_id: string
          fetched_at?: string
          id?: string
          image_url?: string | null
          network_id: string
          offer_type?: string
          payout_usd?: number | null
          title: string
        }
        Update: {
          active?: boolean
          click_url_template?: string
          country_targeting?: string | null
          description?: string | null
          external_offer_id?: string
          fetched_at?: string
          id?: string
          image_url?: string | null
          network_id?: string
          offer_type?: string
          payout_usd?: number | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "cached_offers_network_id_fkey"
            columns: ["network_id"]
            isOneToOne: false
            referencedRelation: "task_networks"
            referencedColumns: ["id"]
          },
        ]
      }
      cbt_analytics: {
        Row: {
          attempt_count: number | null
          average_score: number | null
          correct_count: number | null
          id: string
          last_attempt: string | null
          strength_level: string | null
          subject: string
          topic: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number | null
          average_score?: number | null
          correct_count?: number | null
          id?: string
          last_attempt?: string | null
          strength_level?: string | null
          subject: string
          topic: string
          updated_at?: string
          user_id: string
        }
        Update: {
          attempt_count?: number | null
          average_score?: number | null
          correct_count?: number | null
          id?: string
          last_attempt?: string | null
          strength_level?: string | null
          subject?: string
          topic?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cbt_analytics_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cbt_analytics_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      cbt_answers: {
        Row: {
          created_at: string
          flagged: boolean | null
          id: string
          is_correct: boolean | null
          question_id: string
          session_id: string
          time_spent: number | null
          user_answer: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          flagged?: boolean | null
          id?: string
          is_correct?: boolean | null
          question_id: string
          session_id: string
          time_spent?: number | null
          user_answer?: string | null
        }
        Update: {
          created_at?: string
          flagged?: boolean | null
          id?: string
          is_correct?: boolean | null
          question_id?: string
          session_id?: string
          time_spent?: number | null
          user_answer?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cbt_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "cbt_questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cbt_answers_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "cbt_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      cbt_exam_history: {
        Row: {
          ai_analysis: Json | null
          correct_answers: number
          created_at: string
          exam_type: string
          id: string
          score: number
          session_id: string
          subjects: string[]
          summary: string | null
          time_spent: number
          total_questions: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_analysis?: Json | null
          correct_answers: number
          created_at?: string
          exam_type: string
          id?: string
          score: number
          session_id: string
          subjects: string[]
          summary?: string | null
          time_spent: number
          total_questions: number
          user_id: string
        }
        Update: {
          ai_analysis?: Json | null
          correct_answers?: number
          created_at?: string
          exam_type?: string
          id?: string
          score?: number
          session_id?: string
          subjects?: string[]
          summary?: string | null
          time_spent?: number
          total_questions?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cbt_exam_history_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "cbt_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cbt_exam_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cbt_exam_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      cbt_exams: {
        Row: {
          created_at: string
          exam_type: Database["public"]["Enums"]["exam_type"]
          id: string
          questions_per_subject: Json | null
          subjects: string[]
          total_duration: number
          total_questions: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exam_type: Database["public"]["Enums"]["exam_type"]
          id?: string
          questions_per_subject?: Json | null
          subjects: string[]
          total_duration: number
          total_questions: number
        }
        Update: {
          created_at?: string
          exam_type?: Database["public"]["Enums"]["exam_type"]
          id?: string
          questions_per_subject?: Json | null
          subjects?: string[]
          total_duration?: number
          total_questions?: number
        }
        Relationships: []
      }
      cbt_question_licensing: {
        Row: {
          copyright: string | null
          created_at: string
          id: string
          is_active: boolean | null
          license_id: string | null
          license_provider: string | null
          question_id: string
          source: string
          year: number | null
        }
        ComputedFields: never
        Insert: {
          copyright?: string | null
          created_at?: string
          id?: string
          is_active?: boolean | null
          license_id?: string | null
          license_provider?: string | null
          question_id: string
          source: string
          year?: number | null
        }
        Update: {
          copyright?: string | null
          created_at?: string
          id?: string
          is_active?: boolean | null
          license_id?: string | null
          license_provider?: string | null
          question_id?: string
          source?: string
          year?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "cbt_question_licensing_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "cbt_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      cbt_questions: {
        Row: {
          correct_answer: string
          created_at: string
          exam_id: string
          explanation: string | null
          id: string
          options: NonNullable<Json>
          question_number: number
          question_text: string
          subject: string
        }
        ComputedFields: never
        Insert: {
          correct_answer: string
          created_at?: string
          exam_id: string
          explanation?: string | null
          id?: string
          options: NonNullable<Json>
          question_number: number
          question_text: string
          subject: string
        }
        Update: {
          correct_answer?: string
          created_at?: string
          exam_id?: string
          explanation?: string | null
          id?: string
          options?: NonNullable<Json>
          question_number?: number
          question_text?: string
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "cbt_questions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "cbt_exams"
            referencedColumns: ["id"]
          },
        ]
      }
      cbt_sessions: {
        Row: {
          completed_at: string | null
          exam_id: string
          id: string
          score: number | null
          session_data: Json | null
          started_at: string
          status: string
          time_spent: number | null
          total_attempted: number | null
          total_correct: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          exam_id: string
          id?: string
          score?: number | null
          session_data?: Json | null
          started_at?: string
          status?: string
          time_spent?: number | null
          total_attempted?: number | null
          total_correct?: number | null
          user_id: string
        }
        Update: {
          completed_at?: string | null
          exam_id?: string
          id?: string
          score?: number | null
          session_data?: Json | null
          started_at?: string
          status?: string
          time_spent?: number | null
          total_attempted?: number | null
          total_correct?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cbt_sessions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "cbt_exams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cbt_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cbt_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      challenges: {
        Row: {
          description: string
          ends_at: string
          entries_count: number | null
          entry_fee_ngn: number | null
          id: string
          starts_at: string
          title: string
          winner_id: string | null
        }
        ComputedFields: never
        Insert: {
          description: string
          ends_at: string
          entries_count?: number | null
          entry_fee_ngn?: number | null
          id?: string
          starts_at: string
          title: string
          winner_id?: string | null
        }
        Update: {
          description?: string
          ends_at?: string
          entries_count?: number | null
          entry_fee_ngn?: number | null
          id?: string
          starts_at?: string
          title?: string
          winner_id?: string | null
        }
        Relationships: []
      }
      chat_messages: {
        Row: {
          attachments: Json | null
          content: string
          created_at: string
          id: string
          role: string
          session_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attachments?: Json | null
          content: string
          created_at?: string
          id?: string
          role: string
          session_id?: string | null
          user_id: string
        }
        Update: {
          attachments?: Json | null
          content?: string
          created_at?: string
          id?: string
          role?: string
          session_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "chat_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_preferences: {
        Row: {
          created_at: string
          disappearing_duration: string
          id: string
          is_archived: boolean
          is_restricted: boolean
          muted_until: string | null
          partner_id: string
          read_receipts_enabled: boolean
          restricted_until: string | null
          theme_key: string
          theme_updated_by: string | null
          typing_indicator_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          disappearing_duration?: string
          id?: string
          is_archived?: boolean
          is_restricted?: boolean
          muted_until?: string | null
          partner_id: string
          read_receipts_enabled?: boolean
          restricted_until?: string | null
          theme_key?: string
          theme_updated_by?: string | null
          typing_indicator_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          disappearing_duration?: string
          id?: string
          is_archived?: boolean
          is_restricted?: boolean
          muted_until?: string | null
          partner_id?: string
          read_receipts_enabled?: boolean
          restricted_until?: string | null
          theme_key?: string
          theme_updated_by?: string | null
          typing_indicator_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      chat_reports: {
        Row: {
          admin_notes: string | null
          created_at: string
          details: string | null
          id: string
          reason: string
          reported_id: string
          reporter_id: string
          status: string
          transcript: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          created_at?: string
          details?: string | null
          id?: string
          reason: string
          reported_id: string
          reporter_id: string
          status?: string
          transcript?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          admin_notes?: string | null
          created_at?: string
          details?: string | null
          id?: string
          reason?: string
          reported_id?: string
          reporter_id?: string
          status?: string
          transcript?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      chat_responses: {
        Row: {
          answer: string
          created_at: string
          id: string
          question: string
          source: string
          user_email: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          answer: string
          created_at?: string
          id?: string
          question: string
          source: string
          user_email?: string | null
          user_id?: string | null
        }
        Update: {
          answer?: string
          created_at?: string
          id?: string
          question?: string
          source?: string
          user_email?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      chat_sessions: {
        Row: {
          created_at: string
          id: string
          is_bookmarked: boolean | null
          message_count: number | null
          mode: string | null
          summary: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_bookmarked?: boolean | null
          message_count?: number | null
          mode?: string | null
          summary?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_bookmarked?: boolean | null
          message_count?: number | null
          mode?: string | null
          summary?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      classroom_activities: {
        Row: {
          actor_id: string
          actor_name: string
          classroom_id: string
          created_at: string
          id: string
          message: string
          metadata: NonNullable<Json>
          session_id: string | null
          type: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          actor_name: string
          classroom_id: string
          created_at?: string
          id?: string
          message: string
          metadata?: NonNullable<Json>
          session_id?: string | null
          type: string
        }
        Update: {
          actor_id?: string
          actor_name?: string
          classroom_id?: string
          created_at?: string
          id?: string
          message?: string
          metadata?: NonNullable<Json>
          session_id?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "classroom_activities_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_activities_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_activities_classroom_id_fkey"
            columns: ["classroom_id"]
            isOneToOne: false
            referencedRelation: "classrooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_activities_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "classroom_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      classroom_attendance: {
        Row: {
          duration_minutes: number | null
          id: string
          joined_at: string
          left_at: string | null
          session_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          duration_minutes?: number | null
          id?: string
          joined_at?: string
          left_at?: string | null
          session_id: string
          user_id: string
        }
        Update: {
          duration_minutes?: number | null
          id?: string
          joined_at?: string
          left_at?: string | null
          session_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "classroom_attendance_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "classroom_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_attendance_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_attendance_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      classroom_chat_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          is_announcement: boolean
          role: string
          session_id: string
          user_id: string
          user_name: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          is_announcement?: boolean
          role: string
          session_id: string
          user_id: string
          user_name: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          is_announcement?: boolean
          role?: string
          session_id?: string
          user_id?: string
          user_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "classroom_chat_messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "classroom_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_chat_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_chat_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      classroom_files: {
        Row: {
          classroom_id: string
          created_at: string
          file_size: number | null
          file_type: string
          file_url: string | null
          id: string
          mime_type: string | null
          name: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          classroom_id: string
          created_at?: string
          file_size?: number | null
          file_type?: string
          file_url?: string | null
          id?: string
          mime_type?: string | null
          name: string
          uploaded_by: string
        }
        Update: {
          classroom_id?: string
          created_at?: string
          file_size?: number | null
          file_type?: string
          file_url?: string | null
          id?: string
          mime_type?: string | null
          name?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "classroom_files_classroom_id_fkey"
            columns: ["classroom_id"]
            isOneToOne: false
            referencedRelation: "classrooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_files_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_files_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      classroom_invitations: {
        Row: {
          classroom_id: string
          created_at: string
          expires_at: string
          id: string
          invited_by_user_id: string
          invited_email: string | null
          invited_lenory_id: string | null
          invited_user_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          classroom_id: string
          created_at?: string
          expires_at?: string
          id?: string
          invited_by_user_id: string
          invited_email?: string | null
          invited_lenory_id?: string | null
          invited_user_id?: string | null
          status?: string
        }
        Update: {
          classroom_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          invited_by_user_id?: string
          invited_email?: string | null
          invited_lenory_id?: string | null
          invited_user_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "classroom_invitations_classroom_id_fkey"
            columns: ["classroom_id"]
            isOneToOne: false
            referencedRelation: "classrooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_invitations_invited_by_user_id_fkey"
            columns: ["invited_by_user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_invitations_invited_by_user_id_fkey"
            columns: ["invited_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_invitations_invited_user_id_fkey"
            columns: ["invited_user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_invitations_invited_user_id_fkey"
            columns: ["invited_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      classroom_members: {
        Row: {
          classroom_id: string
          id: string
          joined_at: string
          role: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          classroom_id: string
          id?: string
          joined_at?: string
          role: string
          status?: string
          user_id: string
        }
        Update: {
          classroom_id?: string
          id?: string
          joined_at?: string
          role?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "classroom_members_classroom_id_fkey"
            columns: ["classroom_id"]
            isOneToOne: false
            referencedRelation: "classrooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      classroom_session_files: {
        Row: {
          content: string
          id: string
          is_published: boolean
          language: string
          name: string
          path: string
          session_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          content?: string
          id?: string
          is_published?: boolean
          language?: string
          name: string
          path: string
          session_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          content?: string
          id?: string
          is_published?: boolean
          language?: string
          name?: string
          path?: string
          session_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "classroom_session_files_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "classroom_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      classroom_sessions: {
        Row: {
          classroom_id: string
          created_at: string
          created_by: string
          current_file: string | null
          ended_at: string | null
          id: string
          recording_enabled: boolean
          scheduled_at: string
          started_at: string | null
          status: string
          subject: string
          title: string
        }
        ComputedFields: never
        Insert: {
          classroom_id: string
          created_at?: string
          created_by: string
          current_file?: string | null
          ended_at?: string | null
          id?: string
          recording_enabled?: boolean
          scheduled_at: string
          started_at?: string | null
          status?: string
          subject: string
          title: string
        }
        Update: {
          classroom_id?: string
          created_at?: string
          created_by?: string
          current_file?: string | null
          ended_at?: string | null
          id?: string
          recording_enabled?: boolean
          scheduled_at?: string
          started_at?: string | null
          status?: string
          subject?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "classroom_sessions_classroom_id_fkey"
            columns: ["classroom_id"]
            isOneToOne: false
            referencedRelation: "classrooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_sessions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classroom_sessions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      classrooms: {
        Row: {
          course_code: string | null
          created_at: string
          description: string
          id: string
          image_url: string | null
          institution: string | null
          lecturer_id: string
          lecturer_name: string
          name: string
          status: string
          subject: string
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          course_code?: string | null
          created_at?: string
          description?: string
          id?: string
          image_url?: string | null
          institution?: string | null
          lecturer_id: string
          lecturer_name: string
          name: string
          status?: string
          subject: string
          updated_at?: string
          visibility?: string
        }
        Update: {
          course_code?: string | null
          created_at?: string
          description?: string
          id?: string
          image_url?: string | null
          institution?: string | null
          lecturer_id?: string
          lecturer_name?: string
          name?: string
          status?: string
          subject?: string
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "classrooms_lecturer_id_fkey"
            columns: ["lecturer_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classrooms_lecturer_id_fkey"
            columns: ["lecturer_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      code_snippets: {
        Row: {
          code: string
          created_at: string
          debugged: boolean | null
          explanation: string | null
          fixed_code: string | null
          id: string
          issues: Json | null
          language: string
          learnings: string | null
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          debugged?: boolean | null
          explanation?: string | null
          fixed_code?: string | null
          id?: string
          issues?: Json | null
          language: string
          learnings?: string | null
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          debugged?: boolean | null
          explanation?: string | null
          fixed_code?: string | null
          id?: string
          issues?: Json | null
          language?: string
          learnings?: string | null
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "code_snippets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "code_snippets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      comment_reactions: {
        Row: {
          comment_id: string
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          comment_id: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          comment_id?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comment_reactions_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "post_comments"
            referencedColumns: ["id"]
          },
        ]
      }
      comment_replies: {
        Row: {
          comment_id: string
          content: string
          created_at: string
          id: string
          image_url: string | null
          parent_reply_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          comment_id: string
          content: string
          created_at?: string
          id?: string
          image_url?: string | null
          parent_reply_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          comment_id?: string
          content?: string
          created_at?: string
          id?: string
          image_url?: string | null
          parent_reply_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comment_replies_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "post_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_replies_parent_reply_id_fkey"
            columns: ["parent_reply_id"]
            isOneToOne: false
            referencedRelation: "comment_replies"
            referencedColumns: ["id"]
          },
        ]
      }
      comment_reports: {
        Row: {
          admin_action: string | null
          admin_notes: string | null
          comment_id: string
          created_at: string
          id: string
          reason: string
          reporter_user_id: string
          status: string | null
        }
        ComputedFields: never
        Insert: {
          admin_action?: string | null
          admin_notes?: string | null
          comment_id: string
          created_at?: string
          id?: string
          reason: string
          reporter_user_id: string
          status?: string | null
        }
        Update: {
          admin_action?: string | null
          admin_notes?: string | null
          comment_id?: string
          created_at?: string
          id?: string
          reason?: string
          reporter_user_id?: string
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "comment_reports_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "post_comments"
            referencedColumns: ["id"]
          },
        ]
      }
      comments: {
        Row: {
          body: string
          created_at: string
          id: string
          post_id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          post_id: string
          status?: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          post_id?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_published: boolean
          price: number | null
          school_id: string | null
          syllabus: Json | null
          teacher_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_published?: boolean
          price?: number | null
          school_id?: string | null
          syllabus?: Json | null
          teacher_id: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_published?: boolean
          price?: number | null
          school_id?: string | null
          syllabus?: Json | null
          teacher_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "courses_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      crawled_pages: {
        Row: {
          content: string
          crawled_at: string | null
          id: string
          title: string
          url: string
        }
        ComputedFields: never
        Insert: {
          content: string
          crawled_at?: string | null
          id?: string
          title: string
          url: string
        }
        Update: {
          content?: string
          crawled_at?: string | null
          id?: string
          title?: string
          url?: string
        }
        Relationships: []
      }
      creator_analytics_unlocks: {
        Row: {
          expires_at: string
          id: string
          unlocked_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          id?: string
          unlocked_at?: string
          user_id: string
        }
        Update: {
          expires_at?: string
          id?: string
          unlocked_at?: string
          user_id?: string
        }
        Relationships: []
      }
      credit_transactions: {
        Row: {
          amount: number
          balance_after: number
          created_at: string
          description: string | null
          id: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_after: number
          created_at?: string
          description?: string | null
          id?: string
          type: string
          user_id: string
        }
        Update: {
          amount?: number
          balance_after?: number
          created_at?: string
          description?: string | null
          id?: string
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "credit_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      deployments: {
        Row: {
          created_at: string | null
          error_message: string | null
          id: string
          platform: string
          project_id: string
          status: string | null
          updated_at: string | null
          url: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          error_message?: string | null
          id?: string
          platform: string
          project_id: string
          status?: string | null
          updated_at?: string | null
          url?: string | null
        }
        Update: {
          created_at?: string | null
          error_message?: string | null
          id?: string
          platform?: string
          project_id?: string
          status?: string | null
          updated_at?: string | null
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deployments_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "app_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      device_sessions: {
        Row: {
          created_at: string
          device_info: Json | null
          device_token: string
          id: string
          last_used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_info?: Json | null
          device_token: string
          id?: string
          last_used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          device_info?: Json | null
          device_token?: string
          id?: string
          last_used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "device_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "device_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      disputes: {
        Row: {
          admin_response: string | null
          created_at: string
          description: string
          dispute_type: string
          id: string
          resolved_at: string | null
          status: string | null
          user_email: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          admin_response?: string | null
          created_at?: string
          description: string
          dispute_type: string
          id?: string
          resolved_at?: string | null
          status?: string | null
          user_email: string
          user_id?: string | null
        }
        Update: {
          admin_response?: string | null
          created_at?: string
          description?: string
          dispute_type?: string
          id?: string
          resolved_at?: string | null
          status?: string | null
          user_email?: string
          user_id?: string | null
        }
        Relationships: []
      }
      document_uploads: {
        Row: {
          ai_analysis: Json | null
          created_at: string
          extracted_text: string | null
          file_name: string
          file_size: number | null
          file_type: string
          file_url: string
          id: string
          is_processing: boolean | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_analysis?: Json | null
          created_at?: string
          extracted_text?: string | null
          file_name: string
          file_size?: number | null
          file_type: string
          file_url: string
          id?: string
          is_processing?: boolean | null
          user_id: string
        }
        Update: {
          ai_analysis?: Json | null
          created_at?: string
          extracted_text?: string | null
          file_name?: string
          file_size?: number | null
          file_type?: string
          file_url?: string
          id?: string
          is_processing?: boolean | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_uploads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_uploads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      email_verifications: {
        Row: {
          created_at: string
          email: string
          id: string
          result: string | null
          stars_charged: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          result?: string | null
          stars_charged?: number
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          result?: string | null
          stars_charged?: number
          user_id?: string
        }
        Relationships: []
      }
      engineering_task_events: {
        Row: {
          actor: string
          created_at: string | null
          event_type: string
          id: number
          message: string
          metadata: Json | null
          task_id: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          created_at?: string | null
          event_type: string
          id?: number
          message: string
          metadata?: Json | null
          task_id: string
        }
        Update: {
          actor?: string
          created_at?: string | null
          event_type?: string
          id?: number
          message?: string
          metadata?: Json | null
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "engineering_task_events_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "engineering_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      engineering_tasks: {
        Row: {
          admin_email: string
          admin_id: string
          base_commit: string
          branch_name: string | null
          build_result: string | null
          created_at: string | null
          current_attempt: number | null
          diff: string | null
          error_log: string | null
          id: string
          implementation: string | null
          investigation: string | null
          max_attempts: number | null
          metadata: Json | null
          pr_url: string | null
          request: string
          review_result: string | null
          risk_assessment: string | null
          root_cause: string | null
          sandbox_path: string | null
          status: string
          test_results: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          admin_email: string
          admin_id: string
          base_commit: string
          branch_name?: string | null
          build_result?: string | null
          created_at?: string | null
          current_attempt?: number | null
          diff?: string | null
          error_log?: string | null
          id: string
          implementation?: string | null
          investigation?: string | null
          max_attempts?: number | null
          metadata?: Json | null
          pr_url?: string | null
          request: string
          review_result?: string | null
          risk_assessment?: string | null
          root_cause?: string | null
          sandbox_path?: string | null
          status?: string
          test_results?: string | null
          updated_at?: string | null
        }
        Update: {
          admin_email?: string
          admin_id?: string
          base_commit?: string
          branch_name?: string | null
          build_result?: string | null
          created_at?: string | null
          current_attempt?: number | null
          diff?: string | null
          error_log?: string | null
          id?: string
          implementation?: string | null
          investigation?: string | null
          max_attempts?: number | null
          metadata?: Json | null
          pr_url?: string | null
          request?: string
          review_result?: string | null
          risk_assessment?: string | null
          root_cause?: string | null
          sandbox_path?: string | null
          status?: string
          test_results?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      exam_results: {
        Row: {
          answers: Json | null
          correct_answers: number | null
          created_at: string
          exam_name: string
          id: string
          score: number | null
          subject: string | null
          time_spent: number | null
          topics_strong: string[] | null
          topics_weak: string[] | null
          total_questions: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answers?: Json | null
          correct_answers?: number | null
          created_at?: string
          exam_name: string
          id?: string
          score?: number | null
          subject?: string | null
          time_spent?: number | null
          topics_strong?: string[] | null
          topics_weak?: string[] | null
          total_questions?: number | null
          user_id: string
        }
        Update: {
          answers?: Json | null
          correct_answers?: number | null
          created_at?: string
          exam_name?: string
          id?: string
          score?: number | null
          subject?: string | null
          time_spent?: number | null
          topics_strong?: string[] | null
          topics_weak?: string[] | null
          total_questions?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_results_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_results_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      exams: {
        Row: {
          created_at: string
          duration: number
          id: string
          questions: NonNullable<Json>
          results: NonNullable<Json>
          score: number
          subject: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration: number
          id?: string
          questions: NonNullable<Json>
          results: NonNullable<Json>
          score: number
          subject: string
          type: string
          user_id: string
        }
        Update: {
          created_at?: string
          duration?: number
          id?: string
          questions?: NonNullable<Json>
          results?: NonNullable<Json>
          score?: number
          subject?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      feature_usage: {
        Row: {
          count: number
          created_at: string
          feature_name: string
          id: string
          last_used: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          created_at?: string
          feature_name: string
          id?: string
          last_used?: string
          user_id: string
        }
        Update: {
          count?: number
          created_at?: string
          feature_name?: string
          id?: string
          last_used?: string
          user_id?: string
        }
        Relationships: []
      }
      file_uploads: {
        Row: {
          created_at: string
          extracted_text: string | null
          file_name: string
          file_size: number
          file_type: string
          file_url: string
          id: string
          processing_status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          extracted_text?: string | null
          file_name: string
          file_size: number
          file_type: string
          file_url: string
          id?: string
          processing_status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          extracted_text?: string | null
          file_name?: string
          file_size?: number
          file_type?: string
          file_url?: string
          id?: string
          processing_status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "file_uploads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "file_uploads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      followers: {
        Row: {
          created_at: string
          follower_id: string
          following_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          follower_id: string
          following_id: string
          id?: string
        }
        Update: {
          created_at?: string
          follower_id?: string
          following_id?: string
          id?: string
        }
        Relationships: []
      }
      fraud_flags: {
        Row: {
          created_at: string
          details: NonNullable<Json>
          flag_type: string
          id: string
          reviewed_at: string | null
          reviewed_by: string | null
          severity: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: NonNullable<Json>
          flag_type: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          severity?: string
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          details?: NonNullable<Json>
          flag_type?: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          severity?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      general_messages: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          message: string
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          message: string
          title: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          message?: string
          title?: string
        }
        Relationships: []
      }
      generated_images: {
        Row: {
          created_at: string
          id: string
          image_url: string
          prompt: string
          provider: string | null
          related_topic: string | null
          tags: string[] | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_url: string
          prompt: string
          provider?: string | null
          related_topic?: string | null
          tags?: string[] | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string
          prompt?: string
          provider?: string | null
          related_topic?: string | null
          tags?: string[] | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "generated_images_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "generated_images_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      generated_lessons: {
        Row: {
          created_at: string
          id: string
          key_points: string[]
          objectives: string[]
          original_text: string | null
          recording_id: string | null
          summary: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          key_points: string[]
          objectives: string[]
          original_text?: string | null
          recording_id?: string | null
          summary: string
          title: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          key_points?: string[]
          objectives?: string[]
          original_text?: string | null
          recording_id?: string | null
          summary?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "generated_lessons_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "generated_lessons_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "generated_lessons_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      generated_websites: {
        Row: {
          created_at: string
          css_code: string
          description: string | null
          html_code: string
          id: string
          is_favorite: boolean | null
          js_code: string | null
          preview_url: string | null
          prompt: string
          tags: string[] | null
          title: string
          updated_at: string
          user_id: string
          view_count: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          css_code: string
          description?: string | null
          html_code: string
          id?: string
          is_favorite?: boolean | null
          js_code?: string | null
          preview_url?: string | null
          prompt: string
          tags?: string[] | null
          title: string
          updated_at?: string
          user_id: string
          view_count?: number | null
        }
        Update: {
          created_at?: string
          css_code?: string
          description?: string | null
          html_code?: string
          id?: string
          is_favorite?: boolean | null
          js_code?: string | null
          preview_url?: string | null
          prompt?: string
          tags?: string[] | null
          title?: string
          updated_at?: string
          user_id?: string
          view_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "generated_websites_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "generated_websites_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      group_members: {
        Row: {
          group_id: string
          id: string
          joined_at: string
          role: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          id?: string
          joined_at?: string
          role?: string
          status?: string
          user_id: string
        }
        Update: {
          group_id?: string
          id?: string
          joined_at?: string
          role?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      group_messages: {
        Row: {
          created_at: string
          group_id: string
          id: string
          media_url: string | null
          message: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          media_url?: string | null
          message: string
          user_id: string
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          media_url?: string | null
          message?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_messages_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      groups: {
        Row: {
          avatar_url: string | null
          created_at: string
          description: string | null
          entry_fee_stars: number | null
          group_type: string
          id: string
          indexable: boolean | null
          is_suspended: boolean | null
          member_count: number | null
          name: string
          owner_id: string
          slug: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          description?: string | null
          entry_fee_stars?: number | null
          group_type?: string
          id?: string
          indexable?: boolean | null
          is_suspended?: boolean | null
          member_count?: number | null
          name: string
          owner_id: string
          slug?: string | null
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          description?: string | null
          entry_fee_stars?: number | null
          group_type?: string
          id?: string
          indexable?: boolean | null
          is_suspended?: boolean | null
          member_count?: number | null
          name?: string
          owner_id?: string
          slug?: string | null
        }
        Relationships: []
      }
      guide_progress: {
        Row: {
          completed: boolean | null
          created_at: string | null
          current_step: number | null
          feature: string
          id: string
          last_seen: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed?: boolean | null
          created_at?: string | null
          current_step?: number | null
          feature: string
          id?: string
          last_seen?: string | null
          user_id: string
        }
        Update: {
          completed?: boolean | null
          created_at?: string | null
          current_step?: number | null
          feature?: string
          id?: string
          last_seen?: string | null
          user_id?: string
        }
        Relationships: []
      }
      hidden_posts: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: []
      }
      hot_topics: {
        Row: {
          id: string
          marked_at: string | null
          post_id: string
          reactions_count: number | null
          views_count: number | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          marked_at?: string | null
          post_id: string
          reactions_count?: number | null
          views_count?: number | null
        }
        Update: {
          id?: string
          marked_at?: string | null
          post_id?: string
          reactions_count?: number | null
          views_count?: number | null
        }
        Relationships: []
      }
      integration_tokens: {
        Row: {
          access_token: string
          created_at: string
          expires_at: string | null
          id: string
          provider: string
          refresh_token: string | null
          scope: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_token: string
          created_at?: string
          expires_at?: string | null
          id: string
          provider: string
          refresh_token?: string | null
          scope?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          provider?: string
          refresh_token?: string | null
          scope?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "integration_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "integration_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_files: {
        Row: {
          created_at: string | null
          external_id: string | null
          extracted_text: string | null
          file_size: number | null
          file_type: string | null
          folder_id: string
          full_text_url: string | null
          id: string
          mime_type: string | null
          name: string
          processed: boolean | null
          source_type: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          external_id?: string | null
          extracted_text?: string | null
          file_size?: number | null
          file_type?: string | null
          folder_id: string
          full_text_url?: string | null
          id: string
          mime_type?: string | null
          name: string
          processed?: boolean | null
          source_type?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          external_id?: string | null
          extracted_text?: string | null
          file_size?: number | null
          file_type?: string | null
          folder_id?: string
          full_text_url?: string | null
          id?: string
          mime_type?: string | null
          name?: string
          processed?: boolean | null
          source_type?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      kb_folders: {
        Row: {
          created_at: string | null
          credits_allocated: number | null
          credits_used: number | null
          description: string | null
          id: string
          is_archived: boolean | null
          name: string
          share_code: string | null
          share_current_uses: number | null
          share_expires_at: string | null
          share_max_uses: number | null
          share_password: string | null
          share_permission: string | null
          storage_limit: number | null
          storage_used: number | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          credits_allocated?: number | null
          credits_used?: number | null
          description?: string | null
          id: string
          is_archived?: boolean | null
          name: string
          share_code?: string | null
          share_current_uses?: number | null
          share_expires_at?: string | null
          share_max_uses?: number | null
          share_password?: string | null
          share_permission?: string | null
          storage_limit?: number | null
          storage_used?: number | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          credits_allocated?: number | null
          credits_used?: number | null
          description?: string | null
          id?: string
          is_archived?: boolean | null
          name?: string
          share_code?: string | null
          share_current_uses?: number | null
          share_expires_at?: string | null
          share_max_uses?: number | null
          share_password?: string | null
          share_permission?: string | null
          storage_limit?: number | null
          storage_used?: number | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      kb_sync_sources: {
        Row: {
          access_token: string | null
          created_at: string | null
          id: string
          last_sync: string | null
          refresh_token: string | null
          source_type: string
          sync_interval: string | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_token?: string | null
          created_at?: string | null
          id?: string
          last_sync?: string | null
          refresh_token?: string | null
          source_type: string
          sync_interval?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          access_token?: string | null
          created_at?: string | null
          id?: string
          last_sync?: string | null
          refresh_token?: string | null
          source_type?: string
          sync_interval?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      learning_history: {
        Row: {
          created_at: string
          duration: number | null
          id: string
          mode: string | null
          notes: string | null
          performance: string | null
          subject: string
          topic: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration?: number | null
          id?: string
          mode?: string | null
          notes?: string | null
          performance?: string | null
          subject: string
          topic: string
          user_id: string
        }
        Update: {
          created_at?: string
          duration?: number | null
          id?: string
          mode?: string | null
          notes?: string | null
          performance?: string | null
          subject?: string
          topic?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "learning_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_progress: {
        Row: {
          code_saves: Json | null
          completed_steps: string[] | null
          created_at: string | null
          current_step: number | null
          id: string
          path_id: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_saves?: Json | null
          completed_steps?: string[] | null
          created_at?: string | null
          current_step?: number | null
          id?: string
          path_id: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          code_saves?: Json | null
          completed_steps?: string[] | null
          created_at?: string | null
          current_step?: number | null
          id?: string
          path_id?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      lessons: {
        Row: {
          content: NonNullable<Json>
          course_id: string | null
          created_at: string
          created_by_id: string
          id: string
          title: string
          transcript_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          course_id?: string | null
          created_at?: string
          created_by_id: string
          id?: string
          title: string
          transcript_id?: string | null
          updated_at?: string
        }
        Update: {
          content?: NonNullable<Json>
          course_id?: string | null
          created_at?: string
          created_by_id?: string
          id?: string
          title?: string
          transcript_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lessons_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lessons_created_by_id_fkey"
            columns: ["created_by_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lessons_created_by_id_fkey"
            columns: ["created_by_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      live_ai_features: {
        Row: {
          context: Json | null
          created_at: string
          feature_type: string
          id: string
          result: Json | null
          status: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          context?: Json | null
          created_at?: string
          feature_type: string
          id?: string
          result?: Json | null
          status?: string | null
          user_id: string
        }
        Update: {
          context?: Json | null
          created_at?: string
          feature_type?: string
          id?: string
          result?: Json | null
          status?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_ai_features_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_ai_features_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      live_chat_sessions: {
        Row: {
          created_at: string
          id: string
          last_message_at: string
          session_data: Json | null
          user_email: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_message_at?: string
          session_data?: Json | null
          user_email: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          last_message_at?: string
          session_data?: Json | null
          user_email?: string
          user_id?: string | null
        }
        Relationships: []
      }
      live_sessions: {
        Row: {
          ended_at: string | null
          host_id: string
          id: string
          participants: string[] | null
          settings: Json | null
          started_at: string
          status: Database["public"]["Enums"]["session_status"]
          title: string
        }
        ComputedFields: never
        Insert: {
          ended_at?: string | null
          host_id: string
          id?: string
          participants?: string[] | null
          settings?: Json | null
          started_at?: string
          status?: Database["public"]["Enums"]["session_status"]
          title: string
        }
        Update: {
          ended_at?: string | null
          host_id?: string
          id?: string
          participants?: string[] | null
          settings?: Json | null
          started_at?: string
          status?: Database["public"]["Enums"]["session_status"]
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_sessions_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_sessions_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_deliveries: {
        Row: {
          amount_charged: number | null
          amount_paid: number | null
          buyer_id: string
          created_at: string
          customer_address: string | null
          customer_email: string | null
          customer_location: string | null
          customer_name: string | null
          customer_phone: string | null
          delivery_date: string | null
          delivery_method: string
          id: string
          invoice_url: string | null
          offers_refund: boolean | null
          order_id: string | null
          product_id: string
          seller_address: string | null
          seller_email: string | null
          seller_id: string
          seller_location: string | null
          seller_name: string | null
          seller_note: string | null
          seller_website: string | null
          seller_whatsapp: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_charged?: number | null
          amount_paid?: number | null
          buyer_id: string
          created_at?: string
          customer_address?: string | null
          customer_email?: string | null
          customer_location?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          delivery_date?: string | null
          delivery_method?: string
          id?: string
          invoice_url?: string | null
          offers_refund?: boolean | null
          order_id?: string | null
          product_id: string
          seller_address?: string | null
          seller_email?: string | null
          seller_id: string
          seller_location?: string | null
          seller_name?: string | null
          seller_note?: string | null
          seller_website?: string | null
          seller_whatsapp?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_charged?: number | null
          amount_paid?: number | null
          buyer_id?: string
          created_at?: string
          customer_address?: string | null
          customer_email?: string | null
          customer_location?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          delivery_date?: string | null
          delivery_method?: string
          id?: string
          invoice_url?: string | null
          offers_refund?: boolean | null
          order_id?: string | null
          product_id?: string
          seller_address?: string | null
          seller_email?: string | null
          seller_id?: string
          seller_location?: string | null
          seller_name?: string | null
          seller_note?: string | null
          seller_website?: string | null
          seller_whatsapp?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_offers: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          completion_requirements: string
          created_at: string
          id: string
          offer_description: string
          offer_title: string
          offer_url: string
          reward_amount: number
          status: string
          total_cost: number
          user_id: string
          worker_count: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          completion_requirements: string
          created_at?: string
          id?: string
          offer_description: string
          offer_title: string
          offer_url: string
          reward_amount?: number
          status?: string
          total_cost?: number
          user_id: string
          worker_count?: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          completion_requirements?: string
          created_at?: string
          id?: string
          offer_description?: string
          offer_title?: string
          offer_url?: string
          reward_amount?: number
          status?: string
          total_cost?: number
          user_id?: string
          worker_count?: number
        }
        Relationships: []
      }
      memories: {
        Row: {
          category: string
          content: string
          created_at: string
          id: string
          importance: number | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category: string
          content: string
          created_at?: string
          id?: string
          importance?: number | null
          title: string
          user_id: string
        }
        Update: {
          category?: string
          content?: string
          created_at?: string
          id?: string
          importance?: number | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      memory_entries: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          id: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data: NonNullable<Json>
          id?: string
          type: string
          user_id: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memory_entries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memory_entries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      message_delivery_prefs: {
        Row: {
          friends_of_friends: string
          group_members: string
          others: string
          page_followers: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          friends_of_friends?: string
          group_members?: string
          others?: string
          page_followers?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          friends_of_friends?: string
          group_members?: string
          others?: string
          page_followers?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      messages: {
        Row: {
          body: string
          channel: string
          created_at: string
          delivered: boolean | null
          from_user_id: string
          id: string
          media_url: string | null
          to_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          channel?: string
          created_at?: string
          delivered?: boolean | null
          from_user_id: string
          id?: string
          media_url?: string | null
          to_user_id?: string | null
        }
        Update: {
          body?: string
          channel?: string
          created_at?: string
          delivered?: boolean | null
          from_user_id?: string
          id?: string
          media_url?: string | null
          to_user_id?: string | null
        }
        Relationships: []
      }
      monetization_events: {
        Row: {
          created_at: string
          creator_amount: number
          creator_id: string | null
          event_type: string
          id: string
          meta: NonNullable<Json>
          musician_amount: number
          musician_id: string | null
          ngn_gross: number
          platform_amount: number
          post_id: string | null
          stars_spent: number
          storyline_id: string | null
          viewer_cashback: number
          viewer_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          creator_amount?: number
          creator_id?: string | null
          event_type: string
          id?: string
          meta?: NonNullable<Json>
          musician_amount?: number
          musician_id?: string | null
          ngn_gross?: number
          platform_amount?: number
          post_id?: string | null
          stars_spent?: number
          storyline_id?: string | null
          viewer_cashback?: number
          viewer_id?: string | null
        }
        Update: {
          created_at?: string
          creator_amount?: number
          creator_id?: string | null
          event_type?: string
          id?: string
          meta?: NonNullable<Json>
          musician_amount?: number
          musician_id?: string | null
          ngn_gross?: number
          platform_amount?: number
          post_id?: string | null
          stars_spent?: number
          storyline_id?: string | null
          viewer_cashback?: number
          viewer_id?: string | null
        }
        Relationships: []
      }
      music_offers: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          artist_name: string
          created_at: string
          id: string
          listen_duration: number
          music_title: string
          music_url: string
          reward_amount: number
          status: string
          total_cost: number
          user_id: string
          worker_count: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          artist_name: string
          created_at?: string
          id?: string
          listen_duration?: number
          music_title: string
          music_url: string
          reward_amount?: number
          status?: string
          total_cost?: number
          user_id: string
          worker_count?: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          artist_name?: string
          created_at?: string
          id?: string
          listen_duration?: number
          music_title?: string
          music_url?: string
          reward_amount?: number
          status?: string
          total_cost?: number
          user_id?: string
          worker_count?: number
        }
        Relationships: []
      }
      music_tracks: {
        Row: {
          artist_id: string | null
          artist_name: string
          audio_url: string
          cover_url: string | null
          created_at: string | null
          duration_seconds: number | null
          external_id: string | null
          genre: string | null
          id: string
          last_used_at: string | null
          source: string | null
          status: string | null
          title: string
          updated_at: string | null
          usage_count: number | null
          youtube_id: string | null
        }
        ComputedFields: never
        Insert: {
          artist_id?: string | null
          artist_name: string
          audio_url: string
          cover_url?: string | null
          created_at?: string | null
          duration_seconds?: number | null
          external_id?: string | null
          genre?: string | null
          id?: string
          last_used_at?: string | null
          source?: string | null
          status?: string | null
          title: string
          updated_at?: string | null
          usage_count?: number | null
          youtube_id?: string | null
        }
        Update: {
          artist_id?: string | null
          artist_name?: string
          audio_url?: string
          cover_url?: string | null
          created_at?: string | null
          duration_seconds?: number | null
          external_id?: string | null
          genre?: string | null
          id?: string
          last_used_at?: string | null
          source?: string | null
          status?: string | null
          title?: string
          updated_at?: string | null
          usage_count?: number | null
          youtube_id?: string | null
        }
        Relationships: []
      }
      notifications: {
        Row: {
          action_url: string | null
          created_at: string
          icon: string | null
          id: string
          message: string
          read: boolean
          sent_at: string
          title: string
          type: Database["public"]["Enums"]["notification_type"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_url?: string | null
          created_at?: string
          icon?: string | null
          id?: string
          message: string
          read?: boolean
          sent_at?: string
          title: string
          type: Database["public"]["Enums"]["notification_type"]
          user_id: string
        }
        Update: {
          action_url?: string | null
          created_at?: string
          icon?: string | null
          id?: string
          message?: string
          read?: boolean
          sent_at?: string
          title?: string
          type?: Database["public"]["Enums"]["notification_type"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      offer_task_completions: {
        Row: {
          completed_at: string | null
          created_at: string
          id: string
          naira_credited: number
          provider: string
          stars_credited: number
          status: string
          task_id: string | null
          task_title: string | null
          transaction_id: string | null
          user_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          id?: string
          naira_credited?: number
          provider?: string
          stars_credited?: number
          status?: string
          task_id?: string | null
          task_title?: string | null
          transaction_id?: string | null
          user_id: string
          username?: string | null
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          id?: string
          naira_credited?: number
          provider?: string
          stars_credited?: number
          status?: string
          task_id?: string | null
          task_title?: string | null
          transaction_id?: string | null
          user_id?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "offer_task_completions_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "offer_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      offer_tasks: {
        Row: {
          active: boolean
          category: string
          created_at: string
          created_by: string | null
          description: string | null
          est_minutes: number
          featured: boolean
          id: string
          image_url: string | null
          instructions: string | null
          payout_naira: number
          payout_stars: number
          provider: string
          title: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          est_minutes?: number
          featured?: boolean
          id?: string
          image_url?: string | null
          instructions?: string | null
          payout_naira?: number
          payout_stars?: number
          provider?: string
          title: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          active?: boolean
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          est_minutes?: number
          featured?: boolean
          id?: string
          image_url?: string | null
          instructions?: string | null
          payout_naira?: number
          payout_stars?: number
          provider?: string
          title?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: []
      }
      orders: {
        Row: {
          amount_ngn: number
          buyer_user_id: string
          created_at: string
          id: string
          product_id: string
          seller_user_id: string
          shipping_address: string | null
          status: string
          txn_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_ngn: number
          buyer_user_id: string
          created_at?: string
          id?: string
          product_id: string
          seller_user_id: string
          shipping_address?: string | null
          status?: string
          txn_id?: string | null
        }
        Update: {
          amount_ngn?: number
          buyer_user_id?: string
          created_at?: string
          id?: string
          product_id?: string
          seller_user_id?: string
          shipping_address?: string | null
          status?: string
          txn_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_txn_id_fkey"
            columns: ["txn_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_requests: {
        Row: {
          account_info: NonNullable<Json>
          admin_notes: string | null
          amount: number
          countdown_end: string | null
          created_at: string | null
          currency_symbol: string | null
          id: string
          payment_method: string
          processed_at: string | null
          status: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          account_info: NonNullable<Json>
          admin_notes?: string | null
          amount: number
          countdown_end?: string | null
          created_at?: string | null
          currency_symbol?: string | null
          id?: string
          payment_method: string
          processed_at?: string | null
          status?: string | null
          user_id?: string | null
        }
        Update: {
          account_info?: NonNullable<Json>
          admin_notes?: string | null
          amount?: number
          countdown_end?: string | null
          created_at?: string | null
          currency_symbol?: string | null
          id?: string
          payment_method?: string
          processed_at?: string | null
          status?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          currency: string
          id: string
          payment_type: string
          paystack_reference: string | null
          processed_at: string | null
          status: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          currency?: string
          id?: string
          payment_type: string
          paystack_reference?: string | null
          processed_at?: string | null
          status?: string | null
          user_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          id?: string
          payment_type?: string
          paystack_reference?: string | null
          processed_at?: string | null
          status?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      post_comments: {
        Row: {
          content: string
          created_at: string
          id: string
          image_url: string | null
          is_edited: boolean | null
          is_hidden: boolean | null
          post_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          image_url?: string | null
          is_edited?: boolean | null
          is_hidden?: boolean | null
          post_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          image_url?: string | null
          is_edited?: boolean | null
          is_hidden?: boolean | null
          post_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_insight_unlocks: {
        Row: {
          expires_at: string
          id: string
          post_id: string
          unlocked_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          id?: string
          post_id: string
          unlocked_at?: string
          user_id: string
        }
        Update: {
          expires_at?: string
          id?: string
          post_id?: string
          unlocked_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_insight_unlocks_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_likes: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_reports: {
        Row: {
          admin_action: string | null
          admin_notes: string | null
          created_at: string
          id: string
          post_id: string
          reason: string
          reporter_user_id: string
          status: string | null
        }
        ComputedFields: never
        Insert: {
          admin_action?: string | null
          admin_notes?: string | null
          created_at?: string
          id?: string
          post_id: string
          reason: string
          reporter_user_id: string
          status?: string | null
        }
        Update: {
          admin_action?: string | null
          admin_notes?: string | null
          created_at?: string
          id?: string
          post_id?: string
          reason?: string
          reporter_user_id?: string
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "post_reports_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_shares: {
        Row: {
          created_at: string
          id: string
          post_id: string
          share_type: string
          target_group_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          share_type: string
          target_group_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          share_type?: string
          target_group_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_shares_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_shares_target_group_id_fkey"
            columns: ["target_group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      post_views: {
        Row: {
          id: string
          is_first_view: boolean
          post_id: string
          stars_charged: number
          user_id: string
          viewed_at: string
          watch_duration_seconds: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          is_first_view?: boolean
          post_id: string
          stars_charged?: number
          user_id: string
          viewed_at?: string
          watch_duration_seconds?: number
        }
        Update: {
          id?: string
          is_first_view?: boolean
          post_id?: string
          stars_charged?: number
          user_id?: string
          viewed_at?: string
          watch_duration_seconds?: number
        }
        Relationships: [
          {
            foreignKeyName: "post_views_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          ad_attached: boolean | null
          admin_action: string | null
          body: string
          boost_until: string | null
          boosted: boolean | null
          category: string
          comments_count: number | null
          comments_enabled: boolean
          created_at: string
          disabled: boolean | null
          featured_rank: number | null
          group_id: string | null
          id: string
          is_private: boolean | null
          is_repost: boolean | null
          is_story: boolean
          likes_count: number | null
          media_type: string | null
          media_urls: string[] | null
          music_duration_seconds: number | null
          music_start_seconds: number | null
          music_track_id: string | null
          pinned: boolean
          post_status: string | null
          rating: number | null
          reports_count: number | null
          requires_approval: boolean | null
          send_count: number
          share_count: number
          star_price: number | null
          star_price_paid: number | null
          status: string
          thumbnail_url: string | null
          title: string
          uploader_id: string | null
          user_id: string
          view_count: number | null
          views_visible: boolean
        }
        ComputedFields: never
        Insert: {
          ad_attached?: boolean | null
          admin_action?: string | null
          body: string
          boost_until?: string | null
          boosted?: boolean | null
          category?: string
          comments_count?: number | null
          comments_enabled?: boolean
          created_at?: string
          disabled?: boolean | null
          featured_rank?: number | null
          group_id?: string | null
          id?: string
          is_private?: boolean | null
          is_repost?: boolean | null
          is_story?: boolean
          likes_count?: number | null
          media_type?: string | null
          media_urls?: string[] | null
          music_duration_seconds?: number | null
          music_start_seconds?: number | null
          music_track_id?: string | null
          pinned?: boolean
          post_status?: string | null
          rating?: number | null
          reports_count?: number | null
          requires_approval?: boolean | null
          send_count?: number
          share_count?: number
          star_price?: number | null
          star_price_paid?: number | null
          status?: string
          thumbnail_url?: string | null
          title: string
          uploader_id?: string | null
          user_id: string
          view_count?: number | null
          views_visible?: boolean
        }
        Update: {
          ad_attached?: boolean | null
          admin_action?: string | null
          body?: string
          boost_until?: string | null
          boosted?: boolean | null
          category?: string
          comments_count?: number | null
          comments_enabled?: boolean
          created_at?: string
          disabled?: boolean | null
          featured_rank?: number | null
          group_id?: string | null
          id?: string
          is_private?: boolean | null
          is_repost?: boolean | null
          is_story?: boolean
          likes_count?: number | null
          media_type?: string | null
          media_urls?: string[] | null
          music_duration_seconds?: number | null
          music_start_seconds?: number | null
          music_track_id?: string | null
          pinned?: boolean
          post_status?: string | null
          rating?: number | null
          reports_count?: number | null
          requires_approval?: boolean | null
          send_count?: number
          share_count?: number
          star_price?: number | null
          star_price_paid?: number | null
          status?: string
          thumbnail_url?: string | null
          title?: string
          uploader_id?: string | null
          user_id?: string
          view_count?: number | null
          views_visible?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "posts_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "posts_music_track_id_fkey"
            columns: ["music_track_id"]
            isOneToOne: false
            referencedRelation: "music_tracks"
            referencedColumns: ["id"]
          },
        ]
      }
      pricing_tiers: {
        Row: {
          access_to_advanced_ai: boolean | null
          access_to_cbt: boolean | null
          access_to_voice_features: boolean | null
          access_to_website_generator: boolean | null
          billing_period: string | null
          created_at: string
          description: string | null
          features: string[]
          id: string
          is_active: boolean | null
          max_chats: number | null
          max_generations: number | null
          max_projects: number | null
          name: string
          price_naira: number
          priority: number | null
        }
        ComputedFields: never
        Insert: {
          access_to_advanced_ai?: boolean | null
          access_to_cbt?: boolean | null
          access_to_voice_features?: boolean | null
          access_to_website_generator?: boolean | null
          billing_period?: string | null
          created_at?: string
          description?: string | null
          features: string[]
          id?: string
          is_active?: boolean | null
          max_chats?: number | null
          max_generations?: number | null
          max_projects?: number | null
          name: string
          price_naira: number
          priority?: number | null
        }
        Update: {
          access_to_advanced_ai?: boolean | null
          access_to_cbt?: boolean | null
          access_to_voice_features?: boolean | null
          access_to_website_generator?: boolean | null
          billing_period?: string | null
          created_at?: string
          description?: string | null
          features?: string[]
          id?: string
          is_active?: boolean | null
          max_chats?: number | null
          max_generations?: number | null
          max_projects?: number | null
          name?: string
          price_naira?: number
          priority?: number | null
        }
        Relationships: []
      }
      private_messages: {
        Row: {
          created_at: string
          expires_at: string | null
          from_user_id: string
          id: string
          is_deleted: boolean | null
          is_system: boolean
          media_url: string | null
          message: string
          read_at: string | null
          to_user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          from_user_id: string
          id?: string
          is_deleted?: boolean | null
          is_system?: boolean
          media_url?: string | null
          message: string
          read_at?: string | null
          to_user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          from_user_id?: string
          id?: string
          is_deleted?: boolean | null
          is_system?: boolean
          media_url?: string | null
          message?: string
          read_at?: string | null
          to_user_id?: string
        }
        Relationships: []
      }
      processed_payment_references: {
        Row: {
          amount: number
          created_at: string
          purpose: string
          reference: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          purpose: string
          reference: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          purpose?: string
          reference?: string
          user_id?: string
        }
        Relationships: []
      }
      product_card_sounds: {
        Row: {
          active: boolean
          created_at: string
          id: string
          sort_order: number
          title: string
          url: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          sort_order?: number
          title: string
          url: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          sort_order?: number
          title?: string
          url?: string
        }
        Relationships: []
      }
      product_likes: {
        Row: {
          created_at: string
          id: string
          product_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          product_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          product_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_likes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_reviews: {
        Row: {
          created_at: string
          id: string
          product_id: string
          rating: number
          review: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          product_id: string
          rating: number
          review?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          product_id?: string
          rating?: number
          review?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_reviews_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          approval_status: string
          approved_at: string | null
          approved_by: string | null
          created_at: string
          delivery_options: string | null
          description: string
          featured: boolean | null
          id: string
          images: string[] | null
          price_ngn: number
          rejection_reason: string | null
          seller_contact: string | null
          seller_user_id: string
          status: string
          stock: number | null
          title: string
        }
        ComputedFields: never
        Insert: {
          approval_status?: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          delivery_options?: string | null
          description: string
          featured?: boolean | null
          id?: string
          images?: string[] | null
          price_ngn: number
          rejection_reason?: string | null
          seller_contact?: string | null
          seller_user_id: string
          status?: string
          stock?: number | null
          title: string
        }
        Update: {
          approval_status?: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          delivery_options?: string | null
          description?: string
          featured?: boolean | null
          id?: string
          images?: string[] | null
          price_ngn?: number
          rejection_reason?: string | null
          seller_contact?: string | null
          seller_user_id?: string
          status?: string
          stock?: number | null
          title?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          credits: number | null
          custom_instructions: string | null
          email: string | null
          id: string
          name: string | null
          onboarding_completed: boolean | null
          onboarding_data: Json | null
          preferences: Json | null
          updated_at: string
          xp: number | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          credits?: number | null
          custom_instructions?: string | null
          email?: string | null
          id: string
          name?: string | null
          onboarding_completed?: boolean | null
          onboarding_data?: Json | null
          preferences?: Json | null
          updated_at?: string
          xp?: number | null
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          credits?: number | null
          custom_instructions?: string | null
          email?: string | null
          id?: string
          name?: string | null
          onboarding_completed?: boolean | null
          onboarding_data?: Json | null
          preferences?: Json | null
          updated_at?: string
          xp?: number | null
        }
        Relationships: []
      }
      project_files: {
        Row: {
          content: string | null
          created_at: string
          file_type: string | null
          id: string
          name: string
          project_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          created_at?: string
          file_type?: string | null
          id?: string
          name: string
          project_id: string
        }
        Update: {
          content?: string | null
          created_at?: string
          file_type?: string | null
          id?: string
          name?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_files_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_tasks: {
        Row: {
          created_at: string
          description: string | null
          id: string
          priority: string | null
          project_id: string
          status: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          priority?: string | null
          project_id: string
          status?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          priority?: string | null
          project_id?: string
          status?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          settings: Json | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          settings?: Json | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          settings?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      purchases: {
        Row: {
          amount: number
          buyer_id: string
          course_id: string
          created_at: string
          id: string
          payment_status: Database["public"]["Enums"]["payment_status"]
          paystack_reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          buyer_id: string
          course_id: string
          created_at?: string
          id?: string
          payment_status?: Database["public"]["Enums"]["payment_status"]
          paystack_reference?: string | null
        }
        Update: {
          amount?: number
          buyer_id?: string
          course_id?: string
          created_at?: string
          id?: string
          payment_status?: Database["public"]["Enums"]["payment_status"]
          paystack_reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchases_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_attempts: {
        Row: {
          answers: NonNullable<Json>
          completed_at: string
          feedback: Json | null
          id: string
          quiz_id: string
          score: number | null
          student_id: string
        }
        ComputedFields: never
        Insert: {
          answers: NonNullable<Json>
          completed_at?: string
          feedback?: Json | null
          id?: string
          quiz_id: string
          score?: number | null
          student_id: string
        }
        Update: {
          answers?: NonNullable<Json>
          completed_at?: string
          feedback?: Json | null
          id?: string
          quiz_id?: string
          score?: number | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_attempts_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_attempts_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_attempts_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      quizzes: {
        Row: {
          course_id: string | null
          created_at: string
          created_by_id: string
          description: string | null
          difficulty: Database["public"]["Enums"]["quiz_difficulty"]
          id: string
          questions: NonNullable<Json>
          rubric: Json | null
          time_limit: number | null
          title: string
        }
        ComputedFields: never
        Insert: {
          course_id?: string | null
          created_at?: string
          created_by_id: string
          description?: string | null
          difficulty?: Database["public"]["Enums"]["quiz_difficulty"]
          id?: string
          questions: NonNullable<Json>
          rubric?: Json | null
          time_limit?: number | null
          title: string
        }
        Update: {
          course_id?: string | null
          created_at?: string
          created_by_id?: string
          description?: string | null
          difficulty?: Database["public"]["Enums"]["quiz_difficulty"]
          id?: string
          questions?: NonNullable<Json>
          rubric?: Json | null
          time_limit?: number | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "quizzes_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quizzes_created_by_id_fkey"
            columns: ["created_by_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quizzes_created_by_id_fkey"
            columns: ["created_by_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      recordings: {
        Row: {
          audio_data: string
          created_at: string
          duration: number
          id: string
          session_id: string | null
          title: string
          transcript: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          audio_data: string
          created_at?: string
          duration: number
          id?: string
          session_id?: string | null
          title: string
          transcript: NonNullable<Json>
          user_id: string
        }
        Update: {
          audio_data?: string
          created_at?: string
          duration?: number
          id?: string
          session_id?: string | null
          title?: string
          transcript?: NonNullable<Json>
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recordings_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "live_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recordings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recordings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          completed_at: string | null
          created_at: string
          id: string
          referral_code: string
          referred_email: string
          referrer_email: string
          referrer_id: string | null
          reward_amount: number | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          id?: string
          referral_code: string
          referred_email: string
          referrer_email: string
          referrer_id?: string | null
          reward_amount?: number | null
          status?: string | null
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          id?: string
          referral_code?: string
          referred_email?: string
          referrer_email?: string
          referrer_id?: string | null
          reward_amount?: number | null
          status?: string | null
        }
        Relationships: []
      }
      reports: {
        Row: {
          created_at: string
          handled_by: string | null
          id: string
          outcome: string | null
          reason: string
          reporter_user_id: string
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          handled_by?: string | null
          id?: string
          outcome?: string | null
          reason: string
          reporter_user_id: string
          target_id: string
          target_type: string
        }
        Update: {
          created_at?: string
          handled_by?: string | null
          id?: string
          outcome?: string | null
          reason?: string
          reporter_user_id?: string
          target_id?: string
          target_type?: string
        }
        Relationships: []
      }
      review_requests: {
        Row: {
          admin_notes: string | null
          created_at: string | null
          id: string
          message: string | null
          request_type: string
          resolved_at: string | null
          status: string | null
          story_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          created_at?: string | null
          id?: string
          message?: string | null
          request_type: string
          resolved_at?: string | null
          status?: string | null
          story_id?: string | null
          user_id?: string | null
        }
        Update: {
          admin_notes?: string | null
          created_at?: string | null
          id?: string
          message?: string | null
          request_type?: string
          resolved_at?: string | null
          status?: string | null
          story_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "review_requests_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "user_storylines"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_searches: {
        Row: {
          bookmarked: boolean
          created_at: string | null
          id: string
          query: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          bookmarked?: boolean
          created_at?: string | null
          id?: string
          query: string
          user_id?: string | null
        }
        Update: {
          bookmarked?: boolean
          created_at?: string | null
          id?: string
          query?: string
          user_id?: string | null
        }
        Relationships: []
      }
      schools: {
        Row: {
          created_at: string
          domain: string | null
          id: string
          name: string
          settings: Json | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          domain?: string | null
          id?: string
          name: string
          settings?: Json | null
        }
        Update: {
          created_at?: string
          domain?: string | null
          id?: string
          name?: string
          settings?: Json | null
        }
        Relationships: []
      }
      search_trends: {
        Row: {
          created_at: string | null
          daily_count: number | null
          hourly_count: number | null
          id: string
          keyword: string
          last_search_at: string | null
          monthly_count: number | null
          search_count: number | null
          search_date: string | null
          weekly_count: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          daily_count?: number | null
          hourly_count?: number | null
          id?: string
          keyword: string
          last_search_at?: string | null
          monthly_count?: number | null
          search_count?: number | null
          search_date?: string | null
          weekly_count?: number | null
        }
        Update: {
          created_at?: string | null
          daily_count?: number | null
          hourly_count?: number | null
          id?: string
          keyword?: string
          last_search_at?: string | null
          monthly_count?: number | null
          search_count?: number | null
          search_date?: string | null
          weekly_count?: number | null
        }
        Relationships: []
      }
      sessions: {
        Row: {
          expire: string
          sess: NonNullable<Json>
          sid: string
        }
        ComputedFields: never
        Insert: {
          expire: string
          sess: NonNullable<Json>
          sid: string
        }
        Update: {
          expire?: string
          sess?: NonNullable<Json>
          sid?: string
        }
        Relationships: []
      }
      silver_star_transactions: {
        Row: {
          ad_impression_id: string | null
          amount_stars: number
          created_at: string
          creator_amount_ngn: number
          creator_id: string | null
          id: string
          meta: NonNullable<Json>
          platform_amount_ngn: number
          pool_ngn: number
          post_id: string | null
          sound_owner_amount_ngn: number
          sound_owner_id: string | null
          tx_type: string
          user_id: string
          viewer_cashback_ngn: number
        }
        ComputedFields: never
        Insert: {
          ad_impression_id?: string | null
          amount_stars: number
          created_at?: string
          creator_amount_ngn?: number
          creator_id?: string | null
          id?: string
          meta?: NonNullable<Json>
          platform_amount_ngn?: number
          pool_ngn?: number
          post_id?: string | null
          sound_owner_amount_ngn?: number
          sound_owner_id?: string | null
          tx_type: string
          user_id: string
          viewer_cashback_ngn?: number
        }
        Update: {
          ad_impression_id?: string | null
          amount_stars?: number
          created_at?: string
          creator_amount_ngn?: number
          creator_id?: string | null
          id?: string
          meta?: NonNullable<Json>
          platform_amount_ngn?: number
          pool_ngn?: number
          post_id?: string | null
          sound_owner_amount_ngn?: number
          sound_owner_id?: string | null
          tx_type?: string
          user_id?: string
          viewer_cashback_ngn?: number
        }
        Relationships: [
          {
            foreignKeyName: "silver_star_transactions_ad_impression_id_fkey"
            columns: ["ad_impression_id"]
            isOneToOne: false
            referencedRelation: "ad_impressions"
            referencedColumns: ["id"]
          },
        ]
      }
      star_market: {
        Row: {
          created_at: string | null
          id: string
          note: string | null
          price_naira: number
          price_usd: number
          purchase_url: string | null
          stars: number
          status: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          note?: string | null
          price_naira: number
          price_usd: number
          purchase_url?: string | null
          stars: number
          status?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          note?: string | null
          price_naira?: number
          price_usd?: number
          purchase_url?: string | null
          stars?: number
          status?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      star_packages: {
        Row: {
          created_at: string | null
          id: string
          notes: string | null
          price_naira: number
          purchase_url: string | null
          stars: number
          status: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          notes?: string | null
          price_naira: number
          purchase_url?: string | null
          stars: number
          status?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          notes?: string | null
          price_naira?: number
          purchase_url?: string | null
          stars?: number
          status?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      star_rates: {
        Row: {
          created_at: string | null
          id: string
          price_naira: number
          price_usd: number
          stars: number
          status: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          price_naira: number
          price_usd: number
          stars: number
          status?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          price_naira?: number
          price_usd?: number
          stars?: number
          status?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      sticker_usage: {
        Row: {
          created_at: string | null
          id: string
          sticker_id: string | null
          story_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          sticker_id?: string | null
          story_id?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          sticker_id?: string | null
          story_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sticker_usage_sticker_id_fkey"
            columns: ["sticker_id"]
            isOneToOne: false
            referencedRelation: "stickers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sticker_usage_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "user_storylines"
            referencedColumns: ["id"]
          },
        ]
      }
      stickers: {
        Row: {
          created_at: string | null
          creator_id: string | null
          id: string
          image_url: string
          is_featured: boolean | null
          star_price: number | null
          status: string | null
          tags: string[] | null
          title: string
          usage_count: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          creator_id?: string | null
          id?: string
          image_url: string
          is_featured?: boolean | null
          star_price?: number | null
          status?: string | null
          tags?: string[] | null
          title: string
          usage_count?: number | null
        }
        Update: {
          created_at?: string | null
          creator_id?: string | null
          id?: string
          image_url?: string
          is_featured?: boolean | null
          star_price?: number | null
          status?: string | null
          tags?: string[] | null
          title?: string
          usage_count?: number | null
        }
        Relationships: []
      }
      story_transactions: {
        Row: {
          created_at: string | null
          id: string
          platform_earn: number
          stars_spent: number
          story_id: string | null
          uploader_earn: number
          uploader_id: string | null
          viewer_earn: number
          viewer_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          platform_earn: number
          stars_spent: number
          story_id?: string | null
          uploader_earn: number
          uploader_id?: string | null
          viewer_earn: number
          viewer_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          platform_earn?: number
          stars_spent?: number
          story_id?: string | null
          uploader_earn?: number
          uploader_id?: string | null
          viewer_earn?: number
          viewer_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "story_transactions_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "user_storylines"
            referencedColumns: ["id"]
          },
        ]
      }
      story_views: {
        Row: {
          id: string
          stars_spent: number | null
          story_id: string | null
          viewed_at: string | null
          viewer_id: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          stars_spent?: number | null
          story_id?: string | null
          viewed_at?: string | null
          viewer_id?: string | null
        }
        Update: {
          id?: string
          stars_spent?: number | null
          story_id?: string | null
          viewed_at?: string | null
          viewer_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "story_views_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "user_storylines"
            referencedColumns: ["id"]
          },
        ]
      }
      storyline_comments: {
        Row: {
          comment: string
          created_at: string
          id: string
          storyline_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          comment: string
          created_at?: string
          id?: string
          storyline_id: string
          user_id: string
        }
        Update: {
          comment?: string
          created_at?: string
          id?: string
          storyline_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "storyline_comments_storyline_id_fkey"
            columns: ["storyline_id"]
            isOneToOne: false
            referencedRelation: "user_storylines"
            referencedColumns: ["id"]
          },
        ]
      }
      storyline_reactions: {
        Row: {
          created_at: string
          id: string
          reaction_type: string
          storyline_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          reaction_type?: string
          storyline_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          reaction_type?: string
          storyline_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "storyline_reactions_storyline_id_fkey"
            columns: ["storyline_id"]
            isOneToOne: false
            referencedRelation: "user_storylines"
            referencedColumns: ["id"]
          },
        ]
      }
      student_profiles: {
        Row: {
          completed_courses: string[] | null
          created_at: string
          id: string
          user_id: string
          weak_topics: string[] | null
        }
        ComputedFields: never
        Insert: {
          completed_courses?: string[] | null
          created_at?: string
          id?: string
          user_id: string
          weak_topics?: string[] | null
        }
        Update: {
          completed_courses?: string[] | null
          created_at?: string
          id?: string
          user_id?: string
          weak_topics?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "student_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      study_plans: {
        Row: {
          created_at: string
          deadline: string | null
          exam_type: Database["public"]["Enums"]["exam_type"] | null
          hours_per_day: number | null
          id: string
          progress: Json | null
          schedule: Json | null
          subjects: string[]
          title: string
          updated_at: string
          user_id: string
          weak_areas: string[] | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deadline?: string | null
          exam_type?: Database["public"]["Enums"]["exam_type"] | null
          hours_per_day?: number | null
          id?: string
          progress?: Json | null
          schedule?: Json | null
          subjects: string[]
          title: string
          updated_at?: string
          user_id: string
          weak_areas?: string[] | null
        }
        Update: {
          created_at?: string
          deadline?: string | null
          exam_type?: Database["public"]["Enums"]["exam_type"] | null
          hours_per_day?: number | null
          id?: string
          progress?: Json | null
          schedule?: Json | null
          subjects?: string[]
          title?: string
          updated_at?: string
          user_id?: string
          weak_areas?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "study_plans_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "study_plans_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          auto_renew: boolean | null
          created_at: string
          expires_at: string
          id: string
          paystack_reference: string | null
          started_at: string
          status: string | null
          tier_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_renew?: boolean | null
          created_at?: string
          expires_at: string
          id?: string
          paystack_reference?: string | null
          started_at?: string
          status?: string | null
          tier_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          auto_renew?: boolean | null
          created_at?: string
          expires_at?: string
          id?: string
          paystack_reference?: string | null
          started_at?: string
          status?: string | null
          tier_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_tier_id_fkey"
            columns: ["tier_id"]
            isOneToOne: false
            referencedRelation: "pricing_tiers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      suggestion_card_sounds: {
        Row: {
          active: boolean
          created_at: string
          id: string
          sort_order: number
          title: string
          url: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          sort_order?: number
          title: string
          url: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          sort_order?: number
          title?: string
          url?: string
        }
        Relationships: []
      }
      synced_files: {
        Row: {
          content: string | null
          external_id: string
          external_parent_id: string | null
          id: string
          metadata: Json | null
          mime_type: string | null
          name: string
          size: number | null
          source_type: string
          synced_at: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          external_id: string
          external_parent_id?: string | null
          id: string
          metadata?: Json | null
          mime_type?: string | null
          name: string
          size?: number | null
          source_type: string
          synced_at?: string
          type: string
          user_id: string
        }
        Update: {
          content?: string | null
          external_id?: string
          external_parent_id?: string | null
          id?: string
          metadata?: Json | null
          mime_type?: string | null
          name?: string
          size?: number | null
          source_type?: string
          synced_at?: string
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "synced_files_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "synced_files_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      system_errors: {
        Row: {
          created_at: string | null
          error_data: Json | null
          error_message: string
          error_type: string
          id: string
          ip_address: string | null
          resolved_at: string | null
          severity: string | null
          stack_trace: string | null
          status: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          error_data?: Json | null
          error_message: string
          error_type: string
          id?: string
          ip_address?: string | null
          resolved_at?: string | null
          severity?: string | null
          stack_trace?: string | null
          status?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          error_data?: Json | null
          error_message?: string
          error_type?: string
          id?: string
          ip_address?: string | null
          resolved_at?: string | null
          severity?: string | null
          stack_trace?: string | null
          status?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      task_clicks: {
        Row: {
          created_at: string
          id: string
          ip_address: string | null
          network_id: string
          offer_id: string | null
          status: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          ip_address?: string | null
          network_id: string
          offer_id?: string | null
          status?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          ip_address?: string | null
          network_id?: string
          offer_id?: string | null
          status?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_clicks_network_id_fkey"
            columns: ["network_id"]
            isOneToOne: false
            referencedRelation: "task_networks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_clicks_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "cached_offers"
            referencedColumns: ["id"]
          },
        ]
      }
      task_completions: {
        Row: {
          amount_earned: number
          completed_at: string
          declined_reason: string | null
          id: string
          status: string
          task_id: string | null
          task_reference_id: string | null
          task_title: string
          task_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_earned?: number
          completed_at?: string
          declined_reason?: string | null
          id?: string
          status?: string
          task_id?: string | null
          task_reference_id?: string | null
          task_title: string
          task_type?: string
          user_id: string
        }
        Update: {
          amount_earned?: number
          completed_at?: string
          declined_reason?: string | null
          id?: string
          status?: string
          task_id?: string | null
          task_reference_id?: string | null
          task_title?: string
          task_type?: string
          user_id?: string
        }
        Relationships: []
      }
      task_ledger: {
        Row: {
          approved_at: string | null
          country: string | null
          created_at: string
          currency: string
          device_id: string | null
          fraud_reserve_percent_applied: number
          fraud_reserve_usd: number
          id: string
          ip_address: string | null
          offer_id: string | null
          offer_name: string | null
          platform_margin_percent_applied: number
          platform_margin_usd: number
          provider_id: string
          provider_payout_usd: number
          provider_transaction_id: string
          reversal_reason: string | null
          reversed_at: string | null
          status: string
          user_id: string
          user_reward_percent_applied: number
          user_reward_stars: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          country?: string | null
          created_at?: string
          currency?: string
          device_id?: string | null
          fraud_reserve_percent_applied: number
          fraud_reserve_usd?: number
          id?: string
          ip_address?: string | null
          offer_id?: string | null
          offer_name?: string | null
          platform_margin_percent_applied: number
          platform_margin_usd?: number
          provider_id: string
          provider_payout_usd?: number
          provider_transaction_id: string
          reversal_reason?: string | null
          reversed_at?: string | null
          status?: string
          user_id: string
          user_reward_percent_applied: number
          user_reward_stars?: number
        }
        Update: {
          approved_at?: string | null
          country?: string | null
          created_at?: string
          currency?: string
          device_id?: string | null
          fraud_reserve_percent_applied?: number
          fraud_reserve_usd?: number
          id?: string
          ip_address?: string | null
          offer_id?: string | null
          offer_name?: string | null
          platform_margin_percent_applied?: number
          platform_margin_usd?: number
          provider_id?: string
          provider_payout_usd?: number
          provider_transaction_id?: string
          reversal_reason?: string | null
          reversed_at?: string | null
          status?: string
          user_id?: string
          user_reward_percent_applied?: number
          user_reward_stars?: number
        }
        Relationships: [
          {
            foreignKeyName: "task_ledger_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "task_provider_config"
            referencedColumns: ["provider_id"]
          },
        ]
      }
      task_networks: {
        Row: {
          created_at: string
          display_name: string
          enabled: boolean
          id: string
          min_seconds_before_valid: number
          postback_secret: string | null
          star_multiplier: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          enabled?: boolean
          id: string
          min_seconds_before_valid?: number
          postback_secret?: string | null
          star_multiplier?: number
        }
        Update: {
          created_at?: string
          display_name?: string
          enabled?: boolean
          id?: string
          min_seconds_before_valid?: number
          postback_secret?: string | null
          star_multiplier?: number
        }
        Relationships: []
      }
      task_provider_config: {
        Row: {
          api_credentials: NonNullable<Json>
          category: string
          country_availability: string[] | null
          created_at: string
          currency: string
          display_name: string
          enabled: boolean
          featured: boolean
          fraud_reserve_percent: number
          maintenance_mode: boolean
          max_reward_stars: number | null
          min_age: number
          min_reward_stars: number | null
          min_seconds_before_valid: number
          platform_margin_percent: number
          postback_secret: string | null
          provider_id: string
          role: string
          sort_order: number
          stars_per_usd_user_share: number
          user_reward_percent: number
        }
        ComputedFields: never
        Insert: {
          api_credentials?: NonNullable<Json>
          category?: string
          country_availability?: string[] | null
          created_at?: string
          currency?: string
          display_name: string
          enabled?: boolean
          featured?: boolean
          fraud_reserve_percent?: number
          maintenance_mode?: boolean
          max_reward_stars?: number | null
          min_age?: number
          min_reward_stars?: number | null
          min_seconds_before_valid?: number
          platform_margin_percent?: number
          postback_secret?: string | null
          provider_id: string
          role: string
          sort_order?: number
          stars_per_usd_user_share?: number
          user_reward_percent?: number
        }
        Update: {
          api_credentials?: NonNullable<Json>
          category?: string
          country_availability?: string[] | null
          created_at?: string
          currency?: string
          display_name?: string
          enabled?: boolean
          featured?: boolean
          fraud_reserve_percent?: number
          maintenance_mode?: boolean
          max_reward_stars?: number | null
          min_age?: number
          min_reward_stars?: number | null
          min_seconds_before_valid?: number
          platform_margin_percent?: number
          postback_secret?: string | null
          provider_id?: string
          role?: string
          sort_order?: number
          stars_per_usd_user_share?: number
          user_reward_percent?: number
        }
        Relationships: []
      }
      task_rules_acceptance: {
        Row: {
          accepted_at: string
          rules_version: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          rules_version?: number
          user_id: string
        }
        Update: {
          accepted_at?: string
          rules_version?: number
          user_id?: string
        }
        Relationships: []
      }
      task_submissions: {
        Row: {
          approval_type: string | null
          approved_at: string | null
          currency_symbol: string
          id: string
          reward_amount: number
          status: string
          submitted_at: string
          task_id: string | null
          user_email: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approval_type?: string | null
          approved_at?: string | null
          currency_symbol?: string
          id?: string
          reward_amount?: number
          status?: string
          submitted_at?: string
          task_id?: string | null
          user_email?: string | null
          user_id: string
        }
        Update: {
          approval_type?: string | null
          approved_at?: string | null
          currency_symbol?: string
          id?: string
          reward_amount?: number
          status?: string
          submitted_at?: string
          task_id?: string | null
          user_email?: string | null
          user_id?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          category: string
          created_at: string
          id: string
          instructions: string
          review_time: number
          reward_amount: number
          status: string
          task_description: string
          task_link: string
          task_name: string
          total_cost: number
          user_id: string
          worker_count: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          category: string
          created_at?: string
          id?: string
          instructions: string
          review_time?: number
          reward_amount?: number
          status?: string
          task_description: string
          task_link: string
          task_name: string
          total_cost?: number
          user_id: string
          worker_count?: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          category?: string
          created_at?: string
          id?: string
          instructions?: string
          review_time?: number
          reward_amount?: number
          status?: string
          task_description?: string
          task_link?: string
          task_name?: string
          total_cost?: number
          user_id?: string
          worker_count?: number
        }
        Relationships: []
      }
      telegram_messages: {
        Row: {
          chat_id: string
          created_at: string
          id: string
          message_text: string
          message_type: string | null
          processed: boolean | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          chat_id: string
          created_at?: string
          id?: string
          message_text: string
          message_type?: string | null
          processed?: boolean | null
          user_id?: string | null
        }
        Update: {
          chat_id?: string
          created_at?: string
          id?: string
          message_text?: string
          message_type?: string | null
          processed?: boolean | null
          user_id?: string | null
        }
        Relationships: []
      }
      templates: {
        Row: {
          category: string | null
          created_at: string | null
          creator_id: string
          css_code: string | null
          description: string | null
          earned_credits: number | null
          html_code: string | null
          id: string
          is_public: boolean | null
          js_code: string | null
          preview_image_url: string | null
          title: string
          updated_at: string | null
          uses_count: number | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string | null
          creator_id: string
          css_code?: string | null
          description?: string | null
          earned_credits?: number | null
          html_code?: string | null
          id?: string
          is_public?: boolean | null
          js_code?: string | null
          preview_image_url?: string | null
          title: string
          updated_at?: string | null
          uses_count?: number | null
        }
        Update: {
          category?: string | null
          created_at?: string | null
          creator_id?: string
          css_code?: string | null
          description?: string | null
          earned_credits?: number | null
          html_code?: string | null
          id?: string
          is_public?: boolean | null
          js_code?: string | null
          preview_image_url?: string | null
          title?: string
          updated_at?: string | null
          uses_count?: number | null
        }
        Relationships: []
      }
      tier_config: {
        Row: {
          daily_add: number
          max_balance: number
          tier: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          daily_add: number
          max_balance: number
          tier: string
          updated_at?: string
        }
        Update: {
          daily_add?: number
          max_balance?: number
          tier?: string
          updated_at?: string
        }
        Relationships: []
      }
      tip_ledger: {
        Row: {
          amount_ngn: number
          created_at: string
          creator_ngn: number
          creator_pct: number
          from_user_id: string | null
          id: string
          music_track_id: string | null
          musician_ngn: number
          musician_pct: number
          platform_ngn: number
          platform_pct: number
          post_id: string | null
          source: string
          star_to_ngn_rate: number
          stars: number
          status: string | null
          to_user_id: string | null
          viewer_ngn: number
          viewer_pct: number
        }
        ComputedFields: never
        Insert: {
          amount_ngn?: number
          created_at?: string
          creator_ngn?: number
          creator_pct?: number
          from_user_id?: string | null
          id?: string
          music_track_id?: string | null
          musician_ngn?: number
          musician_pct?: number
          platform_ngn?: number
          platform_pct?: number
          post_id?: string | null
          source?: string
          star_to_ngn_rate?: number
          stars: number
          status?: string | null
          to_user_id?: string | null
          viewer_ngn?: number
          viewer_pct?: number
        }
        Update: {
          amount_ngn?: number
          created_at?: string
          creator_ngn?: number
          creator_pct?: number
          from_user_id?: string | null
          id?: string
          music_track_id?: string | null
          musician_ngn?: number
          musician_pct?: number
          platform_ngn?: number
          platform_pct?: number
          post_id?: string | null
          source?: string
          star_to_ngn_rate?: number
          stars?: number
          status?: string | null
          to_user_id?: string | null
          viewer_ngn?: number
          viewer_pct?: number
        }
        Relationships: []
      }
      topic_explanations: {
        Row: {
          created_at: string
          examples: Json | null
          explanation: string
          id: string
          related_topics: string[] | null
          subject: string
          topic: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          examples?: Json | null
          explanation: string
          id?: string
          related_topics?: string[] | null
          subject: string
          topic: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          examples?: Json | null
          explanation?: string
          id?: string
          related_topics?: string[] | null
          subject?: string
          topic?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "topic_explanations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "topic_explanations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      transactions: {
        Row: {
          amount_ngn: number
          created_at: string
          id: string
          metadata: Json | null
          paystack_ref: string | null
          status: string
          type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_ngn: number
          created_at?: string
          id?: string
          metadata?: Json | null
          paystack_ref?: string | null
          status?: string
          type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_ngn?: number
          created_at?: string
          id?: string
          metadata?: Json | null
          paystack_ref?: string | null
          status?: string
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      transcripts: {
        Row: {
          audio_url: string | null
          created_at: string
          created_by_id: string
          id: string
          segments: NonNullable<Json>
          session_id: string | null
        }
        ComputedFields: never
        Insert: {
          audio_url?: string | null
          created_at?: string
          created_by_id: string
          id?: string
          segments: NonNullable<Json>
          session_id?: string | null
        }
        Update: {
          audio_url?: string | null
          created_at?: string
          created_by_id?: string
          id?: string
          segments?: NonNullable<Json>
          session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transcripts_created_by_id_fkey"
            columns: ["created_by_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transcripts_created_by_id_fkey"
            columns: ["created_by_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transcripts_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "live_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      user_activity_logs: {
        Row: {
          activity_data: Json | null
          activity_type: string
          created_at: string
          id: string
          ip_address: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          activity_data?: Json | null
          activity_type: string
          created_at?: string
          id?: string
          ip_address?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          activity_data?: Json | null
          activity_type?: string
          created_at?: string
          id?: string
          ip_address?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      user_balances: {
        Row: {
          available_balance: number
          checkin_balance: number
          created_at: string
          currency_code: string
          deposit_balance: number
          id: string
          total_balance: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          available_balance?: number
          checkin_balance?: number
          created_at?: string
          currency_code?: string
          deposit_balance?: number
          id?: string
          total_balance?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          available_balance?: number
          checkin_balance?: number
          created_at?: string
          currency_code?: string
          deposit_balance?: number
          id?: string
          total_balance?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_bank_details: {
        Row: {
          bank_account_name: string
          bank_account_number: string
          bank_name: string
          created_at: string
          email: string
          id: string
          updated_at: string
          user_id: string
          user_uuid: string | null
        }
        ComputedFields: never
        Insert: {
          bank_account_name: string
          bank_account_number: string
          bank_name: string
          created_at?: string
          email: string
          id?: string
          updated_at?: string
          user_id: string
          user_uuid?: string | null
        }
        Update: {
          bank_account_name?: string
          bank_account_number?: string
          bank_name?: string
          created_at?: string
          email?: string
          id?: string
          updated_at?: string
          user_id?: string
          user_uuid?: string | null
        }
        Relationships: []
      }
      user_bookmarks: {
        Row: {
          created_at: string
          id: string
          item_id: string
          item_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          item_id: string
          item_type: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: string
          item_type?: string
          user_id?: string
        }
        Relationships: []
      }
      user_checkins: {
        Row: {
          checkin_date: string
          created_at: string
          id: string
          reward_amount: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          checkin_date?: string
          created_at?: string
          id?: string
          reward_amount?: number | null
          user_id?: string | null
        }
        Update: {
          checkin_date?: string
          created_at?: string
          id?: string
          reward_amount?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      user_complaints: {
        Row: {
          admin_notes: string | null
          category: string | null
          created_at: string | null
          engineering_task_id: string | null
          id: number
          message: string
          status: string | null
          updated_at: string | null
          user_email: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          category?: string | null
          created_at?: string | null
          engineering_task_id?: string | null
          id?: number
          message: string
          status?: string | null
          updated_at?: string | null
          user_email: string
          user_id: string
        }
        Update: {
          admin_notes?: string | null
          category?: string | null
          created_at?: string | null
          engineering_task_id?: string | null
          id?: number
          message?: string
          status?: string | null
          updated_at?: string | null
          user_email?: string
          user_id?: string
        }
        Relationships: []
      }
      user_credits: {
        Row: {
          balance: number
          daily_given: number
          last_daily_reset: string
          last_monthly_reset: string
          monthly_used: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          daily_given?: number
          last_daily_reset?: string
          last_monthly_reset?: string
          monthly_used?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          daily_given?: number
          last_daily_reset?: string
          last_monthly_reset?: string
          monthly_used?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_credits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_credits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      user_devices: {
        Row: {
          city: string | null
          connection_type: string | null
          device_id: string
          device_memory: number | null
          first_seen: string
          hardware_concurrency: number | null
          id: string
          ip_address: string | null
          is_primary_for_user: boolean
          isp: string | null
          language: string | null
          last_seen: string
          platform: string | null
          region: string | null
          screen_resolution: string | null
          timezone: string | null
          touch_support: boolean | null
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          connection_type?: string | null
          device_id: string
          device_memory?: number | null
          first_seen?: string
          hardware_concurrency?: number | null
          id?: string
          ip_address?: string | null
          is_primary_for_user?: boolean
          isp?: string | null
          language?: string | null
          last_seen?: string
          platform?: string | null
          region?: string | null
          screen_resolution?: string | null
          timezone?: string | null
          touch_support?: boolean | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          city?: string | null
          connection_type?: string | null
          device_id?: string
          device_memory?: number | null
          first_seen?: string
          hardware_concurrency?: number | null
          id?: string
          ip_address?: string | null
          is_primary_for_user?: boolean
          isp?: string | null
          language?: string | null
          last_seen?: string
          platform?: string | null
          region?: string | null
          screen_resolution?: string | null
          timezone?: string | null
          touch_support?: boolean | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_feedback: {
        Row: {
          feedback_text: string
          id: string
          submitted_at: string
          user_email: string
          user_id: string
          user_uuid: string | null
        }
        ComputedFields: never
        Insert: {
          feedback_text: string
          id?: string
          submitted_at?: string
          user_email: string
          user_id: string
          user_uuid?: string | null
        }
        Update: {
          feedback_text?: string
          id?: string
          submitted_at?: string
          user_email?: string
          user_id?: string
          user_uuid?: string | null
        }
        Relationships: []
      }
      user_ip_log: {
        Row: {
          context: string
          created_at: string
          id: string
          ip_address: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          context: string
          created_at?: string
          id?: string
          ip_address: string
          user_id: string
        }
        Update: {
          context?: string
          created_at?: string
          id?: string
          ip_address?: string
          user_id?: string
        }
        Relationships: []
      }
      user_login_history: {
        Row: {
          device_info: Json | null
          id: string
          ip_address: string | null
          location_info: Json | null
          login_timestamp: string | null
          session_id: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          device_info?: Json | null
          id?: string
          ip_address?: string | null
          location_info?: Json | null
          login_timestamp?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          device_info?: Json | null
          id?: string
          ip_address?: string | null
          location_info?: Json | null
          login_timestamp?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      user_messaging_settings: {
        Row: {
          active_status_visible: boolean
          global_read_receipts: boolean
          notifications_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active_status_visible?: boolean
          global_read_receipts?: boolean
          notifications_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          active_status_visible?: boolean
          global_read_receipts?: boolean
          notifications_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_notifications: {
        Row: {
          action_data: Json | null
          created_at: string
          emoji_reactions: Json | null
          expires_at: string | null
          id: string
          is_read_receipt: boolean | null
          message: string
          notification_category: string | null
          related_id: string | null
          status: string | null
          title: string
          type: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_data?: Json | null
          created_at?: string
          emoji_reactions?: Json | null
          expires_at?: string | null
          id?: string
          is_read_receipt?: boolean | null
          message: string
          notification_category?: string | null
          related_id?: string | null
          status?: string | null
          title: string
          type?: string | null
          user_id: string
        }
        Update: {
          action_data?: Json | null
          created_at?: string
          emoji_reactions?: Json | null
          expires_at?: string | null
          id?: string
          is_read_receipt?: boolean | null
          message?: string
          notification_category?: string | null
          related_id?: string | null
          status?: string | null
          title?: string
          type?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_profiles: {
        Row: {
          address_line: string | null
          age: number | null
          age_locked_at: string | null
          ai_credits: number | null
          analytics_last_seen: string | null
          auto_deduct_stars: number
          auto_spend: boolean
          avatar_url: string | null
          bio: string | null
          city: string | null
          content_wallet_ngn: number
          country: string | null
          country_code: string | null
          created_at: string
          date_of_birth: string | null
          device_id: string | null
          device_tracking_consented: boolean
          earning_banned: boolean
          earning_restricted: boolean
          earning_restricted_reason: string | null
          earning_status: string | null
          follower_count: number | null
          following_count: number | null
          full_name: string | null
          full_name_updated_at: string | null
          gender: string | null
          gold_star_balance: number
          id: string
          is_online: boolean | null
          is_suspended: boolean | null
          is_vip: boolean | null
          last_seen: string | null
          market_wallet_ngn: number
          monetization_level: number
          onboarding_completed: boolean
          payout_account_verified: boolean
          pending_tip_earnings: number | null
          phone: string | null
          post_count: number | null
          post_count_free: number | null
          referred_by: string | null
          saved_searches: Json | null
          silver_star_balance: number
          star_balance: number | null
          state_region: string | null
          story_earn_progress: number
          story_settings: Json | null
          suspended_at: string | null
          suspension_reason: string | null
          task_balance_pending: number
          terms_rewards_accepted_at: string | null
          terms_rewards_version: string | null
          tip_earnings: number
          total_earned: number | null
          total_reactions: number | null
          updated_at: string
          username: string
          verification_level: number
          verification_status: string
          view_earn_progress: number
          vip: boolean | null
          vip_days: number | null
          vip_expires_at: string | null
          vip_post_count: number | null
          vip_started_at: string | null
          voice_credits: number | null
          wallet_balance: number | null
        }
        ComputedFields: never
        Insert: {
          address_line?: string | null
          age?: number | null
          age_locked_at?: string | null
          ai_credits?: number | null
          analytics_last_seen?: string | null
          auto_deduct_stars?: number
          auto_spend?: boolean
          avatar_url?: string | null
          bio?: string | null
          city?: string | null
          content_wallet_ngn?: number
          country?: string | null
          country_code?: string | null
          created_at?: string
          date_of_birth?: string | null
          device_id?: string | null
          device_tracking_consented?: boolean
          earning_banned?: boolean
          earning_restricted?: boolean
          earning_restricted_reason?: string | null
          earning_status?: string | null
          follower_count?: number | null
          following_count?: number | null
          full_name?: string | null
          full_name_updated_at?: string | null
          gender?: string | null
          gold_star_balance?: number
          id: string
          is_online?: boolean | null
          is_suspended?: boolean | null
          is_vip?: boolean | null
          last_seen?: string | null
          market_wallet_ngn?: number
          monetization_level?: number
          onboarding_completed?: boolean
          payout_account_verified?: boolean
          pending_tip_earnings?: number | null
          phone?: string | null
          post_count?: number | null
          post_count_free?: number | null
          referred_by?: string | null
          saved_searches?: Json | null
          silver_star_balance?: number
          star_balance?: number | null
          state_region?: string | null
          story_earn_progress?: number
          story_settings?: Json | null
          suspended_at?: string | null
          suspension_reason?: string | null
          task_balance_pending?: number
          terms_rewards_accepted_at?: string | null
          terms_rewards_version?: string | null
          tip_earnings?: number
          total_earned?: number | null
          total_reactions?: number | null
          updated_at?: string
          username: string
          verification_level?: number
          verification_status?: string
          view_earn_progress?: number
          vip?: boolean | null
          vip_days?: number | null
          vip_expires_at?: string | null
          vip_post_count?: number | null
          vip_started_at?: string | null
          voice_credits?: number | null
          wallet_balance?: number | null
        }
        Update: {
          address_line?: string | null
          age?: number | null
          age_locked_at?: string | null
          ai_credits?: number | null
          analytics_last_seen?: string | null
          auto_deduct_stars?: number
          auto_spend?: boolean
          avatar_url?: string | null
          bio?: string | null
          city?: string | null
          content_wallet_ngn?: number
          country?: string | null
          country_code?: string | null
          created_at?: string
          date_of_birth?: string | null
          device_id?: string | null
          device_tracking_consented?: boolean
          earning_banned?: boolean
          earning_restricted?: boolean
          earning_restricted_reason?: string | null
          earning_status?: string | null
          follower_count?: number | null
          following_count?: number | null
          full_name?: string | null
          full_name_updated_at?: string | null
          gender?: string | null
          gold_star_balance?: number
          id?: string
          is_online?: boolean | null
          is_suspended?: boolean | null
          is_vip?: boolean | null
          last_seen?: string | null
          market_wallet_ngn?: number
          monetization_level?: number
          onboarding_completed?: boolean
          payout_account_verified?: boolean
          pending_tip_earnings?: number | null
          phone?: string | null
          post_count?: number | null
          post_count_free?: number | null
          referred_by?: string | null
          saved_searches?: Json | null
          silver_star_balance?: number
          star_balance?: number | null
          state_region?: string | null
          story_earn_progress?: number
          story_settings?: Json | null
          suspended_at?: string | null
          suspension_reason?: string | null
          task_balance_pending?: number
          terms_rewards_accepted_at?: string | null
          terms_rewards_version?: string | null
          tip_earnings?: number
          total_earned?: number | null
          total_reactions?: number | null
          updated_at?: string
          username?: string
          verification_level?: number
          verification_status?: string
          view_earn_progress?: number
          vip?: boolean | null
          vip_days?: number | null
          vip_expires_at?: string | null
          vip_post_count?: number | null
          vip_started_at?: string | null
          voice_credits?: number | null
          wallet_balance?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "user_profiles_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_progress: {
        Row: {
          average_score: number | null
          created_at: string
          id: string
          last_studied_at: string | null
          learning_mode: Database["public"]["Enums"]["learning_mode"] | null
          preferred_language: string | null
          questions_attempted: number | null
          strong_topics: string[] | null
          subject: string
          topics_studied: string[] | null
          updated_at: string
          user_id: string
          weak_topics: string[] | null
        }
        ComputedFields: never
        Insert: {
          average_score?: number | null
          created_at?: string
          id?: string
          last_studied_at?: string | null
          learning_mode?: Database["public"]["Enums"]["learning_mode"] | null
          preferred_language?: string | null
          questions_attempted?: number | null
          strong_topics?: string[] | null
          subject: string
          topics_studied?: string[] | null
          updated_at?: string
          user_id: string
          weak_topics?: string[] | null
        }
        Update: {
          average_score?: number | null
          created_at?: string
          id?: string
          last_studied_at?: string | null
          learning_mode?: Database["public"]["Enums"]["learning_mode"] | null
          preferred_language?: string | null
          questions_attempted?: number | null
          strong_topics?: string[] | null
          subject?: string
          topics_studied?: string[] | null
          updated_at?: string
          user_id?: string
          weak_topics?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "user_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      user_reports: {
        Row: {
          admin_action: string | null
          admin_notes: string | null
          created_at: string | null
          id: string
          reason: string
          reported_user_id: string | null
          reporter_id: string | null
          resolved_at: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          admin_action?: string | null
          admin_notes?: string | null
          created_at?: string | null
          id?: string
          reason: string
          reported_user_id?: string | null
          reporter_id?: string | null
          resolved_at?: string | null
          status?: string | null
        }
        Update: {
          admin_action?: string | null
          admin_notes?: string | null
          created_at?: string | null
          id?: string
          reason?: string
          reported_user_id?: string | null
          reporter_id?: string | null
          resolved_at?: string | null
          status?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_sessions: {
        Row: {
          created_at: string
          duration_seconds: number | null
          feature_used: string | null
          id: string
          session_end: string | null
          session_start: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_seconds?: number | null
          feature_used?: string | null
          id?: string
          session_end?: string | null
          session_start?: string
          user_id: string
        }
        Update: {
          created_at?: string
          duration_seconds?: number | null
          feature_used?: string | null
          id?: string
          session_end?: string | null
          session_start?: string
          user_id?: string
        }
        Relationships: []
      }
      user_storylines: {
        Row: {
          caption: string | null
          created_at: string
          expires_at: string
          id: string
          media_type: string | null
          media_url: string
          music_duration_seconds: number
          music_start_seconds: number
          music_track_id: string | null
          music_url: string | null
          original_creator_id: string | null
          preview_url: string | null
          star_price: number | null
          status: string | null
          suspended_at: string | null
          suspension_reason: string | null
          user_id: string
          view_count: number | null
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          media_type?: string | null
          media_url: string
          music_duration_seconds?: number
          music_start_seconds?: number
          music_track_id?: string | null
          music_url?: string | null
          original_creator_id?: string | null
          preview_url?: string | null
          star_price?: number | null
          status?: string | null
          suspended_at?: string | null
          suspension_reason?: string | null
          user_id: string
          view_count?: number | null
        }
        Update: {
          caption?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          media_type?: string | null
          media_url?: string
          music_duration_seconds?: number
          music_start_seconds?: number
          music_track_id?: string | null
          music_url?: string | null
          original_creator_id?: string | null
          preview_url?: string | null
          star_price?: number | null
          status?: string | null
          suspended_at?: string | null
          suspension_reason?: string | null
          user_id?: string
          view_count?: number | null
        }
        Relationships: []
      }
      user_suspensions: {
        Row: {
          expires_at: string | null
          id: string
          is_active: boolean | null
          reason: string
          suspended_at: string
          suspended_by: string | null
          suspension_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          expires_at?: string | null
          id?: string
          is_active?: boolean | null
          reason: string
          suspended_at?: string
          suspended_by?: string | null
          suspension_type: string
          user_id: string
        }
        Update: {
          expires_at?: string | null
          id?: string
          is_active?: boolean | null
          reason?: string
          suspended_at?: string
          suspended_by?: string | null
          suspension_type?: string
          user_id?: string
        }
        Relationships: []
      }
      users: {
        Row: {
          created_at: string
          email: string | null
          first_name: string | null
          id: string
          last_name: string | null
          lenory_id: string | null
          paystack_customer_id: string | null
          profile_image_url: string | null
          role: Database["public"]["Enums"]["user_role"]
          school_id: string | null
          subscription_expires_at: string | null
          subscription_tier: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          first_name?: string | null
          id?: string
          last_name?: string | null
          lenory_id?: string | null
          paystack_customer_id?: string | null
          profile_image_url?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          school_id?: string | null
          subscription_expires_at?: string | null
          subscription_tier?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          first_name?: string | null
          id?: string
          last_name?: string | null
          lenory_id?: string | null
          paystack_customer_id?: string | null
          profile_image_url?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          school_id?: string | null
          subscription_expires_at?: string | null
          subscription_tier?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      verification_audit: {
        Row: {
          actor_id: string | null
          created_at: string
          from_level: number | null
          from_status: string | null
          id: string
          meta: NonNullable<Json>
          reason: string | null
          to_level: number | null
          to_status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          from_level?: number | null
          from_status?: string | null
          id?: string
          meta?: NonNullable<Json>
          reason?: string | null
          to_level?: number | null
          to_status: string
          user_id: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          from_level?: number | null
          from_status?: string | null
          id?: string
          meta?: NonNullable<Json>
          reason?: string | null
          to_level?: number | null
          to_status?: string
          user_id?: string
        }
        Relationships: []
      }
      verification_documents: {
        Row: {
          document_type: string
          file_name: string
          file_size: number | null
          file_url: string
          id: string
          mime_type: string | null
          notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          uploaded_at: string
          user_email: string
          user_id: string | null
          verification_status: string | null
        }
        ComputedFields: never
        Insert: {
          document_type: string
          file_name: string
          file_size?: number | null
          file_url: string
          id?: string
          mime_type?: string | null
          notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          uploaded_at?: string
          user_email: string
          user_id?: string | null
          verification_status?: string | null
        }
        Update: {
          document_type?: string
          file_name?: string
          file_size?: number | null
          file_url?: string
          id?: string
          mime_type?: string | null
          notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          uploaded_at?: string
          user_email?: string
          user_id?: string | null
          verification_status?: string | null
        }
        Relationships: []
      }
      verification_requests: {
        Row: {
          admin_note: string | null
          created_at: string
          id: string
          payload: NonNullable<Json>
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          target_level: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          created_at?: string
          id?: string
          payload?: NonNullable<Json>
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_level: number
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_note?: string | null
          created_at?: string
          id?: string
          payload?: NonNullable<Json>
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_level?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      video_jobs: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          id: string
          reward_amount: number
          status: string
          total_cost: number
          user_id: string
          video_description: string
          video_title: string
          video_url: string
          watch_duration: number
          worker_count: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          id?: string
          reward_amount?: number
          status?: string
          total_cost?: number
          user_id: string
          video_description: string
          video_title: string
          video_url: string
          watch_duration?: number
          worker_count?: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          id?: string
          reward_amount?: number
          status?: string
          total_cost?: number
          user_id?: string
          video_description?: string
          video_title?: string
          video_url?: string
          watch_duration?: number
          worker_count?: number
        }
        Relationships: []
      }
      view_transactions: {
        Row: {
          created_at: string | null
          id: number
          platform_share: number
          post_id: string | null
          star_price: number
          story_id: string | null
          uploader_id: string | null
          uploader_share: number
          viewer_id: string | null
          viewer_share: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: number
          platform_share: number
          post_id?: string | null
          star_price: number
          story_id?: string | null
          uploader_id?: string | null
          uploader_share: number
          viewer_id?: string | null
          viewer_share: number
        }
        Update: {
          created_at?: string | null
          id?: number
          platform_share?: number
          post_id?: string | null
          star_price?: number
          story_id?: string | null
          uploader_id?: string | null
          uploader_share?: number
          viewer_id?: string | null
          viewer_share?: number
        }
        Relationships: [
          {
            foreignKeyName: "view_transactions_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "view_transactions_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "user_storylines"
            referencedColumns: ["id"]
          },
        ]
      }
      voice_conversations: {
        Row: {
          audio_segments: Json | null
          created_at: string
          current_phase: string | null
          id: string
          initial_prompt: string | null
          is_active: boolean | null
          last_activity_at: string | null
          subject: string | null
          turn_count: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          audio_segments?: Json | null
          created_at?: string
          current_phase?: string | null
          id?: string
          initial_prompt?: string | null
          is_active?: boolean | null
          last_activity_at?: string | null
          subject?: string | null
          turn_count?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          audio_segments?: Json | null
          created_at?: string
          current_phase?: string | null
          id?: string
          initial_prompt?: string | null
          is_active?: boolean | null
          last_activity_at?: string | null
          subject?: string | null
          turn_count?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "voice_conversations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "active_users_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voice_conversations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_history: {
        Row: {
          amount: number
          created_at: string | null
          currency: string | null
          id: number
          meta: Json | null
          type: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string | null
          currency?: string | null
          id?: number
          meta?: Json | null
          type: string
          user_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string | null
          currency?: string | null
          id?: number
          meta?: Json | null
          type?: string
          user_id?: string | null
        }
        Relationships: []
      }
      website_content: {
        Row: {
          content: string
          crawled_at: string
          id: string
          last_updated: string
          metadata: Json | null
          page_type: string | null
          title: string | null
          url: string
        }
        ComputedFields: never
        Insert: {
          content: string
          crawled_at?: string
          id?: string
          last_updated?: string
          metadata?: Json | null
          page_type?: string | null
          title?: string | null
          url: string
        }
        Update: {
          content?: string
          crawled_at?: string
          id?: string
          last_updated?: string
          metadata?: Json | null
          page_type?: string | null
          title?: string | null
          url?: string
        }
        Relationships: []
      }
      withdrawal_history: {
        Row: {
          amount: number
          bank_account_name: string
          bank_account_number: string
          bank_name: string
          id: string
          net_amount: number
          paystack_reference: string | null
          platform_fee: number
          status: string
          user_available_balance_after: number
          user_available_balance_before: number
          user_id: string
          user_uuid: string | null
          withdrawal_date: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          bank_account_name: string
          bank_account_number: string
          bank_name: string
          id?: string
          net_amount: number
          paystack_reference?: string | null
          platform_fee?: number
          status?: string
          user_available_balance_after: number
          user_available_balance_before: number
          user_id: string
          user_uuid?: string | null
          withdrawal_date?: string
        }
        Update: {
          amount?: number
          bank_account_name?: string
          bank_account_number?: string
          bank_name?: string
          id?: string
          net_amount?: number
          paystack_reference?: string | null
          platform_fee?: number
          status?: string
          user_available_balance_after?: number
          user_available_balance_before?: number
          user_id?: string
          user_uuid?: string | null
          withdrawal_date?: string
        }
        Relationships: []
      }
      withdrawal_requests: {
        Row: {
          account_number: string
          admin_notes: string | null
          amount: number
          bank_name: string
          countdown_end: string
          created_at: string
          full_name: string
          id: string
          phone_number: string | null
          processed_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_number: string
          admin_notes?: string | null
          amount: number
          bank_name: string
          countdown_end?: string
          created_at?: string
          full_name: string
          id?: string
          phone_number?: string | null
          processed_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_number?: string
          admin_notes?: string | null
          amount?: number
          bank_name?: string
          countdown_end?: string
          created_at?: string
          full_name?: string
          id?: string
          phone_number?: string | null
          processed_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      active_users_view: {
        Row: {
          email: string | null
          first_name: string | null
          id: string | null
          last_active: string | null
          last_name: string | null
          lenory_id: string | null
          session_count: number | null
          subscription_tier: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      admin_approve_product: { Args: { p_id: string }; Returns: undefined }
      admin_delete_device: { Args: { p_device_row_id: string }; Returns: Json }
      admin_delete_user: { Args: { p_target_user_id: string }; Returns: Json }
      admin_get_task_dashboard: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_list_all_tasks: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_list_devices: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_reject_product: {
        Args: { p_id: string; p_reason?: string }
        Returns: undefined
      }
      admin_send_broadcast: {
        Args: { p_message: string; p_title: string; p_type?: string }
        Returns: Json
      }
      admin_set_earning_ban: {
        Args: { p_banned: boolean; p_reason?: string; p_user_id: string }
        Returns: Json
      }
      admin_set_earning_restricted: {
        Args: { p_reason?: string; p_restricted: boolean; p_user_id: string }
        Returns: Json
      }
      admin_set_monetization_level: {
        Args: { p_level: number; p_user_id: string }
        Returns: Json
      }
      admin_set_network_enabled: {
        Args: { p_enabled: boolean; p_network_id: string }
        Returns: Json
      }
      admin_set_network_multiplier: {
        Args: { p_multiplier: number; p_network_id: string }
        Returns: Json
      }
      admin_set_task_visibility: {
        Args: { p_id: string; p_source: string; p_visible: boolean }
        Returns: Json
      }
      admin_set_user_balances: {
        Args: {
          p_reason?: string
          p_star_balance?: number
          p_user_id: string
          p_wallet_balance?: number
        }
        Returns: Json
      }
      admin_update_payment_request: {
        Args: { p_admin_notes?: string; p_request_id: string; p_status: string }
        Returns: Json
      }
      admin_update_provider_config:
        | {
            Args: {
              p_enabled?: boolean
              p_featured?: boolean
              p_fraud_reserve_percent?: number
              p_maintenance_mode?: boolean
              p_max_reward_stars?: number
              p_min_age?: number
              p_min_reward_stars?: number
              p_platform_margin_percent?: number
              p_provider_id: string
              p_sort_order?: number
              p_stars_per_usd_user_share?: number
              p_user_reward_percent?: number
            }
            Returns: Json
          }
        | {
            Args: {
              p_embed_type?: string
              p_enabled?: boolean
              p_featured?: boolean
              p_fraud_reserve_percent?: number
              p_launch_url_template?: string
              p_maintenance_mode?: boolean
              p_max_reward_stars?: number
              p_min_age?: number
              p_min_reward_stars?: number
              p_platform_margin_percent?: number
              p_provider_id: string
              p_site_id?: string
              p_sort_order?: number
              p_stars_per_usd_user_share?: number
              p_user_reward_percent?: number
            }
            Returns: Json
          }
      admin_update_setting: {
        Args: { p_key: string; p_value: string }
        Returns: Json
      }
      archive_old_posts: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      auto_archive_old_posts: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      backfill_creator_tip_history: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      charge_email_verification: {
        Args: { p_email: string; p_user_id: string }
        Returns: Json
      }
      claim_platform_task: { Args: { p_task_id: string }; Returns: Json }
      complete_onboarding: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      credit_offer_completion: {
        Args: {
          p_naira: number
          p_provider: string
          p_stars: number
          p_task_id: string
          p_task_title: string
          p_transaction_id: string
          p_user_id: string
        }
        Returns: Json
      }
      deduct_stars_for_service: {
        Args: { p_amount: number; p_description: string; p_user_id: string }
        Returns: boolean
      }
      deduct_voice_credits:
        | { Args: { p_user_id: string }; Returns: Json }
        | { Args: { p_recharge?: boolean; p_user_id: string }; Returns: number }
      delete_own_group: { Args: { p_group_id: string }; Returns: Json }
      execute_admin_sql: { Args: { query: string }; Returns: Json }
      get_admin_setting_num: {
        Args: { p_default: number; p_key: string }
        Returns: number
      }
      get_available_tasks: { Args: Record<PropertyKey, never>; Returns: Json }
      get_creator_post_earnings: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_creator_story_earnings: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_creator_task_earnings: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_creator_view_stats: {
        Args: { p_end: string; p_start: string }
        Returns: Json
      }
      get_creator_viewer_ages: {
        Args: { p_end: string; p_start: string }
        Returns: Json
      }
      get_creator_viewer_genders: {
        Args: { p_end: string; p_start: string }
        Returns: Json
      }
      get_creator_viewer_locations: {
        Args: { p_end: string; p_start: string }
        Returns: Json
      }
      get_my_tips: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount_ngn: number
          created_at: string
          creator_ngn: number
          creator_pct: number
          from_user_id: string | null
          id: string
          music_track_id: string | null
          musician_ngn: number
          musician_pct: number
          platform_ngn: number
          platform_pct: number
          post_id: string | null
          source: string
          star_to_ngn_rate: number
          stars: number
          status: string | null
          to_user_id: string | null
          viewer_ngn: number
          viewer_pct: number
        }[]
        SetofOptions: {
          from: "*"
          to: "tip_ledger"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_my_wallet_history: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          created_at: string | null
          currency: string | null
          id: number
          meta: Json | null
          type: string
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "wallet_history"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_post_earning_details: { Args: { p_post_id: string }; Returns: Json }
      get_public_profile_preview: {
        Args: { p_id_prefix: string }
        Returns: {
          avatar_url: string
          bio: string
          username: string
        }[]
      }
      get_story_earning_details: {
        Args: { p_storyline_id: string }
        Returns: Json
      }
      get_user_device_info: {
        Args: { user_agent_string: string }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      increment_checkin_balance: {
        Args: { amount_param: number; user_id_param: string }
        Returns: undefined
      }
      increment_post_counter: {
        Args: { p_field: string; p_post_id: string }
        Returns: undefined
      }
      is_chat_blocked: { Args: { _a: string; _b: string }; Returns: boolean }
      is_classroom_lecturer: {
        Args: { p_classroom_id: string; p_user_id: string }
        Returns: boolean
      }
      is_classroom_member: {
        Args: { p_classroom_id: string; p_user_id: string }
        Returns: boolean
      }
      join_group_with_fee: {
        Args: { p_entry_fee: number; p_group_id: string; p_user_id: string }
        Returns: Json
      }
      log_tip_histories: {
        Args: {
          p_creator_ngn: number
          p_from: string
          p_post_id: string
          p_source: string
          p_stars: number
          p_to: string
          p_viewer_ngn: number
        }
        Returns: undefined
      }
      process_paid_view: {
        Args: {
          p_content_id: string
          p_content_type: string
          p_star_price: number
          p_uploader_id: string
          p_viewer_id: string
        }
        Returns: Json
      }
      process_post_view: {
        Args: { p_post_id: string; p_viewer_id: string }
        Returns: Json
      }
      process_story_view: {
        Args: { p_story_id: string; p_viewer_id: string }
        Returns: Json
      }
      process_task_postback: {
        Args: {
          p_click_id: string
          p_offer_name?: string
          p_payout_usd: number
          p_provider_id: string
          p_provider_transaction_id: string
          p_status: string
        }
        Returns: Json
      }
      purge_expired_private_messages: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      record_authenticated_post_view: {
        Args: { p_post_id: string; p_viewer_id: string }
        Returns: Json
      }
      record_complete_tip: {
        Args: {
          p_creator_ngn?: number
          p_creator_pct?: number
          p_musician_ngn?: number
          p_musician_pct?: number
          p_platform_ngn?: number
          p_platform_pct?: number
          p_post_id: string
          p_rate?: number
          p_source?: string
          p_stars: number
          p_to_user_id: string
          p_viewer_ngn?: number
          p_viewer_pct?: number
        }
        Returns: Json
      }
      record_post_first_view: { Args: { p_post_id: string }; Returns: Json }
      record_public_post_view: { Args: { p_post_id: string }; Returns: Json }
      record_task_click: {
        Args: {
          p_ip: string
          p_network_id: string
          p_offer_id: string
          p_user_agent: string
        }
        Returns: Json
      }
      record_task_click_v2: {
        Args: {
          p_device_id: string
          p_ip: string
          p_offer_id: string
          p_provider_id: string
        }
        Returns: Json
      }
      record_watch_duration: {
        Args: { p_post_id: string; p_seconds: number }
        Returns: undefined
      }
      refund_email_verification: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      register_device_v2:
        | {
            Args: {
              p_device_hash: string
              p_device_memory?: number
              p_hardware_concurrency?: number
              p_language?: string
              p_platform?: string
              p_screen_resolution?: string
              p_timezone?: string
              p_touch_support?: boolean
              p_user_agent?: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_city?: string
              p_connection_type?: string
              p_device_hash: string
              p_device_memory?: number
              p_hardware_concurrency?: number
              p_ip_address?: string
              p_isp?: string
              p_language?: string
              p_platform?: string
              p_region?: string
              p_screen_resolution?: string
              p_timezone?: string
              p_touch_support?: boolean
              p_user_agent?: string
            }
            Returns: Json
          }
      report_chat: {
        Args: { p_details?: string; p_partner_id: string; p_reason: string }
        Returns: Json
      }
      reserve_action_browser_slot: {
        Args: {
          p_daily_limit: number
          p_estimated_cost_usd: number
          p_global_limit: number
          p_global_monthly_spend_ceiling: number
          p_monthly_limit: number
          p_reserved_minutes: number
          p_session_hint: string
          p_user_id: string
        }
        Returns: Json
      }
      resolve_founder_account: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar_url: string
          bio: string
          id: string
          username: string
        }[]
      }
      resolve_referrer: {
        Args: { p_id_prefix: string }
        Returns: {
          avatar_url: string
          bio: string
          id: string
          username: string
        }[]
      }
      restrict_chat: {
        Args: { p_days?: number; p_partner_id: string }
        Returns: Json
      }
      set_date_of_birth: {
        Args: { p_dob: string; p_user_id: string }
        Returns: Json
      }
      set_shared_chat_pref: {
        Args: {
          p_disappearing?: string
          p_partner_id: string
          p_theme?: string
        }
        Returns: Json
      }
      spend_stars: {
        Args: { p_amount: number; p_meta?: Json; p_type: string }
        Returns: Json
      }
      start_offer_task: { Args: { p_task_id: string }; Returns: Json }
      submit_verification_level: {
        Args: { p_payload?: Json; p_target_level: number }
        Returns: Json
      }
      submit_verification_level1: {
        Args: {
          p_accept_terms?: boolean
          p_address_line: string
          p_city: string
          p_country?: string
          p_date_of_birth: string
          p_full_name: string
          p_phone?: string
          p_state_region: string
          p_terms_version?: string
        }
        Returns: Json
      }
      sync_post_view_count: { Args: { p_post_id: string }; Returns: undefined }
      tip_post: {
        Args: { p_post_id: string; p_source?: string; p_stars: number }
        Returns: Json
      }
      track_search: { Args: { search_keyword: string }; Returns: undefined }
      unlock_creator_analytics: { Args: { p_user_id: string }; Returns: Json }
      unlock_post_insights: {
        Args: { p_post_id: string; p_user_id: string }
        Returns: Json
      }
      update_full_name: {
        Args: { p_full_name: string; p_user_id: string }
        Returns: Json
      }
      update_post_status: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      use_ai_credit: { Args: { p_user_id: string }; Returns: Json }
      use_voice_credit: { Args: { p_user_id: string }; Returns: Json }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
      exam_type: "waec" | "neco" | "jamb" | "university" | "custom"
      learning_mode:
        | "learning"
        | "exam"
        | "revision"
        | "quick"
        | "eli5"
        | "advanced"
        | "practice"
      notification_type:
        | "chat"
        | "chat_history"
        | "motivation"
        | "achievement"
        | "reminder"
        | "exam"
        | "study_plan"
        | "system"
      payment_status: "pending" | "completed" | "failed"
      quiz_difficulty: "easy" | "medium" | "hard"
      session_status: "active" | "paused" | "ended"
      user_role: "student" | "teacher" | "admin" | "lecturer" | "school"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
      exam_type: ["waec", "neco", "jamb", "university", "custom"],
      learning_mode: [
        "learning",
        "exam",
        "revision",
        "quick",
        "eli5",
        "advanced",
        "practice",
      ],
      notification_type: [
        "chat",
        "chat_history",
        "motivation",
        "achievement",
        "reminder",
        "exam",
        "study_plan",
        "system",
      ],
      payment_status: ["pending", "completed", "failed"],
      quiz_difficulty: ["easy", "medium", "hard"],
      session_status: ["active", "paused", "ended"],
      user_role: ["student", "teacher", "admin", "lecturer", "school"],
    },
  },
} as const
