// server/services/memberSeatImportService.js
//
// Business logic for importing MemberSeat records from CSV.
//
// Responsibilities:
//   - Normalize CSV values.
//   - Validate every row.
//   - Detect duplicate membership numbers inside the CSV.
//   - Normalize phone numbers.
//   - Protect claimed seats.
//   - Protect retired seats.
//   - Perform one database lookup instead of one query per row.
//   - Bulk create/update unclaimed seats.
//
// The controller should NOT contain this business logic.
//
// Important rules:
//
//   UNCLAIMED + NOT RETIRED
//       → may be created or synchronized from CSV
//
//   CLAIMED
//       → never overwritten
//
//   RETIRED
//       → never resurrected
//
// MemberSeat is an eligibility/provisioning record,
// not the member profile itself.

import MemberSeat from "../models/MemberSeat.js";
import {
  normalizePhone,
  isValidPhone,
} from "../utils/phoneUtils.js";
import {
  getLatestAllowedPaidThroughMonth,
  checkLatestPaidThrough,
} from "../utils/paidThroughMonth.js";
import { getEarliestPaidThroughMonth } from "./feeService.js";
import {
  parseOpeningCredit,
  getOpeningCreditLimit,
  checkOpeningCreditLimit,
} from "./openingCreditService.js";

const PAID_THROUGH_MONTH_REGEX =
  /^\d{4}-(0[1-9]|1[0-2])$/;

const MEMBERSHIP_NO_REGEX = /^\d+$/;

// ─── Helpers ────────────────────────────────────────────────────────────────

const normalizeMembershipNo = (value) => {
  return String(value ?? "").trim();
};

const normalizePaidThroughMonth = (value) => {
  return String(value ?? "").trim();
};

const normalizeHeader = (value) => {
  return String(value ?? "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase();
};

const normalizeRowKeys = (row) => {
  const normalized = {};

  for (const [key, value] of Object.entries(row)) {
    normalized[normalizeHeader(key)] = value;
  }

  return normalized;
};

const validateRow = (
  row,
  line,
  earliestPaidThrough = null,
  latestPaidThrough = getLatestAllowedPaidThroughMonth(),
  creditLimit = null,
) => {
  const errors = [];

  const membershipNo = normalizeMembershipNo(
    row.membershipno,
  );

  const rawPhone = String(row.phone ?? "").trim();

  const paidThroughMonth =
    normalizePaidThroughMonth(row.paidthroughmonth);

  if (!membershipNo) {
    errors.push("Membership number is required");
  } else if (!MEMBERSHIP_NO_REGEX.test(membershipNo)) {
    errors.push(
      "Membership number must contain digits only",
    );
  }

  if (!rawPhone) {
    errors.push("Phone number is required");
  }

  let phone = null;

  if (rawPhone) {
    try {
      phone = normalizePhone(rawPhone);
    } catch {
      phone = null;
    }

    if (!phone || !isValidPhone(phone)) {
      errors.push("Invalid phone number");
    }
  }

  if (!paidThroughMonth) {
    errors.push("paidThroughMonth is required");
  } else if (
    !PAID_THROUGH_MONTH_REGEX.test(paidThroughMonth)
  ) {
    errors.push(
      "paidThroughMonth must be in YYYY-MM format",
    );
  } else if (paidThroughMonth > latestPaidThrough) {
    // Advance paid at the office goes in the openingCredit column instead.
    errors.push(checkLatestPaidThrough(paidThroughMonth, latestPaidThrough));
  } else if (earliestPaidThrough && paidThroughMonth < earliestPaidThrough) {
    errors.push(
      `paidThroughMonth cannot be before ${earliestPaidThrough} (fee history starts the month after)`,
    );
  }

  // Optional column. Empty = 0.
  const credit = parseOpeningCredit(row.openingcredit);
  if (credit.error) {
    errors.push(credit.error);
  } else {
    const limitError = checkOpeningCreditLimit(credit.value, creditLimit);
    if (limitError) errors.push(limitError);
  }

  return {
    line,
    membershipNo,
    phone,
    paidThroughMonth,
    openingCredit: credit.value ?? 0,
    errors,
  };
};


// rows = [
//   { "\uFEFFMembershipNo": "402", "Phone": "01711223344", "PaidThroughMonth": "2026-11" }, // line 2: existing unclaimed -> update
//   { "MembershipNo": "505", "Phone": "+8801811223344", "PaidThroughMonth": "2026-12" }, // line 3: new seat -> insert
//   { "MembershipNo": "101", "Phone": "01911223344", "PaidThroughMonth": "2026-10" }, // line 4: claimed seat -> skip
//   { "MembershipNo": "202", "Phone": "01611223344", "PaidThroughMonth": "2026-09" }, // line 5: retired seat -> skip
// ]


// ─── importMemberSeats ─────────────────────────────────────────────────────

export const importMemberSeats = async ({
  rows,
  performedBy = "SYSTEM",
  session = null,
}) => {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      totalRows: 0,
      created: 0,
      updated: 0,
      skippedClaimed: 0,
      skippedRetired: 0,
      errors: [],
      warnings: [],
      performedBy,
    };
  }

  // ── Step 1: Normalize + validate ALL rows first ─────────────────────────

  const normalizedRows = [];
  const errors = [];
  const earliestPaidThrough = await getEarliestPaidThroughMonth(session);
  // Computed once, so every row of one import is checked against the same
  // month and fee (two reads for the whole file, not per row).
  const latestPaidThrough = getLatestAllowedPaidThroughMonth();
  const creditLimit = await getOpeningCreditLimit(session);

  for (let index = 0; index < rows.length; index += 1) {
    const line = index + 2; // row 1 is the header

    const normalizedInput = normalizeRowKeys(rows[index]);

    const result = validateRow(
      normalizedInput,
      line,
      earliestPaidThrough,
      latestPaidThrough,
      creditLimit,
    );

    if (result.errors.length > 0) {
      errors.push(result);
      continue;
    }

    normalizedRows.push({
      line,
      membershipNo: result.membershipNo,
      phone: result.phone,
      paidThroughMonth: result.paidThroughMonth,
      openingCredit: result.openingCredit,
    });
  }

