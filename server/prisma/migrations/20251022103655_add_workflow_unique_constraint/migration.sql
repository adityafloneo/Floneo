/*
  Warnings:

  - You are about to drop the column `steps` on the `Workflow` table. All the data in the column will be lost.
  - You are about to drop the `Project` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `backup_notifications_20250916` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `backup_users_20250916` table. If the table is not empty, all the data it contains will be lost.
  - A unique constraint covering the columns `[appId,elementId]` on the table `Workflow` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `edges` to the `Workflow` table without a default value. This is not possible if the table is not empty.
  - Added the required column `nodes` to the `Workflow` table without a default value. This is not possible if the table is not empty.
  - Added the required column `updatedAt` to the `Workflow` table without a default value. This is not possible if the table is not empty.

*/
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "public"."ElementType" ADD VALUE 'ICON_MINIMIZE';
ALTER TYPE "public"."ElementType" ADD VALUE 'ICON_MAXIMIZE';
ALTER TYPE "public"."ElementType" ADD VALUE 'ICON_CLOSE';
ALTER TYPE "public"."ElementType" ADD VALUE 'ICON_SETTINGS';
ALTER TYPE "public"."ElementType" ADD VALUE 'ICON_REFRESH';
ALTER TYPE "public"."ElementType" ADD VALUE 'ICON_INFO';
ALTER TYPE "public"."ElementType" ADD VALUE 'ICON_HELP';
ALTER TYPE "public"."ElementType" ADD VALUE 'ICON_SEARCH';

-- DropForeignKey
ALTER TABLE "public"."Project" DROP CONSTRAINT "Project_ownerId_fkey";

-- DropForeignKey
ALTER TABLE "public"."Workflow" DROP CONSTRAINT "Workflow_appId_fkey";

-- AlterTable
ALTER TABLE "public"."App" ADD COLUMN     "archived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isPublished" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "publishedVersion" TEXT;

-- AlterTable
ALTER TABLE "public"."Canvas" ADD COLUMN     "canvasState" JSONB;

-- AlterTable
ALTER TABLE "public"."MediaFile" ADD COLUMN     "dropPosition" JSONB,
ADD COLUMN     "elementId" TEXT,
ADD COLUMN     "path" TEXT,
ADD COLUMN     "validationResult" JSONB,
ADD COLUMN     "workflowId" INTEGER;

-- AlterTable
ALTER TABLE "public"."Workflow" DROP COLUMN "steps",
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "edges" JSONB NOT NULL,
ADD COLUMN     "elementId" TEXT,
ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "nodes" JSONB NOT NULL,
ADD COLUMN     "pageId" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL;

-- DropTable
DROP TABLE "public"."Project";

-- DropTable
DROP TABLE "public"."backup_notifications_20250916";

-- DropTable
DROP TABLE "public"."backup_users_20250916";

-- CreateTable
CREATE TABLE "public"."UserTable" (
    "id" SERIAL NOT NULL,
    "appId" INTEGER NOT NULL,
    "tableName" TEXT NOT NULL,
    "columns" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserTable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."QueryPerformance" (
    "id" SERIAL NOT NULL,
    "appId" INTEGER NOT NULL,
    "tableName" TEXT NOT NULL,
    "queryType" TEXT NOT NULL,
    "executionTimeMs" INTEGER NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QueryPerformance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."AppPublication" (
    "id" SERIAL NOT NULL,
    "appId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "canvasSnapshot" TEXT,
    "publishedBy" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppPublication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserTable_appId_idx" ON "public"."UserTable"("appId");

-- CreateIndex
CREATE INDEX "UserTable_tableName_idx" ON "public"."UserTable"("tableName");

-- CreateIndex
CREATE UNIQUE INDEX "UserTable_appId_tableName_key" ON "public"."UserTable"("appId", "tableName");

-- CreateIndex
CREATE INDEX "QueryPerformance_appId_idx" ON "public"."QueryPerformance"("appId");

-- CreateIndex
CREATE INDEX "QueryPerformance_tableName_idx" ON "public"."QueryPerformance"("tableName");

-- CreateIndex
CREATE INDEX "QueryPerformance_queryType_idx" ON "public"."QueryPerformance"("queryType");

-- CreateIndex
CREATE INDEX "QueryPerformance_createdAt_idx" ON "public"."QueryPerformance"("createdAt");

-- CreateIndex
CREATE INDEX "AppPublication_appId_idx" ON "public"."AppPublication"("appId");

-- CreateIndex
CREATE INDEX "AppPublication_isPublic_idx" ON "public"."AppPublication"("isPublic");

-- CreateIndex
CREATE INDEX "AppPublication_publishedAt_idx" ON "public"."AppPublication"("publishedAt");

-- CreateIndex
CREATE INDEX "AppPublication_publishedBy_idx" ON "public"."AppPublication"("publishedBy");

-- CreateIndex
CREATE UNIQUE INDEX "AppPublication_appId_version_key" ON "public"."AppPublication"("appId", "version");

-- CreateIndex
CREATE INDEX "App_isPublished_idx" ON "public"."App"("isPublished");

-- CreateIndex
CREATE INDEX "MediaFile_elementId_idx" ON "public"."MediaFile"("elementId");

-- CreateIndex
CREATE INDEX "MediaFile_workflowId_idx" ON "public"."MediaFile"("workflowId");

-- CreateIndex
CREATE INDEX "Workflow_appId_idx" ON "public"."Workflow"("appId");

-- CreateIndex
CREATE INDEX "Workflow_pageId_idx" ON "public"."Workflow"("pageId");

-- CreateIndex
CREATE INDEX "Workflow_elementId_idx" ON "public"."Workflow"("elementId");

-- CreateIndex
CREATE UNIQUE INDEX "Workflow_appId_elementId_key" ON "public"."Workflow"("appId", "elementId");

-- AddForeignKey
ALTER TABLE "public"."Workflow" ADD CONSTRAINT "Workflow_appId_fkey" FOREIGN KEY ("appId") REFERENCES "public"."App"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."UserTable" ADD CONSTRAINT "UserTable_appId_fkey" FOREIGN KEY ("appId") REFERENCES "public"."App"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."QueryPerformance" ADD CONSTRAINT "QueryPerformance_appId_fkey" FOREIGN KEY ("appId") REFERENCES "public"."App"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AppPublication" ADD CONSTRAINT "AppPublication_appId_fkey" FOREIGN KEY ("appId") REFERENCES "public"."App"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AppPublication" ADD CONSTRAINT "AppPublication_publishedBy_fkey" FOREIGN KEY ("publishedBy") REFERENCES "public"."User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
