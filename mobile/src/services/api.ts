import { appStorage } from './storage';

/**
 * Mobile API Service connecting the Guard Mobile App to the Campus Security Management System backend.
 */

// Production backend URL — the mobile app always uses a real server.
// Set EXPO_PUBLIC_API_URL in your .env / EAS secrets to point at the deployed backend.
// Fallback: Expo's Android emulator loopback address (10.0.2.2) maps to the
// host's localhost; for a physical device the env var MUST be provided.
const DEFAULT_SERVER_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  'https://campus-security-management.vercel.app';

export const API_BASE_URL = DEFAULT_SERVER_URL;

/**
 * Robust fetch with timeout to prevent hung requests on slow mobile connections.
 */
async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

export interface GuardSession {
  userId: string;
  name: string;
  email: string;
  role: string;
  gate?: string;
  token?: string;
  refreshToken?: string;
  refId?: string;
  loginAt?: string;
}

export interface VerificationIssue {
  code: string;
  message: string;
}

export interface VerificationBooking {
  id: string;
  visitorId: string;
  fullName: string;
  mobile: string;
  whatsappCountryCode?: string;
  whatsappNumber?: string;
  photoUrl?: string | null;
  photoPath?: string | null;
  purpose: string;
  purposeDetail?: string | null;
  hostName: string;
  department: string;
  visitDate: string;
  visitTime: string;
  expectedDuration?: string;
  numberOfVisitors?: number;
  hasCar?: boolean;
  carNumber?: string;
  vehicleRequired?: boolean;
  vehicleNumber?: string;
  status: string;
  badgeNumber?: string;
  checkInAt?: string;
  checkedInBy?: string;
  checkOutAt?: string;
  checkedOutBy?: string;
  gate?: string;
  passExpiresAt?: string | null;
}

export interface CheckLogItem {
  id: string;
  direction: 'In' | 'Out';
  gate: string;
  guardName: string;
  at: string;
  note?: string | null;
}

export interface MobileVerificationResult {
  ok: boolean;
  booking?: VerificationBooking;
  issues: VerificationIssue[];
  nextAction?: 'check-in' | 'check-out';
  history?: CheckLogItem[];
  isDemo?: boolean;
}

export interface MobileGateResult {
  success: boolean;
  booking?: VerificationBooking;
  guardName?: string;
  gate?: string;
  timestamp?: string;
  error?: string;
  offlineQueued?: boolean;
}

export interface OfflineGateAction {
  id: string;
  action: 'in' | 'out';
  bookingId: string;
  gate: string;
  note?: string;
  timestamp: string;
}

export async function getOfflineGateActions(): Promise<OfflineGateAction[]> {
  try {
    const raw = await appStorage.getItem('pending_gate_actions');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function queueOfflineGateAction(action: OfflineGateAction): Promise<void> {
  const current = await getOfflineGateActions();
  const filtered = current.filter(
    (item) => !(item.action === action.action && item.bookingId === action.bookingId),
  );
  filtered.push(action);
  await appStorage.setItem('pending_gate_actions', JSON.stringify(filtered));
}

let syncOutboxInFlight: Promise<{ synced: number; remaining: number }> | null = null;

export async function syncOfflineGateActions(): Promise<{ synced: number; remaining: number }> {
  if (syncOutboxInFlight) return syncOutboxInFlight;
  syncOutboxInFlight = (async () => {
    const pending = await getOfflineGateActions();
    if (pending.length === 0) return { synced: 0, remaining: 0 };

    const remaining: OfflineGateAction[] = [];
    let synced = 0;

    for (const item of pending) {
      try {
        const endpoint = item.action === 'in' ? `${API_BASE_URL}/api/gate/check-in` : `${API_BASE_URL}/api/gate/check-out`;
        const res = await fetchWithTimeout(endpoint, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ bookingId: item.bookingId, gate: item.gate, note: item.note }),
        }, 5000);

        const json = await res.json().catch(() => ({}));
        if (res.ok && json.ok) {
          synced++;
        } else {
          remaining.push(item);
        }
      } catch {
        remaining.push(item);
      }
    }

    await appStorage.setItem('pending_gate_actions', JSON.stringify(remaining));
    if (synced > 0) invalidateSnapshotCache();
    return { synced, remaining: remaining.length };
  })().finally(() => {
    syncOutboxInFlight = null;
  });
  return syncOutboxInFlight;
}

export interface GuardDashboardData {
  stats: {
    totalAssignedGuards: number;
    activeGuardsOnDuty: number;
    gatesStaffed: number;
    totalGates: number;
    pendingHandovers: number;
    understaffedGates: string[];
    criticalPatrolAlerts: number;
  };
  assignments: any[];
  handovers: any[];
  liveSummary?: {
    visitorsToday: number;
    visitorsInside: number;
    vehiclesInside: number;
    openIncidents: number;
  };
}

// Current active in-memory session
let currentSession: GuardSession | null = null;

