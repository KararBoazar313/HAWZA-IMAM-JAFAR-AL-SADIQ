import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";

const encoder = new TextEncoder();
let cachedJwksUrl = "";
let cachedJwks = null;

function json(data, status, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers
    }
  });
}

function origins(env) {
  return String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);
}

function corsHeaders(origin, env) {
  if (!origin || !origins(env).includes(origin)) return null;
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, GET, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
    "access-control-max-age": "600",
    "vary": "Origin"
  };
}

function requireConfig(env) {
  const required = [
    "DATABASE_URL",
    "NEON_AUTH_BASE_URL",
    "NEON_AUTH_JWKS_URL",
    "JITSI_DOMAIN",
    "JITSI_APP_ID",
    "JITSI_APP_SECRET",
    "JITSI_SUBJECT"
  ];
  const missing = required.filter(name => !env[name]);
  if (missing.length) throw new Error("Video token worker configuration is incomplete.");
  const authBase = new URL(env.NEON_AUTH_BASE_URL);
  const jwksUrl = new URL(env.NEON_AUTH_JWKS_URL);
  if (authBase.protocol !== "https:" || jwksUrl.protocol !== "https:") {
    throw new Error("Neon Auth endpoints must use HTTPS.");
  }
  const jitsiDomain = String(env.JITSI_DOMAIN).trim().toLowerCase();
  if (!/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(jitsiDomain) || jitsiDomain.includes("..")) {
    throw new Error("Jitsi domain configuration is invalid.");
  }
  if (String(env.JITSI_SUBJECT).trim() === "*" || !String(env.JITSI_SUBJECT).trim()) {
    throw new Error("Jitsi XMPP subject must be a specific domain.");
  }
  return {
    issuer: authBase.origin,
    jwksUrl: jwksUrl.toString(),
    jitsiDomain,
    appId: String(env.JITSI_APP_ID).trim(),
    subject: String(env.JITSI_SUBJECT).trim()
  };
}

function remoteJwks(url) {
  if (!cachedJwks || cachedJwksUrl !== url) {
    cachedJwks = createRemoteJWKSet(new URL(url));
    cachedJwksUrl = url;
  }
  return cachedJwks;
}

async function verifyUser(request, config) {
  const authorization = request.headers.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+([^\s]+)$/i);
  if (!match) throw new Response("Authentication required.", { status: 401 });
  let result;
  try {
    result = await jwtVerify(match[1], remoteJwks(config.jwksUrl), {
      issuer: config.issuer,
      algorithms: ["RS256", "ES256", "EdDSA"]
    });
  } catch {
    throw new Response("Invalid or expired user session.", { status: 401 });
  }
  const payload = result.payload;
  if (typeof payload.sub !== "string" || !payload.sub || !payload.exp || payload.exp <= Math.floor(Date.now() / 1000)) {
    throw new Response("Invalid user session.", { status: 401 });
  }
  return payload.sub;
}

