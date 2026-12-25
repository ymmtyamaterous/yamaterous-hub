import { open, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

export class InvalidGalleryImage extends Error {}

export function thumbnailPath(directory: string, id: string) {
	return join(directory, `.thumb-${id}.webp`);
}

export async function createThumbnail(directory: string, id: string) {
	let bytes: Buffer;
	try {
		bytes = await sharp(join(directory, id), { limitInputPixels: 40_000_000 })
			.rotate()
			.resize(480, 480, { fit: "inside", withoutEnlargement: true })
			.webp({ quality: 68 })
			.toBuffer();
	} catch (error) {
		throw new InvalidGalleryImage("Unable to decode image", { cause: error });
	}
	const temporary = join(directory, `.thumbnail-${crypto.randomUUID()}`);
	const handle = await open(temporary, "wx", 0o600);
	try {
		await handle.writeFile(bytes);
		await handle.close();
		await rename(temporary, thumbnailPath(directory, id));
	} catch (error) {
		await handle.close();
		await unlink(temporary);
		throw error;
	}
	return bytes.length;
}