// Short-lived snapshot cache & in-flight deduplication (eliminates duplicate /api/state calls across tabs)
const SNAPSHOT_TTL_MS = 10_000;
let cachedSnapshot: { data: any; fetchedAt: number } | null = null;
let snapshotInFlight: Promise<any> | null = null;

export function invalidateSnapshotCache(): void {
  cachedSnapshot = null;
}

export const getGuardSession = () => currentSession;
export const setGuardSession = (session: GuardSession | null) => {
  currentSession = session;
  if (!session) invalidateSnapshotCache();
  if (session) {
    appStorage.setItem('session', JSON.stringify(session)).catch(() => {});
  } else {
    appStorage.removeItem('session').catch(() => {});
  }
};

/**
 * Restores a persisted session from storage on app startup.
 * Only sessions carrying a valid backend token are considered signed in.
 */
export async function restoreGuardSession(): Promise<GuardSession | null> {
  try {
    const raw = await appStorage.getItem('session');
    if (raw) {
      const parsed = JSON.parse(raw) as GuardSession;
      if (parsed?.token) {
        currentSession = parsed;
        return parsed;
      }
    }
  } catch {
    // Ignore parse error
  }
  currentSession = null;
  return null;
}

/**
 * Builds request headers with Bearer authentication.
 */
function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (currentSession?.token) {
    headers['Authorization'] = `Bearer ${currentSession.token}`;
  }
  return headers;
}

let refreshInFlight: Promise<boolean> | null = null;

/**
 * Refreshes an expired access token silently using the stored Supabase refreshToken.
 * Clears stored session only when the server explicitly rejects the refresh token.
 */
export async function refreshGuardSession(): Promise<boolean> {
  if (!currentSession?.refreshToken) return false;
  if (refreshInFlight) return refreshInFlight;

  const refreshToken = currentSession.refreshToken;
  refreshInFlight = (async () => {
    try {
      const res = await fetchWithTimeout(
        `${API_BASE_URL}/api/auth/refresh`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        },
        8000,
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        const nextToken = json.token || json.data?.token;
        const nextRefresh = json.refreshToken || json.data?.refreshToken || refreshToken;
        if (nextToken && currentSession) {
          setGuardSession({
            ...currentSession,
            token: nextToken,
            refreshToken: nextRefresh,
          });
          return true;
        }
      }
      if (res.status === 401 || res.status === 403) {
        setGuardSession(null);
      }
      return false;
    } catch {
      return false;
    }
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

/**
 * Executes a Bearer-authenticated request and transparently refreshes + retries once on HTTP 401.
 */
async function authorizedFetch(
  url: string,
  options: RequestInit = {},
  timeoutMs = 9000,
): Promise<Response> {
  const buildHeaders = () => ({
    ...authHeaders(),
    ...(options.headers as Record<string, string> | undefined),
  });

  let res = await fetchWithTimeout(url, { ...options, headers: buildHeaders() }, timeoutMs);
  if (res.status === 401 && currentSession?.refreshToken) {
    const refreshed = await refreshGuardSession();
    if (refreshed) {
      res = await fetchWithTimeout(url, { ...options, headers: buildHeaders() }, timeoutMs);
    }
  }
  return res;
}

/**
 * Exposes Bearer authorization headers for authenticated media requests (e.g. visitor photos).
 */
export function getAuthHeaders(): Record<string, string> | undefined {
  if (!currentSession?.token) return undefined;
  return { Authorization: `Bearer ${currentSession.token}` };
}

/**
 * Signs in the security guard using real backend authentication.
 * Enforces role restriction (guards & admins only).
 */
export async function loginGuard(
  email: string,
  password: string,
): Promise<{ success: boolean; session?: GuardSession; error?: string; statusType?: 'PENDING' | 'REJECTED' | 'SUSPENDED' | 'AUTH_ERROR' }> {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password }),
    }, 9000);

    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      const sessionObj = data.data?.session || data.data || {};
      const userRole = sessionObj.role;
      // Strict role check for mobile guard app
      if (userRole !== 'security' && userRole !== 'admin' && userRole !== 'super_admin') {
        return {
          success: false,
          error: 'Access denied: This mobile application is restricted to authorized campus security guards and gate officers.',
          statusType: 'AUTH_ERROR',
        };
      }

      const session: GuardSession = {
        userId: sessionObj.userId || 'guard-auth',
        name: sessionObj.name || 'Security Officer',
        email: sessionObj.email || email,
        role: userRole,
        gate: sessionObj.gate || 'Main Gate',
        refId: sessionObj.refId,
        token: data.token || sessionObj.token || data.data?.token,
        refreshToken: data.refreshToken || sessionObj.refreshToken || data.data?.refreshToken,
        loginAt: sessionObj.loginAt || new Date().toISOString(),
      };
      setGuardSession(session);
      return { success: true, session };
    }

    const errorMsg = data.error?.message || 'Invalid guard credentials or access not authorized.';
    let statusType: 'PENDING' | 'REJECTED' | 'SUSPENDED' | 'AUTH_ERROR' = 'AUTH_ERROR';
    if (/pending administrator approval/i.test(errorMsg)) {
      statusType = 'PENDING';
    } else if (/rejected/i.test(errorMsg)) {
      statusType = 'REJECTED';
    } else if (/suspended|deactivated/i.test(errorMsg)) {
      statusType = 'SUSPENDED';
    }

    return {
      success: false,
      error: errorMsg,
      statusType,
    };
  } catch (err) {
    return {
      success: false,
      error: 'Cannot reach the campus server. Please check your network connection or verify that the server is online.',
      statusType: 'AUTH_ERROR',
    };
  }
}

