// client/src/components/admin/AdminPageHeader.jsx
//
// One page header for every admin / staff screen, so all pages start the
// same way: title + one-line description on the left, page actions on the
// right (they drop below the title on phones).
// The public site's <Title> (large, centred) is for marketing pages only.

import React from "react";

const AdminPageHeader = ({ title, description, actions, children }) => (
  <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
      {description && <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">{description}</p>}
      {children}
    </div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
  </header>
);

export default AdminPageHeader;
