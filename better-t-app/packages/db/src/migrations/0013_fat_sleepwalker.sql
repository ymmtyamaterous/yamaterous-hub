CREATE TABLE `gallery_item` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`category` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`is_published` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT "gallery_item_size_nonnegative" CHECK("gallery_item"."size_bytes" >= 0)
);
--> statement-breakpoint
CREATE INDEX `gallery_item_published_idx` ON `gallery_item` (`is_published`);--> statement-breakpoint
CREATE TABLE `gallery_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`image_limit_bytes` integer DEFAULT 20971520 NOT NULL,
	`video_limit_bytes` integer DEFAULT 1073741824 NOT NULL,
	`audio_limit_bytes` integer DEFAULT 524288000 NOT NULL,
	`text_limit_bytes` integer DEFAULT 10485760 NOT NULL,
	CONSTRAINT "gallery_settings_singleton" CHECK("gallery_settings"."id" = 1),
	CONSTRAINT "gallery_settings_limits_positive" CHECK("gallery_settings"."image_limit_bytes" > 0 AND "gallery_settings"."video_limit_bytes" > 0 AND "gallery_settings"."audio_limit_bytes" > 0 AND "gallery_settings"."text_limit_bytes" > 0)
);
