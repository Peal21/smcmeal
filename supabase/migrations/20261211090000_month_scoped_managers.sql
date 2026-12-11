-- Month-scoped manager access (2026-12-11)
--
-- Rules (user-confirmed):
--   * super_admin: everything, all months (unchanged).
--   * Current month's manager (manager_user_id of the ACTIVE month):
--     full edit of the active month; OLD months view-only.
--   * Past manager (owns >= 1 past month, no meal_manager role):
--     sees and edits ONLY his own months (meals, meal rate / billing,
--     payments). No access to any other month, not even view.
--   * Next month's manager is SELECTED in advance (meal_months
--     .next_manager_user_id) by the current manager or the admin.
--     Role + ownership change only at the month boundary
--     (finalize / new month creation) — never mid-month.
--
-- HOW TO APPLY (Supabase dashboard, no CLI needed):
--   1. Supabase Dashboard -> SQL Editor -> New query.
--   2. Paste this whole file and Run.
--   3. Check the output for errors. If a policy name already exists the
--      DROP POLICY IF EXISTS lines make the run idempotent — safe to
--      re-run.
--   4. Verify: Table Editor -> meal_months -> confirm the
--      next_manager_user_id column exists.
-- NOTE: the live DB may have extra policies from later migrations that
-- are not in full_schema_for_new_db.sql — check Authentication ->
-- Policies after applying and keep this file's policies in place.

-- 1. Pending next manager (selected in advance, takes effect at the
--    month boundary — the app never swaps roles/ownership mid-month).
ALTER TABLE public.meal_months
  ADD COLUMN IF NOT EXISTS next_manager_user_id UUID REFERENCES auth.users(id);

-- 2. Helper: is this user the manager (owner) of this month?
CREATE OR REPLACE FUNCTION public.is_manager_of_month(_user_id UUID, _month_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.meal_months
    WHERE id = _month_id AND manager_user_id = _user_id
  )
$$;

-- 3. Helper: is this user the manager of the month that contains this date?
--    Falls back to the calendar month/year when a month has no custom
--    start/end dates set (same fallback the app uses).
CREATE OR REPLACE FUNCTION public.is_manager_of_meal_date(_user_id UUID, _meal_date DATE)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.meal_months
    WHERE manager_user_id = _user_id
      AND (
        (start_date IS NOT NULL AND end_date IS NOT NULL
         AND _meal_date >= start_date AND _meal_date <= end_date)
        OR ((start_date IS NULL OR end_date IS NULL)
         AND month = EXTRACT(MONTH FROM _meal_date)
         AND year = EXTRACT(YEAR FROM _meal_date))
      )
  )
$$;

-- 4. meal_months: a month's manager may update his own month
--    (rate / expense / dates / pending next manager). WITH CHECK keeps
--    manager_user_id unchanged, so ownership can never be transferred
--    with a plain UPDATE — only the finalize / new-month flow sets it.
DROP POLICY IF EXISTS "Month managers can update own months" ON public.meal_months;
CREATE POLICY "Month managers can update own months" ON public.meal_months
  FOR UPDATE TO authenticated
  USING (manager_user_id = auth.uid())
  WITH CHECK (manager_user_id = auth.uid());

--    A month's manager may also INSERT a new month when he owns the
--    currently active month (the month-boundary handover), or when he
--    sets himself as the new month's manager. The existing role-based
--    "Managers can insert meal months" policy still covers role holders.
DROP POLICY IF EXISTS "Month managers can insert months" ON public.meal_months;
CREATE POLICY "Month managers can insert months" ON public.meal_months
  FOR INSERT TO authenticated
  WITH CHECK (
    manager_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.meal_months
      WHERE is_active AND manager_user_id = auth.uid()
    )
  );

-- 5. payments: a month's manager can view / add / edit / delete payments
--    of HIS months only. (Existing role-based policies stay in place.)
DROP POLICY IF EXISTS "Month managers can view payments of own months" ON public.payments;
CREATE POLICY "Month managers can view payments of own months" ON public.payments
  FOR SELECT TO authenticated
  USING (public.is_manager_of_month(auth.uid(), month_id));

