import "server-only";

import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase";
import { all, get, reconcileAllCounters, run, tx } from "./db";

/**
 * Supabase database persistence & synchronization layer.
 * Ensures the application state is persisted to Supabase as the single source of truth.
 *
 * Implements an offline-first architecture:
 * - When Supabase is reachable, writes persist directly to PostgreSQL, and pending outbox is drained.
 * - When Supabase is unreachable (network down, DNS failure, timeout), writes are safely queued
 *   into the durable SQLite `sync_outbox` table and retried when connectivity is restored.
 * - Real schema, data validation, or constraint errors are NOT treated as network errors and are
 *   never silently ignored.
 */

let lastSyncTimestamp = 0;
const SYNC_INTERVAL_MS = 10_000; // 10 seconds throttle
let isProcessingOutbox = false;

/**
 * Detects whether an error is a transient transport/network error (DNS, offline, timeout, connection refused)
 * as opposed to a definitive schema, constraint, or data validation error from the database.
 */
export function isNetworkError(error: unknown): boolean {
  if (!error) return false;

  if (typeof error === "object") {
    const errObj = error as Record<string, unknown>;

    // Real database / PostgREST error codes (PostgreSQL SQLSTATE codes or PostgREST error strings)
    // E.g., '23505' (unique violation), '23503' (foreign key), '42P01' (undefined table), 'PGRST...'
    const code = String(errObj.code || "");
    if (code && (/^\d{5}$/.test(code) || code.startsWith("PGRST") || code.startsWith("23") || code.startsWith("42"))) {
      return false;
    }

    // HTTP 4xx errors from Supabase/PostgREST are client/data/auth errors, NOT transient network errors
    const status = Number(errObj.status || errObj.statusCode || 0);
    if (status >= 400 && status < 500) {
      return false;
    }

    // Cloud proxy/gateway transient errors (502 Bad Gateway, 503 Service Unavailable, 504 Gateway Timeout)
    if (status === 502 || status === 503 || status === 504) {
      return true;
    }

    // Check inner cause (Node undici / fetch cause errors)
    const cause = errObj.cause as Record<string, unknown> | undefined;
    if (cause && typeof cause === "object") {
      const causeCode = String(cause.code || "");
      if (
        [
          "ENOTFOUND",
          "ECONNREFUSED",
          "ECONNRESET",
          "ETIMEDOUT",
          "EAI_AGAIN",
          "ENETUNREACH",
          "EHOSTUNREACH",
          "UND_ERR_CONNECT_TIMEOUT",
          "UND_ERR_SOCKET",
        ].includes(causeCode)
      ) {
        return true;
      }
      const causeName = String(cause.name || "");
      if (causeName === "ConnectTimeoutError" || causeName === "TimeoutError") {
        return true;
      }
      const causeMsg = String(cause.message || "").toLowerCase();
      if (causeMsg.includes("enotfound") || causeMsg.includes("econnrefused") || causeMsg.includes("fetch failed")) {
        return true;
      }
    }

    // Node network error codes on the error object itself
    if (
      [
        "ENOTFOUND",
        "ECONNREFUSED",
        "ECONNRESET",
        "ETIMEDOUT",
        "EAI_AGAIN",
        "ENETUNREACH",
        "EHOSTUNREACH",
      ].includes(code)
    ) {
      return true;
    }

    // Abort or Timeout errors
    const name = String(errObj.name || "");
    if (name === "AbortError" || name === "TimeoutError" || name === "ConnectTimeoutError") {
      return true;
    }

    // Inspect error message
    const message = String(errObj.message || "").toLowerCase();
    if (
      message.includes("fetch failed") ||
      message.includes("network error") ||
      message.includes("failed to fetch") ||
      message.includes("enotfound") ||
      message.includes("econnrefused") ||
      message.includes("econnreset") ||
      message.includes("etimedout") ||
      message.includes("connection refused") ||
      message.includes("network request failed") ||
      message.includes("getaddrinfo")
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Safely enqueues a database mutation into the durable SQLite sync_outbox table.
 * Deduplicates queued records by (table_name, record_id, operation) so repeated retries or offline updates
 * never produce duplicate entries.
 */
export function enqueueSyncOutbox(
  table: string,
  recordId: string,
  operation: "upsert" | "insert" | "update" | "delete",
  data: Record<string, unknown> | Record<string, unknown>[],
  matchColumn = "id",
  lastError?: string,
): void {
  const timestamp = new Date().toISOString();
  const id = `SYNC-${table}-${recordId}-${operation}`;
  const payload = JSON.stringify(data);

  try {
    run(
      `INSERT INTO sync_outbox (id, table_name, record_id, operation, payload, match_column, attempts, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
       ON CONFLICT(table_name, record_id, operation) DO UPDATE SET
         payload = excluded.payload,
         match_column = excluded.match_column,
         last_error = excluded.last_error,
         updated_at = excluded.updated_at`,
      [id, table, recordId, operation, payload, matchColumn, lastError || null, timestamp, timestamp],
    );
  } catch (outboxErr) {
    console.error(`[supabase-db] Failed to write to sync_outbox for table ${table} record ${recordId}:`, outboxErr);
  }
}

/**
 * Retries and drains pending records in the sync_outbox queue when Supabase connectivity returns.
 * Deletes successfully synced records from SQLite.
 */
export async function processSyncOutbox(): Promise<{ processed: number; succeeded: number; failed: number }> {
  if (!isSupabaseConfigured()) return { processed: 0, succeeded: 0, failed: 0 };
  if (isProcessingOutbox) return { processed: 0, succeeded: 0, failed: 0 };

  isProcessingOutbox = true;
  try {
    let pending: {
      id: string;
      table_name: string;
      record_id: string;
      operation: "upsert" | "insert" | "update" | "delete";
      payload: string;
      match_column: string;
      attempts: number;
    }[] = [];

    try {
      pending = all<{
        id: string;
        table_name: string;
        record_id: string;
        operation: "upsert" | "insert" | "update" | "delete";
        payload: string;
        match_column: string;
        attempts: number;
      }>("SELECT * FROM sync_outbox ORDER BY created_at ASC LIMIT 50");
    } catch {
      // sync_outbox table may not exist yet if schema has not initialized
      return { processed: 0, succeeded: 0, failed: 0 };
    }

    if (pending.length === 0) return { processed: 0, succeeded: 0, failed: 0 };

    let succeeded = 0;
    let failed = 0;

    const admin = getSupabaseAdminClient();

    for (const item of pending) {
      try {
        const data = JSON.parse(item.payload) as Record<string, unknown> | Record<string, unknown>[];
        const target = admin.from(item.table_name);

        if (item.operation === "delete") {
          const matchVal = (data as Record<string, unknown>)[item.match_column] ?? item.record_id;
          if (matchVal !== undefined) {
            const { error } = await target.delete().eq(item.match_column, matchVal);
            if (error) throw error;
          }
        } else if (item.operation === "update") {
          const matchVal = (data as Record<string, unknown>)[item.match_column] ?? item.record_id;
          if (matchVal !== undefined) {
            const { error } = await target.update(data).eq(item.match_column, matchVal);
            if (error) throw error;
          }
        } else if (item.operation === "insert") {
          const { error } = await target.insert(data);
          if (error) throw error;
        } else {
          // upsert
          const { error } = await target.upsert(data, { onConflict: item.match_column });
          if (error) throw error;
        }

        // Successfully pushed to cloud: remove from outbox
        run("DELETE FROM sync_outbox WHERE id = ?", [item.id]);
        succeeded++;
      } catch (error) {
        failed++;
        const errorMsg =
          error && typeof error === "object" && "message" in error
            ? (error as { message: string }).message
            : String(error);

        if (isNetworkError(error)) {
          // Network still unreachable: pause outbox drain until next cycle
          try {
            run(
              "UPDATE sync_outbox SET attempts = attempts + 1, last_error = ?, updated_at = ? WHERE id = ?",
              [errorMsg, new Date().toISOString(), item.id],
            );
          } catch {
            // Ignore SQLite update failure
          }
          console.warn(`[supabase-db] Sync outbox paused: cloud unreachable (${errorMsg})`);
          break;
        } else {
          // Non-network schema/constraint error
          console.error(`[supabase-db] Sync outbox item ${item.id} encountered database error: ${errorMsg}`);
          try {
            run(
              "UPDATE sync_outbox SET attempts = attempts + 1, last_error = ?, updated_at = ? WHERE id = ?",
              [errorMsg, new Date().toISOString(), item.id],
            );
          } catch {
            // Ignore SQLite update failure
          }
        }
      }
    }

    return { processed: succeeded + failed, succeeded, failed };
  } finally {
    isProcessingOutbox = false;
  }
}

export function getSyncOutboxStats(): { pendingCount: number; oldestCreatedAt: string | null } {
  try {
    const row = get<{ count: number; oldest: string | null }>(
      "SELECT COUNT(*) as count, MIN(created_at) as oldest FROM sync_outbox",
    );
    return {
      pendingCount: row?.count ?? 0,
      oldestCreatedAt: row?.oldest ?? null,
    };
  } catch {
    return { pendingCount: 0, oldestCreatedAt: null };
  }
}

export async function persistToSupabase(
  table: string,
  data: Record<string, unknown> | Record<string, unknown>[],
  operation: "upsert" | "insert" | "update" | "delete" = "upsert",
  matchColumn = "id",
): Promise<void> {
  if (!isSupabaseConfigured()) return;

  try {
    const admin = getSupabaseAdminClient();
    const target = admin.from(table);

    if (operation === "delete") {
      const matchVal = (data as Record<string, unknown>)[matchColumn];
      if (matchVal !== undefined) {
        const { error } = await target.delete().eq(matchColumn, matchVal);
        if (error) throw error;
      }
    } else if (operation === "update") {
      const matchVal = (data as Record<string, unknown>)[matchColumn];
      if (matchVal !== undefined) {
        const { error } = await target.update(data).eq(matchColumn, matchVal);
        if (error) throw error;
      }
    } else if (operation === "insert") {
      const { error } = await target.insert(data);
      if (error) throw error;
    } else {
      const { error } = await target.upsert(data, { onConflict: matchColumn });
      if (error) throw error;
    }

    // Connectivity confirmed — drain any pending outbox items in the background
    void processSyncOutbox().catch((drainErr) => {
      console.warn("[supabase-db] Background outbox drain error:", drainErr);
    });
  } catch (error) {
    const errorMsg =
      error && typeof error === "object" && "message" in error
        ? (error as { message: string }).message
        : String(error);
    const errorCode =
      error && typeof error === "object" && "code" in error
        ? (error as { code: string }).code
        : "";

    if (isNetworkError(error)) {
      console.warn(
        `[supabase-db] Cloud unreachable (${errorCode || "network error"}: ${errorMsg}) while persisting to "${table}". Queued to sync_outbox for deferred sync.`,
      );
      if (Array.isArray(data)) {
        for (let i = 0; i < data.length; i++) {
          const item = data[i];
          const recId = String(item[matchColumn] ?? `batch-${Date.now()}-${i}`);
          enqueueSyncOutbox(table, recId, operation, item, matchColumn, errorMsg);
        }
      } else {
        const recId = String((data as Record<string, unknown>)[matchColumn] ?? `item-${Date.now()}`);
        enqueueSyncOutbox(table, recId, operation, data, matchColumn, errorMsg);
      }
      return;
    }

    console.error(`[supabase-db] Persisting to "${table}" failed (${errorCode || "error"}): ${errorMsg}`);
    throw error;
  }
}

/**
 * Safely persists optional/secondary operations (activity logs, notifications, WhatsApp message logs, check logs)
 * to Supabase in the background without throwing unhandled promise rejections or interrupting primary operations.
 */
export function persistSecondaryToSupabase(
  table: string,
  data: Record<string, unknown> | Record<string, unknown>[],
  operation: "upsert" | "insert" | "update" | "delete" = "upsert",
  matchColumn = "id",
): void {
  if (!isSupabaseConfigured()) return;

  persistToSupabase(table, data, operation, matchColumn).catch((error) => {
    const errorMsg =
      error && typeof error === "object" && "message" in error
        ? (error as { message: string }).message
        : String(error);
    console.warn(`[supabase-db:secondary] Background persist to "${table}" failed: ${errorMsg}`);
  });
}

/**
 * Checks Supabase for an existing visitor by mobile to avoid ID and unique constraint collisions.
 */
export async function findSupabaseVisitorByMobile(
  mobile: string,
): Promise<{ id: string; fullName: string; blacklisted?: boolean; photoUrl?: string } | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const admin = getSupabaseAdminClient();
    const cleanMobile = mobile.replace(/[\s-]/g, "");
    if (!cleanMobile) return null;
    const { data, error } = await admin
      .from("visitors")
      .select("id, full_name, mobile, blacklisted, photo_url, photo_path")
      .or(`mobile.eq.${cleanMobile},mobile_number.eq.${cleanMobile}`)
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;
    return {
      id: data.id,
      fullName: data.full_name,
      blacklisted: Boolean(data.blacklisted),
      photoUrl: data.photo_url || data.photo_path || undefined,
    };
  } catch {
    return null;
  }
}

function unwrapPassToken(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      const url = new URL(trimmed);
      const queryParam = url.searchParams.get("token") || url.searchParams.get("id");
      if (queryParam) return decodeURIComponent(queryParam);
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts.length > 0) return decodeURIComponent(parts[parts.length - 1]);
    } catch {
      // Ignore URL parse error and fall back to raw string
    }
  }
  return trimmed;
}

