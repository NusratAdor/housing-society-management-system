// client/src/pages/admin/ManagePayments.jsx
// Shell component — tab router only. No data fetching here.
//
// CHANGE (this pass): added a "Verified Payments" tab — this is now the
// primary actionable queue (gateway-confirmed, awaiting admin
// confirmation). Its badge count, not Pending's, is the one that matters
// day-to-day, since a payment only needs admin attention once it's
// Verified.

import React, { useState } from "react";
import { useSearchParams } from "react-router-dom";
import PendingPayments  from "./tabs/PendingPayments";
import VerifiedPayments from "./tabs/VerifiedPayments";
import ManualPayments   from "./tabs/ManualPayments";
import CustomCharges    from "./tabs/CustomCharges";
import FeeSettings      from "./tabs/FeeSettings";
import FeeHistory       from "./tabs/FeeHistory";

import usePageTitle from "../../hooks/usePageTitle";
import AdminPageHeader from "../../components/admin/AdminPageHeader";

const TABS = [
  { label: "Verified Payments", key: "verified" },
  { label: "Reported Payments", key: "manual"   },
  { label: "Pending Sessions",  key: "pending"  },
  { label: "Custom Charges",    key: "charges"  },
  { label: "Fee Settings",      key: "settings" },
  { label: "Fee History",       key: "history"  },
];

const ManagePayments = () => {
  // ?tab=manual opens a tab directly (used by the dashboard "Needs your
  // attention" links). Unknown values fall back to Verified.
  const [searchParams] = useSearchParams();
  const [activeTab,      setActiveTab]      = useState(() =>
    TABS.some((tab) => tab.key === searchParams.get("tab")) ? searchParams.get("tab") : "verified",
  );
  const [pendingCount,   setPendingCount]   = useState(0);
  const [verifiedCount,  setVerifiedCount]  = useState(0);
  // Late online payments waiting to be moved into Verified (amber badge).
  const [attentionCount, setAttentionCount] = useState(0);
  const [manualCount,    setManualCount]    = useState(0);
  // FE-FIX-021: tabs stay mounted, so Fee History fetched once and showed
  // the OLD fee after a change. Bumping the key reloads it.
  const [feeVersion,     setFeeVersion]     = useState(0);
  usePageTitle("Manage Payments");

  return (
    <div className="bg-white pb-12">
      <AdminPageHeader
        title="Manage Payments"
        description="Review and confirm payments, add charges and manage the monthly fee."
      />

      {/* Tab bar */}
      <div className="flex gap-0.5 border-b border-gray-200 overflow-x-auto scrollbar-hide">
        {TABS.map(tab => {
          const count =
            tab.key === "verified" ? verifiedCount + attentionCount :
            tab.key === "manual"   ? manualCount   :
            tab.key === "pending"  ? pendingCount  :
            0;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-2.5 text-sm font-outfit font-medium transition-all
                border-b-2 -mb-px whitespace-nowrap ${
                activeTab === tab.key
                  ? "border-[var(--color-primary)] text-[var(--color-primary)]"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {tab.label}
              {count > 0 && (
                <span className={`ml-1.5 text-white text-[10px]
                  font-bold rounded-full px-1.5 py-0.5 align-middle ${
                  tab.key === "verified" ? (attentionCount > 0 ? "bg-amber-500" : "bg-emerald-500") :
                  tab.key === "manual"   ? "bg-blue-500"    : "bg-amber-500"
                }`}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Always-mounted tab panels — visibility toggled with CSS, so
          polling in each tab stays alive and badge counts update even
          when the admin is on another tab. */}
      <div className={activeTab === "verified" ? "" : "hidden"}>
        <VerifiedPayments onCountChange={setVerifiedCount} onAttentionChange={setAttentionCount} />
      </div>
      <div className={activeTab === "manual"   ? "" : "hidden"}>
        <ManualPayments onCountChange={setManualCount} />
      </div>
      <div className={activeTab === "pending"  ? "" : "hidden"}>
        <PendingPayments onCountChange={setPendingCount} />
      </div>
      <div className={activeTab === "charges"  ? "" : "hidden"}>
        <CustomCharges />
      </div>
      <div className={activeTab === "settings" ? "" : "hidden"}>
        <FeeSettings onFeeChanged={() => setFeeVersion((v) => v + 1)} />
      </div>
      <div className={activeTab === "history"  ? "" : "hidden"}>
        <FeeHistory key={feeVersion} />
      </div>
    </div>
  );
};

export default ManagePayments;