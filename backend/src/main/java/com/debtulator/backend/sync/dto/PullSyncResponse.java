package com.debtulator.backend.sync.dto;

import java.util.List;

public record PullSyncResponse(
        List<SyncChangeResponse> changes,
        String nextCursor,
        boolean hasMore
) {
    // Older mobile builds hide payments if this JSON property is absent.
    public boolean isPaymentsEnabled() {
        return true;
    }
}