// normalizedRows = [
//   { line: 2, membershipNo: "402", phone: "+8801711223344", paidThroughMonth: "2026-11" }, // Nusrat Jahan (unclaimed)
//   { line: 3, membershipNo: "505", phone: "+8801811223344", paidThroughMonth: "2026-12" }, // new member (not in DB)
//   { line: 4, membershipNo: "101", phone: "+8801911223344", paidThroughMonth: "2026-10" }, // already claimed
//   { line: 5, membershipNo: "202", phone: "+8801611223344", paidThroughMonth: "2026-09" }, // already retired
// ];


  // Do not partially import a malformed CSV.
  //
  // This is safer for administrative financial data:
  //
  // bad CSV
  //    ↓
  // report every problem
  //    ↓
  // admin fixes CSV
  //    ↓
  // import again
  //
  // instead of silently importing only half the file.
  if (errors.length > 0) {
    return {
      totalRows: rows.length,
      created: 0,
      updated: 0,
      skippedClaimed: 0,
      skippedRetired: 0,
      errors,
      warnings: [],
      performedBy,
    };
  }

  // ── Step 2: Detect duplicate membership numbers inside CSV ──────────────

  const seenMembershipNos = new Set();
  const duplicateErrors = [];

  for (const row of normalizedRows) {
    if (seenMembershipNos.has(row.membershipNo)) {
      duplicateErrors.push({
        line: row.line,
        membershipNo: row.membershipNo,
        errors: [
          "Duplicate membership number in CSV",
        ],
      });
    }

    seenMembershipNos.add(row.membershipNo);
  }

  if (duplicateErrors.length > 0) {
    return {
      totalRows: rows.length,
      created: 0,
      updated: 0,
      skippedClaimed: 0,
      skippedRetired: 0,
      errors: duplicateErrors,
      warnings: [],
      performedBy,
    };
  }

  // ── Step 3: ONE database lookup ─────────────────────────────────────────

  const membershipNumbers = normalizedRows.map(
    (row) => row.membershipNo,
  );
  // membershipNumbers = ["402", "505", "101", "202"]

//   existingSeats = [
//   {
//     _id: "seat_402",
//     membershipNo: "402",
//     registeredPhone: "+8801700000000",
//     paidThroughMonth: "2026-08",
//     isClaimed: false,
//     isRetired: false,
//   },
//   {
//     _id: "seat_101",
//     membershipNo: "101",
//     registeredPhone: "+8801911223344",
//     paidThroughMonth: "2026-10",
//     isClaimed: true,
//     claimedByClerkId: "user_101",
//     isRetired: false,
//   },
//   {
//     _id: "seat_202",
//     membershipNo: "202",
//     registeredPhone: "+8801611223344",
//     paidThroughMonth: "2026-09",
//     isClaimed: false,
//     isRetired: true,
//   },
// ]

   const existingSeats = await MemberSeat.find({
    membershipNo: { $in: membershipNumbers },
  })
    .session(session)
    .lean();

    // Map membershipNo -> existing MemberSeat doc for O(1) lookup inside the row loop.
  const existingMap = new Map(
    existingSeats.map((seat) => [
      seat.membershipNo,
      seat,
    ]),
  );


