import { supabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";

async function unsubscribe(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const admin = supabaseAdmin();
  const { data, error } = await admin
    .from("remodel_marketing_subscribers")
    .select("organization_id,email")
    .eq("unsubscribe_token", token)
    .maybeSingle();
  if (error || !data) return false;
  const result = await admin
    .from("remodel_marketing_subscribers")
    .update({ status: "unsubscribed", updated_at: new Date().toISOString() })
    .eq("organization_id", data.organization_id)
    .eq("email", data.email);
  return !result.error;
}

function page(message: string, token?: string) {
  const form = token
    ? `<form method="post"><button type="submit">Unsubscribe</button></form>`
    : "";
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email preferences</title><style>body{font:16px system-ui,sans-serif;max-width:540px;margin:12vh auto;padding:24px;color:#172633}button{background:#286fae;color:white;border:0;border-radius:6px;padding:12px 20px;cursor:pointer}</style></head><body><h1>Email preferences</h1><p>${message}</p>${form}</body></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token))
    return page("This unsubscribe link is invalid.");
  return page("Stop receiving marketing emails from this business?", token);
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  return page(
    (await unsubscribe(token))
      ? "You have been unsubscribed from marketing emails."
      : "This unsubscribe link is invalid or unavailable.",
  );
}
