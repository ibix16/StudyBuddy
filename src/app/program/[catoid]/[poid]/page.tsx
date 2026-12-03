import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Workspace } from "@/components/Workspace";
import { services } from "@/lib/server/services";

type Props = PageProps<"/program/[catoid]/[poid]">;

export default function ProgramPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<p className="mx-auto w-full max-w-6xl px-4 py-8 text-neutral-500">Loading program...</p>}>
      <ProgramWorkspace params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ProgramWorkspace({ params, searchParams }: Props) {
  await connection();
  const [{ catoid, poid }, { tab }] = await Promise.all([params, searchParams]);
  const bundle = await services().importer.programBundle(Number(catoid), Number(poid));
  if (!bundle) notFound();
  return <Workspace bundle={bundle} initialTab={typeof tab === "string" ? tab : undefined} />;
}