function upsertVisitorFromSupabaseRow(v: Record<string, any>): void {
  run(
    `INSERT INTO visitors(id, full_name, mobile, mobile_number, email, gender, id_type, id_number, aadhaar_number, photo_url, photo_path, organization, address, emergency_contact, whatsapp_country_code, whatsapp_number, visitor_type, total_visits, blacklisted, has_car, car_number, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET full_name = excluded.full_name, mobile = excluded.mobile, mobile_number = excluded.mobile_number,
       email = excluded.email, gender = excluded.gender, id_type = excluded.id_type, id_number = excluded.id_number,
       aadhaar_number = excluded.aadhaar_number, photo_url = excluded.photo_url, photo_path = excluded.photo_path,
       organization = excluded.organization, address = excluded.address, emergency_contact = excluded.emergency_contact,
       total_visits = excluded.total_visits, blacklisted = excluded.blacklisted, has_car = excluded.has_car,
       car_number = excluded.car_number, updated_at = excluded.updated_at`,
    [
      v.id, v.full_name, v.mobile || v.mobile_number, v.mobile_number || v.mobile,
      v.email || "", v.gender || "Prefer not to say", v.id_type || "Aadhaar Card",
      v.id_number || v.aadhaar_number || "", v.aadhaar_number || v.id_number || "",
      v.photo_url || v.photo_path || null, v.photo_path || v.photo_url || null,
      v.organization || "", v.address || "", v.emergency_contact || "",
      v.whatsapp_country_code || "+91", v.whatsapp_number || "",
      v.visitor_type || "Guest", v.total_visits || 0, v.blacklisted ? 1 : 0,
      v.has_car ? 1 : 0, v.car_number || null,
      v.created_at || new Date().toISOString(), v.updated_at || new Date().toISOString(),
    ],
  );
}

