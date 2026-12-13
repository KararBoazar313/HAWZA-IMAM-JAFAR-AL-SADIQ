import { neon } from "@neondatabase/serverless";

const MAX_BATCH = 20;
const MAX_ATTEMPTS = 8;
const encoder = new TextEncoder();
let cachedGoogleToken = null;
let cachedGoogleTokenExpiresAt = 0;
let googleTokenPromise = null;

function base64Url(input) {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function parseServiceAccount(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new Error("Missing Firebase service-account secret.");
  const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  if (!account.client_email || !account.private_key || !account.project_id) {
    throw new Error("Firebase service-account JSON is missing required fields.");
  }
  return account;
}

async function googleAccessToken(account) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedGoogleToken && cachedGoogleTokenExpiresAt > now + 90) return cachedGoogleToken;
  if (googleTokenPromise) return googleTokenPromise;

  googleTokenPromise = (async () => {
    const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = base64Url(JSON.stringify({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600
    }));
    const unsigned = header + "." + claims;
    const pem = account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
    const keyBytes = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey(
      "pkcs8", keyBytes,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false, ["sign"]
    );
    const signature = new Uint8Array(await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5", key, encoder.encode(unsigned)
    ));
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: unsigned + "." + base64Url(signature)
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
      throw new Error("Google OAuth token request failed (" + response.status + ").");
    }
    cachedGoogleToken = data.access_token;
    cachedGoogleTokenExpiresAt = now + Number(data.expires_in || 3600);
    return cachedGoogleToken;
  })();

  try { return await googleTokenPromise; }
  finally { googleTokenPromise = null; }
}

async function sendToFirebase(account, deviceToken, job) {
  const accessToken = await googleAccessToken(account);
  const response = await fetch(
    "https://fcm.googleapis.com/v1/projects/" + encodeURIComponent(account.project_id) + "/messages:send",
    {
      method: "POST",
      headers: { authorization: "Bearer " + accessToken, "content-type": "application/json" },
      body: JSON.stringify({
        message: {
          token: deviceToken,
          notification: {
            title: String(job.title || "إشعار من الحوزة").slice(0, 120),
            body: String(job.body || "لديك تحديث جديد في الحوزة.").slice(0, 400)
          },
          data: {
            notification_id: String(job.notification_id),
            target_type: job.target_type ? String(job.target_type) : "",
            target_id: job.target_id ? String(job.target_id) : ""
          },
          android: { priority: "HIGH", notification: { channel_id: "hawza_default", sound: "default" } },
          apns: { payload: { aps: { sound: "default" } } }
        }
      })
    }
  );

  const data = await response.json().catch(() => ({}));
  if (response.ok) return { ok: true };
  const error = data && data.error ? data.error : {};
  const details = Array.isArray(error.details) ? error.details : [];
  return {
    ok: false,
    unregistered: details.some(item => item && item.errorCode === "UNREGISTERED"),
    message: String(error.message || "FCM send failed.").slice(0, 500)
  };
}

async function claimOutbox(sql) {
  const query = [
    "WITH picked AS (",
    "  SELECT id FROM public.push_outbox",
    "   WHERE attempts < $1 AND (",
    "     (status IN ('pending','failed') AND next_attempt_at <= now())",
    "     OR (status = 'processing' AND locked_at < now() - interval '5 minutes')",
    "   )",
    "   ORDER BY created_at ASC",
    "   FOR UPDATE SKIP LOCKED",
    "   LIMIT $2",
    ")",
    "UPDATE public.push_outbox AS item",
    "   SET status='processing', attempts=item.attempts+1, locked_at=now(), updated_at=now()",
    "  FROM picked WHERE item.id=picked.id",
    "RETURNING item.id, item.notification_id, item.recipient_id, item.title, item.body, item.target_type, item.target_id, item.attempts"
  ].join("\n");
  return await sql.query(query, [MAX_ATTEMPTS, MAX_BATCH]);
}

