import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DevPreviewClient } from "@/app/dev-preview/DevPreviewClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dev Preview | Miyagi",
  description:
    "Pratinjau lokal komponen Warm Pop-Ink, persona Miyagi Shiori, dan kontrol sakuga-vfx tanpa koneksi Supabase live.",
};

export default function DevPreviewPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return <DevPreviewClient />;
}