DROP POLICY IF EXISTS "Month managers can insert payments of own months" ON public.payments;
CREATE POLICY "Month managers can insert payments of own months" ON public.payments
  FOR INSERT TO authenticated
  WITH CHECK (public.is_manager_of_month(auth.uid(), month_id));

DROP POLICY IF EXISTS "Month managers can update payments of own months" ON public.payments;
CREATE POLICY "Month managers can update payments of own months" ON public.payments
  FOR UPDATE TO authenticated
  USING (public.is_manager_of_month(auth.uid(), month_id))
  WITH CHECK (public.is_manager_of_month(auth.uid(), month_id));

DROP POLICY IF EXISTS "Month managers can delete payments of own months" ON public.payments;
CREATE POLICY "Month managers can delete payments of own months" ON public.payments
  FOR DELETE TO authenticated
  USING (public.is_manager_of_month(auth.uid(), month_id));

-- 6. member_balances: a month's manager can view / upsert balances
--    (meal-count overrides, carry-forward) of HIS months only.
DROP POLICY IF EXISTS "Month managers can view balances of own months" ON public.member_balances;
CREATE POLICY "Month managers can view balances of own months" ON public.member_balances
  FOR SELECT TO authenticated
  USING (public.is_manager_of_month(auth.uid(), month_id));

DROP POLICY IF EXISTS "Month managers can manage balances of own months" ON public.member_balances;
CREATE POLICY "Month managers can manage balances of own months" ON public.member_balances
  FOR INSERT TO authenticated
  WITH CHECK (public.is_manager_of_month(auth.uid(), month_id));

DROP POLICY IF EXISTS "Month managers can update balances of own months" ON public.member_balances;
CREATE POLICY "Month managers can update balances of own months" ON public.member_balances
  FOR UPDATE TO authenticated
  USING (public.is_manager_of_month(auth.uid(), month_id))
  WITH CHECK (public.is_manager_of_month(auth.uid(), month_id));

-- 7. daily_meals: a month's manager can add / edit any member's meals
--    for dates inside HIS months only. (Reads are already open to all
--    authenticated users; students' own-row policies are untouched.)
DROP POLICY IF EXISTS "Month managers can insert meals of own months" ON public.daily_meals;
CREATE POLICY "Month managers can insert meals of own months" ON public.daily_meals
  FOR INSERT TO authenticated
  WITH CHECK (public.is_manager_of_meal_date(auth.uid(), meal_date));

DROP POLICY IF EXISTS "Month managers can update meals of own months" ON public.daily_meals;
CREATE POLICY "Month managers can update meals of own months" ON public.daily_meals
  FOR UPDATE TO authenticated
  USING (public.is_manager_of_meal_date(auth.uid(), meal_date))
  WITH CHECK (public.is_manager_of_meal_date(auth.uid(), meal_date));

-- 8. extra_meals: same month-scoped access for add / edit / delete.
DROP POLICY IF EXISTS "Month managers can insert extra meals of own months" ON public.extra_meals;
CREATE POLICY "Month managers can insert extra meals of own months" ON public.extra_meals
  FOR INSERT TO authenticated
  WITH CHECK (public.is_manager_of_meal_date(auth.uid(), meal_date));

DROP POLICY IF EXISTS "Month managers can update extra meals of own months" ON public.extra_meals;
CREATE POLICY "Month managers can update extra meals of own months" ON public.extra_meals
  FOR UPDATE TO authenticated
  USING (public.is_manager_of_meal_date(auth.uid(), meal_date))
  WITH CHECK (public.is_manager_of_meal_date(auth.uid(), meal_date));

DROP POLICY IF EXISTS "Month managers can delete extra meals of own months" ON public.extra_meals;
CREATE POLICY "Month managers can delete extra meals of own months" ON public.extra_meals
  FOR DELETE TO authenticated
  USING (public.is_manager_of_meal_date(auth.uid(), meal_date));