function upsertVisitFromSupabaseRow(v: Record<string, any>): void {
  try {
    tx(() => {
      run(
        `INSERT INTO visit_requests(id, visitor_id, full_name, mobile, mobile_number, email, gender, organization, address, emergency_contact, whatsapp_country_code, whatsapp_number, visitor_type, id_type, id_number, aadhaar_number, photo_url, photo_path, purpose, purpose_detail, purpose_meta, host_id, host_name, department_id, department, visit_date, visit_time, expected_duration, expected_departure_time, number_of_visitors, vehicle_required, vehicle_type, vehicle_number, has_car, car_number, notes, special_requirements, status, source, pass_token, badge_number, decided_at, decided_by, rejection_reason, rescheduled_from, check_in_at, checked_in_by, check_out_at, checked_out_by, meeting_started_at, meeting_ended_at, gate, created_at, updated_at, idempotency_key, pass_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, check_in_at = excluded.check_in_at,
           checked_in_by = excluded.checked_in_by, check_out_at = excluded.check_out_at,
           checked_out_by = excluded.checked_out_by, meeting_started_at = excluded.meeting_started_at,
           meeting_ended_at = excluded.meeting_ended_at, decided_at = excluded.decided_at,
           decided_by = excluded.decided_by, rejection_reason = excluded.rejection_reason,
           pass_token = excluded.pass_token, badge_number = excluded.badge_number,
           pass_expires_at = excluded.pass_expires_at,
           expected_departure_time = excluded.expected_departure_time, vehicle_type = excluded.vehicle_type,
           updated_at = excluded.updated_at`,
        [
          v.id, v.visitor_id, v.full_name, v.mobile || v.mobile_number, v.mobile_number || v.mobile,
          v.email || "", v.gender || "Prefer not to say", v.organization || "", v.address || "",
          v.emergency_contact || "", v.whatsapp_country_code || "+91", v.whatsapp_number || "",
          v.visitor_type || "Guest", v.id_type || "Driving Licence", v.id_number || "",
          "", v.photo_url || v.photo_path || null,
          v.photo_path || v.photo_url || null, v.purpose || "Campus Visit", v.purpose_detail || null,
          JSON.stringify(v.purpose_meta || {}), v.host_id || null, v.host_name || "",
          v.department_id || null, v.department || "", v.visit_date, v.visit_time,
          v.expected_duration || "30 minutes", v.expected_departure_time || null, v.number_of_visitors || 1, v.vehicle_required ? 1 : 0,
          v.vehicle_type || null, v.vehicle_number || null, v.has_car ? 1 : 0, v.car_number || null, v.notes || null,
          v.special_requirements || null, v.status || "Pending", v.source || "Visitor Portal",
          v.pass_token || null, v.badge_number || null, v.decided_at || null, v.decided_by || null,
          v.rejection_reason || null, v.rescheduled_from || null, v.check_in_at || null,
          v.checked_in_by || null, v.check_out_at || null, v.checked_out_by || null,
          v.meeting_started_at || null, v.meeting_ended_at || null, v.gate || null,
          v.created_at || new Date().toISOString(), v.updated_at || new Date().toISOString(),
          v.idempotency_key || null, v.pass_expires_at || null,
        ],
      );
    });
  } catch (syncErr: unknown) {
    const msg = syncErr instanceof Error ? syncErr.message : String(syncErr);
    if (/UNIQUE constraint failed/i.test(msg)) {
      if (msg.includes("uniq_host_slot") || msg.includes("uniq_visitor_slot")) {
        console.warn(
          `[supabase-db] Sync skipped booking id=${v.id} date=${v.visit_date} ` +
          `time=${v.visit_time} host=${v.host_id ?? "none"} — slot already held locally. ` +
          `Review for duplicate data in Supabase.`,
        );
      } else if (msg.includes("visit_requests.id")) {
        console.warn(`[supabase-db] Sync skipped booking id=${v.id} — PK conflict (unexpected).`);
      } else {
        console.warn(`[supabase-db] Sync skipped booking id=${v.id} — constraint: ${msg}`);
      }
    } else {
      console.warn(`[supabase-db] Sync error for booking id=${v.id}:`, syncErr);
    }
  }
}

