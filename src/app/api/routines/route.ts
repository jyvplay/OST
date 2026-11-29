import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, routines } from "@/db/schema";

export const dynamic = "force-dynamic";

import { ROUTINE_COMMANDS, validateActions as validate } from "@/lib/routines";
import { readJsonObject } from "@/lib/http-json";
import { validateRoutineTrigger } from "@/lib/routine-trigger";

export async function GET() {
  const rows = await db.select().from(routines).orderBy(asc(routines.id));
  return NextResponse.json({ ok: true, rows, commands: ROUTINE_COMMANDS });
}

export async function POST(req: NextRequest) {
  const b = (await readJsonObject(req)) as ({ name?: string; trigger?: string; triggerArg?: string; actions?: unknown; ranId?: number; dry?: boolean }) | Response;
  if (b instanceof Response) return b;
  try {
    if (b.ranId) {
      // AU-01: a rehearsal is an audit event, not an execution. It must not move
      // `lastRun` — otherwise the list says a routine ran when it only rehearsed.
      if (!b.dry) await db.update(routines).set({ lastRun: new Date() }).where(eq(routines.id, b.ranId));
      await db.insert(auditLog).values({ actor: "routine", action: b.dry ? "routine.dryrun" : "routine.run", detail: String(b.ranId) });
      return NextResponse.json({ ok: true, dry: Boolean(b.dry) });
    }
    const actions = validate(b.actions);
    const trigger = b.trigger ?? "manual";
    const triggerArg = validateRoutineTrigger(trigger, b.triggerArg);
    const [row] = await db.insert(routines).values({
      name: b.name || "Routine", trigger, triggerArg, actions,
    }).returning();
    return NextResponse.json({ ok: true, row });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error).message) }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  const b = (await readJsonObject(req)) as ({ id?: number; enabled?: boolean; expectedEnabled?: boolean }) | Response;
  if (b instanceof Response) return b;
  if (typeof b.id !== "number" || !Number.isInteger(b.id) || b.id < 1 || b.id > 2147483647) {
    return NextResponse.json({ ok: false, error: "id must be a positive 32-bit integer" }, { status: 400 });
  }
  if (typeof b.enabled !== "boolean") {
    return NextResponse.json({ ok: false, error: "enabled must be a boolean" }, { status: 400 });
  }
  const conditional = Object.hasOwn(b, "expectedEnabled");
  if (conditional && typeof b.expectedEnabled !== "boolean") {
    return NextResponse.json({ ok: false, error: "expectedEnabled must be a boolean" }, { status: 400 });
  }
  // Optional compare-and-set protects clients against a different current
  // enabled state. This is not a revision: true→false→true is undetectable.
  const where = conditional ? and(eq(routines.id, b.id), eq(routines.enabled, b.expectedEnabled!)) : eq(routines.id, b.id);
  const [row] = await db.update(routines).set({ enabled: b.enabled }).where(where).returning({ id: routines.id });
  if (!row) return conditional
    ? NextResponse.json({ ok: false, error: "routine missing or enabled state changed; refresh before retrying" }, { status: 409 })
    : NextResponse.json({ ok: false, error: "routine not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (id) await db.delete(routines).where(eq(routines.id, id));
  return NextResponse.json({ ok: true });
}
