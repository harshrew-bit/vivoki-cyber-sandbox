import { AttemptWorkspaceShell } from "@/components/attempt/AttemptWorkspaceShell";

interface AttemptPageProps {
  params: Promise<{ attemptId: string }>;
}

export default async function AttemptPage({ params }: AttemptPageProps) {
  const { attemptId } = await params;
  return <AttemptWorkspaceShell attemptId={attemptId} />;
}
