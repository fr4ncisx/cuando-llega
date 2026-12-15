import { DeveloperPortalClient } from "../DeveloperPortalClient";

export const dynamic = "force-dynamic";

export default function DeveloperDocsPage() {
  return <DeveloperPortalClient mode="docs" />;
}