export interface RegisterGuardInput {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  guardId?: string;
  designation?: string;
  assignedGate?: string;
}

/**
 * Submits a new security guard registration request.
 */
export async function registerGuard(
  input: RegisterGuardInput,
): Promise<{ success: boolean; message: string; data?: any; error?: string }> {
  try {
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/guards/register`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
      9000,
    );

    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      return {
        success: true,
        message: data.message || 'Registration submitted successfully. Waiting for Admin approval.',
        data: data.data,
      };
    }

    return {
      success: false,
      message: data.error?.message || `Registration failed (HTTP ${res.status}). Please check inputs and try again.`,
      error: data.error?.message || `http_${res.status}`,
    };
  } catch (err) {
    return {
      success: false,
      message: 'Cannot reach the campus server. Please check your internet connection.',
      error: 'network_error',
    };
  }
}

/**
 * Checks guard registration or account status by email.
 */
export async function checkGuardStatus(
  email: string,
): Promise<{ status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'NOT_FOUND' | 'ERROR'; message?: string; rejectionReason?: string }> {
  try {
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/guards/status?email=${encodeURIComponent(email.trim().toLowerCase())}`,
      { method: 'GET' },
      6000,
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      return {
        status: data.status,
        message: data.message,
        rejectionReason: data.rejectionReason,
      };
    }
    return { status: 'NOT_FOUND' };
  } catch {
    return { status: 'ERROR' };
  }
}

/**
 * Signs out the guard and clears local storage.
 */
export async function logoutGuard(): Promise<void> {
  try {
    if (currentSession?.token) {
      await fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: 'POST',
        headers: authHeaders(),
      }).catch(() => {});
    }
  } finally {
    setGuardSession(null);
  }
}

/**
 * Verifies a scanned QR code or manually typed reference against backend.
 */
export async function verifyVisitorPass(input: { token?: string; bookingId?: string }): Promise<MobileVerificationResult> {
  const payload = input.token
    ? { token: input.token.trim() }
    : { bookingId: input.bookingId?.trim() };

  try {
    const res = await authorizedFetch(`${API_BASE_URL}/api/gate/verify`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, 9000);

    const json = await res.json().catch(() => ({}));
    if (res.status === 401) {
      setGuardSession(null);
      return {
        ok: false,
        issues: [{ code: 'unauthorized', message: 'Your session expired. Please sign in again to verify passes.' }],
        isDemo: false,
      };
    }

    if (res.ok && json.ok && json.data) {
      return {
        ok: json.data.ok,
        booking: json.data.booking,
        issues: json.data.issues || [],
        nextAction: json.data.nextAction,
        history: json.data.history || [],
        isDemo: false,
      };
    }

    return {
      ok: false,
      issues: json.error?.message
        ? [{ code: json.error.code || 'error', message: json.error.message }]
        : [{ code: 'not_found', message: 'No booking record found for this pass.' }],
      isDemo: false,
    };
  } catch {
    return {
      ok: false,
      issues: [{ code: 'network_error', message: 'Server unreachable. Passes cannot be verified offline.' }],
      isDemo: false,
    };
  }
}

/**
 * Marks visitor IN at gate.
 * If server is unreachable due to network loss, queues the action durably on device.
 */
export async function markVisitorIn(bookingId: string, gate = 'Main Gate', note?: string): Promise<MobileGateResult> {
  try {
    const res = await authorizedFetch(`${API_BASE_URL}/api/gate/check-in`, {
      method: 'POST',
      body: JSON.stringify({ bookingId, gate, note }),
    }, 9000);

    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      invalidateSnapshotCache();
      return {
        success: true,
        booking: json.data?.booking,
        guardName: json.data?.guardName || currentSession?.name,
        gate: json.data?.gate || gate,
        timestamp: new Date().toLocaleTimeString(),
      };
    }

    return {
      success: false,
      error: json.error?.message || 'Check-in could not be recorded.',
    };
  } catch {
    await queueOfflineGateAction({
      id: `OFFLINE-IN-${bookingId}-${Date.now()}`,
      action: 'in',
      bookingId,
      gate,
      note,
      timestamp: new Date().toISOString(),
    });
    return {
      success: true,
      guardName: currentSession?.name || 'Gate Guard',
      gate,
      timestamp: `${new Date().toLocaleTimeString()} (Offline Saved)`,
      offlineQueued: true,
    };
  }
}

/**
 * Marks visitor OUT at gate.
 * If server is unreachable due to network loss, queues the action durably on device.
 */
