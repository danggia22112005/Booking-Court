import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ProfileWorkspace } from "@/components/profile-workspace";
import { getCurrentSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

async function ProfileLoader() {
  await connection();
  const user = await getCurrentSessionUser();
  if (!user) {
    redirect("/login?next=/profile");
  }

  const [bookingsCount, joinedMatchesCount, reviewsCount] = await Promise.all([
    prisma.booking.count({
      where: { userId: user.id, status: { not: "CANCELLED" } },
    }),
    prisma.matchParticipant.count({
      where: { userId: user.id },
    }),
    prisma.review.count({
      where: { userId: user.id },
    }),
  ]);

  return (
    <ProfileWorkspace
      initialUser={user}
      stats={{ bookingsCount, joinedMatchesCount, reviewsCount }}
    />
  );
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[70vh] items-center justify-center p-6">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-700 shadow-sm">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
            Đang tải hồ sơ cá nhân...
          </div>
        </div>
      }
    >
      <ProfileLoader />
    </Suspense>
  );
}
