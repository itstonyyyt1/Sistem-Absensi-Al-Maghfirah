import { NextRequest, NextResponse } from "next/server";
import { authenticate } from "@/lib/auth-middleware";
import { getAdminProfile, updateAdminProfile } from "@/services/admin.service";

// Admin profile endpoints: mandatory session gate (admin role). A valid,
// active, unexpired server-side session is required; failures return 401
// JSON (never an HTML redirect) with the standard session-invalid message.
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticate(request, ["admin"]);
    if (!auth.isAuthenticated || !auth.user) {
      return NextResponse.json(
        {
          error: auth.error,
          code: auth.errorCode,
          requiresLogout: auth.requiresLogout,
        },
        { status: auth.errorCode === "FORBIDDEN" ? 403 : 401 }
      );
    }

    const profile = await getAdminProfile(auth.user.id);
    return NextResponse.json({ data: profile });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal error" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await authenticate(request, ["admin"]);
    if (!auth.isAuthenticated || !auth.user) {
      return NextResponse.json(
        {
          error: auth.error,
          code: auth.errorCode,
          requiresLogout: auth.requiresLogout,
        },
        { status: auth.errorCode === "FORBIDDEN" ? 403 : 401 }
      );
    }

    const body = await request.json() as { name?: string; email?: string; telepon?: string };
    const { name, email, telepon } = body;

    if (!name || !email) {
      return NextResponse.json(
        { error: "Nama dan email wajib diisi" },
        { status: 400 }
      );
    }

    const profile = await updateAdminProfile(auth.user.id, {
      name,
      email,
      telepon,
    });

    return NextResponse.json({ data: profile });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal error" },
      { status: 500 }
    );
  }
}
