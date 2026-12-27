import { db } from "@/db";
import { state, entries } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { collect } from "@/collect";
import {
  key,
  defaults,
  automatic,
  type Settings,
  type Log,
  type Item,
} from "@/model";
import snapshot from "@/snapshot.json";
export const dynamic = "force-dynamic";
async function put(id: string, value: unknown) {
  await db
    .insert(state)
    .values({ id, value })
    .onConflictDoUpdate({ target: state.id, set: { value } });
}
async function read<T>(id: string, fallback: T): Promise<T> {
  return (
    ((await db.select().from(state).where(eq(state.id, id)))[0]?.value as T) ??
    fallback
  );
}
async function save(items: Item[]) {
  if (items.length)
    await db
      .insert(entries)
      .values(items.map((item) => ({ id: key(item), item })))
      .onConflictDoUpdate({
        target: entries.id,
        set: { item: sql`excluded.item` },
      });
}
async function init() {
  await db.execute(
    sql`create table if not exists state (id text primary key,value jsonb not null)`,
  );
  await db.execute(
    sql`create table if not exists entries (id text primary key,item jsonb not null)`,
  );
  if (!(await read("seed", false))) {
    await save(snapshot.items);
    await put("seed", true);
  }
}
let ready: Promise<void> | undefined;
async function start() {
  await (ready ??= init().catch((e) => {
    ready = undefined;
    throw e;
  }));
}
export async function GET() {
  await start();
  const meta = Object.fromEntries(
    (await db.select().from(state)).map((r) => [r.id, r.value]),
  );
  return Response.json({
    settings: meta.settings ?? defaults,
    favorites: meta.favorites ?? [],
    logs: meta.logs ?? [],
    at: meta.at ?? snapshot.at,
    items: (await db.select().from(entries)).map((x) => x.item),
  });
}
export async function POST(req: Request) {
  await start();
  const { action, value } = await req.json();
  if (["favorites", "settings"].includes(action)) {
    await put(action, value);
    return Response.json({ ok: true });
  }
  if (!["run", "tick", "test"].includes(action))
    return new Response(null, { status: 400 });
  const s: Settings =
      action === "run" && value
        ? value
        : await read<Settings>("settings", defaults),
    now = new Date(),
    day = now.toDateString();
  if (
    action === "tick" &&
    (!s.daily ||
      now.toTimeString().slice(0, 5) < s.time ||
      (await read("lastDay", "")) === day)
  )
    return Response.json({ skip: true });
  const lock = await db
    .insert(state)
    .values({ id: "lock", value: Date.now() })
    .onConflictDoUpdate({
      target: state.id,
      set: { value: Date.now() },
      setWhere: sql`(state.value::text)::bigint < ${Date.now() - 900000}`,
    })
    .returning();
  if (!lock.length) return Response.json({ busy: true });
  try {
    if (action === "tick") await put("lastDay", day);
    const sources = automatic.filter((a) =>
      action === "test" ? a === value : s.enabled.includes(a),
    );
    const logs = await read<Log[]>("logs", []);
    let total = 0;
    await Promise.all(
      sources.map(async (source) => {
        const r = await collect(
          source,
          action === "test" ? { ...defaults, words: "кадастр" } : s,
        );
        await save(r.items);
        total += r.items.length;
        logs.unshift(r.log);
      }),
    );
    await put("logs", logs.slice(0, 300));
    if (total) await put("at", new Date().toISOString());
    return Response.json({
      total,
      issues: logs.slice(0, sources.length).filter((l) => !l.ok).length,
    });
  } finally {
    await db.delete(state).where(eq(state.id, "lock"));
  }
}
