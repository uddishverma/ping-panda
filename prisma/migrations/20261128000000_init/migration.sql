CREATE TABLE "Record" ("id" TEXT PRIMARY KEY, "tenant" TEXT NOT NULL, "kind" TEXT NOT NULL, "payload" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "Record_tenant_kind_createdAt_idx" ON "Record"("tenant", "kind", "createdAt");
