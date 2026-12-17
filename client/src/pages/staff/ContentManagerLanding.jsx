// client/src/pages/staff/ContentManagerLanding.jsx
//
// Content Manager's landing page: quick links to the sections this role
// manages (same list as StaffSidebar). Admin's Dashboard.jsx (live dues,
// collection trends, payments to confirm) stays Admin only.

import React from "react";
import { Link } from "react-router-dom";
import { BarChart3, Bell, CalendarClock, IdCard, Image, Megaphone, MessageSquare, UserCog } from "lucide-react";
import AdminPageHeader from "../../components/admin/AdminPageHeader";
import { useAppContext } from "../../context/AppContext";
import usePageTitle from "../../hooks/usePageTitle";

const QUICK_LINKS = [
  { label: "Manage Notices",       path: "/admin/manage-notices",       icon: Bell,          color: "bg-blue-50 border-blue-200 text-blue-700" },
  { label: "Manage Events",        path: "/admin/manage-events",        icon: CalendarClock, color: "bg-sky-50 border-sky-200 text-sky-700" },
  { label: "Manage FAQs",          path: "/admin/manage-faqs",          icon: MessageSquare, color: "bg-purple-50 border-purple-200 text-purple-700" },
  { label: "Manage Gallery",       path: "/admin/manage-gallery",       icon: Image,         color: "bg-emerald-50 border-emerald-200 text-emerald-700" },
  { label: "Member Seats",         path: "/admin/manage-seats",         icon: IdCard,        color: "bg-teal-50 border-teal-200 text-teal-700" },
  { label: "Manage Committee",     path: "/admin/manage-committee",     icon: UserCog,       color: "bg-indigo-50 border-indigo-200 text-indigo-700" },
  { label: "Manage Announcements", path: "/admin/manage-announcements", icon: Megaphone,     color: "bg-amber-50 border-amber-200 text-amber-700" },
  { label: "Reports",              path: "/admin/reports",              icon: BarChart3,     color: "bg-slate-50 border-slate-200 text-slate-700" },
];

const ContentManagerLanding = () => {
  const { staffProfile } = useAppContext();
  usePageTitle("Content Manager");

  return (
    <div className="w-full bg-white">
      <div>
        <AdminPageHeader
          title={`Welcome${staffProfile?.name ? `, ${staffProfile.name}` : ""}`}
          description="Manage the society's content, member seats and reports."
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {QUICK_LINKS.map(({ label, path, icon: Icon, color }) => (
            <Link
              key={path}
              to={path}
              className={`flex items-center gap-4 p-5 border rounded-xl hover:shadow-md transition-all duration-200 ${color}`}
            >
              <div className="p-2 rounded-lg bg-white shadow-sm">
                <Icon className="h-5 w-5" />
              </div>
              <p className="font-medium">{label}</p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
};

export default ContentManagerLanding;