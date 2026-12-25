import { createAuth } from "@better-t-app/auth";
import { db } from "@better-t-app/db";
import { administrator, user } from "@better-t-app/db/schema/auth";
import { profile } from "@better-t-app/db/schema/content";
import { gallerySettings } from "@better-t-app/db/schema/gallery";
import { env } from "@better-t-app/env/server";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

const ADMIN_EMAIL = "ymmtyamaterous@gmail.com";
const ADMIN_NAME = "Yamaterous";

export async function initializeAdministrator() {
  const [existingAdmin] = await db.select().from(administrator).where(eq(administrator.id, 1));
  if (existingAdmin) {
    const [adminUser] = await db.select({ id: user.id }).from(user).where(eq(user.id, existingAdmin.userId));
    if (!adminUser) throw new Error("Administrator account does not exist.");
    return;
  }

  let [adminUser] = await db.select({ id: user.id }).from(user).where(eq(user.email, ADMIN_EMAIL)).limit(1);
  if (!adminUser) {
    const [anyUser] = await db.select({ id: user.id }).from(user).limit(1);
    if (anyUser) throw new Error("The configured administrator account does not exist.");
    if (!env.ADMIN_INITIAL_PASSWORD || env.ADMIN_INITIAL_PASSWORD.length < 16) {
      throw new Error("A password of at least 16 characters is required in ADMIN_INITIAL_PASSWORD for initial setup.");
    }

    const bootstrapAuth = createAuth({ allowSignUp: true });
    const result = await bootstrapAuth.api.signUpEmail({
      body: { email: ADMIN_EMAIL, password: env.ADMIN_INITIAL_PASSWORD, name: ADMIN_NAME },
    });
    adminUser = { id: result.user.id };
  }

  await db.insert(administrator).values({ id: 1, userId: adminUser.id }).onConflictDoNothing();
  const [savedAdmin] = await db.select().from(administrator).where(eq(administrator.id, 1));
  if (!savedAdmin || savedAdmin.userId !== adminUser.id) {
    throw new Error("Administrator initialization conflicted with another account.");
  }
}

export async function runMigrationsAndSeed() {
  // マイグレーション実行
  // MIGRATIONS_FOLDER 環境変数が設定されている場合はそちらを優先（Docker環境向け）
  const migrationsFolder =
    process.env.MIGRATIONS_FOLDER ??
    resolve(__dirname, "../../../packages/db/src/migrations");
  console.log(`[db] Running migrations from: ${migrationsFolder}`);
  await migrate(db, { migrationsFolder });
  console.log("[db] Migrations applied.");

  await initializeAdministrator();
  await db.insert(gallerySettings).values({ id: 1 }).onConflictDoNothing();

  // シード: profile が存在しなければ初期レコードを挿入
  const existingProfile = await db.select().from(profile).limit(1);
  if (existingProfile.length === 0) {
    await db.insert(profile).values({
      id: "default",
      displayName: ADMIN_NAME,
      bio: "",
      avatarUrl: null,
      githubUrl: null,
      twitterUrl: null,
      siteUrl: null,
    });
    console.log("[seed] Profile initial record inserted.");
  }

  console.log("[db] Migration and seed completed.");
}
