import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const hiddenUserEmails = new Set([
  "admin@domiwebsites.com",
  "juanm.cabrera0513@gmail.com",
]);

type RequestBody = {
  action?: "list" | "invite" | "set-access";
  fullName?: string;
  email?: string;
  redirectTo?: string;
  userId?: string;
  isActive?: boolean;
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function normalizeEmail(email: unknown) {
  return String(email || "").trim().toLowerCase();
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("Authorization");

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !authorization) {
    return jsonResponse(
      { success: false, error: "Authentication is required." },
      401
    );
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: {
      headers: {
        Authorization: authorization,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const {
    data: { user: caller },
    error: callerError,
  } = await callerClient.auth.getUser();

  if (callerError || !caller) {
    return jsonResponse(
      { success: false, error: "Your session is not valid." },
      401
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const [{ data: callerProfile, error: profileError }, managerResult] =
    await Promise.all([
      adminClient
        .from("profiles")
        .select("id, is_active")
        .eq("id", caller.id)
        .maybeSingle(),
      adminClient
        .from("user_access_managers")
        .select("user_id")
        .eq("user_id", caller.id)
        .maybeSingle(),
    ]);

  if (
    profileError ||
    managerResult.error ||
    !callerProfile?.is_active ||
    !managerResult.data
  ) {
    return jsonResponse(
      {
        success: false,
        error: "You do not have permission to manage system users.",
      },
      403
    );
  }

  let body: RequestBody;

  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      { success: false, error: "A valid JSON request is required." },
      400
    );
  }

  if (body.action === "list") {
    const { data: authData, error: usersError } =
      await adminClient.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });

    if (usersError) {
      return jsonResponse({ success: false, error: usersError.message }, 500);
    }

    const userIds = authData.users.map((user) => user.id);
    const [profilesResult, managersResult] = await Promise.all([
      adminClient
        .from("profiles")
        .select("id, full_name, is_active")
        .in("id", userIds),
      adminClient.from("user_access_managers").select("user_id"),
    ]);

    if (profilesResult.error || managersResult.error) {
      return jsonResponse(
        {
          success: false,
          error:
            profilesResult.error?.message ||
            managersResult.error?.message ||
            "System users could not be loaded.",
        },
        500
      );
    }

    const profileMap = new Map(
      (profilesResult.data || []).map((profile) => [profile.id, profile])
    );
    const managerIds = new Set(
      (managersResult.data || []).map((manager) => manager.user_id)
    );

    const users = authData.users
      .filter((user) => !hiddenUserEmails.has(normalizeEmail(user.email)))
      .map((user) => {
        const profile = profileMap.get(user.id);

        return {
          id: user.id,
          email: user.email || "",
          fullName:
            profile?.full_name ||
            String(user.user_metadata?.full_name || ""),
          isActive:
            profile?.is_active !== false &&
            (!user.banned_until ||
              new Date(user.banned_until).getTime() <= Date.now()),
          isAccessManager: managerIds.has(user.id),
        };
      })
      .sort((a, b) => a.email.localeCompare(b.email));

    return jsonResponse({ success: true, users });
  }

  if (body.action === "invite") {
    const email = normalizeEmail(body.email);
    const fullName = String(body.fullName || "").trim();

    if (!email || !fullName || !email.includes("@")) {
      return jsonResponse(
        { success: false, error: "Full name and a valid email are required." },
        400
      );
    }

    let redirectTo: string | undefined;

    if (body.redirectTo) {
      try {
        const redirectUrl = new URL(body.redirectTo);
        const requestOrigin = request.headers.get("Origin");

        if (
          requestOrigin &&
          redirectUrl.origin === new URL(requestOrigin).origin &&
          redirectUrl.pathname === "/reset-password"
        ) {
          redirectTo = redirectUrl.toString();
        }
      } catch {
        // Supabase's configured Site URL is used when redirectTo is invalid.
      }
    }

    const { data: invitation, error: inviteError } =
      await adminClient.auth.admin.inviteUserByEmail(email, {
        data: {
          full_name: fullName,
        },
        ...(redirectTo ? { redirectTo } : {}),
      });

    if (inviteError || !invitation.user) {
      return jsonResponse(
        {
          success: false,
          error: inviteError?.message || "The invitation could not be sent.",
        },
        400
      );
    }

    const { error: upsertError } = await adminClient.from("profiles").upsert(
      {
        id: invitation.user.id,
        full_name: fullName,
        role: "staff",
        is_active: true,
        can_manage_user_access: false,
      },
      {
        onConflict: "id",
      }
    );

    if (upsertError) {
      await adminClient.auth.admin.deleteUser(invitation.user.id);
      return jsonResponse(
        {
          success: false,
          error: "The account profile could not be created.",
        },
        500
      );
    }

    return jsonResponse({
      success: true,
      user: {
        id: invitation.user.id,
        email,
        fullName,
      },
    });
  }

  if (body.action === "set-access") {
    const userId = String(body.userId || "");
    const isActive = body.isActive === true;

    if (!userId) {
      return jsonResponse(
        { success: false, error: "A user ID is required." },
        400
      );
    }

    const [{ data: targetProfile, error: targetError }, targetManagerResult] =
      await Promise.all([
        adminClient
          .from("profiles")
          .select("id")
          .eq("id", userId)
          .maybeSingle(),
        adminClient
          .from("user_access_managers")
          .select("user_id")
          .eq("user_id", userId)
          .maybeSingle(),
      ]);

    if (targetError || targetManagerResult.error || !targetProfile) {
      return jsonResponse(
        { success: false, error: "The selected system user was not found." },
        404
      );
    }

    if (targetManagerResult.data) {
      return jsonResponse(
        {
          success: false,
          error: "Protected access managers cannot be revoked here.",
        },
        400
      );
    }

    const { error: authUpdateError } =
      await adminClient.auth.admin.updateUserById(userId, {
        ban_duration: isActive ? "none" : "876000h",
      });

    if (authUpdateError) {
      return jsonResponse(
        { success: false, error: authUpdateError.message },
        400
      );
    }

    const { error: profileUpdateError } = await adminClient
      .from("profiles")
      .update({ is_active: isActive })
      .eq("id", userId);

    if (profileUpdateError) {
      await adminClient.auth.admin.updateUserById(userId, {
        ban_duration: isActive ? "876000h" : "none",
      });

      return jsonResponse(
        { success: false, error: profileUpdateError.message },
        500
      );
    }

    return jsonResponse({ success: true });
  }

  return jsonResponse(
    { success: false, error: "Unknown user management action." },
    400
  );
});
