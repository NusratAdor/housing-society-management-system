// server/services/serviceRateService.js
//
// Guest house rate: read by the public Services pages, changed by an admin.
// Until an admin saves a rate, the rate members already see (৳200/night) is
// used, so nothing changes on deploy.

import ServiceRate, { SERVICE_RATE_LIMITS } from "../models/ServiceRate.js";
import { writeAuditLog } from "./auditService.js";
import { runInTransactionWithRetry } from "../utils/transactionRetry.js";
import { httpError } from "../utils/httpError.js";

export const DEFAULT_GUEST_HOUSE_RATE = 200;

export const getGuestHouseRate = async () => {
  const doc = await ServiceRate.findOne({ service: "guest-house" }).lean();
  return {
    amount: doc ? doc.amount : DEFAULT_GUEST_HOUSE_RATE,
    updatedAt: doc?.updatedAt ?? null,
  };
};

// Whole taka only, within limits. Accepts 300 or "300"; rejects 2.5, "", -1.
export const parseRateAmount = (value) => {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (
    typeof n !== "number" ||
    !Number.isInteger(n) ||
    n < SERVICE_RATE_LIMITS.min ||
    n > SERVICE_RATE_LIMITS.max
  ) {
    throw httpError(
      400,
      `Rate must be a whole number from ${SERVICE_RATE_LIMITS.min} to ${SERVICE_RATE_LIMITS.max}`,
    );
  }
  return n;
};

// Change + audit in one transaction: if the audit cannot be written, the
// rate is not changed either.
export const setGuestHouseRate = async ({ amount, performedBy }) => {
  const newAmount = parseRateAmount(amount);

  return runInTransactionWithRetry(async (session) => {
    const before = await ServiceRate.findOne({ service: "guest-house" }).session(session).lean();
    const oldAmount = before ? before.amount : DEFAULT_GUEST_HOUSE_RATE;

    if (oldAmount === newAmount) {
      return { amount: newAmount, changed: false };
    }

    const doc = await ServiceRate.findOneAndUpdate(
      { service: "guest-house" },
      { $set: { amount: newAmount, updatedBy: performedBy } },
      { upsert: true, new: true, runValidators: true, session },
    );

    await writeAuditLog({
      action: "SERVICE_RATE_CHANGED",
      performedBy,
      targetId: doc._id,
      description: `Guest house rate changed from ৳${oldAmount} to ৳${newAmount} per night`,
      before: { amount: oldAmount },
      after: { amount: newAmount },
      session,
      required: true,
    });

    return { amount: newAmount, changed: true };
  });
};
