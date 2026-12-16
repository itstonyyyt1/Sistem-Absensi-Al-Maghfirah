import { ReactNode } from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { verifyToken } from "@/lib/auth";
import { DashboardAdmin } from "@/components/absensi/screens/DashboardAdmin";
import type { Metadata } from "next";

// The admin dashboard is login-protected app-specific content. Keep it out of
// search index results as a defense-in-depth signal on top of robots.txt and
// the X-Robots-Tag header on /admin/:path*.
export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Check authentication
  const cookieStore = await cookies();
  const token = cookieStore.get("auth-token")?.value;

  if (!token) {
    redirect("/login");
  }

  const payload = verifyToken(token);
  if (!payload || payload.role !== "admin") {
    redirect("/");
  }

  return (
    <div className="min-h-screen bg-slate-100">
      {/* Admin content */}
      {children}
    </div>
  );
}
