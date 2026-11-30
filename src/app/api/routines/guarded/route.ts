import { NextResponse, type NextRequest } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { routines } from "@/db/schema";
import { readJsonObject } from "@/lib/http-json";

export const dynamic = "force-dynamic";

// A separate URL is essential: older /api/routines POST implementations treat
// unknown operations as routine creation rather than rejecting the request.
export async function POST(req: NextRequest) {
  const b = await readJsonObject(req);
  if (b instanceof Response) return b;
  if (typeof b.id !== "number" || !Number.isInteger(b.id) || b.id < 1 || b.id > 2147483647 ||
      typeof b.enabled !== "boolean" || typeof b.generation !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.generation)) {
    return NextResponse.json({ ok: false, error: "Invalid routine guard" }, { status: 400 });
  }
  const guardReady = sql`current_setting('session_replication_role') IN ('origin', 'local') AND EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid = 'public.routines'::regclass
      AND t.tgname = 'ost_routine_generation_guard'
      AND NOT t.tgisinternal AND t.tgtype = 23 AND t.tgenabled IN ('O', 'A')
      AND t.tgqual IS NULL AND t.tgnargs = 0 AND t.tgattr::text = ''
      AND t.tgfoid = to_regprocedure('public.ost_routine_generation_guard_fn()')
  )`;
  const [row] = await db.update(routines).set({ enabled: b.enabled })
    .where(and(eq(routines.id, b.id), eq(routines.generation, b.generation), guardReady))
    .returning({ id: routines.id, generation: routines.generation });
  return row ? NextResponse.json({ ok: true, row }) :
    NextResponse.json({ ok: false, error: "Routine changed, missing, or guard unavailable" }, { status: 409 });
}
