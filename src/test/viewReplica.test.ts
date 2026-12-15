import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  setReplicaData,
  setBlockedWriteHandler,
  replicaClient,
} from "@/lib/viewReplica";

const tables = {
  profiles: [
    { id: "r1", user_id: "u1", full_name: "A", roll_number: "101", is_active: true },
    { id: "r2", user_id: "u2", full_name: "B", roll_number: "102", is_active: true },
  ],
  daily_meals: [
    { id: "d1", user_id: "u1", meal_date: "2026-12-15", lunch: true, dinner: false },
    { id: "d2", user_id: "u2", meal_date: "2026-12-15", lunch: false, dinner: true },
    { id: "d3", user_id: "u1", meal_date: "2026-12-14", lunch: true, dinner: true },
  ],
};

describe("view replica data layer", () => {
  beforeEach(() => setReplicaData(tables));
  afterEach(() => { setReplicaData(null); setBlockedWriteHandler(null); });

  it("answers select with eq/gte/order/limit like supabase", async () => {
    const c: any = replicaClient({});
    const { data, error } = await c.from("daily_meals").select("*")
      .eq("user_id", "u1").gte("meal_date", "2026-12-15").order("meal_date");
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    const one = await c.from("profiles").select("*").eq("user_id", "u2").maybeSingle();
    expect(one.data.full_name).toBe("B");
    const head = await c.from("profiles").select("id", { count: "exact", head: true });
    expect(head.count).toBe(2);
  });

  it("blocks every write and notifies", async () => {
    let blocked = 0;
    setBlockedWriteHandler(() => blocked++);
    const c: any = replicaClient({});
    for (const op of ["insert", "update", "delete", "upsert"]) {
      const { error } = await c.from("daily_meals")[op]({ lunch: false }).eq("user_id", "u1");
      expect(error?.code).toBe("VIEW_ONLY");
    }
    expect(blocked).toBe(4);
    const rpc = await c.rpc("set_admin_portal_password", {});
    expect(rpc.error?.code).toBe("VIEW_ONLY");
    const fn = await c.functions.invoke("telegram-bot-webhook", { body: {} });
    expect(fn.error?.code).toBe("VIEW_ONLY");
  });
});
