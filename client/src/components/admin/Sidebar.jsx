// client/src/components/admin/Sidebar.jsx — Admin menu (links only;
// the frame, drawer and responsive behaviour live in AdminSidebar).
import React from "react";
import {
  Users, Bell, MessageSquare, Image, LayoutDashboard, DollarSign, UserCog,
  Megaphone, CalendarClock, BarChart3, ClipboardList, IdCard,
} from "lucide-react";
import AdminSidebar from "./AdminSidebar";

const sidebarLinks = [
  { name: "Dashboard", path: "/admin", icon: LayoutDashboard, end: true },
  { name: "Manage Members", path: "/admin/manage-members", icon: Users },
  { name: "Manage Notices", path: "/admin/manage-notices", icon: Bell },
  { name: "Manage Events", path: "/admin/manage-events", icon: CalendarClock },
  { name: "Manage FAQs", path: "/admin/manage-faqs", icon: MessageSquare },
  { name: "Manage Gallery", path: "/admin/manage-gallery", icon: Image },
  { name: "Member Seats", path: "/admin/manage-seats", icon: IdCard },
  { name: "Manage Committee", path: "/admin/manage-committee", icon: UserCog },
  { name: "Manage Announcements", path: "/admin/manage-announcements", icon: Megaphone },
  { name: "Manage Payments", path: "/admin/payments", icon: DollarSign },
  { name: "Service Requests", path: "/admin/service-requests", icon: ClipboardList },
  { name: "Reports", path: "/admin/reports", icon: BarChart3 },
];

const Sidebar = (props) => <AdminSidebar links={sidebarLinks} {...props} />;

export default Sidebar;
