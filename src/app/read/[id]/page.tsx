import { EpubReader } from "@/components/reader/EpubReader";

export default async function ReadBookPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <EpubReader bookId={id} />;
}
