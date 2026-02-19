-- CreateTable
CREATE TABLE "Group" (
    "id" TEXT NOT NULL,
    "kindType" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "parentId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Group_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Service" (
    "id" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "namespace" TEXT NOT NULL DEFAULT 'default',
    "description" TEXT,
    "ownerTeamId" TEXT NOT NULL,
    "ownerGroupId" TEXT,
    "systemRef" TEXT,
    "repoRef" TEXT,
    "lifecycle" TEXT,
    "language" TEXT,
    "serviceMetadata" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scan" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "serviceDisplayName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "teamIdAtScan" TEXT,
    "groupIdAtScan" TEXT,
    "isActiveAtScan" BOOLEAN NOT NULL DEFAULT true,
    "globalScore" INTEGER NOT NULL,
    "pillarScores" JSONB NOT NULL,
    "readinessStatus" TEXT NOT NULL,
    "coreCount" INTEGER,
    "circuitCount" INTEGER,
    "riskLevel" TEXT,
    "isClosestWin" BOOLEAN NOT NULL DEFAULT false,
    "failingRequiredCount" INTEGER NOT NULL DEFAULT 0,
    "data" JSONB NOT NULL,

    CONSTRAINT "Scan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceState" (
    "serviceId" TEXT NOT NULL,
    "readinessStatus" TEXT NOT NULL,
    "pillarReadiness" JSONB NOT NULL,
    "pillarScores" JSONB NOT NULL,
    "globalScore" INTEGER NOT NULL DEFAULT 0,
    "signalCoveragePct" INTEGER NOT NULL DEFAULT 0,
    "blockedRulepackIds" JSONB NOT NULL DEFAULT '[]',
    "coreCount" INTEGER NOT NULL DEFAULT 0,
    "circuitCount" INTEGER NOT NULL DEFAULT 0,
    "riskLevel" TEXT NOT NULL DEFAULT 'NOMINAL',
    "isClosestWin" BOOLEAN NOT NULL DEFAULT false,
    "failingRequiredCount" INTEGER NOT NULL DEFAULT 0,
    "lastEvaluatedAt" TIMESTAMP(3) NOT NULL,
    "latestScanId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "groupId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceState_pkey" PRIMARY KEY ("serviceId")
);

-- CreateIndex
CREATE INDEX "Group_kindType_isActive_idx" ON "Group"("kindType", "isActive");

-- CreateIndex
CREATE INDEX "Group_parentId_idx" ON "Group"("parentId");

-- CreateIndex
CREATE INDEX "Service_ownerTeamId_idx" ON "Service"("ownerTeamId");

-- CreateIndex
CREATE INDEX "Service_ownerGroupId_idx" ON "Service"("ownerGroupId");

-- CreateIndex
CREATE INDEX "Service_isActive_idx" ON "Service"("isActive");

-- CreateIndex
CREATE INDEX "Service_lifecycle_idx" ON "Service"("lifecycle");

-- CreateIndex
CREATE INDEX "Service_ownerTeamId_isActive_idx" ON "Service"("ownerTeamId", "isActive");

-- CreateIndex
CREATE INDEX "Service_ownerGroupId_isActive_idx" ON "Service"("ownerGroupId", "isActive");

-- CreateIndex
CREATE INDEX "Scan_serviceId_createdAt_idx" ON "Scan"("serviceId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Scan_teamIdAtScan_createdAt_idx" ON "Scan"("teamIdAtScan", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Scan_createdAt_idx" ON "Scan"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "ServiceState_readinessStatus_idx" ON "ServiceState"("readinessStatus");

-- CreateIndex
CREATE INDEX "ServiceState_riskLevel_idx" ON "ServiceState"("riskLevel");

-- CreateIndex
CREATE INDEX "ServiceState_teamId_lastEvaluatedAt_idx" ON "ServiceState"("teamId", "lastEvaluatedAt" DESC);

-- CreateIndex
CREATE INDEX "ServiceState_groupId_idx" ON "ServiceState"("groupId");

-- CreateIndex
CREATE INDEX "ServiceState_lastEvaluatedAt_idx" ON "ServiceState"("lastEvaluatedAt");

-- CreateIndex
CREATE INDEX "ServiceState_teamId_readinessStatus_idx" ON "ServiceState"("teamId", "readinessStatus");

-- AddForeignKey
ALTER TABLE "Scan" ADD CONSTRAINT "Scan_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
