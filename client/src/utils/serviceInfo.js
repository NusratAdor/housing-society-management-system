// Data for the Services pages. Display text (titles, descriptions, issue
// labels) lives in i18n/locales/<lng>/services.json → utility.<type>.
//
// issueTypes[].value is what is SAVED with the request (admins read it), so
// it stays in English and must not be translated or renamed; .key only
// picks the label shown in the member's language.

// Shown to members only. Billing is handled by the office.
export const GUEST_HOUSE_RATE = 200; // BDT per night

export const UTILITY_SERVICES = {
  water: {
    issueTypes: [
      { key: "supply", value: "Water supply issue" },
      { key: "leakage", value: "Leakage" },
      { key: "pipeline", value: "Pipeline / plumbing issue" },
      { key: "other", value: "Other" },
    ],
  },
  electrical: {
    issueTypes: [
      { key: "fault", value: "Electrical fault" },
      { key: "lighting", value: "Lighting issue" },
      { key: "switchSocket", value: "Switch / socket issue" },
      { key: "other", value: "Other" },
    ],
  },
};