function upsertCheckLogFromSupabaseRow(c: Record<string, any>): void {
  run(
    `INSERT INTO check_logs(id, visit_request_id, visitor_id, visitor_name, direction, gate, guard_id, guard_name, note, at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET note = excluded.note`,
    [c.id, c.visit_request_id, c.visitor_id, c.visitor_name, c.direction, c.gate, c.guard_id || null, c.guard_name || "", c.note || null, c.at || new Date().toISOString()],
  );
}

/**
 * Pulls a single booking (plus its visitor and check logs) from Supabase into local SQLite
 * so multi-instance deployments always verify and update against latest persisted state.
 */
export async function syncBookingFromSupabase(query: {
  token?: string;
  bookingId?: string;
  mobile?: string;
}): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;

  try {
    const admin = getSupabaseAdminClient();
    let row: Record<string, any> | null = null;

    if (query.token) {
      const raw = unwrapPassToken(query.token);
      if (raw) {
        const { data: byToken } = await admin.from("visit_requests").select("*").eq("pass_token", raw).maybeSingle();
        if (byToken) {
          row = byToken;
        } else {
          const { data: byId } = await admin.from("visit_requests").select("*").eq("id", raw).maybeSingle();
          if (byId) row = byId;
        }
      }
    }

    if (!row && query.bookingId) {
      const { data: byId } = await admin.from("visit_requests").select("*").eq("id", query.bookingId.trim()).maybeSingle();
      if (byId) row = byId;
    }

    if (!row && query.mobile) {
      const digits = query.mobile.replace(/[\s-]/g, "");
      if (digits) {
        const { data: byMob } = await admin
          .from("visit_requests")
          .select("*")
          .eq("mobile", digits)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (byMob) row = byMob;
      }
    }

    if (!row) return false;

    if (row.visitor_id) {
      const { data: visitorRow } = await admin.from("visitors").select("*").eq("id", row.visitor_id).maybeSingle();
      if (visitorRow) {
        upsertVisitorFromSupabaseRow(visitorRow);
      }
    }

    upsertVisitFromSupabaseRow(row);

    const { data: checkLogs } = await admin
      .from("check_logs")
      .select("*")
      .eq("visit_request_id", row.id)
      .order("at", { ascending: false })
      .limit(10);
    if (checkLogs && checkLogs.length > 0) {
      tx(() => {
        for (const c of checkLogs) upsertCheckLogFromSupabaseRow(c);
      });
    }

    reconcileAllCounters();
    return true;
  } catch (err) {
    console.warn("[supabase-db] Single-booking Supabase sync failed:", err);
    return false;
  }
}

