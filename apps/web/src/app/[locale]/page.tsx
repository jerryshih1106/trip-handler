import { setRequestLocale } from "next-intl/server";
import { getTranslations } from "next-intl/server";
import { TripForm } from "@/components/trip-form";

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("app");

  return (
    <main className="container">
      <h1>{t("name")}</h1>
      <p style={{ color: "var(--muted)" }}>{t("tagline")}</p>
      <TripForm locale={locale} />
    </main>
  );
}
