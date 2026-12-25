import { describe, expect, test } from "bun:test";
import { galleryFileError } from "./gallery-file";

describe("galleryFileError", () => {
	test("上限ぴったりの対応ファイルを選択できる", () => {
		const file = new File(["1234"], "image.png", { type: "image/png" });
		expect(galleryFileError([file], "image", 4)).toBeNull();
		expect(galleryFileError([file], "image", 3)).toContain("上限");
	});

	test("複数・空・種類の異なるファイルを拒否する", () => {
		const image = new File(["x"], "image.png", { type: "image/png" });
		expect(galleryFileError([image, image], "image", 10)).toContain("1つ");
		expect(galleryFileError([new File([], "empty.txt")], "text", 10)).toContain(
			"空",
		);
		expect(galleryFileError([image], "video", 10)).toContain("MP4");
	});

	test("MIMEタイプが空のtxtファイルを受け付ける", () => {
		expect(
			galleryFileError([new File(["文章"], "sample.TXT")], "text", 100),
		).toBeNull();
	});
});