async function processJob(sql, account, job) {
  const devices = await sql.query(
    "SELECT device.id, device.token FROM public.device_tokens AS device " +
    "JOIN public.profiles AS profile ON profile.id=device.profile_id " +
    "WHERE device.profile_id=$1 AND device.enabled=true AND profile.is_active=true",
    [job.recipient_id]
  );
  if (!devices.length) {
    await sql.query(
      "UPDATE public.push_outbox SET status='skipped', locked_at=NULL, last_error=$2, updated_at=now() WHERE id=$1",
      [job.id, "No active registered devices."]
    );
    return { status: "skipped", devices: 0 };
  }

  await sql.query(
    "INSERT INTO public.push_deliveries(outbox_id, device_token_id) " +
    "SELECT $1, device.id FROM public.device_tokens AS device " +
    "JOIN public.profiles AS profile ON profile.id=device.profile_id " +
    "WHERE device.profile_id=$2 AND device.enabled=true AND profile.is_active=true " +
    "ON CONFLICT (outbox_id, device_token_id) DO NOTHING",
    [job.id, job.recipient_id]
  );

  await sql.query(
    "UPDATE public.push_deliveries AS delivery SET status='invalid', last_error='Device token is disabled.', updated_at=now() " +
    "FROM public.device_tokens AS device " +
    "WHERE delivery.device_token_id=device.id AND delivery.outbox_id=$1 AND device.enabled=false " +
    "AND delivery.status IN ('pending','failed','processing')",
    [job.id]
  );

  const deliveries = await sql.query(
    "SELECT delivery.id AS delivery_id, delivery.attempts, device.id AS device_id, device.token " +
    "FROM public.push_deliveries AS delivery " +
    "JOIN public.device_tokens AS device ON device.id=delivery.device_token_id " +
    "WHERE delivery.outbox_id=$1 AND device.enabled=true AND ((delivery.status IN ('pending','failed') AND delivery.next_attempt_at<=now()) " +
    "OR (delivery.status='processing' AND delivery.updated_at<now()-interval '5 minutes')) AND delivery.attempts<$2",
    [job.id, MAX_ATTEMPTS]
  );

  let sentNow = 0;
  let failedNow = 0;
  let lastError = null;

  for (const delivery of deliveries) {
    await sql.query(
      "UPDATE public.push_deliveries SET status='processing', attempts=attempts+1, updated_at=now() WHERE id=$1",
      [delivery.delivery_id]
    );
    try {
      const result = await sendToFirebase(account, delivery.token, job);
      if (result.ok) {
        await sql.query(
          "UPDATE public.push_deliveries SET status='sent', sent_at=now(), last_error=NULL, updated_at=now() WHERE id=$1",
          [delivery.delivery_id]
        );
        sentNow++;
      } else if (result.unregistered) {
        await sql.query(
          "UPDATE public.device_tokens SET enabled=false, updated_at=now() WHERE id=$1",
          [delivery.device_id]
        );
        await sql.query(
          "UPDATE public.push_deliveries SET status='invalid', last_error=$2, updated_at=now() WHERE id=$1",
          [delivery.delivery_id, result.message]
        );
      } else {
        const delaySeconds = Math.min(3600, 30 * (2 ** Math.min(Number(delivery.attempts || 0), 6)));
        await sql.query(
          "UPDATE public.push_deliveries SET status='failed', next_attempt_at=now()+($2 * interval '1 second'), last_error=$3, updated_at=now() WHERE id=$1",
          [delivery.delivery_id, delaySeconds, result.message]
        );
        failedNow++;
        lastError = result.message;
      }
    } catch (error) {
      const delaySeconds = Math.min(3600, 30 * (2 ** Math.min(Number(delivery.attempts || 0), 6)));
      const message = String(error && error.message || "Unexpected push send error.").slice(0, 500);
      await sql.query(
        "UPDATE public.push_deliveries SET status='failed', next_attempt_at=now()+($2 * interval '1 second'), last_error=$3, updated_at=now() WHERE id=$1",
        [delivery.delivery_id, delaySeconds, message]
      );
      failedNow++;
      lastError = message;
    }
  }

  const [counts] = await sql.query(
    "SELECT count(*) FILTER (WHERE status IN ('pending','failed','processing'))::int AS retryable, " +
    "count(*) FILTER (WHERE status='sent')::int AS sent, " +
    "min(next_attempt_at) FILTER (WHERE status IN ('pending','failed','processing')) AS retry_at " +
    "FROM public.push_deliveries WHERE outbox_id=$1",
    [job.id]
  );

  if (Number(counts && counts.retryable || 0) > 0) {
    await sql.query(
      "UPDATE public.push_outbox SET status='failed', locked_at=NULL, next_attempt_at=COALESCE($2, now()+interval '1 minute'), last_error=$3, updated_at=now() WHERE id=$1",
      [job.id, counts.retry_at, lastError || "Some device deliveries need retry."]
    );
    return { status: "retry", devices: deliveries.length, sent: sentNow, failed: failedNow };
  }

  if (Number(counts && counts.sent || 0) > 0) {
    await sql.query(
      "UPDATE public.push_outbox SET status='sent', sent_at=now(), locked_at=NULL, last_error=NULL, updated_at=now() WHERE id=$1",
      [job.id]
    );
    return { status: "sent", devices: deliveries.length, sent: sentNow };
  }

  await sql.query(
    "UPDATE public.push_outbox SET status='skipped', locked_at=NULL, last_error=$2, updated_at=now() WHERE id=$1",
    [job.id, "All registered device tokens are invalid."]
  );
  return { status: "skipped", devices: deliveries.length };
}

async function drainOutbox(env) {
  if (!env.DATABASE_URL) throw new Error("Missing DATABASE_URL secret.");
  const sql = neon(env.DATABASE_URL, { fetchOptions: { cache: "no-store" } });
  const account = parseServiceAccount(env);
  const jobs = await claimOutbox(sql);
  const results = [];
  for (const job of jobs) {
    try {
      results.push({ id: job.id, ...(await processJob(sql, account, job)) });
    } catch (error) {
      const message = String(error && error.message || "Unexpected worker error.").slice(0, 500);
      await sql.query(
        "UPDATE public.push_outbox SET status='failed', locked_at=NULL, next_attempt_at=now()+interval '2 minutes', last_error=$2, updated_at=now() WHERE id=$1",
        [job.id, message]
      );
      results.push({ id: job.id, status: "failed", error: message });
    }
  }
  return { claimed: jobs.length, results };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({ ok: true, service: "hawza-push-worker" });
    }
    if (request.method === "POST" && url.pathname === "/drain") {
      const expected = env.CRON_SECRET;
      const supplied = request.headers.get("authorization") || "";
      if (!expected || supplied !== "Bearer " + expected) return new Response("Unauthorized", { status: 401 });
      try {
        const result = await drainOutbox(env);
        return Response.json({ ok: true, claimed: result.claimed, results: result.results });
      } catch (error) {
        return Response.json({ ok: false, error: String(error && error.message || "Push worker failed.") }, { status: 500 });
      }
    }
    return new Response("Not found", { status: 404 });
  },
  async scheduled(_event, env, context) {
    context.waitUntil(drainOutbox(env));
  }
};
