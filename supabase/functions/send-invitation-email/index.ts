
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization) return respond({ error: "Unauthorized" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const resendKey = Deno.env.get("RESEND_API_KEY");

    if (!resendKey) {
      return respond({ error: "Email service is not configured." }, 500);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });

    const { data: authData, error: authError } =
      await userClient.auth.getUser();

    if (authError || !authData.user) {
      return respond({ error: "Invalid session." }, 401);
    }

    const { organizationId, email, token, invitationUrl } = await req.json();

    if (
      typeof organizationId !== "string" ||
      typeof email !== "string" ||
      typeof token !== "string" ||
      typeof invitationUrl !== "string" ||
      !invitationUrl.startsWith("https://")
    ) {
      return respond({ error: "Invalid invitation details." }, 400);
    }

    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(token),
    );

    const tokenHash = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    const admin = createClient(supabaseUrl, serviceKey);

    const { data: invitation, error: invitationError } = await admin
      .from("organization_invitations")
      .select("id, organization_id, email, created_by, expires_at, accepted_at")
      .eq("organization_id", organizationId)
      .eq("email", email.toLowerCase())
      .eq("token_hash", tokenHash)
      .eq("created_by", authData.user.id)
      .is("accepted_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (invitationError || !invitation) {
      return respond({
        error: "Invitation not found, expired, or not authorized.",
      }, 403);
    }

    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "BizLedger <onboarding@resend.dev>",
        to: [invitation.email],
        subject: "You are invited to join BizLedger",
        html: `
          <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto">
            <h2>Welcome to BizLedger</h2>
            <p>You have been invited to join a business on BizLedger.</p>
            <p>
              <a href="${invitationUrl}"
                 style="background:#2563eb;color:white;padding:12px 20px;
                 text-decoration:none;border-radius:6px;display:inline-block">
                Accept invitation
              </a>
            </p>
            <p>This invitation expires in seven days.</p>
            <p>If you were not expecting this invitation, you can ignore this email.</p>
          </div>
        `,
      }),
    });

    const result = await emailResponse.json();

    if (!emailResponse.ok) {
      return respond({
        error: result.message || "Email provider rejected the message.",
      }, 502);
    }

    return respond({ success: true, messageId: result.id });
  } catch (error) {
    return respond({
      error: error instanceof Error ? error.message : "Unexpected error.",
    }, 500);
  }
});
