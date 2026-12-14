import type { BackendSyncGateway } from "./BackendSyncGateway";
import type { SyncBootstrapItem, SyncEntityType } from "./syncTypes";

export async function getCompleteBootstrap(
  remote: Pick<BackendSyncGateway, "getBootstrapPage">,
  entityType: SyncEntityType,
): Promise<SyncBootstrapItem[]> {
  const items: SyncBootstrapItem[] = [];
  let afterId: string | null = null;

  while (true) {
    const page = await remote.getBootstrapPage(entityType, afterId);
    items.push(...page.items);

    if (!page.hasMore) {
      return items;
    }

    if (!page.nextAfterId || page.nextAfterId === afterId) {
      throw new Error("Backend returned an invalid bootstrap cursor.");
    }

    afterId = page.nextAfterId;
  }
}
