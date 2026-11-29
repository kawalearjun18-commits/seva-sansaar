import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { sendMessage } from "@/lib/notifications/send";
import { processDueNotifications } from "@/lib/notifications/worker";

export const dynamic = "force-dynamic";

/**
 * Called by Vercel Cron. Vercel sends "Authorization: Bearer <CRON_SECRET>".
 * Without the secret set, the route refuses every request.
 */
export async function GET(req: NextRequest) {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const db = getAdminDb();
    if (!db) {
        return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    const result = await processDueNotifications(db, sendMessage);
    return NextResponse.json({ ok: true, ...result });
}