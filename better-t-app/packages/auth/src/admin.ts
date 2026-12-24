import { db } from "@better-t-app/db";
import { administrator } from "@better-t-app/db/schema/auth";
import { eq } from "drizzle-orm";

export async function isAdministrator(
	userId: string | undefined,
): Promise<boolean> {
	if (!userId) return false;
	const [admin] = await db
		.select({ userId: administrator.userId })
		.from(administrator)
		.where(eq(administrator.id, 1))
		.limit(1);
	return admin?.userId === userId;
}