//   existingMap = Map(3) {
//   "402" => {
//     _id: ObjectId("674f00000000000000000402"),
//     membershipNo: "402",
//     registeredPhone: "+8801700000000",
//     paidThroughMonth: "2026-08",
//     isClaimed: false,
//     isRetired: false
//   },
//   "101" => {
//     _id: ObjectId("674f00000000000000000101"),
//     membershipNo: "101",
//     registeredPhone: "+8801911223344",
//     paidThroughMonth: "2026-10",
//     isClaimed: true,
//     claimedByClerkId: "user_101",
//     isRetired: false
//   },
//   "202" => {
//     _id: ObjectId("674f00000000000000000202"),
//     membershipNo: "202",
//     registeredPhone: "+8801611223344",
//     paidThroughMonth: "2026-09",
//     isClaimed: false,
//     isRetired: true
//   }
// }



  // ── Step 4: Build database operations ───────────────────────────────────

 
  // Accumulates MongoDB bulkWrite ops (insertOne for new seats, updateOne for unclaimed).
  const operations = [];


 // After completing loop the operations variable will be -
//   operations = [
//   {
//     updateOne: {
//       filter: {
//         _id: ObjectId("674f00000000000000000402"),
//         isClaimed: false,
//         isRetired: false,
//       },
//       update: {
//         $set: {
//           registeredPhone: "+8801711223344",
//           paidThroughMonth: "2026-11",
//         },
//       },
//     },
//   },
//   {
//     insertOne: {
//       document: {
//         membershipNo: "505",
//         registeredPhone: "+8801811223344",
//         paidThroughMonth: "2026-12",
//         isClaimed: false,
//         claimedByClerkId: null,
//         claimedAt: null,
//         joinDate: null,
//         isRetired: false,
//         retiredAt: null,
//       },
//     },
//   },
// ];

  let created = 0;
  let updated = 0;
  let skippedClaimed = 0;
  let skippedRetired = 0;

// After completing loop the created, updated, skippedClaimed, skippedRetired variables will be -
// created = 1;
// updated = 1;
// skippedClaimed = 1;
// skippedRetired = 1;



  // After completing loop the warnings variable will be -
  //   warnings = [
  //   {
  //     line: 4,
  //     membershipNo: "101",
  //     message: "Claimed seat was skipped and not modified",
  //   },
  //   {
  //     line: 5,
  //     membershipNo: "202",
  //     message: "Retired seat was skipped and not modified",
  //   },
  // ];

  // Collects non-fatal notices for rows skipped because the seat is claimed or retired.
  const warnings = [];


  for (const row of normalizedRows) {
    // Undefined if membershipNo is brand new; otherwise the lean MemberSeat document.
    const existing = existingMap.get(
      row.membershipNo,
    );

    // Claimed seats are historical identity records and must never be overwritten.
    if (existing?.isClaimed) {
      skippedClaimed += 1;

      warnings.push({
        line: row.line,
        membershipNo: row.membershipNo,
        message:
          "Claimed seat was skipped and not modified",
      });

      continue;
    }

    // Retired seats are permanently closed and can never be resurrected by CSV import.
    if (existing?.isRetired) {
      skippedRetired += 1;

      warnings.push({
        line: row.line,
        membershipNo: row.membershipNo,
        message:
          "Retired seat was skipped and not modified",
      });

      continue;
    }

    // Brand-new membershipNo: queue a fresh unclaimed, non-retired seat document.
    if (!existing) {
      operations.push({
        insertOne: {
          document: {
            membershipNo: row.membershipNo,
            registeredPhone: row.phone,
            paidThroughMonth:
              row.paidThroughMonth,
            openingCredit: row.openingCredit,
            isClaimed: false,
            claimedByClerkId: null,
            claimedAt: null,
            joinDate: null,
            isRetired: false,
            retiredAt: null,
          },
        },
      });

      created += 1;
      continue;
    }

    // Existing but still unclaimed:
    // atomically sync phone, paidThroughMonth and openingCredit.
    operations.push({
      updateOne: {
        filter: {
          _id: existing._id,
          isClaimed: false,
          isRetired: false,
        },
        update: {
          $set: {
            registeredPhone: row.phone,
            paidThroughMonth:
              row.paidThroughMonth,
            openingCredit: row.openingCredit,
          },
        },
      },
    });

    updated += 1;
  }

  // ── Step 5: One bulk database write ─────────────────────────────────────
  if (operations.length > 0) {
    await MemberSeat.bulkWrite(operations, {
      ordered: false,
      ...(session ? { session } : {}),
    });
  }

  return {
    totalRows: rows.length,
    created,
    updated,
    skippedClaimed,
    skippedRetired,
    errors: [],
    warnings,
    performedBy,
  };
};


// {
//   totalRows: 4,
//   created: 1,
//   updated: 1,
//   skippedClaimed: 1,
//   skippedRetired: 1,
//   errors: [],
//   warnings: [
//     { line: 4, membershipNo: "101", message: "Claimed seat was skipped and not modified" },
//     { line: 5, membershipNo: "202", message: "Retired seat was skipped and not modified" },
//   ],
//   performedBy: "admin_user_01",
// }