function isUuid(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function roomBelongsToLesson(roomName, lessonId) {
  const prefix = "hawzajafarsadiq-" + lessonId.replace(/-/g, "") + "-";
  if (!roomName.startsWith(prefix)) return false;
  const suffix = roomName.slice(prefix.length);
  return /^[a-f0-9]{36}$/.test(suffix);
}

function storedRoomMatches(meetingUrl, roomName, domain) {
  if (!meetingUrl) return false;
  try {
    const url = new URL(meetingUrl);
    if (url.protocol !== "https:" || url.hostname.toLowerCase() !== domain ||
        url.username || url.password || url.search || url.hash) return false;
    const parts = url.pathname.split("/").filter(Boolean);
    return parts.length === 1 && parts[0] === roomName;
  } catch {
    return false;
  }
}

async function authorizeLesson(sql, authUserId, lessonId, roomName, purpose, config) {
  const [profile] = await sql.query(
    "SELECT id, auth_user_id, display_name, role, is_active " +
    "FROM public.profiles WHERE auth_user_id = $1 LIMIT 1",
    [authUserId]
  );
  if (!profile || !profile.is_active) throw new Response("Active Hawza account required.", { status: 403 });

  const [lesson] = await sql.query(
    "SELECT l.id, l.class_id, l.teacher_id, l.subject, l.status, l.meeting_url, c.is_active AS class_active " +
    "FROM public.lessons AS l " +
    "JOIN public.hawza_classes AS c ON c.id = l.class_id " +
    "WHERE l.id = $1 LIMIT 1",
    [lessonId]
  );
  if (!lesson || !lesson.class_active) throw new Response("Class or lesson not available.", { status: 404 });
  if (!roomBelongsToLesson(roomName, lessonId)) {
    throw new Response("Room is not bound to this lesson.", { status: 403 });
  }

  const isManager = profile.role === "owner" || profile.role === "admin";
  let isTeacher = false;
  let isStudent = false;

  if (profile.role === "teacher") {
    if (lesson.teacher_id === profile.id) {
      isTeacher = true;
    } else {
      const assigned = await sql.query(
        "SELECT 1 FROM public.teacher_assignments " +
        "WHERE teacher_id = $1 AND class_id = $2 " +
        "AND lower(btrim(subject)) = lower(btrim($3)) LIMIT 1",
        [profile.id, lesson.class_id, lesson.subject || ""]
      );
      isTeacher = assigned.length > 0;
    }
  } else if (profile.role === "student") {
    const membership = await sql.query(
      "SELECT 1 FROM public.class_memberships " +
      "WHERE student_id = $1 AND class_id = $2 LIMIT 1",
      [profile.id, lesson.class_id]
    );
    isStudent = membership.length > 0;
  }

  const isStaff = isManager || isTeacher;

  if (purpose === "start") {
    if (!isStaff || !["planned", "live"].includes(lesson.status)) {
      throw new Response("Only the assigned teacher or Hawza administration may start this class.", { status: 403 });
    }
  } else if (purpose === "join") {
    if (lesson.status !== "live" || !(isStaff || isStudent)) {
      throw new Response("You are not allowed to join this live lesson.", { status: 403 });
    }
    if (!storedRoomMatches(lesson.meeting_url, roomName, config.jitsiDomain)) {
      throw new Response("This room is not the active room for the lesson.", { status: 403 });
    }
  } else {
    throw new Response("Unknown meeting action.", { status: 400 });
  }

  return {
    id: String(profile.id),
    name: String(profile.display_name || "منتسب الحوزة").slice(0, 100),
    moderator: isStaff
  };
}

async function createJitsiToken(user, roomName, config, env) {
  const now = Math.floor(Date.now() / 1000);
  const secret = encoder.encode(env.JITSI_APP_SECRET);
  return await new SignJWT({
    room: roomName,
    context: {
      user: {
        id: user.id,
        name: user.name,
        moderator: user.moderator ? "true" : "false"
      }
    }
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(config.appId)
    .setAudience(config.appId)
    .setSubject(config.subject)
    .setIssuedAt(now)
    .setNotBefore(now - 5)
    .setExpirationTime(now + 300)
    .sign(secret);
}

async function handleToken(request, env, config) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "Invalid JSON request." }, 400);
  }
  const lessonId = payload && payload.lessonId;
  const roomName = payload && payload.roomName;
  const purpose = payload && payload.purpose;
  if (!isUuid(lessonId) || typeof roomName !== "string" ||
      roomName.length < 70 || roomName.length > 100) {
    return json({ error: "Lesson or room identifier is invalid." }, 400);
  }

  try {
    const userId = await verifyUser(request, config);
    const sql = neon(env.DATABASE_URL, { fetchOptions: { cache: "no-store" } });
    const user = await authorizeLesson(sql, userId, lessonId, roomName, purpose, config);
    const token = await createJitsiToken(user, roomName, config, env);
    return json({
      token,
      roomName,
      domain: config.jitsiDomain,
      expiresIn: 300
    }, 200);
  } catch (error) {
    if (error instanceof Response) {
      return json({ error: await error.text() }, error.status);
    }
    console.error("Hawza video token request failed:", String(error && error.message || error));
    return json({ error: "Could not authorize the video meeting." }, 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    const cors = corsHeaders(origin, env);
    if (origin && !cors) return new Response("Origin not allowed.", { status: 403 });
    if (request.method === "OPTIONS") {
      return cors
        ? new Response(null, { status: 204, headers: cors })
        : new Response("Origin not allowed.", { status: 403 });
    }
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "hawza-video-token-worker" }, 200, cors || {});
    }
    if (request.method !== "POST" || url.pathname !== "/token") {
      return new Response("Not found", { status: 404, headers: cors || {} });
    }
    if (!cors) return new Response("Origin not allowed.", { status: 403 });
    let config;
    try {
      config = requireConfig(env);
    } catch {
      return json({ error: "Video service is not configured yet." }, 503, cors);
    }
    const result = await handleToken(request, env, config);
    const responseBody = await result.text();
    return new Response(responseBody, {
      status: result.status,
      headers: { ...Object.fromEntries(result.headers), ...cors }
    });
  }
};
