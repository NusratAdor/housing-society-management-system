// client/src/components/admin/StaffSidebar.jsx
//
// Content Manager's scoped menu: content, member seats and reports. No
// member management, payments, fees or service requests (Admin only; the
// backend enforces this, the menu is only UX). Separate link list from
// Sidebar.jsx so the admin menu never leaks here; the frame is shared.
import React from "react";
import { BarChart3, Bell, CalendarClock, IdCard, Image, Megaphone, MessageSquare, UserCog } from "lucide-react";
import AdminSidebar from "./AdminSidebar";

const staffLinks = [
  { name: "Manage Notices", path: "/admin/manage-notices", icon: Bell },
  { name: "Manage Events", path: "/admin/manage-events", icon: CalendarClock },
  { name: "Manage FAQs", path: "/admin/manage-faqs", icon: MessageSquare },
  { name: "Manage Gallery", path: "/admin/manage-gallery", icon: Image },
  { name: "Member Seats", path: "/admin/manage-seats", icon: IdCard },
  { name: "Manage Committee", path: "/admin/manage-committee", icon: UserCog },
  { name: "Manage Announcements", path: "/admin/manage-announcements", icon: Megaphone },
  { name: "Reports", path: "/admin/reports", icon: BarChart3 },
];

const StaffSidebar = (props) => <AdminSidebar links={staffLinks} {...props} />;

export default StaffSidebar;
