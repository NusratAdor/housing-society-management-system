// client/src/components/admin/StaffSidebar.jsx
//
// Content Manager's scoped menu — notices, gallery, announcements, FAQs
// only. Separate link list from Sidebar.jsx so the admin menu never leaks
// here; the frame is shared (AdminSidebar).
import React from "react";
import { Bell, Image, Megaphone, MessageSquare } from "lucide-react";
import AdminSidebar from "./AdminSidebar";

const staffLinks = [
  { name: "Manage Notices", path: "/admin/manage-notices", icon: Bell },
  { name: "Manage Gallery", path: "/admin/manage-gallery", icon: Image },
  { name: "Manage Announcements", path: "/admin/manage-announcements", icon: Megaphone },
  { name: "Manage FAQs", path: "/admin/manage-faqs", icon: MessageSquare },
];

const StaffSidebar = (props) => <AdminSidebar links={staffLinks} {...props} />;

export default StaffSidebar;
