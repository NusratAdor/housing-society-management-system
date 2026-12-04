// client/src/utils/ruleCategories.js
//
// Rules & regulations sections. Keys are stored data (server
// models/CommitteeDocument.js RULE_CATEGORIES) and never change; the public
// site shows translated labels (about.json -> rules.categories.<key>), the
// admin panel shows ADMIN_LABELS (admin is English-only).

export const RULE_CATEGORIES = ["general", "membership", "executiveCommittee", "adviser"];

export const RULE_CATEGORY_ADMIN_LABELS = {
  general: "Society constitution & bye-laws",
  membership: "Membership rules",
  executiveCommittee: "Executive Committee",
  adviser: "Advisory Committee",
};

// Committee page category -> rules section shown at the bottom of that page.
export const COMMITTEE_RULE_CATEGORY = {
  executiveCommittee: "executiveCommittee",
  adviser: "adviser",
};
