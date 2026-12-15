import { AdminLoginForm } from "./AdminLoginForm";

export const dynamic = "force-dynamic";

export default function AdminLoginPage() {
  const isDevMode = process.env.APP_ENV === "development";
  return <AdminLoginForm isDevMode={isDevMode} />;
}
