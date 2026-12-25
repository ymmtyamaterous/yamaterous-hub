import { createContext } from "@better-t-app/api/context";
import { appRouter } from "@better-t-app/api/routers/index";
import { auth } from "@better-t-app/auth";
import { isAdministrator } from "@better-t-app/auth/admin";
import { env } from "@better-t-app/env/server";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIReferencePlugin } from "@orpc/openapi/plugins";
import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { ZodToJsonSchemaConverter } from "@orpc/zod/zod4";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { serveStatic } from "hono/bun";
import { bodyLimit } from "hono/body-limit";
import { resolve, join, dirname, basename, relative, isAbsolute, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, realpath } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { runMigrationsAndSeed } from "./setup";
import { createGalleryRouter } from "./gallery";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

// 起動時に DB マイグレーションとシードを実行
await runMigrationsAndSeed();

// アップロードディレクトリを作成
const uploadsDir = env.UPLOADS_DIR
  ? resolve(env.UPLOADS_DIR)
  : resolve(__dirname, "../uploads");
await mkdir(uploadsDir, { recursive: true });
const galleryDir = env.GALLERY_DIR
  ? resolve(env.GALLERY_DIR)
  : resolve(dirname(uploadsDir), `${basename(uploadsDir)}-gallery-private`);
await mkdir(galleryDir, { recursive: true, mode: 0o700 });
const uploadRealPath = await realpath(uploadsDir);
const galleryRealPath = await realpath(galleryDir);
function containsDirectory(parent: string, child: string) {
  const path = relative(parent, child);
  return !path || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}
if (containsDirectory(uploadRealPath, galleryRealPath)) {
  throw new Error("GALLERY_DIR must be outside UPLOADS_DIR");
}
for (const staticRoot of [resolve("./web"), resolve(__dirname, "../../web/dist")]) {
  let staticRealPath: string;
  try {
    staticRealPath = await realpath(staticRoot);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
    throw error;
  }
  if (containsDirectory(staticRealPath, galleryRealPath)) {
    throw new Error("GALLERY_DIR must be outside static web directories");
  }
}

const app = new Hono();

app.use(logger());
app.use(
  "/*",
  cors({
    origin: env.CORS_ORIGIN,
    allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  }),
);

const MAX_AUDIO_SIZE = 500 * 1024 * 1024; // 500MB
const MAX_AUDIO_REQUEST_SIZE = MAX_AUDIO_SIZE + 1024 * 1024;

app.use("/*", async (c, next) => {
  if (c.req.path.startsWith("/api/gallery/")) return next();
  const maxSize = c.req.path === "/api/upload/audio"
    ? MAX_AUDIO_REQUEST_SIZE
    : 128 * 1024 * 1024;
  return bodyLimit({ maxSize })(c, next);
});

app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));
app.route("/api/gallery", createGalleryRouter(galleryRealPath));

// 画像アップロードエンドポイント
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

// 音声アップロードエンドポイント
const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
]);
app.post("/api/upload/audio", async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  if (!(await isAdministrator(session.user.id))) {
    return c.json({ error: "Forbidden" }, 403);
  }

  let formData: FormData;
  try {
    formData = await c.req.formData();
  } catch {
    return c.json({ error: "Invalid form data" }, 400);
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return c.json({ error: "No file provided" }, 400);
  }

  if (!ALLOWED_AUDIO_MIME_TYPES.has(file.type)) {
    return c.json({ error: "Invalid file type. Allowed: mp3, m4a" }, 400);
  }

  if (file.size > MAX_AUDIO_SIZE) {
    return c.json({ error: "File too large (max 500MB)" }, 400);
  }

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "m4a";
  const safeName = `${Date.now()}-${randomBytes(8).toString("hex")}.${ext}`;
  const audioDir = join(uploadsDir, "audio");
  await mkdir(audioDir, { recursive: true });
  const destPath = join(audioDir, safeName);

  const buffer = await file.arrayBuffer();
  await Bun.write(destPath, buffer);

  return c.json({
    url: `/uploads/audio/${safeName}`,
    fileSize: file.size,
    mimeType: file.type,
  });
});

app.post("/api/upload", async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  if (!(await isAdministrator(session.user.id))) {
    return c.json({ error: "Forbidden" }, 403);
  }

  let formData: FormData;
  try {
    formData = await c.req.formData();
  } catch {
    return c.json({ error: "Invalid form data" }, 400);
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return c.json({ error: "No file provided" }, 400);
  }

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return c.json({ error: "Invalid file type. Allowed: jpeg, png, gif, webp" }, 400);
  }

  if (file.size > MAX_FILE_SIZE) {
    return c.json({ error: "File too large (max 5MB)" }, 400);
  }

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
  const safeName = `${Date.now()}-${randomBytes(8).toString("hex")}.${ext}`;
  const destPath = join(uploadsDir, safeName);

  const buffer = await file.arrayBuffer();
  await Bun.write(destPath, buffer);

  return c.json({ url: `/uploads/${safeName}` });
});

// アップロードファイルの静的配信
app.use(
  "/uploads/*",
  serveStatic({
    root: dirname(uploadsDir),
    rewriteRequestPath: (path) =>
      path.replace(/^\/uploads\//, `/${basename(uploadsDir)}/`),
  }),
);

export const apiHandler = new OpenAPIHandler(appRouter, {
  plugins: [
    new OpenAPIReferencePlugin({
      schemaConverters: [new ZodToJsonSchemaConverter()],
    }),
  ],
  interceptors: [
    onError((error) => {
      console.error(error);
    }),
  ],
});

export const rpcHandler = new RPCHandler(appRouter, {
  interceptors: [
    onError((error) => {
      console.error(error);
    }),
  ],
});

app.use("/*", async (c, next) => {
  const context = await createContext({ context: c });

  const rpcResult = await rpcHandler.handle(c.req.raw, {
    prefix: "/rpc",
    context: context,
  });

  if (rpcResult.matched) {
    return c.newResponse(rpcResult.response.body, rpcResult.response);
  }

  const apiResult = await apiHandler.handle(c.req.raw, {
    prefix: "/api-reference",
    context: context,
  });

  if (apiResult.matched) {
    return c.newResponse(apiResult.response.body, apiResult.response);
  }

  await next();
});

// Vite ビルドのフロントエンド静的ファイルを配信
// WORKDIR /app に対して ./web = /app/web (Dockerfile で COPY した場所)
app.use("/*", serveStatic({ root: "./web" }));

// SPA フォールバック: クライアントサイドルーティング対応
app.get("/*", serveStatic({ path: "./web/index.html" }));

// 静的ファイル配信（本番ビルド時）
const staticDir = resolve(__dirname, "../../web/dist");
app.use(
  "/*",
  serveStatic({
    root: staticDir,
  }),
);
// SPA フォールバック
app.get("*", async (c) => {
  const indexFile = Bun.file(resolve(staticDir, "index.html"));
  if (await indexFile.exists()) {
    return new Response(indexFile, {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }
  return c.text("Not Found", 404);
});

export default Object.assign(app, { maxRequestBodySize: Number.MAX_SAFE_INTEGER, idleTimeout: 255 });
