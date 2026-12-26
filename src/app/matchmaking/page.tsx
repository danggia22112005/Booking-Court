import { CourtStatus, MatchRequestStatus, UserRole } from "@prisma/client";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  type DemoPlayerOption,
  MatchmakingWorkspace,
} from "@/components/matchmaking-workspace";
import { getCurrentSessionUser } from "@/lib/auth";
import { getTodayVietnamDateString } from "@/lib/gemini-tools";
import { prisma } from "@/lib/prisma";

function getTomorrowVietnamDateString(): string {
  const todayStr = getTodayVietnamDateString();
  const date = new Date(`${todayStr}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Trang Tìm vãng lai AI (Luồng AI #1) tách riêng tại /matchmaking.
 */
async function MatchmakingDataLoader() {
  await connection();

  const [sessionUser, playersRaw, openMatchCount, activeCourtCount] = await Promise.all([
    getCurrentSessionUser(),
    prisma.user.findMany({
      where: { role: UserRole.PLAYER },
      orderBy: [{ skillLevel: "asc" }, { fullName: "asc" }],
      select: {
        id: true,
        fullName: true,
        preferredSport: true,
        skillLevel: true,
        preferredDistrict: true,
        reliabilityScore: true,
      },
    }),
    prisma.matchRequest.count({
      where: { status: MatchRequestStatus.OPEN },
    }),
    prisma.court.count({
      where: { status: CourtStatus.ACTIVE },
    }),
  ]);

  const players: DemoPlayerOption[] = playersRaw.map((player) => ({
    id: player.id,
    fullName: player.fullName,
    preferredSport: player.preferredSport,
    skillLevel: Number(player.skillLevel),
    preferredDistrict: player.preferredDistrict,
    reliabilityScore: player.reliabilityScore,
  }));

  return (
    <MatchmakingWorkspace
      players={players}
      initialUserId={sessionUser?.role === "PLAYER" ? sessionUser.id : undefined}
      defaultDate={getTomorrowVietnamDateString()}
      stats={{
        openMatchCount,
        activeCourtCount,
        playerCount: players.length,
      }}
    />
  );
}

export default function MatchmakingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[70vh] items-center justify-center bg-slate-50 p-6">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-700 shadow-sm">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
            Đang tải dữ liệu sân và kèo vãng lai từ Neon...
          </div>
        </div>
      }
    >
      <MatchmakingDataLoader />
    </Suspense>
  );
}