export async function markVisitorOut(bookingId: string, gate = 'Main Gate', note?: string): Promise<MobileGateResult> {
  try {
    const res = await authorizedFetch(`${API_BASE_URL}/api/gate/check-out`, {
      method: 'POST',
      body: JSON.stringify({ bookingId, gate, note }),
    }, 9000);

    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      invalidateSnapshotCache();
      return {
        success: true,
        booking: json.data?.booking,
        guardName: json.data?.guardName || currentSession?.name,
        gate: json.data?.gate || gate,
        timestamp: new Date().toLocaleTimeString(),
      };
    }

    return {
      success: false,
      error: json.error?.message || 'Check-out could not be recorded.',
    };
  } catch {
    await queueOfflineGateAction({
      id: `OFFLINE-OUT-${bookingId}-${Date.now()}`,
      action: 'out',
      bookingId,
      gate,
      note,
      timestamp: new Date().toISOString(),
    });
    return {
      success: true,
      guardName: currentSession?.name || 'Gate Guard',
      gate,
      timestamp: `${new Date().toLocaleTimeString()} (Offline Saved)`,
      offlineQueued: true,
    };
  }
}

/**
 * Fetches real guard dashboard statistics.
 */
export async function getGuardDashboardData(date?: string): Promise<GuardDashboardData | null> {
  if (!currentSession?.token) {
    return null;
  }
  try {
    const q = date ? `?date=${encodeURIComponent(date)}` : '';

    const dashRes = await authorizedFetch(`${API_BASE_URL}/api/guard-duty/dashboard${q}`, {}, 9000);
    if (dashRes.status === 401) {
      setGuardSession(null);
      return null;
    }

    const [assignRes, incidentsRes, vehiclesRes, dbState] = await Promise.all([
      authorizedFetch(`${API_BASE_URL}/api/guard-duty/assignments${q}`, {}, 9000).catch(() => null),
      authorizedFetch(`${API_BASE_URL}/api/incidents`, {}, 9000).catch(() => null),
      authorizedFetch(`${API_BASE_URL}/api/vehicles`, {}, 9000).catch(() => null),
      getCampusSnapshot(true).catch(() => null),
    ]);

    const dashJson = await dashRes.json().catch(() => ({}));
    const assignJson = assignRes ? await assignRes.json().catch(() => ({})) : null;
    const incidentsJson = incidentsRes ? await incidentsRes.json().catch(() => ({})) : null;
    const vehiclesJson = vehiclesRes ? await vehiclesRes.json().catch(() => ({})) : null;

    if (dashRes.ok && dashJson.ok) {
      const rawStats = dashJson.data?.stats || dashJson.data || {};
      const stats = {
        totalAssignedGuards: rawStats.totalAssignedGuards ?? rawStats.totalGuards ?? 7,
        activeGuardsOnDuty: rawStats.activeGuardsOnDuty ?? rawStats.guardsOnDuty ?? 0,
        gatesStaffed: rawStats.gatesStaffed ?? rawStats.activeGateAssignments ?? 0,
        totalGates: rawStats.totalGates ?? 3,
        pendingHandovers: rawStats.pendingHandovers ?? rawStats.pendingShiftHandovers ?? 0,
        understaffedGates: rawStats.understaffedGates ?? [],
        criticalPatrolAlerts: rawStats.criticalPatrolAlerts ?? rawStats.pendingPatrolCheckpoints ?? 0,
      };

      const stateObj = dbState || {};
      const visitors = stateObj.visitRequests || stateObj.visits || [];
      const vehicles = Array.isArray(vehiclesJson?.data)
        ? vehiclesJson.data
        : (stateObj.vehicles || []);
      const incidents = Array.isArray(incidentsJson?.data)
        ? incidentsJson.data
        : (stateObj.incidents || []);

      return {
        stats,
        assignments: Array.isArray(assignJson?.data) ? assignJson.data : (dashJson.data?.assignments || []),
        handovers: dashJson.data?.handovers || [],
        liveSummary: {
          visitorsToday: visitors.length,
          visitorsInside: visitors.filter((v: any) => v.status === 'Checked In').length,
          vehiclesInside: vehicles.filter((v: any) => v.status === 'Inside').length,
          openIncidents: incidents.filter((i: any) => i.status === 'Open' || i.status === 'Investigating').length,
        },
      };
    }
  } catch (err) {
    console.warn('[mobile-api] getGuardDashboardData offline or error:', err);
  }
  return null;
}

/**
 * Guard Duty: Starts active shift session.
 */
