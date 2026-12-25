import { open, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { auth } from "@better-t-app/auth";
import { isAdministrator } from "@better-t-app/auth/admin";
import { db } from "@better-t-app/db";
import { galleryItem, gallerySettings } from "@better-t-app/db/schema/gallery";
import { env } from "@better-t-app/env/server";
import { and, count, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import {
	createThumbnail,
	InvalidGalleryImage,
	thumbnailPath,
} from "./gallery-thumbnail";

const categories = ["image", "video", "audio", "text"] as const;
type Category = (typeof categories)[number];

const allowedTypes: Record<Category, readonly string[]> = {
	image: ["image/jpeg", "image/png", "image/gif", "image/webp"],
	video: ["video/mp4", "video/webm"],
	audio: [
		"audio/mpeg",
		"audio/mp4",
		"audio/x-m4a",
		"audio/m4a",
		"audio/ogg",
		"audio/wav",
		"audio/x-wav",
		"audio/webm",
	],
	text: ["text/plain"],
};

const settingsSchema = z.object({
	imageLimitBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
	videoLimitBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
	audioLimitBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
	textLimitBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});

const uploadSchema = z.object({
	title: z.string().trim().min(1).max(200),
	category: z.enum(categories),
});

class UploadTooLarge extends Error {}
class InvalidText extends Error {}
const itemLocks = new Map<string, Promise<void>>();

async function withItemLock<T>(
	id: string,
	operation: () => Promise<T>,
): Promise<T> {
	const previous = itemLocks.get(id) ?? Promise.resolve();
	let release!: () => void;
	const current = new Promise<void>((resolve) => {
		release = resolve;
	});
	itemLocks.set(id, current);
	await previous;
	try {
		return await operation();
	} finally {
		release();
		if (itemLocks.get(id) === current) itemLocks.delete(id);
	}
}

async function getSettings() {
	const [settings] = await db
		.select()
		.from(gallerySettings)
		.where(eq(gallerySettings.id, 1));
	if (!settings) throw new Error("Gallery settings are not initialized");
	return settings;
}

function limitFor(
	category: Category,
	settings: typeof gallerySettings.$inferSelect,
) {
	switch (category) {
		case "image":
			return settings.imageLimitBytes;
		case "video":
			return settings.videoLimitBytes;
		case "audio":
			return settings.audioLimitBytes;
		case "text":
			return settings.textLimitBytes;
	}
}

async function isAdmin(request: Request) {
	const session = await auth.api.getSession({ headers: request.headers });
	return session ? isAdministrator(session.user.id) : false;
}

function validOrigin(request: Request) {
	const origin = request.headers.get("origin");
	return (
		origin === new URL(env.CORS_ORIGIN).origin ||
		origin === new URL(env.BETTER_AUTH_URL).origin
	);
}

function byteRange(
	header: string,
	size: number,
): { start: number; end: number } | null {
	const match = /^bytes=(\d*)-(\d*)$/.exec(header);
	if (!match || (!match[1] && !match[2]) || size === 0) return null;
	if (!match[1]) {
		const suffix = Number(match[2]);
		if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
		return { start: Math.max(0, size - suffix), end: size - 1 };
	}
	const start = Number(match[1]);
	const requestedEnd = match[2] ? Number(match[2]) : size - 1;
	if (
		!Number.isSafeInteger(start) ||
		!Number.isSafeInteger(requestedEnd) ||
		start >= size ||
		requestedEnd < start
	)
		return null;
	return { start, end: Math.min(requestedEnd, size - 1) };
}

export function createGalleryRouter(directory: string) {
	const router = new Hono();

	router.get("/list", async (c) => {
		const items = await db
			.select()
			.from(galleryItem)
			.where(eq(galleryItem.isPublished, true))
			.orderBy(desc(galleryItem.createdAt));
		c.header("Cache-Control", "no-store");
		return c.json(items);
	});

	router.get("/public", async (c) => {
		const input = z
			.object({
				page: z.coerce.number().int().min(1).max(100000).default(1),
				category: z.enum(categories).optional(),
			})
			.safeParse(c.req.query());
		if (!input.success)
			return c.json({ error: "Invalid page or category" }, 400);
		const where = and(
			eq(galleryItem.isPublished, true),
			input.data.category
				? eq(galleryItem.category, input.data.category)
				: undefined,
		);
		const [total] = await db
			.select({ value: count() })
			.from(galleryItem)
			.where(where);
		const items = await db
			.select()
			.from(galleryItem)
			.where(where)
			.orderBy(desc(galleryItem.createdAt), desc(galleryItem.id))
			.limit(12)
			.offset((input.data.page - 1) * 12);
		c.header("Cache-Control", "no-store");
		return c.json({ items, total: total?.value ?? 0 });
	});

	router.get("/manage", async (c) => {
		if (!(await isAdmin(c.req.raw))) return c.json({ error: "Forbidden" }, 403);
		const items = await db
			.select()
			.from(galleryItem)
			.orderBy(desc(galleryItem.createdAt));
		const settings = await getSettings();
		const totals = { image: 0, video: 0, audio: 0, text: 0 };
		for (const item of items)
			totals[item.category] += item.sizeBytes + item.thumbnailSizeBytes;
		c.header("Cache-Control", "no-store");
		return c.json({
			items,
			totals,
			totalBytes: Object.values(totals).reduce((a, b) => a + b, 0),
			settings,
		});
	});

	router.post("/settings", async (c) => {
		if (!validOrigin(c.req.raw) || !(await isAdmin(c.req.raw)))
			return c.json({ error: "Forbidden" }, 403);
		const parsed = settingsSchema.safeParse(
			await c.req.json().catch(() => null),
		);
		if (!parsed.success) return c.json({ error: "Invalid settings" }, 400);
		await db
			.update(gallerySettings)
			.set(parsed.data)
			.where(eq(gallerySettings.id, 1));
		return c.json({ ok: true });
	});

	router.post("/upload", async (c) => {
		if (!validOrigin(c.req.raw) || !(await isAdmin(c.req.raw)))
			return c.json({ error: "Forbidden" }, 403);
		const parsed = uploadSchema.safeParse(c.req.query());
		if (!parsed.success)
			return c.json({ error: "Invalid title or category" }, 400);
		const { category, title } = parsed.data;
		const mimeType =
			(c.req.header("content-type") ?? "")
				.split(";")[0]
				?.trim()
				.toLowerCase() ?? "";
		if (!allowedTypes[category].includes(mimeType))
			return c.json({ error: "Unsupported file type" }, 415);
		const limit = limitFor(category, await getSettings());
		const declaredLength = c.req.header("content-length");
		if (
			declaredLength &&
			(!/^\d+$/.test(declaredLength) || Number(declaredLength) > limit)
		) {
			return c.json({ error: "File exceeds the upload limit" }, 413);
		}
		if (!c.req.raw.body) return c.json({ error: "File is required" }, 400);

		const id = crypto.randomUUID();
		const path = join(directory, id);
		const handle = await open(path, "wx", 0o600);
		let sizeBytes = 0;
		let thumbnailSizeBytes = 0;
		const decoder =
			category === "text"
				? new TextDecoder("utf-8", { fatal: true })
				: undefined;
		try {
			const reader = c.req.raw.body.getReader();
			try {
				while (true) {
					const { done, value } = await reader.read();
					if (done) break;
					sizeBytes += value.byteLength;
					if (sizeBytes > limit) throw new UploadTooLarge();
					if (decoder) {
						try {
							decoder.decode(value, { stream: true });
						} catch {
							throw new InvalidText();
						}
					}
					await handle.writeFile(value);
				}
				if (decoder) {
					try {
						decoder.decode();
					} catch {
						throw new InvalidText();
					}
				}
			} finally {
				reader.releaseLock();
			}
			if (sizeBytes === 0) {
				await handle.close();
				await unlink(path);
				return c.json({ error: "File is empty" }, 400);
			}
			await handle.close();
			if (category === "image") {
				try {
					thumbnailSizeBytes = await createThumbnail(directory, id);
				} catch (error) {
					if (error instanceof InvalidGalleryImage) {
						await unlink(path);
						return c.json(
							{ error: "Image thumbnail could not be generated" },
							400,
						);
					}
					throw error;
				}
			}
			await db.insert(galleryItem).values({
				id,
				title,
				category,
				mimeType,
				sizeBytes,
				thumbnailSizeBytes,
			});
		} catch (error) {
			await handle.close();
			await unlink(path);
			if (thumbnailSizeBytes) await unlink(thumbnailPath(directory, id));
			if (error instanceof UploadTooLarge)
				return c.json({ error: "File exceeds the upload limit" }, 413);
			if (error instanceof InvalidText)
				return c.json({ error: "Text must be UTF-8" }, 400);
			throw error;
		}
		return c.json({ id, sizeBytes }, 201);
	});

	router.post("/:id/visibility", async (c) => {
		if (!validOrigin(c.req.raw) || !(await isAdmin(c.req.raw)))
			return c.json({ error: "Forbidden" }, 403);
		const parsed = z
			.object({ isPublished: z.boolean() })
			.safeParse(await c.req.json().catch(() => null));
		if (!parsed.success) return c.json({ error: "Invalid visibility" }, 400);
		const rows = await withItemLock(c.req.param("id"), () =>
			db
				.update(galleryItem)
				.set(parsed.data)
				.where(eq(galleryItem.id, c.req.param("id")))
				.returning({ id: galleryItem.id }),
		);
		if (!rows.length) return c.json({ error: "Not found" }, 404);
		return c.json({ ok: true });
	});

	router.delete("/:id", async (c) => {
		if (!validOrigin(c.req.raw) || !(await isAdmin(c.req.raw)))
			return c.json({ error: "Forbidden" }, 403);
		return withItemLock(c.req.param("id"), async () => {
			const [item] = await db
				.select()
				.from(galleryItem)
				.where(eq(galleryItem.id, c.req.param("id")));
			if (!item) return c.json({ error: "Not found" }, 404);
			const path = join(directory, item.id);
			const pendingPath = join(directory, `.deleting-${item.id}`);
			await rename(path, pendingPath);
			try {
				await db.delete(galleryItem).where(eq(galleryItem.id, item.id));
			} catch (error) {
				await rename(pendingPath, path);
				throw error;
			}
			await unlink(pendingPath);
			if (item.thumbnailSizeBytes)
				await unlink(thumbnailPath(directory, item.id));
			return c.json({ ok: true });
		});
	});

	router.get("/:id/thumbnail", async (c) => {
		return withItemLock(c.req.param("id"), async () => {
			const [item] = await db
				.select()
				.from(galleryItem)
				.where(eq(galleryItem.id, c.req.param("id")));
			if (
				!item ||
				item.category !== "image" ||
				(!item.isPublished && !(await isAdmin(c.req.raw)))
			)
				return c.notFound();
			const path = thumbnailPath(directory, item.id);
			const file = Bun.file(path);
			if (!(await file.exists()) || item.thumbnailSizeBytes === 0) {
				try {
					const size = await createThumbnail(directory, item.id);
					try {
						await db
							.update(galleryItem)
							.set({ thumbnailSizeBytes: size })
							.where(eq(galleryItem.id, item.id));
					} catch (error) {
						await unlink(path);
						throw error;
					}
				} catch (error) {
					console.error(
						`Gallery thumbnail creation failed for ${item.id}:`,
						error,
					);
					return c.json(
						{ error: "Image thumbnail could not be generated" },
						500,
					);
				}
			}
			return new Response(Bun.file(path), {
				headers: {
					"Content-Type": "image/webp",
					"X-Content-Type-Options": "nosniff",
					"Cache-Control": "private, no-store",
				},
			});
		});
	});

	router.get("/:id/file", async (c) => {
		const [item] = await db
			.select()
			.from(galleryItem)
			.where(eq(galleryItem.id, c.req.param("id")));
		if (!item || (!item.isPublished && !(await isAdmin(c.req.raw))))
			return c.notFound();
		const file = Bun.file(join(directory, item.id));
		if (!(await file.exists()))
			throw new Error(`Gallery file missing: ${item.id}`);
		const size = file.size;
		const headers = new Headers({
			"Content-Type":
				item.mimeType === "text/plain"
					? "text/plain; charset=utf-8"
					: item.mimeType,
			"X-Content-Type-Options": "nosniff",
			"Content-Security-Policy": "default-src 'none'; sandbox",
			"Cache-Control": "private, no-store",
			"Accept-Ranges": "bytes",
		});
		const rangeHeader = c.req.header("range");
		if (rangeHeader) {
			const range = byteRange(rangeHeader, size);
			if (!range) {
				headers.set("Content-Range", `bytes */${size}`);
				return new Response(null, { status: 416, headers });
			}
			headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
			headers.set("Content-Length", String(range.end - range.start + 1));
			return new Response(file.slice(range.start, range.end + 1), {
				status: 206,
				headers,
			});
		}
		headers.set("Content-Length", String(size));
		return new Response(file, { headers });
	});

	return router;
}
