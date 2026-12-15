import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { LogIn } from "lucide-react";
import Dashboard from "./Dashboard";
import SmcAiChat from "@/components/SmcAiChat";
import { ViewAuthProvider } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { VIEW_ONLY_TOAST, VIEW_ONLY_BANNER } from "@/lib/viewAs";
import {
  setReplicaData,
  setBlockedWriteHandler,
  type ReplicaTables,
  type Row,
} from "@/lib/viewReplica";

// View-as REPLICA (alex 2026-12-15: "same to same replica, nothing
// omitted, read-only"): renders the REAL Dashboard (AppHeader +
// StudentDashboard / ManagerDashboard with every tab) and the REAL
// SMC AI chat in its real position. Data comes from the sanitized
// live dataset (view-as-data edge function); the replica data layer
// answers component queries and blocks every write.

const FORBIDDEN = new Set(["phone", "telegram_chat_id", "email", "password", "token", "access_token", "refresh_token", "password_hash"]);

function scrubTables(tables: ReplicaTables): ReplicaTables {
  const out: ReplicaTables = {};
  for (const [name, rows] of Object.entries(tables)) {
    out[name] = (rows || []).map((row) => {
      const clean: Row = {};
      for (const [k, v] of Object.entries(row)) {
        if (!FORBIDDEN.has(k)) clean[k] = v;
      }
      return clean;
    });
  }
  return out;
}

/** Fallback if the edge function still serves the v1 payload (no tables):
 *  synthesize minimal tables from the member summary so the replica
 *  still renders the real components. */
function tablesFromSummary(data: any): ReplicaTables {
  const today = data?.date || new Date().toISOString().slice(0, 10);
  const [y, m] = today.split("-").map(Number);
  const members: any[] = data?.members || [];
  return {
    profiles: members.map((mem, i) => ({
      id: `r${i}`, user_id: `u${i + 1}`, full_name: mem.name, roll_number: mem.roll,
      year: "", gender: "", is_active: true, created_at: today, updated_at: today,
    })),
    user_roles: members.length ? [{ user_id: "u1", role: "super_admin" }, { user_id: "u1", role: "meal_manager" }] : [],
    meal_months: [{
      id: "m1", month: m, year: y, is_active: true,
      start_date: `${y}-${String(m).padStart(2, "0")}-01`, end_date: today,
      meal_rate: data?.mealRate || 0, extra_charge: 0, min_meals: 0,
      total_expense: 0, manager_user_id: "u1", next_manager_user_id: null,
      created_at: today, updated_at: today,
    }],
    daily_meals: members.map((mem, i) => ({
      id: `d${i}`, user_id: `u${i + 1}`, meal_date: today,
      lunch: mem.lunch, dinner: mem.dinner,
      lunch_extra_option: null, dinner_extra_option: null,
      lunch_off_today_only: false, dinner_off_today_only: false,
      created_at: today, updated_at: today,
    })),
    extra_meals: [], payments: [], member_balances: [],
    app_settings: [{ id: 1, meal_cutoff_hour: 22, meal_cutoff_minute: 0, signup_enabled: true, telegram_enabled: false, telegram_schedule_times: [], updated_at: today }],
    feast_day_config: [], special_day_items: [], special_day_responses: [],
    meal_off_periods: [], carry_logs: [],
  };
}

export default function ViewAs() {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [profile, setProfile] = useState<any>(null);

  useEffect(() => {
    let cancelled = false;
    setBlockedWriteHandler(() => toast.info(VIEW_ONLY_TOAST));
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke("view-as-data", { method: "GET" });
        if (cancelled) return;
        if (error || !data) throw new Error("no data");
        const tables = data.tables ? scrubTables(data.tables) : tablesFromSummary(data);
        setReplicaData(tables);
        const roles: Row[] = tables.user_roles || [];
        const adminId = roles.find((r) => r.role === "super_admin")?.user_id
          || roles.find((r) => r.role === "meal_manager")?.user_id;
        const profiles: Row[] = tables.profiles || [];
        setProfile(profiles.find((p) => p.user_id === adminId) || profiles[0] || null);
        setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => {
      cancelled = true;
      setReplicaData(null);
      setBlockedWriteHandler(null);
    };
  }, []);

  if (state === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas font-bengali text-ink">
        👀 View-only mode লোড হচ্ছে…
      </div>
    );
  }
  if (state === "error") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas px-4 text-center font-bengali text-ink">
        <p>Live data এখন পাওয়া যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।</p>
        <Link to="/auth" className="btn-gradient rounded-md px-4 py-2 text-white">Login করুন</Link>
      </div>
    );
  }

  return (
    <ViewAuthProvider profile={profile}>
      <div className="sticky top-0 z-[60] flex items-center justify-between gap-2 bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 px-3 py-1.5 text-white shadow">
        <span className="truncate font-bengali text-xs font-semibold sm:text-sm">{VIEW_ONLY_BANNER}</span>
        <Link
          to="/auth"
          className="flex shrink-0 items-center gap-1 rounded-md bg-white/20 px-2.5 py-1 font-bengali text-xs font-bold hover:bg-white/30"
        >
          <LogIn className="h-3.5 w-3.5" /> Login
        </Link>
      </div>
      {/* The REAL dashboard: AppHeader + Student/Manager view toggle,
          every admin tab, same design/animations as the logged-in site. */}
      <Dashboard />
      {/* Real SMC AI floating chat, same position; meal writes blocked. */}
      <SmcAiChat viewOnly />
    </ViewAuthProvider>
  );
}
