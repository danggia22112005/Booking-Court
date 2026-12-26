import { connection } from "next/server";
import { Suspense } from "react";
import { AuthLoginForm } from "@/components/auth-login-form";

async function LoginLoader({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  await connection();
  const { next } = await searchParams;
  return <AuthLoginForm nextPath={next} />;
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[70vh] items-center justify-center p-6 text-sm text-slate-600">
          Đang tải trang đăng nhập...
        </div>
      }
    >
      <LoginLoader searchParams={searchParams} />
    </Suspense>
  );
}
