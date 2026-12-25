import { sql } from "drizzle-orm";
import {
	check,
	index,
	integer,
	sqliteTable,
	text,
} from "drizzle-orm/sqlite-core";

export const galleryItem = sqliteTable(
	"gallery_item",
	{
		id: text("id").primaryKey(),
		title: text("title").notNull(),
		category: text("category", {
			enum: ["image", "video", "audio", "text"],
		}).notNull(),
		mimeType: text("mime_type").notNull(),
		sizeBytes: integer("size_bytes").notNull(),
		thumbnailSizeBytes: integer("thumbnail_size_bytes").notNull().default(0),
		isPublished: integer("is_published", { mode: "boolean" })
			.notNull()
			.default(false),
		createdAt: integer("created_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
	},
	(table) => [
		index("gallery_item_published_idx").on(table.isPublished),
		check("gallery_item_size_nonnegative", sql`${table.sizeBytes} >= 0`),
	],
);

export const gallerySettings = sqliteTable(
	"gallery_settings",
	{
		id: integer("id").primaryKey(),
		imageLimitBytes: integer("image_limit_bytes")
			.notNull()
			.default(20 * 1024 * 1024),
		videoLimitBytes: integer("video_limit_bytes")
			.notNull()
			.default(1024 * 1024 * 1024),
		audioLimitBytes: integer("audio_limit_bytes")
			.notNull()
			.default(500 * 1024 * 1024),
		textLimitBytes: integer("text_limit_bytes")
			.notNull()
			.default(10 * 1024 * 1024),
	},
	(table) => [
		check("gallery_settings_singleton", sql`${table.id} = 1`),
		check(
			"gallery_settings_limits_positive",
			sql`${table.imageLimitBytes} > 0 AND ${table.videoLimitBytes} > 0 AND ${table.audioLimitBytes} > 0 AND ${table.textLimitBytes} > 0`,
		),
	],
);
