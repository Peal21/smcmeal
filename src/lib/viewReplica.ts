// View-as REPLICA data layer (alex 2026-12-15: "same to same replica,
// nothing omitted, read-only"). The real StudentDashboard /
// ManagerDashboard / AppHeader / SmcAiChat components render unchanged;
// their supabase queries are answered from the sanitized live dataset
// served by the view-as-data edge function, and every write is blocked.

export type Row = Record<string, unknown>;
export type ReplicaTables = Record<string, Row[]>;

let tables: ReplicaTables | null = null;
let onBlockedWrite: (() => void) | null = null;

export function setReplicaData(t: ReplicaTables | null) {
  tables = t;
}
export function replicaActive() {
  return tables !== null;
}
export function setBlockedWriteHandler(fn: (() => void) | null) {
  onBlockedWrite = fn;
}

const WRITE_ERROR = {
  message: "view-only mode: writes are blocked",
  code: "VIEW_ONLY",
  details: null,
  hint: null,
};

type Filter = { col: string; op: string; val: unknown };

function cmp(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  return String(a) < String(b) ? -1 : 1;
}

function match(row: Row, f: Filter): boolean {
  const v = row[f.col];
  switch (f.op) {
    case "eq": return v === f.val || String(v) === String(f.val);
    case "neq": return String(v) !== String(f.val);
    case "gt": return cmp(v, f.val) > 0;
    case "gte": return cmp(v, f.val) >= 0;
    case "lt": return cmp(v, f.val) < 0;
    case "lte": return cmp(v, f.val) <= 0;
    case "in": return Array.isArray(f.val) && f.val.some((x) => String(x) === String(v));
    case "is": return v === f.val;
    case "ilike": return String(v ?? "").toLowerCase().includes(String(f.val).replace(/%/g, "").toLowerCase());
    default: return true;
  }
}

class ReplicaQuery implements PromiseLike<{ data: unknown; error: unknown; count: number | null }> {
  private filters: Filter[] = [];
  private orderCol: string | null = null;
  private orderAsc = true;
  private limitN: number | null = null;
  private rangeFrom: number | null = null;
  private rangeTo: number | null = null;
  private singleMode: "single" | "maybe" | null = null;
  private headOnly = false;
  private writeAttempt = false;

  constructor(private table: string) {}

  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (opts?.head) this.headOnly = true;
    return this;
  }
  insert() { this.writeAttempt = true; return this; }
  update() { this.writeAttempt = true; return this; }
  delete() { this.writeAttempt = true; return this; }
  upsert() { this.writeAttempt = true; return this; }

  eq(col: string, val: unknown) { this.filters.push({ col, op: "eq", val }); return this; }
  neq(col: string, val: unknown) { this.filters.push({ col, op: "neq", val }); return this; }
  gt(col: string, val: unknown) { this.filters.push({ col, op: "gt", val }); return this; }
  gte(col: string, val: unknown) { this.filters.push({ col, op: "gte", val }); return this; }
  lt(col: string, val: unknown) { this.filters.push({ col, op: "lt", val }); return this; }
  lte(col: string, val: unknown) { this.filters.push({ col, op: "lte", val }); return this; }
  in(col: string, val: unknown[]) { this.filters.push({ col, op: "in", val }); return this; }
  is(col: string, val: unknown) { this.filters.push({ col, op: "is", val }); return this; }
  ilike(col: string, val: string) { this.filters.push({ col, op: "ilike", val }); return this; }
  not() { return this; }
  or() { return this; }
  filter(col: string, op: string, val: unknown) {
    this.filters.push({ col, op: op.replace(".", ""), val });
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orderCol = col;
    this.orderAsc = opts?.ascending !== false;
    return this;
  }
  limit(n: number) { this.limitN = n; return this; }
  range(from: number, to: number) { this.rangeFrom = from; this.rangeTo = to; return this; }
  single() { this.singleMode = "single"; return this; }
  maybeSingle() { this.singleMode = "maybe"; return this; }

  private run() {
    if (this.writeAttempt) {
      onBlockedWrite?.();
      return { data: null, error: WRITE_ERROR, count: null };
    }
    let rows = [...(tables?.[this.table] ?? [])];
    for (const f of this.filters) rows = rows.filter((r) => match(r, f));
    const count = rows.length;
    if (this.orderCol) {
      const col = this.orderCol;
      rows.sort((a, b) => cmp(a[col], b[col]) * (this.orderAsc ? 1 : -1));
    }
    if (this.rangeFrom !== null && this.rangeTo !== null) {
      rows = rows.slice(this.rangeFrom, this.rangeTo + 1);
    }
    if (this.limitN !== null) rows = rows.slice(0, this.limitN);
    if (this.headOnly) return { data: null, error: null, count };
    if (this.singleMode) {
      if (rows.length === 0) {
        return this.singleMode === "maybe"
          ? { data: null, error: null, count }
          : { data: null, error: { message: "no rows", code: "PGRST116" }, count };
      }
      return { data: rows[0], error: null, count };
    }
    return { data: rows, error: null, count };
  }

  then<TResult1 = { data: unknown; error: unknown; count: number | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: unknown; count: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve(this.run()).then(onfulfilled, onrejected);
  }
}

const channelStub = () => {
  const ch: Record<string, unknown> = {};
  ch.on = () => ch;
  ch.subscribe = () => ch;
  ch.unsubscribe = () => Promise.resolve("ok");
  return ch;
};

/** Supabase-client-shaped read-only facade over the replica dataset. */
export function replicaClient(real: unknown) {
  const realClient = real as {
    functions: { invoke: (name: string, opts?: unknown) => Promise<unknown> };
  };
  return {
    from: (table: string) => new ReplicaQuery(table),
    channel: channelStub,
    removeChannel: () => Promise.resolve("ok"),
    rpc: (fn: string) => {
      if (fn === "is_signup_enabled") return Promise.resolve({ data: true, error: null });
      onBlockedWrite?.();
      return Promise.resolve({ data: null, error: WRITE_ERROR });
    },
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      getUser: () => Promise.resolve({ data: { user: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      signUp: () => { onBlockedWrite?.(); return Promise.resolve({ data: null, error: WRITE_ERROR }); },
      signInWithPassword: () => { onBlockedWrite?.(); return Promise.resolve({ data: null, error: WRITE_ERROR }); },
      signOut: () => Promise.resolve({ error: null }),
      updateUser: () => { onBlockedWrite?.(); return Promise.resolve({ data: null, error: WRITE_ERROR }); },
    },
    functions: {
      invoke: (name: string, opts?: { body?: Record<string, unknown> }) => {
        // SMC AI general chat + voice transcription are read-only features
        // of the replica; meal writes inside AI are guarded in the chat UI
        // and by the write-blocked query layer above.
        if (name === "view-as-data") return realClient.functions.invoke(name, opts);
        if (name === "smc-ai") {
          const body = (opts?.body ?? {}) as Record<string, unknown>;
          if (body.action === "transcribe") {
            return Promise.resolve({ data: { available: false, reason: "view_only" }, error: null });
          }
          // Guest general AI via view-as-data (smc-ai itself needs a JWT).
          return realClient.functions.invoke("view-as-data", {
            body: { action: "general", message: body.message, history: body.history },
          });
        }
        onBlockedWrite?.();
        return Promise.resolve({ data: null, error: WRITE_ERROR });
      },
    },
    storage: {
      from: () => ({
        upload: () => { onBlockedWrite?.(); return Promise.resolve({ data: null, error: WRITE_ERROR }); },
        getPublicUrl: () => ({ data: { publicUrl: "" } }),
      }),
    },
  };
}