/**
 * Synchronizes data from Supabase PostgreSQL tables into the application cache.
 */
export async function syncFromSupabase(force = false): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const now = Date.now();
  if (!force && now - lastSyncTimestamp < SYNC_INTERVAL_MS) {
    return;
  }
  lastSyncTimestamp = now;

  try {
    const admin = getSupabaseAdminClient();

    // 0. Drain pending outbox first so cloud has latest local mutations before reading
    try {
      await processSyncOutbox();
    } catch (outboxErr) {
      console.warn("[supabase-db] Outbox sync before pull failed:", outboxErr);
    }

    // 1. Campus gates
    const { data: gates } = await admin.from("campus_gates").select("*");
    if (gates && gates.length > 0) {
      tx(() => {
        for (const g of gates) {
          run(
            `INSERT INTO campus_locations(id, name, kind, active)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, active = excluded.active`,
            [g.id, g.name, g.kind || "Gate", g.active ? 1 : 0],
          );
        }
      });
    }

    // 2. Departments
    const { data: departments } = await admin.from("departments").select("*");
    if (departments && departments.length > 0) {
      tx(() => {
        for (const d of departments) {
          run(
            `INSERT INTO departments(id, name, code, head, location, phone, email, active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, code = excluded.code, head = excluded.head,
               location = excluded.location, phone = excluded.phone, email = excluded.email,
               active = excluded.active, updated_at = excluded.updated_at`,
            [d.id, d.name, d.code, d.head || "", d.location || "", d.phone || "", d.email || "", d.active ? 1 : 0, d.created_at || new Date().toISOString(), d.updated_at || new Date().toISOString()],
          );
        }
      });
    }

    // 3. Teachers & Availability
    const { data: teachers } = await admin.from("teachers").select("*");
    if (teachers && teachers.length > 0) {
      tx(() => {
        for (const t of teachers) {
          run(
            `INSERT INTO teachers(id, employee_id, name, email, phone, whatsapp_number, department_id, designation, photo_url, room, availability_status, active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, email = excluded.email, phone = excluded.phone,
               whatsapp_number = excluded.whatsapp_number, department_id = excluded.department_id,
               designation = excluded.designation, photo_url = excluded.photo_url, room = excluded.room,
               availability_status = excluded.availability_status, active = excluded.active, updated_at = excluded.updated_at`,
            [t.id, t.employee_id, t.name, t.email, t.phone, t.whatsapp_number || t.phone, t.department_id, t.designation || "", t.photo_url || null, t.room || "", t.availability_status || "Available", t.active ? 1 : 0, t.created_at || new Date().toISOString(), t.updated_at || new Date().toISOString()],
          );
        }
      });
    }

    const { data: availability } = await admin.from("teacher_availability").select("*");
    if (availability && availability.length > 0) {
      tx(() => {
        for (const a of availability) {
          run(
            `INSERT INTO teacher_availability(teacher_id, days, start_time, end_time, slot_minutes, blocked, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(teacher_id) DO UPDATE SET days = excluded.days, start_time = excluded.start_time,
               end_time = excluded.end_time, slot_minutes = excluded.slot_minutes, blocked = excluded.blocked,
               updated_at = excluded.updated_at`,
            [a.teacher_id, JSON.stringify(a.days || [1, 2, 3, 4, 5]), a.start_time || "09:00", a.end_time || "17:00", a.slot_minutes || 30, JSON.stringify(a.blocked || []), a.updated_at || new Date().toISOString()],
          );
        }
      });
    }

    // 4. Guards
    const { data: guards } = await admin.from("security_guards").select("*");
    if (guards && guards.length > 0) {
      tx(() => {
        for (const g of guards) {
          run(
            `INSERT INTO security_guards(id, employee_id, full_name, phone, email, photo_url, shift, shift_start, shift_end, assigned_gate, status, joining_date, emergency_contact, address, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET full_name = excluded.full_name, phone = excluded.phone, email = excluded.email,
               photo_url = excluded.photo_url, shift = excluded.shift, shift_start = excluded.shift_start,
               shift_end = excluded.shift_end, assigned_gate = excluded.assigned_gate, status = excluded.status,
               emergency_contact = excluded.emergency_contact, address = excluded.address, updated_at = excluded.updated_at`,
            [g.id, g.employee_id, g.full_name, g.phone, g.email || "", g.photo_url || null, g.shift || "Morning", g.shift_start || "06:00", g.shift_end || "14:00", g.assigned_gate || "Main Gate", g.status || "Active", g.joining_date || new Date().toISOString(), g.emergency_contact || "", g.address || "", g.created_at || new Date().toISOString(), g.updated_at || new Date().toISOString()],
          );
        }
      });
    }

    // 4b. Guard Registration Requests
    const { data: guardReqs } = await admin.from("guard_registration_requests").select("*");
    if (guardReqs && guardReqs.length > 0) {
      tx(() => {
        for (const r of guardReqs) {
          run(
            `INSERT INTO guard_registration_requests
               (id, full_name, email, phone, guard_id, designation, assigned_gate,
                password_hash, password_salt, status, rejection_reason, created_at, reviewed_at, reviewed_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               full_name = excluded.full_name,
               phone = excluded.phone,
               guard_id = excluded.guard_id,
               designation = excluded.designation,
               assigned_gate = excluded.assigned_gate,
               password_hash = CASE WHEN excluded.password_hash <> '' THEN excluded.password_hash ELSE guard_registration_requests.password_hash END,
               password_salt = CASE WHEN excluded.password_salt <> '' THEN excluded.password_salt ELSE guard_registration_requests.password_salt END,
               status = excluded.status,
               rejection_reason = excluded.rejection_reason,
               reviewed_at = excluded.reviewed_at,
               reviewed_by = excluded.reviewed_by`,
            [
              r.id,
              r.full_name,
              String(r.email || "").toLowerCase(),
              r.phone || "",
              r.guard_id || "",
              r.designation || "Security Guard",
              r.assigned_gate || "Main Gate",
              r.password_hash || "",
              r.password_salt || "",
              r.status || "PENDING",
              r.rejection_reason || null,
              r.created_at || new Date().toISOString(),
              r.reviewed_at || null,
              r.reviewed_by || null,
            ],
          );
        }
      });
    }

    // 5. Students
    const { data: students } = await admin.from("students").select("*");
    if (students && students.length > 0) {
      tx(() => {
        for (const s of students) {
          run(
            `INSERT INTO students(id, name, roll_no, department_id, year, hostel, room, guardian_name, guardian_phone, on_campus)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, roll_no = excluded.roll_no, department_id = excluded.department_id,
               year = excluded.year, hostel = excluded.hostel, room = excluded.room, guardian_name = excluded.guardian_name,
               guardian_phone = excluded.guardian_phone, on_campus = excluded.on_campus`,
            [s.id, s.name, s.roll_no, s.department_id, s.year || "", s.hostel || "", s.room || "", s.guardian_name || "", s.guardian_phone || "", s.on_campus ? 1 : 0],
          );
        }
      });
    }

    // 6. Visitors
    const { data: visitors } = await admin
      .from("visitors")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1000);
    if (visitors && visitors.length > 0) {
      tx(() => {
        for (const v of visitors) {
          upsertVisitorFromSupabaseRow(v);
        }
      });
    }

    // 7. Visit requests
    const { data: visits } = await admin
      .from("visit_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1000);
    if (visits && visits.length > 0) {
      for (const v of visits) {
        upsertVisitFromSupabaseRow(v);
      }
    }

    // 8. Check logs
    const { data: checkLogs } = await admin
      .from("check_logs")
      .select("*")
      .order("at", { ascending: false })
      .limit(500);
    if (checkLogs && checkLogs.length > 0) {
      tx(() => {
        for (const c of checkLogs) {
          upsertCheckLogFromSupabaseRow(c);
        }
      });
    }

    // 9. Vehicles
    const { data: vehicles } = await admin.from("vehicles").select("*");
    if (vehicles && vehicles.length > 0) {
      tx(() => {
        for (const v of vehicles) {
          run(
            `INSERT INTO vehicles(id, vehicle_number, vehicle_type, visitor_name, driver_name, purpose, gate, entry_time, exit_time, status, linked_visit_id, guard_id, guard_name)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET exit_time = excluded.exit_time, status = excluded.status`,
            [v.id, v.vehicle_number, v.vehicle_type || "Car", v.visitor_name || "", v.driver_name || "", v.purpose || "", v.gate, v.entry_time || new Date().toISOString(), v.exit_time || null, v.status || "Inside", v.linked_visit_id || null, v.guard_id || null, v.guard_name || ""],
          );
        }
      });
    }

    // 10. Incidents
    const { data: incidents } = await admin.from("incidents").select("*");
    if (incidents && incidents.length > 0) {
      tx(() => {
        for (const inc of incidents) {
          run(
            `INSERT INTO incidents(id, type, title, location, date, time, severity, description, reported_by, reported_by_id, assigned_to_id, assigned_to_name, attachment_url, status, resolution_note, resolved_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET status = excluded.status, resolution_note = excluded.resolution_note, resolved_at = excluded.resolved_at, updated_at = excluded.updated_at`,
            [inc.id, inc.type, inc.title, inc.location, inc.date, inc.time, inc.severity, inc.description || "", inc.reported_by || "", inc.reported_by_id || null, inc.assigned_to_id || null, inc.assigned_to_name || null, inc.attachment_url || null, inc.status || "Open", inc.resolution_note || null, inc.resolved_at || null, inc.created_at || new Date().toISOString(), inc.updated_at || new Date().toISOString()],
          );
        }
      });
    }

    // 11. Emergencies
    const { data: emergencies } = await admin.from("emergencies").select("*");
    if (emergencies && emergencies.length > 0) {
      tx(() => {
        for (const em of emergencies) {
          run(
            `INSERT INTO emergencies(id, type, severity, location, note, triggered_by, triggered_by_id, triggered_at, status, acknowledged_at, acknowledged_by, resolved_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET status = excluded.status, acknowledged_at = excluded.acknowledged_at, acknowledged_by = excluded.acknowledged_by, resolved_at = excluded.resolved_at`,
            [em.id, em.type, em.severity, em.location, em.note || null, em.triggered_by || "", em.triggered_by_id || null, em.triggered_at || new Date().toISOString(), em.status || "Active", em.acknowledged_at || null, em.acknowledged_by || null, em.resolved_at || null],
          );
        }
      });
    }

    // 12. Notifications
    const { data: notifications } = await admin
      .from("notifications")
      .select("*")
      .order("at", { ascending: false })
      .limit(200);
    if (notifications && notifications.length > 0) {
      tx(() => {
        for (const n of notifications) {
          run(
            `INSERT INTO notifications(id, type, title, message, href, audience, read, at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET read = excluded.read`,
            [n.id, n.type, n.title, n.message, n.href || null, n.audience || null, n.read ? 1 : 0, n.at || new Date().toISOString()],
          );
        }
      });
    }

    // 13. Activity logs
    const { data: activity } = await admin
      .from("activity_logs")
      .select("*")
      .order("at", { ascending: false })
      .limit(200);
    if (activity && activity.length > 0) {
      tx(() => {
        for (const a of activity) {
          run(
            `INSERT INTO activity_logs(id, actor_id, actor_name, actor_role, action, entity, entity_id, summary, channel, at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO NOTHING`,
            [a.id, a.actor_id || null, a.actor_name, a.actor_role, a.action, a.entity, a.entity_id, a.summary, a.channel || "web", a.at || new Date().toISOString()],
          );
        }
      });
    }

    // 14. Settings
    const { data: settingsRow } = await admin.from("campus_settings").select("*").eq("id", 1).maybeSingle();
    if (settingsRow && settingsRow.data) {
      run(
        `INSERT INTO app_settings(id, data, updated_at) VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
        [JSON.stringify(settingsRow.data), settingsRow.updated_at || new Date().toISOString()],
      );
    }

    reconcileAllCounters();
  } catch (error) {
    console.warn("[supabase-db] Sync from Supabase failed:", error);
  }
}
