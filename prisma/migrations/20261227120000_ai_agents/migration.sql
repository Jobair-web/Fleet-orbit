-- EJP-14 AI agents: persistent daily quota counters + run audit metadata.
-- Metadata only; no prompts, outputs or personal data are stored.

-- CreateTable
CREATE TABLE "AgentRun" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "agentName" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "provider" TEXT,
    "model" TEXT,
    "status" TEXT NOT NULL,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentDailyCounter" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentDailyCounter_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgentRun_actorId_createdAt_idx" ON "AgentRun"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentRun_agentName_createdAt_idx" ON "AgentRun"("agentName", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgentDailyCounter_scope_day_key" ON "AgentDailyCounter"("scope", "day");

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
