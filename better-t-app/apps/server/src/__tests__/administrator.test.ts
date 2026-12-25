import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import {
	copyFile,
	mkdir,
	mkdtemp,
	open,
	readFile,
	rm,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "../../../../packages/db/src/schema";

const client = createClient({ url: ":memory:" });
const testDb = drizzle({ client, schema });
const migrationsFolder = resolve(
	import.meta.dir,
	"../../../../packages/db/src/migrations",
);
await migrate(testDb, { migrationsFolder });
const testDir = await mkdtemp(resolve(tmpdir(), "yamaterous-admin-test-"));
const uploadsDir = resolve(testDir, "uploads");
const testEnv = {
	DATABASE_URL: ":memory:",
	BETTER_AUTH_SECRET: "test-secret-at-least-thirty-two-characters",
	BETTER_AUTH_URL: "http://localhost:3000",
	CORS_ORIGIN: "http://localhost:3001",
	NODE_ENV: "test",
	UPLOADS_DIR: uploadsDir,
	GALLERY_DIR: resolve(testDir, "gallery"),
	ADMIN_INITIAL_PASSWORD: undefined as string | undefined,
};

mock.module("@better-t-app/db", () => ({ db: testDb, createDb: () => testDb }));
mock.module("@better-t-app/env/server", () => ({ env: testEnv }));

const { auth, createAuth } = await import("@better-t-app/auth");
const { initializeAdministrator } = await import("../setup");
const bootstrapAuth = createAuth({ allowSignUp: true });

async function createUser(email: string) {
	return bootstrapAuth.api.signUpEmail({
		body: { email, password: "example-password-for-tests", name: "Test" },
	});
}

async function signIn(email: string) {
	const response = await auth.api.signInEmail({
		body: { email, password: "example-password-for-tests" },
		asResponse: true,
	});
	expect(response.status).toBe(200);
	return response.headers
		.getSetCookie()
		.map((cookie) => cookie.split(";")[0])
		.join("; ");
}

beforeEach(async () => {
	await testDb.delete(schema.administrator);
	await testDb.delete(schema.session);
	await testDb.delete(schema.account);
	await testDb.delete(schema.user);
	await testDb.delete(schema.profile);
	testEnv.ADMIN_INITIAL_PASSWORD = undefined;
});

afterAll(async () => {
	client.close();
	await rm(testDir, { recursive: true, force: true });
});

describe("administrator initialization", () => {
	test("既存DBへのマイグレーションはユーザーとコンテンツを保持する", async () => {
		const oldMigrations = await mkdtemp(
			resolve(tmpdir(), "yamaterous-migrations-test-"),
		);
		const oldClient = createClient({ url: ":memory:" });
		const oldDb = drizzle({ client: oldClient, schema });
		try {
			const journal = JSON.parse(
				await readFile(resolve(migrationsFolder, "meta/_journal.json"), "utf8"),
			) as { entries: { tag: string }[] };
			const migrationIndex = journal.entries.findIndex(
				(entry) => entry.tag === "0012_right_shen",
			);
			if (migrationIndex < 0)
				throw new Error("Administrator migration not found.");
			journal.entries = journal.entries.slice(0, migrationIndex);
			await mkdir(resolve(oldMigrations, "meta"));
			await writeFile(
				resolve(oldMigrations, "meta/_journal.json"),
				JSON.stringify(journal),
			);
			for (const { tag } of journal.entries) {
				await copyFile(
					resolve(migrationsFolder, `${tag}.sql`),
					resolve(oldMigrations, `${tag}.sql`),
				);
			}
			await migrate(oldDb, { migrationsFolder: oldMigrations });
			await oldDb.insert(schema.user).values({
				id: "existing",
				name: "Existing",
				email: "existing@example.test",
			});
			await oldDb
				.insert(schema.profile)
				.values({ id: "existing", displayName: "Existing", bio: "keep" });
			const users = await oldDb.select().from(schema.user);
			const profiles = await oldDb.select().from(schema.profile);

			await migrate(oldDb, { migrationsFolder });

			expect(await oldDb.select().from(schema.user)).toEqual(users);
			expect(await oldDb.select().from(schema.profile)).toEqual(profiles);
			expect(await oldDb.select().from(schema.administrator)).toEqual([]);
		} finally {
			oldClient.close();
			await rm(oldMigrations, { recursive: true, force: true });
		}
	});

	test("既存アカウントとパスワードを維持し、管理者として一度だけ登録する", async () => {
		const existing = await createUser("ymmtyamaterous@gmail.com");
		const other = await createUser("other@example.test");
		await testDb
			.insert(schema.profile)
			.values({ id: "existing", displayName: "Existing", bio: "keep" });
		const accounts = await testDb.select().from(schema.account);
		const sessions = await testDb.select().from(schema.session);

		await initializeAdministrator();
		await initializeAdministrator();

		expect(await testDb.select().from(schema.administrator)).toEqual([
			{ id: 1, userId: existing.user.id },
		]);
		expect(await testDb.select().from(schema.user)).toHaveLength(2);
		expect(await testDb.select().from(schema.profile)).toHaveLength(1);
		expect(await testDb.select().from(schema.account)).toEqual(accounts);
		expect(await testDb.select().from(schema.session)).toEqual(sessions);
		expect(other.user.id).not.toBe(existing.user.id);
		expect(await signIn("ymmtyamaterous@gmail.com")).toBeTruthy();
		await expect(
			testDb
				.insert(schema.administrator)
				.values({ id: 2, userId: other.user.id })
				.run(),
		).rejects.toThrow();
	});

	test("指定アカウントがなく別ユーザーがいる場合は自動作成せず停止する", async () => {
		await createUser("other@example.test");
		testEnv.ADMIN_INITIAL_PASSWORD = "another-secure-test-password";
		await expect(initializeAdministrator()).rejects.toThrow(
			"configured administrator account does not exist",
		);
		expect(await testDb.select().from(schema.user)).toHaveLength(1);
		expect(await testDb.select().from(schema.administrator)).toHaveLength(0);
	});

	test("空のDBは十分な初期パスワードがある場合だけ作成する", async () => {
		await expect(initializeAdministrator()).rejects.toThrow(
			"at least 16 characters",
		);
		testEnv.ADMIN_INITIAL_PASSWORD = "short";
		await expect(initializeAdministrator()).rejects.toThrow(
			"at least 16 characters",
		);
		expect(await testDb.select().from(schema.user)).toHaveLength(0);
		testEnv.ADMIN_INITIAL_PASSWORD = "another-secure-test-password";
		await initializeAdministrator();
		expect(await testDb.select().from(schema.administrator)).toHaveLength(1);
		expect(await testDb.select().from(schema.user)).toHaveLength(1);
	});
});

describe("public authentication and upload endpoints", () => {
	test("登録APIを拒否し、アップロードを管理者のみに制限する", async () => {
		await createUser("ymmtyamaterous@gmail.com");
		await createUser("other@example.test");
		await initializeAdministrator();
		const adminCookie = await signIn("ymmtyamaterous@gmail.com");
		const otherCookie = await signIn("other@example.test");
		const { default: app } = await import("../index");

		const signup = await app.request("/api/auth/sign-up/email", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				email: "new@example.test",
				password: "another-test-password",
				name: "New",
			}),
		});
		expect(signup.status).toBe(400);
		expect(await testDb.select().from(schema.user)).toHaveLength(2);

		for (const path of ["/api/upload", "/api/upload/audio"]) {
			expect((await app.request(path, { method: "POST" })).status).toBe(401);
			expect(
				(
					await app.request(path, {
						method: "POST",
						headers: { cookie: otherCookie },
					})
				).status,
			).toBe(403);
			expect(
				(
					await app.request(path, {
						method: "POST",
						headers: { cookie: adminCookie },
					})
				).status,
			).toBe(400);
		}

		for (const [path, name, type] of [
			["/api/upload", "image.png", "image/png"],
			["/api/upload/audio", "audio.mp3", "audio/mpeg"],
		] as const) {
			const body = new FormData();
			body.append("file", new File(["test"], name, { type }));
			const response = await app.request(path, {
				method: "POST",
				headers: { cookie: adminCookie },
				body,
			});
			expect(response.status).toBe(200);
			expect(await response.json()).toEqual(
				expect.objectContaining({ url: expect.stringMatching(/^\/uploads\//) }),
			);
		}
	});

	test("音声アップロードのリクエスト上限は500 MiBのファイルとmultipartヘッダーを許容する", async () => {
		await createUser("ymmtyamaterous@gmail.com");
		await initializeAdministrator();
		const cookie = await signIn("ymmtyamaterous@gmail.com");
		const { default: app } = await import("../index");
		const body = new FormData();
		body.append(
			"file",
			new File(["test"], "audio.mp3", { type: "audio/mpeg" }),
		);
		const headers = {
			cookie,
			"content-length": String(500 * 1024 * 1024 + 1024),
		};
		expect(
			(
				await app.request("/api/upload/audio", {
					method: "POST",
					headers,
					body,
				})
			).status,
		).toBe(200);
		expect(
			(await app.request("/api/upload", { method: "POST", headers, body }))
				.status,
		).toBe(413);
		expect(
			(
				await app.request("/api/upload/audio", {
					method: "POST",
					headers: { cookie, "content-length": String(501 * 1024 * 1024 + 1) },
					body,
				})
			).status,
		).toBe(413);
	});

	test.skipIf(process.env.AUDIO_LARGE_TEST !== "1")(
		"500 MiBの音声を保存し、1バイト超過を拒否する",
		async () => {
			await createUser("ymmtyamaterous@gmail.com");
			await initializeAdministrator();
			const cookie = await signIn("ymmtyamaterous@gmail.com");
			const { default: app } = await import("../index");
			const source = resolve(testDir, "large-audio.mp3");
			const handle = await open(source, "w");
			try {
				const size = 500 * 1024 * 1024;
				await handle.truncate(size + 1);
				const file = Bun.file(source);
				for (const [fileSize, expected] of [
					[size, 200],
					[size + 1, 400],
				] as const) {
					const body = new FormData();
					body.append(
						"file",
						file.slice(0, fileSize, "audio/mpeg"),
						"audio.mp3",
					);
					const response = await app.request("/api/upload/audio", {
						method: "POST",
						headers: { cookie },
						body,
					});
					expect(response.status).toBe(expected);
					if (expected === 200) {
						expect(
							((await response.json()) as { fileSize: number }).fileSize,
						).toBe(size);
					}
				}
			} finally {
				await handle.close();
				await rm(source);
			}
		},
		120_000,
	);
});
