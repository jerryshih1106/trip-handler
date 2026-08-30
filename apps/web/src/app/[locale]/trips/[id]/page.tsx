import { TripView } from "@/components/trip-view";

export default async function TripPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  return <TripView tripId={id} locale={locale} />;
}
