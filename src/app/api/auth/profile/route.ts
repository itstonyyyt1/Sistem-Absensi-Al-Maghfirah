import { NextRequest, NextResponse } from "next/server";
import { authenticate, renderAuthError } from "@/lib/auth-middleware";
import {
  getCurrentUserProfile,
  updateCurrentUserProfile,
} from "@/services/auth.service";

export async function GET(request: NextRequest) {
  try {
    // Mandatory session gate: valid token + active, unexpired server-side
    // session (check-only, validates against absolute timeout).
    const auth = await authenticate(request);
    if (!auth.isAuthenticated || !auth.user) {
      return renderAuthError(auth);
    }

    const user = await getCurrentUserProfile(auth.user.id);
    if (!user) {
      return NextResponse.json({ error: "User tidak ditemukan" }, { status: 404 });
    }

    return NextResponse.json({ user });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal error" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await authenticate(request);
    if (!auth.isAuthenticated || !auth.user) {
      return renderAuthError(auth);
    }

    const body = await request.json() as { name?: string; email?: string; telepon?: string; tempatLahir?: string; tanggalLahir?: string; alamat?: string; fotoUrl?: string };
    const { name, email, telepon, tempatLahir, tanggalLahir, alamat, fotoUrl } = body;

    if (name !== undefined && !name.trim()) {
      return NextResponse.json(
        { error: "Nama tidak boleh kosong" },
        { status: 400 }
      );
    }

    if (email !== undefined && !email.trim()) {
      return NextResponse.json(
        { error: "Email tidak boleh kosong" },
        { status: 400 }
      );
    }

    const user = await updateCurrentUserProfile(auth.user.id, {
      name: name !== undefined ? name.trim() : undefined,
      email: email !== undefined ? email.trim() : undefined,
      telepon,
      tempatLahir,
      tanggalLahir,
      alamat,
      fotoUrl,
    });

    return NextResponse.json({ user });
  } catch (error: any) {
    // Catch email uniqueness constraint errors
    if (error?.code === "P2002") {
      return NextResponse.json(
        { error: "Email sudah digunakan oleh akun lain" },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal error" },
      { status: 500 }
    );
  }
}
