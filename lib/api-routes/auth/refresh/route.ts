import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { SESSION_COOKIE, refreshSessionToken } from "@/lib/server/auth";
import { isSecureRequest, readBody } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await readBody(request)) as { refreshToken?: string } | null;
    const refreshToken = typeof body?.refreshToken === "string" ? body.refreshToken.trim() : "";

    if (!refreshToken) {
      return NextResponse.json(
        { ok: false, error: { message: "Refresh token is required.", code: "bad_request" } },
        { status: 400 },
      );
    }

    const refreshed = await refreshSessionToken(refreshToken);
    if (!refreshed) {
      return NextResponse.json(
        { ok: false, error: { message: "Session expired. Please sign in again.", code: "unauthorized" } },
        { status: 401 },
      );
    }

    const store = await cookies();
    const isSecure = isSecureRequest(request);
    store.set(SESSION_COOKIE, refreshed.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecure,
      path: "/",
      maxAge: 12 * 60 * 60,
    });
    store.set("csms_role", refreshed.session.role, {
      httpOnly: false,
      sameSite: "lax",
      secure: isSecure,
      path: "/",
      maxAge: 12 * 60 * 60,
    });

    return NextResponse.json({
      ok: true,
      data: { ...refreshed.session, token: refreshed.token, refreshToken: refreshed.refreshToken },
      token: refreshed.token,
      refreshToken: refreshed.refreshToken,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: { message: "Unable to refresh session.", code: "unauthorized" } },
      { status: 401 },
    );
  }
}
