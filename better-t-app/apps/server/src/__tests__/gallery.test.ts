import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { mkdtemp, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { Hono } from "hono";
import sharp from "sharp";
import * as schema from "../../../../packages/db/src/schema";

const client = createClient({ url: ":memory:" });
const testDb = drizzle({ client, schema });
await migrate(testDb, {
	migrationsFolder: resolve(
		import.meta.dir,
		"../../../../packages/db/src/migrations",
	),
});
const directory = await mkdtemp(resolve(tmpdir(), "yamaterous-gallery-test-"));

mock.module("@better-t-app/db", () => ({ db: testDb }));
mock.module("@better-t-app/auth", () => ({
	auth: {
		api: {
			getSession: async ({ headers }: { headers: Headers }) => {
				const id = headers.get("x-test-user");
				return id ? { user: { id } } : null;
			},
		},
	},
}));
mock.module("@better-t-app/auth/admin", () => ({
	isAdministrator: async (id: string) => id === "admin",
}));
mock.module("@better-t-app/env/server", () => ({
	env: {
		CORS_ORIGIN: "https://frontend.example",
		BETTER_AUTH_URL: "https://api.example",
	},
}));

const { createGalleryRouter } = await import("../gallery");
const app = new Hono().route("/api/gallery", createGalleryRouter(directory));
const admin = { origin: "https://frontend.example", "x-test-user": "admin" };

beforeEach(async () => {
	await testDb.delete(schema.galleryItem);
	await testDb.delete(schema.gallerySettings);
	await testDb.insert(schema.gallerySettings).values({ id: 1 });
	for (const name of await readdir(directory))
		await rm(resolve(directory, name));
});

afterAll(async () => {
	client.close();
	await rm(directory, { recursive: true, force: true });
});

async function upload(
	body: string | Uint8Array,
	category = "text",
	type = "text/plain",
) {
	return app.request(`/api/gallery/upload?title=Test&category=${category}`, {
		method: "POST",
		headers: { ...admin, "content-type": type },
		body,
	});
}

describe("gallery", () => {
	test("非公開作品は管理者のみ閲覧でき、公開変更後もファイルへの認可を確認する", async () => {
		const created = await upload("作品");
		expect(created.status).toBe(201);
		const { id, sizeBytes } = (await created.json()) as {
			id: string;
			sizeBytes: number;
		};
		expect(sizeBytes).toBe(6);
		expect(await (await app.request("/api/gallery/list")).json()).toEqual([]);
		expect((await app.request(`/api/gallery/${id}/file`)).status).toBe(404);
		expect(
			(
				await app.request(`/api/gallery/${id}/file`, {
					headers: { "x-test-user": "other" },
				})
			).status,
		).toBe(404);
		const privateResponse = await app.request(`/api/gallery/${id}/file`, {
			headers: admin,
		});
		expect(await privateResponse.text()).toBe("作品");
		expect(privateResponse.headers.get("cache-control")).toContain("no-store");

		const change = (isPublished: boolean) =>
			app.request(`/api/gallery/${id}/visibility`, {
				method: "POST",
				headers: { ...admin, "content-type": "application/json" },
				body: JSON.stringify({ isPublished }),
			});
		expect((await change(true)).status).toBe(200);
		expect(
			(await (await app.request("/api/gallery/list")).json()) as unknown[],
		).toHaveLength(1);
		expect(await (await app.request(`/api/gallery/${id}/file`)).text()).toBe(
			"作品",
		);
		expect((await change(false)).status).toBe(200);
		expect((await app.request(`/api/gallery/${id}/file`)).status).toBe(404);
	});

	test("管理操作は管理者と正しいオリジンだけに許可する", async () => {
		expect((await app.request("/api/gallery/manage")).status).toBe(403);
		expect(
			(
				await app.request("/api/gallery/manage", {
					headers: { "x-test-user": "other" },
				})
			).status,
		).toBe(403);
		for (const headers of [
			{ ...admin, origin: "https://attacker.example" },
			{ origin: admin.origin },
		]) {
			expect(
				(
					await app.request("/api/gallery/upload?title=test&category=text", {
						method: "POST",
						headers: { ...headers, "content-type": "text/plain" },
						body: "test",
					})
				).status,
			).toBe(403);
		}
		expect(
			(
				await app.request("/api/gallery/settings", {
					method: "POST",
					headers: {
						...admin,
						origin: "https://attacker.example",
						"content-type": "application/json",
					},
					body: "{}",
				})
			).status,
		).toBe(403);
	});

	test("設定した上限を実際の受信バイト数で判定し、失敗したファイルを残さない", async () => {
		const settings = {
			imageLimitBytes: 4,
			videoLimitBytes: 4,
			audioLimitBytes: 4,
			textLimitBytes: 4,
		};
		expect(
			(
				await app.request("/api/gallery/settings", {
					method: "POST",
					headers: { ...admin, "content-type": "application/json" },
					body: JSON.stringify(settings),
				})
			).status,
		).toBe(200);
		expect((await upload("1234")).status).toBe(201);
		expect((await upload("12345")).status).toBe(413);
		const stream = new ReadableStream({
			start(controller) {
				controller.enqueue(new TextEncoder().encode("123"));
				controller.enqueue(new TextEncoder().encode("45"));
				controller.close();
			},
		});
		const response = await app.request(
			"/api/gallery/upload?title=stream&category=text",
			{
				method: "POST",
				headers: { ...admin, "content-type": "text/plain" },
				body: stream,
			},
		);
		expect(response.status).toBe(413);
		expect(await readdir(directory)).toHaveLength(1);
		expect((await upload("x", "image", "text/html")).status).toBe(415);
		const invalidText = await app.request(
			"/api/gallery/upload?title=bad&category=text",
			{
				method: "POST",
				headers: { ...admin, "content-type": "text/plain" },
				body: new Uint8Array([0xff]),
			},
		);
		expect(invalidText.status).toBe(400);
		expect(await readdir(directory)).toHaveLength(1);
	});

	test("種類別と総容量を集計し、削除を反映する", async () => {
		const text = await upload("hello");
		const { id } = (await text.json()) as { id: string };
		const image = await sharp({
			create: { width: 800, height: 600, channels: 3, background: "red" },
		})
			.png()
			.toBuffer();
		const imageResponse = await upload(image, "image", "image/png");
		expect(imageResponse.status).toBe(201);
		const imageId = ((await imageResponse.json()) as { id: string }).id;
		const [imageRow] = await testDb
			.select()
			.from(schema.galleryItem)
			.where(eq(schema.galleryItem.id, imageId));
		expect(imageRow?.thumbnailSizeBytes).toBeGreaterThan(0);
		const imageSize = image.length + (imageRow?.thumbnailSizeBytes ?? 0);
		const data = (await (
			await app.request("/api/gallery/manage", { headers: admin })
		).json()) as {
			totalBytes: number;
			totals: Record<string, number>;
		};
		expect(data.totalBytes).toBe(5 + imageSize);
		expect(data.totals).toEqual({
			image: imageSize,
			video: 0,
			audio: 0,
			text: 5,
		});
		expect(
			(
				await app.request(`/api/gallery/${id}`, {
					method: "DELETE",
					headers: admin,
				})
			).status,
		).toBe(200);
		const updated = (await (
			await app.request("/api/gallery/manage", { headers: admin })
		).json()) as { totalBytes: number };
		expect(updated.totalBytes).toBe(imageSize);
		expect(await readdir(directory)).toHaveLength(2);
	});

	test("Range リクエストと範囲外を処理する", async () => {
		const created = await upload("0123456789", "video", "video/mp4");
		const { id } = (await created.json()) as { id: string };
		const response = await app.request(`/api/gallery/${id}/file`, {
			headers: { ...admin, range: "bytes=2-5" },
		});
		expect(response.status).toBe(206);
		expect(response.headers.get("content-range")).toBe("bytes 2-5/10");
		expect(await response.text()).toBe("2345");
		const suffix = await app.request(`/api/gallery/${id}/file`, {
			headers: { ...admin, range: "bytes=-3" },
		});
		expect(await suffix.text()).toBe("789");
		expect(
			(
				await app.request(`/api/gallery/${id}/file`, {
					headers: { ...admin, range: "bytes=10-" },
				})
			).status,
		).toBe(416);
	});

	test("サムネイルを生成し、公開状態を検証して削除する", async () => {
		const image = await sharp({
			create: { width: 1200, height: 900, channels: 3, background: "blue" },
		})
			.png()
			.toBuffer();
		const created = await upload(image, "image", "image/png");
		expect(created.status).toBe(201);
		const { id } = (await created.json()) as { id: string };
		expect((await app.request(`/api/gallery/${id}/thumbnail`)).status).toBe(
			404,
		);
		const privateThumb = await app.request(`/api/gallery/${id}/thumbnail`, {
			headers: admin,
		});
		expect(privateThumb.status).toBe(200);
		expect(privateThumb.headers.get("cache-control")).toContain("no-store");
		const thumbnail = Buffer.from(await privateThumb.arrayBuffer());
		expect(thumbnail.length).toBeLessThan(image.length);
		const metadata = await sharp(thumbnail).metadata();
		expect(metadata.format).toBe("webp");
		expect(metadata.width).toBeLessThanOrEqual(480);
		expect(metadata.height).toBeLessThanOrEqual(480);
		await app.request(`/api/gallery/${id}/visibility`, {
			method: "POST",
			headers: { ...admin, "content-type": "application/json" },
			body: JSON.stringify({ isPublished: true }),
		});
		expect((await app.request(`/api/gallery/${id}/thumbnail`)).status).toBe(
			200,
		);
		await app.request(`/api/gallery/${id}/visibility`, {
			method: "POST",
			headers: { ...admin, "content-type": "application/json" },
			body: JSON.stringify({ isPublished: false }),
		});
		expect((await app.request(`/api/gallery/${id}/thumbnail`)).status).toBe(
			404,
		);
		expect(
			(
				await app.request(`/api/gallery/${id}`, {
					method: "DELETE",
					headers: admin,
				})
			).status,
		).toBe(200);
		expect(await readdir(directory)).toEqual([]);
	});

	test("画像として解読できないファイルは登録せず残さない", async () => {
		const response = await upload("not an image", "image", "image/png");
		expect(response.status).toBe(400);
		expect(await testDb.select().from(schema.galleryItem)).toEqual([]);
		expect(await readdir(directory)).toEqual([]);
	});

	test("既存画像のサムネイルは初回取得時に生成し、容量を更新する", async () => {
		const image = await sharp({
			create: { width: 600, height: 600, channels: 3, background: "green" },
		})
			.png()
			.toBuffer();
		await writeFile(resolve(directory, "legacy"), image);
		await testDb.insert(schema.galleryItem).values({
			id: "legacy",
			title: "old",
			category: "image",
			mimeType: "image/png",
			sizeBytes: image.length,
			isPublished: true,
		});
		expect((await app.request("/api/gallery/legacy/thumbnail")).status).toBe(
			200,
		);
		const [item] = await testDb
			.select()
			.from(schema.galleryItem)
			.where(eq(schema.galleryItem.id, "legacy"));
		expect(item?.thumbnailSizeBytes).toBeGreaterThan(0);
		await unlink(resolve(directory, ".thumb-legacy.webp"));
		expect((await app.request("/api/gallery/legacy/thumbnail")).status).toBe(
			200,
		);
	});

	test("公開作品を種類別に12件ずつ返し、非公開作品を含めない", async () => {
		await testDb.insert(schema.galleryItem).values(
			Array.from({ length: 14 }, (_, i) => ({
				id: `page-${i}`,
				title: `page ${i}`,
				category: "image" as const,
				mimeType: "image/png",
				sizeBytes: 1,
				isPublished: i !== 13,
			})),
		);
		const first = (await (
			await app.request("/api/gallery/public?category=image&page=1")
		).json()) as { items: unknown[]; total: number };
		const second = (await (
			await app.request("/api/gallery/public?category=image&page=2")
		).json()) as { items: unknown[]; total: number };
		expect(first.total).toBe(13);
		expect(first.items).toHaveLength(12);
		expect(second.items).toHaveLength(1);
		expect((await app.request("/api/gallery/public?page=0")).status).toBe(400);
	});
	test.skipIf(process.env.GALLERY_LARGE_TEST !== "1")(
		"1 GiB の動画をHTTP経由で保存できる",
		async () => {
			const server = Bun.serve({
				hostname: "127.0.0.1",
				port: 0,
				fetch: app.fetch,
				maxRequestBodySize: Number.MAX_SAFE_INTEGER,
				idleTimeout: 255,
			});
			try {
				const size = 1024 * 1024 * 1024;
				const block = new Uint8Array(1024 * 1024);
				function streamFor(length: number) {
					let sent = 0;
					return new ReadableStream<Uint8Array>({
						pull(controller) {
							if (sent === length) return controller.close();
							const chunk = block.subarray(
								0,
								Math.min(block.length, length - sent),
							);
							controller.enqueue(chunk);
							sent += chunk.length;
						},
					});
				}
				const response = await fetch(
					new URL("/api/gallery/upload?title=large&category=video", server.url),
					{
						method: "POST",
						headers: {
							...admin,
							"content-type": "video/mp4",
							"content-length": String(size),
						},
						body: streamFor(size),
					},
				);
				expect(response.status).toBe(201);
				expect(
					((await response.json()) as { sizeBytes: number }).sizeBytes,
				).toBe(size);
				const tooLarge = await fetch(
					new URL("/api/gallery/upload?title=large&category=video", server.url),
					{
						method: "POST",
						headers: {
							...admin,
							"content-type": "video/mp4",
							"content-length": String(size + 1),
						},
						body: streamFor(size + 1),
					},
				);
				expect(tooLarge.status).toBe(413);
			} finally {
				await server.stop(true);
			}
		},
		120_000,
	);
});
