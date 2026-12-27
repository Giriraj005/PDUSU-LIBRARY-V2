import PackageDetail from "./package-detail";

export default async function PackageDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PackageDetail packageId={id} />;
}