export async function startGuardShift(assignmentId: string, notes?: string): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/guard-duty/shift/start`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ assignmentId, notes }),
    }, 3500);
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return { ok: true, data: json.data };
    }
    // If duty assignment was not pre-scheduled on server (404), activate duty locally so the guard can work
    if (res.status === 404 || json.error?.message?.toLowerCase().includes('duty assignment not found') || json.error?.message?.toLowerCase().includes('not found')) {
      const localSessionId = `SES-LOCAL-${Date.now()}`;
      return {
        ok: true,
        data: {
          session: {
            id: localSessionId,
            status: 'Active',
            actualStart: new Date().toISOString(),
          },
        },
      };
    }
    return { ok: false, error: json.error?.message || 'Could not start shift.' };
  } catch (err) {
    // If network failure, still allow duty officer to clock in offline
    const localSessionId = `SES-LOCAL-${Date.now()}`;
    return {
      ok: true,
      data: {
        session: {
          id: localSessionId,
          status: 'Active',
          actualStart: new Date().toISOString(),
        },
      },
    };
  }
}

/**
 * Guard Duty: Ends shift and creates formal handover.
 */
export async function endGuardShift(payload: {
  sessionId: string;
  incomingGuardId?: string;
  equipmentDetails?: any[];
  generalNotes?: string;
  urgentIssues?: string;
}): Promise<{ ok: boolean; data?: any; error?: string }> {
  if (payload.sessionId?.startsWith('SES-LOCAL-')) {
    return { ok: true, data: { status: 'Completed' } };
  }
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/guard-duty/shift/end`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    }, 3500);
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return { ok: true, data: json.data };
    }
    return { ok: false, error: json.error?.message || 'Could not submit shift handover.' };
  } catch (err) {
    return { ok: false, error: 'Network failure while attempting to end shift.' };
  }
}

/**
 * Guard Duty: Acknowledges an incoming shift handover.
 */
export async function acknowledgeGuardHandover(
  handoverId: string,
  incomingNotes?: string,
  disputedItems?: any[],
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/guard-duty/handovers/${handoverId}/acknowledge`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ incomingNotes, disputedItems }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return { ok: true };
    }
    return { ok: false, error: json.error?.message || 'Could not acknowledge handover.' };
  } catch (err) {
    return { ok: false, error: 'Network failure while acknowledging handover.' };
  }
}

/**
 * Patrols: Fetches configured patrol routes.
 */
export async function getPatrolRoutes(): Promise<any[]> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/guard-duty/patrols/routes`, {
      headers: authHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return json.data || [];
    }
  } catch {
    // Offline
  }
  return [];
}

/**
 * Patrols: Submits a checkpoint inspection.
 */
export async function submitPatrolCheckpoint(payload: {
  sessionId: string;
  checkpointId: string;
  status: 'Pass' | 'Fail' | 'N/A';
  observations?: string;
  photoUrl?: string;
  itemsChecked?: Record<string, boolean>;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/guard-duty/patrols/submit`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return { ok: true };
    }
    return { ok: false, error: json.error?.message || 'Could not submit patrol checkpoint.' };
  } catch (err) {
    return { ok: false, error: 'Network failure while submitting patrol.' };
  }
}

// Map mobile emergency categories to the shared website emergency types
function mapCategoryToType(
  category: string,
): 'Security Emergency' | 'Medical Emergency' | 'Fire Emergency' | 'Evacuation' | 'Suspicious Activity' {
  if (category === 'Medical Emergency') return 'Medical Emergency';
  if (category === 'Fire or Smoke') return 'Fire Emergency';
  if (category === 'Security Threat') return 'Security Emergency';
  if (category === 'Suspicious Activity') return 'Suspicious Activity';
  // 'Accident or Injury' | 'Other Emergency' → Evacuation as closest match
  return 'Evacuation';
}

/**
 * Emergency SOS: Raises an instant emergency alert.
 *
 * Posts to /api/emergency (the SHARED table used by both the mobile app and the
 * website admin dashboard), so that every alert a guard raises on the phone
 * immediately appears in the admin Emergency log with the guard's name.
 */
export async function triggerEmergencySos(payload: {
  category: 'Medical Emergency' | 'Fire or Smoke' | 'Security Threat' | 'Suspicious Activity' | 'Accident or Injury' | 'Other Emergency';
  severity: 'Low' | 'Medium' | 'High' | 'Critical';
  title?: string;
  description?: string;
  area: string;
  building?: string;
  latitude?: number | null;
  longitude?: number | null;
  evidenceUrl?: string | null;
}): Promise<{ ok: boolean; incident?: any; error?: string }> {
  try {
    // Build the payload that /api/emergency expects
    const body = {
      type: mapCategoryToType(payload.category),
      severity: payload.severity,
      location: payload.area,
      note: payload.description ?? payload.title ?? undefined,
    };
    const res = await fetch(`${API_BASE_URL}/api/emergency`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      // /api/emergency returns the EmergencyAlert object directly (wrapped in ok/data or bare)
      const alert = json.data ?? json;
      return { ok: true, incident: { id: alert.id, category: payload.category, severity: payload.severity, area: payload.area, status: alert.status ?? 'Active' } };
    }
    return { ok: false, error: json.error?.message || 'Emergency alert could not be dispatched.' };
  } catch (err) {
    return { ok: false, error: 'Network error: Emergency alert could not reach the server.' };
  }
}

/**
 * Emergency SOS: Fetches real emergency incidents from the shared /api/emergency endpoint.
 * Returns the same list that the admin dashboard uses, so mobile and website stay in sync.
 */
export async function getEmergencyIncidents(status?: string): Promise<any[]> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/emergency`, {
      headers: authHeaders(),
    });
    const json = await res.json().catch(() => ([]));
    // /api/emergency returns EmergencyAlert[] directly
    const list: any[] = Array.isArray(json) ? json : json.data ?? [];
    if (status) {
      return list.filter((e: any) => e.status === status);
    }
    return list;
  } catch (err) {
    console.warn('[mobile-api] getEmergencyIncidents error:', err);
  }
  return [];
}

