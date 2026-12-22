-- Stage 1: settings table, the day's FX rate in integer micro-units, and the
-- currency each person sees (JMD for locals, USD for everyone else).

ALTER TABLE "User" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD';
UPDATE "User" SET "currency" = 'JMD' WHERE "travelerType" = 'LOCAL';

CREATE TABLE "FxRate" (
    "id" TEXT NOT NULL,
    "base" TEXT NOT NULL,
    "quote" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "rateMicro" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FxRate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FxRate_base_quote_day_key" ON "FxRate"("base", "quote", "day");

-- Keep the last cached rate as that day's row.
INSERT INTO "FxRate" ("id", "base", "quote", "day", "rateMicro", "source", "fetchedAt")
SELECT 'fx_' || md5(random()::text), 'USD', 'JMD',
       to_char(("fetchedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Jamaica', 'YYYY-MM-DD'),
       round("rate" * 1000000)::int, "source", "fetchedAt"
FROM "ExchangeRate" WHERE "id" = 'USD_JMD';

DROP TABLE "ExchangeRate";

CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT NOT NULL,
    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- Seed values (lib/settings.ts DEFAULTS, via scripts/settings-sql.ts).
-- Existing rows are left alone.
INSERT INTO "Setting" ("key", "value", "updatedAt", "updatedBy") VALUES ('fees', '{"etaFeeBps":500,"transportFeeBps":0,"tipFeeBps":0,"topUpFeePaidBy":"customer","topUpFeeLabel":"Card processing","topUpFeeBps":375,"topUpFeeFixedCents":0}'::jsonb, CURRENT_TIMESTAMP, 'seed') ON CONFLICT ("key") DO NOTHING;
INSERT INTO "Setting" ("key", "value", "updatedAt", "updatedBy") VALUES ('wallet', '{"currency":"USD","minTopUpCents":1000,"quickTopUpCents":[10000,25000,50000],"maxBalanceCents":200000,"maxTopUpsPerDayCents":200000,"leftoverRefundAt":"23:59","require3ds":true,"minPaymentCents":100,"maxPaymentCents":100000,"tipPercents":[0,10,15,20],"qrRotateSeconds":30,"qrValidSeconds":60,"newCardRefundHoldHours":24}'::jsonb, CURRENT_TIMESTAMP, 'seed') ON CONFLICT ("key") DO NOTHING;
INSERT INTO "Setting" ("key", "value", "updatedAt", "updatedBy") VALUES ('points', '{"perUsd":2,"pendingDays":3,"expireAfterInactiveMonths":12,"valueUsdCents":2,"maxPerPayment":2000,"maxPerDay":5000,"minRewardCost":50,"minGiveBack":10,"tiers":[{"key":"VISITOR","name":"Visitor","lifetime":0},{"key":"EXPLORER","name":"Explorer","lifetime":500},{"key":"INSIDER","name":"Insider","lifetime":2000},{"key":"YAADIE","name":"Yaadie","lifetime":6000}],"boostMultiplier":2,"quietHoursMaxPerDay":4,"rainyDayWithinHours":3,"birthdayMinTier":"EXPLORER"}'::jsonb, CURRENT_TIMESTAMP, 'seed') ON CONFLICT ("key") DO NOTHING;
INSERT INTO "Setting" ("key", "value", "updatedAt", "updatedBy") VALUES ('payouts', '{"holdDays":7,"payoutWeekday":1,"minimumJmdCents":200000}'::jsonb, CURRENT_TIMESTAMP, 'seed') ON CONFLICT ("key") DO NOTHING;
INSERT INTO "Setting" ("key", "value", "updatedAt", "updatedBy") VALUES ('referrals', '{"friendBonus":200,"inviterBonus":300,"qualifySpendCents":1000,"qualifyWithinDays":90,"maxPerInviterPerYear":25,"lateCodeWithinDays":7,"linkRememberedDays":30,"reviewIfMoreThanPerWeek":5,"expiryWarningDays":7}'::jsonb, CURRENT_TIMESTAMP, 'seed') ON CONFLICT ("key") DO NOTHING;
INSERT INTO "Setting" ("key", "value", "updatedAt", "updatedBy") VALUES ('bookings', '{"vendorReplyHours":2,"vendorReplyMinBeforeStartHours":1,"vendorReplyReminderMinutes":30,"minAheadHours":2,"defaultCancellationRule":"STANDARD","depositAfterNoShows":2,"noShowWindowDays":90,"pauseAfterVendorCancellations":5,"vendorCancellationWindowDays":30,"topUpAfterAcceptHours":1,"lateNoShowAfterMinutes":30,"problemReportDays":7,"reminderBeforeHours":[24,2],"defaultPartyMax":8}'::jsonb, CURRENT_TIMESTAMP, 'seed') ON CONFLICT ("key") DO NOTHING;
INSERT INTO "Setting" ("key", "value", "updatedAt", "updatedBy") VALUES ('trips', '{"crewMax":20,"splitShareDueHours":2,"splitShareMinBeforeStartHours":1,"tableSplitCoverMinutes":20,"stillHereAt":"18:00","maxDays":30,"maxMonthsAhead":6}'::jsonb, CURRENT_TIMESTAMP, 'seed') ON CONFLICT ("key") DO NOTHING;
INSERT INTO "Setting" ("key", "value", "updatedAt", "updatedBy") VALUES ('tickets', '{"holdMinutes":10,"perAccountPerEvent":1,"bigChangeRefundDays":7,"liveQrShownHoursBefore":24,"defaultQrMode":"FIXED","suggestLiveOverTickets":500,"earlyPromoterPayoutMaxBps":5000,"waitlistOfferMinutes":15,"transferUntilHoursBefore":2,"liveQrRotateSeconds":30,"liveQrValidSeconds":60}'::jsonb, CURRENT_TIMESTAMP, 'seed') ON CONFLICT ("key") DO NOTHING;
INSERT INTO "Setting" ("key", "value", "updatedAt", "updatedBy") VALUES ('accounts', '{"sessionDays":90,"closedWipeDays":30,"idPromptSnoozeDays":30,"emailCodeMinutes":10,"emailCodeMaxTries":5,"emailCodeLockMinutes":15,"smsWhatsappFallbackSeconds":30,"maxSignedInPhones":10,"dataExportHours":48}'::jsonb, CURRENT_TIMESTAMP, 'seed') ON CONFLICT ("key") DO NOTHING;
INSERT INTO "Setting" ("key", "value", "updatedAt", "updatedBy") VALUES ('business', '{"approvalDays":7,"vendorRefundDays":30,"secondAdminRefundOverUsdCents":50000,"bankChangePayoutHoldDays":3,"negativeBalanceContactDays":30,"removedPayoutAfterDays":30,"queueTargets":{"APPLICATION":{"days":7},"CONTENT":{"workingDays":1},"BOOKING_PAYMENT":{"sameDay":true},"FRAUD":{"sameDay":true},"REFERRAL":{"workingDays":2},"REPORT":{"workingDays":1}}}'::jsonb, CURRENT_TIMESTAMP, 'seed') ON CONFLICT ("key") DO NOTHING;
