export type MarketingMode = "bulk" | "individual";
export type MarketingEmailFormat = "branded" | "text";

export type MarketingCampaign = {
  email_format?: MarketingEmailFormat;
  id: string;
  subject: string;
  body: string;
  sender_name: string | null;
  mode: MarketingMode;
  state: "draft" | "sending" | "completed";
  sender_email: string | null;
  created_at: string;
};

export type MarketingDelivery = {
  email_format?: MarketingEmailFormat | null;
  id: string;
  campaign_id: string;
  recipient_email: string;
  recipient_name: string;
  fields: Record<string, string>;
  subject: string | null;
  body: string | null;
  sender_email: string | null;
  sender_name: string | null;
  approved_at: string | null;
  state:
    | "needs_generation"
    | "generating"
    | "ready"
    | "generation_failed"
    | "pending"
    | "sending"
    | "sent"
    | "failed"
    | "unknown"
    | "skipped";
  error: string | null;
  completed_at: string | null;
};

export type MarketingOverview = {
  sender: string | null;
  senders: Array<{ email: string; kind: "company" | "marketing" }>;
  canConnectSender: boolean;
  aiReady: boolean;
  campaigns: MarketingCampaign[];
  subscribers: {
    email: string;
    status: "subscribed" | "prospect" | "unsubscribed";
    consent_source: string;
    consent_recorded_at: string;
  }[];
  deliveries: MarketingDelivery[];
};