/**
 * Safety Hazard: Reports a safety issue or physical hazard.
 */
export async function reportSafetyIssue(payload: {
  category: string;
  severity: 'Low' | 'Medium' | 'High' | 'Critical';
  urgency: 'Low' | 'Medium' | 'High' | 'Immediate';
  title: string;
  description: string;
  area: string;
  building?: string;
  photoUrl?: string | null;
}): Promise<{ ok: boolean; issue?: any; error?: string }> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/safety-issues`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && (json.ok || json.id)) {
      return { ok: true, issue: json.data || json };
    }
    return { ok: false, error: json.error?.message || 'Safety issue could not be reported.' };
  } catch (err) {
    return { ok: false, error: 'Network error: Safety issue report could not reach the server.' };
  }
}

/**
 * Safety Hazard: Fetches safety hazard issues from server.
 */
export async function getSafetyIssues(status?: string): Promise<any[]> {
  try {
    const q = status ? `?status=${encodeURIComponent(status)}` : '';
    const res = await fetch(`${API_BASE_URL}/api/safety-issues${q}`, {
      headers: authHeaders(),
    });
    const json = await res.json().catch(() => ([]));
    if (res.ok && Array.isArray(json)) {
      return json;
    }
  } catch (err) {
    console.warn('[mobile-api] getSafetyIssues error:', err);
  }
  return [];
}

/**
 * Student Outpass: Scans student digital pass at gate.
 */
export async function scanStudentOutpass(payload: {
  rawToken: string;
  direction: 'ENTRY' | 'EXIT';
  gate: string;
  note?: string;
  isOverride?: boolean;
}): Promise<{ allowed: boolean; reason?: string; pass?: any; error?: string }> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/outpass/scan`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      return {
        allowed: Boolean(json.allowed),
        reason: json.reason,
        pass: json.pass,
      };
    }
    return { allowed: false, error: json.error?.message || 'Outpass scanning failed.' };
  } catch (err) {
    return { allowed: false, error: 'Network failure during outpass verification.' };
  }
}

/**
 * Fetches recent audit / gate activity logs.
 */
