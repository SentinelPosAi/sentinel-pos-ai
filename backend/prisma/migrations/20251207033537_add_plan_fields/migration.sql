-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "canUseAiSummaries" BOOLEAN DEFAULT false,
ADD COLUMN     "canUseAnalyze" BOOLEAN DEFAULT false,
ADD COLUMN     "canUseKnowledgeBase" BOOLEAN DEFAULT false,
ADD COLUMN     "canUseReports" BOOLEAN DEFAULT false,
ADD COLUMN     "canUseTwelveLabs" BOOLEAN DEFAULT false,
ADD COLUMN     "canUseWhatsAppAlerts" BOOLEAN DEFAULT false,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "maxCameraPerLocation" INTEGER,
ADD COLUMN     "maxCamerasPerLocation" INTEGER,
ADD COLUMN     "maxLocations" INTEGER,
ADD COLUMN     "maxRegistersPerLocation" INTEGER,
ADD COLUMN     "maxUsers" INTEGER,
ADD COLUMN     "monthlyAnalyzeLimit" INTEGER,
ADD COLUMN     "monthlyTwelveLabsMinutes" INTEGER;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "endsAt" TIMESTAMP(3),
ADD COLUMN     "startsAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;
