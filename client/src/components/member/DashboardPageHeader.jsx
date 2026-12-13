// client/src/components/member/DashboardPageHeader.jsx
//
// One page header for every member dashboard tab (same shape as the admin
// AdminPageHeader): title + one-line description on the left, page actions
// on the right (they drop below the title on phones). Overview keeps its
// greeting instead.

import React from "react";

const DashboardPageHeader = ({ title, description, actions }) => (
  <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
      {description && (
        <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">{description}</p>
      )}
    </div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
  </header>
);

export default DashboardPageHeader;