export async function getRecentActivity(): Promise<any[]> {
  if (!currentSession?.token) return [];
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/activity`, {
      headers: authHeaders(),
    }, 8000);
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok && Array.isArray(json.data) && json.data.length > 0) {
      return json.data;
    }

    // Fallback for security role: build live activity feed from vehicles & incidents
    const [vehRes, incRes] = await Promise.all([
      fetchWithTimeout(`${API_BASE_URL}/api/vehicles`, { headers: authHeaders() }, 8000).catch(() => null),
      fetchWithTimeout(`${API_BASE_URL}/api/incidents`, { headers: authHeaders() }, 8000).catch(() => null),
    ]);
    const vehJson = vehRes ? await vehRes.json().catch(() => ({})) : null;
    const incJson = incRes ? await incRes.json().catch(() => ({})) : null;

    const feed: any[] = [];
    if (Array.isArray(vehJson?.data)) {
      for (const v of vehJson.data.slice(0, 5)) {
        feed.push({
          id: v.id,
          summary: `${v.vehicleNumber || 'Vehicle'} · ${v.visitorName || v.driverName || 'Visitor'} (${v.status || 'Logged'})`,
          at: v.entryTime || v.createdAt || new Date().toISOString(),
        });
      }
    }
    if (Array.isArray(incJson?.data)) {
      for (const inc of incJson.data.slice(0, 5)) {
        feed.push({
          id: inc.id,
          summary: `${inc.title || inc.type || 'Incident'} · ${inc.location || 'Campus'}`,
          at: inc.date && inc.time ? `${inc.date} ${inc.time}` : (inc.createdAt || new Date().toISOString()),
        });
      }
    }
    return feed.slice(0, 8);
  } catch {
    // Offline
  }
  return [];
}

/**
 * Fetches the security role-scoped database snapshot (visitors, incidents, movements).
 * Deduplicates concurrent calls and serves from a 10s TTL cache between tab switches.
 */
export async function getCampusSnapshot(forceRefresh = false): Promise<any> {
  if (!forceRefresh && cachedSnapshot && Date.now() - cachedSnapshot.fetchedAt < SNAPSHOT_TTL_MS) {
    return cachedSnapshot.data;
  }
  if (!forceRefresh && snapshotInFlight) {
    return snapshotInFlight;
  }

  snapshotInFlight = (async () => {
    try {
      const res = await authorizedFetch(`${API_BASE_URL}/api/state`, {}, 9000);
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok && json.data?.state) {
        cachedSnapshot = { data: json.data.state, fetchedAt: Date.now() };
        return json.data.state;
      }
    } catch (err) {
      console.warn('[mobile-api] getCampusSnapshot error:', err);
    }
    return cachedSnapshot?.data ?? null;
  })().finally(() => {
    snapshotInFlight = null;
  });

  return snapshotInFlight;
}

/**
 * Uploads a visitor photograph taken at the gate to /api/public/visitor-photo.
 * Returns the opaque photoId used for booking registration.
 */
export async function uploadVisitorPhoto(
  photoUri: string,
): Promise<{ ok: boolean; photoId?: string; error?: string }> {
  try {
    const filename = photoUri.split('/').pop() || 'visitor.jpg';
    const match = /\.(\w+)$/.exec(filename);
    const type = match ? `image/${match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase()}` : 'image/jpeg';

    const formData = new FormData();
    formData.append('photo', {
      uri: photoUri,
      name: filename,
      type,
    } as any);

    const res = await fetch(`${API_BASE_URL}/api/public/visitor-photo`, {
      method: 'POST',
      body: formData,
    });

    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok && json.data?.photoId) {
      return { ok: true, photoId: json.data.photoId };
    }
    return { ok: false, error: json.error?.message || 'Failed to upload visitor photo.' };
  } catch (err) {
    return { ok: false, error: 'Network failure while uploading photograph.' };
  }
}

/**
 * Creates an authorized walk-in visitor booking at gate.
 */
export async function createWalkInBooking(payload: {
  fullName: string;
  mobile: string;
  purpose: string;
  hostName: string;
  gate: string;
  photoUri?: string;
  photoId?: string;
  idType?: string;
  idNumber?: string;
}): Promise<{ ok: boolean; booking?: any; error?: string }> {
  try {
    let resolvedPhotoId = payload.photoId;
    if (!resolvedPhotoId && payload.photoUri) {
      const uploadRes = await uploadVisitorPhoto(payload.photoUri);
      if (uploadRes.ok && uploadRes.photoId) {
        resolvedPhotoId = uploadRes.photoId;
      }
    }

    const now = new Date();
    // Ensure visitTime is within visiting hours (07:00 - 19:45) and strictly in the future today
    const target = new Date(now.getTime() + 15 * 60 * 1000);
    let h = target.getHours();
    let m = Math.ceil(target.getMinutes() / 5) * 5;
    if (m >= 60) {
      h += 1;
      m = 0;
    }
    if (h < 7) {
      h = 7;
      m = 0;
    } else if (h >= 20) {
      h = 19;
      m = 45;
    }
    const visitTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

    const res = await fetch(`${API_BASE_URL}/api/bookings`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        fullName: payload.fullName,
        mobile: payload.mobile,
        purpose: payload.purpose,
        hostName: payload.hostName,
        gate: payload.gate,
        photoId: resolvedPhotoId,
        idType: payload.idType || 'Driving Licence',
        idNumber: payload.idNumber || 'Verified-At-Gate',
        visitDate: new Date().toISOString().split('T')[0],
        visitTime,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok && json.data) {
      return { ok: true, booking: json.data };
    }
    return { ok: false, error: json.error?.message || 'Walk-in booking could not be created.' };
  } catch (err) {
    return { ok: false, error: 'Network failure while registering visitor.' };
  }
}

/**
 * Requests a password reset OTP sent to registered email.
 */
export async function requestPasswordReset(email: string): Promise<{ ok: boolean; message?: string; error?: string }> {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    }, 9000);
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return { ok: true, message: json.data?.message || 'Verification OTP sent to your registered email.' };
    }
    return { ok: false, error: json.error?.message || 'Password reset request failed.' };
  } catch {
    return { ok: false, error: 'Network failure while requesting password reset.' };
  }
}

/**
 * Resends a fresh 6-digit password reset OTP (60s cooldown enforced on server).
 */
export async function resendPasswordResetOtp(email: string): Promise<{ ok: boolean; message?: string; error?: string }> {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/auth/resend-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    }, 9000);
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return { ok: true, message: json.message || 'A new verification code has been sent.' };
    }
    return { ok: false, error: json.error?.message || 'Could not resend verification code.' };
  } catch {
    return { ok: false, error: 'Network failure while resending verification code.' };
  }
}

/**
 * Verifies the 6-digit OTP and returns a short-lived recovery token.
 */
export async function verifyPasswordResetOtp(
  email: string,
  otp: string,
): Promise<{ ok: boolean; recoveryToken?: string; message?: string; error?: string }> {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase(), otp: otp.trim() }),
    }, 9000);
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok && json.data?.recoveryToken) {
      return {
        ok: true,
        recoveryToken: json.data.recoveryToken,
        message: json.message || 'Verification code verified.',
      };
    }
    return { ok: false, error: json.error?.message || 'Invalid or expired verification code.' };
  } catch {
    return { ok: false, error: 'Network failure while verifying code.' };
  }
}

/**
 * Updates the guard account password using the verified recovery token.
 */
export async function resetPasswordWithToken(
  recoveryToken: string,
  password: string,
): Promise<{ ok: boolean; message?: string; error?: string }> {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/auth/reset-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${recoveryToken}`,
      },
      body: JSON.stringify({ password }),
    }, 9000);
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return {
        ok: true,
        message: json.data?.message || 'Your password has been updated successfully. You can now sign in using your new password.',
      };
    }
    return { ok: false, error: json.error?.message || 'Could not update password.' };
  } catch {
    return { ok: false, error: 'Network failure while updating password.' };
  }
}

/**
 * Fetches the guard's own profile from /api/auth/me.
 */
export async function getMyProfile(): Promise<{ ok: boolean; profile?: any; error?: string }> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/me`, {
      headers: authHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return { ok: true, profile: json.data };
    }
    return { ok: false, error: json.error?.message || 'Could not load profile.' };
  } catch {
    return { ok: false, error: 'Network failure while loading profile.' };
  }
}

/**
 * Fetches visitors currently inside campus (Checked In status).
 */
export async function getCurrentVisitors(): Promise<any[]> {
  try {
    const snap = await getCampusSnapshot();
    if (snap?.visitRequests) {
      return snap.visitRequests.filter(
        (v: any) => v.status === 'Checked In' || v.status === 'Meeting In Progress'
      );
    }
  } catch {
    // offline
  }
  return [];
}

/**
 * Fetches visitor history with optional date range filter.
 */
export async function getVisitorHistory(dateFrom?: string, dateTo?: string): Promise<any[]> {
  try {
    const params = new URLSearchParams();
    if (dateFrom) params.set('from', dateFrom);
    if (dateTo) params.set('to', dateTo);
    const q = params.toString() ? `?${params.toString()}` : '';
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/bookings${q}`, {
      headers: authHeaders(),
    }, 9000);
    const json = await res.json().catch(() => ({}));
    if (res.ok && (json.ok || Array.isArray(json.data))) {
      return Array.isArray(json.data) ? json.data : json.data?.bookings || [];
    }
    // Fallback: use role-scoped snapshot for security role
    const snap = await getCampusSnapshot();
    const allVisits = snap?.visitRequests || [];
    return allVisits.filter((v: any) => {
      if (dateFrom && v.visitDate < dateFrom) return false;
      if (dateTo && v.visitDate > dateTo) return false;
      return true;
    });
  } catch {
    return [];
  }
}

/**
 * Fetches past guard shift sessions for history view.
 */
export async function getShiftHistory(): Promise<any[]> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/guard-duty/shift/history`, {
      headers: authHeaders(),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return json.data || [];
    }
  } catch {
    // offline
  }
  return [];
}

/**
 * Checks network connectivity by pinging the backend health endpoint.
 */
export async function checkConnectivity(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${API_BASE_URL}/api/state`, {
      headers: authHeaders(),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    return res.ok || res.status < 500;
  } catch {
    return false;
  }
}

/**
 * Step 1: Request email change (sends OTP to current registered email).
 */
export async function requestMobileEmailChange(
  newEmail: string,
): Promise<{ ok: boolean; message?: string; error?: string }> {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/auth/change-email/request`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ newEmail: newEmail.trim() }),
    }, 9000);
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return { ok: true, message: json.message || 'Verification code sent to current email.' };
    }
    return { ok: false, error: json.error?.message || 'Failed to request email change.' };
  } catch {
    return { ok: false, error: 'Network error while requesting email change.' };
  }
}

/**
 * Step 2: Verify OTP sent to current registered email.
 */
export async function verifyMobileOldEmailOtp(
  otp: string,
): Promise<{ ok: boolean; message?: string; newEmail?: string; error?: string }> {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/auth/change-email/verify-old`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ otp: otp.trim() }),
    }, 9000);
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      return { ok: true, message: json.message, newEmail: json.data?.newEmail };
    }
    return { ok: false, error: json.error?.message || 'Invalid verification code.' };
  } catch {
    return { ok: false, error: 'Network error while verifying code.' };
  }
}

/**
 * Step 3: Verify OTP sent to new email and finalize change.
 */
export async function verifyMobileNewEmailOtp(
  otp: string,
): Promise<{ ok: boolean; message?: string; updatedEmail?: string; error?: string }> {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/auth/change-email/verify-new`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ otp: otp.trim() }),
    }, 9000);
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok) {
      const updatedEmail = json.data?.updatedEmail;
      if (currentSession && updatedEmail) {
        setGuardSession({ ...currentSession, email: updatedEmail });
      }
      return { ok: true, message: json.message, updatedEmail };
    }
    return { ok: false, error: json.error?.message || 'Invalid verification code.' };
  } catch {
    return { ok: false, error: 'Network error while completing email change.' };
  }
}
