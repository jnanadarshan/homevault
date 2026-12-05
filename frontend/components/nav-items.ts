import {
    LayoutDashboard,
    Package,
    Boxes,
    Tag,
    Search,
    Settings,
    Image as ImageIcon,
    HelpCircle,
    Lightbulb,
    AlertCircle,
    ClipboardCheck,
    SearchX,
    Warehouse,
} from "lucide-react";

export const navItems = [
    { href: "/", label: "Dashboard", icon: LayoutDashboard },
    { href: "/items", label: "Items", icon: Package },
    { href: "/categories", label: "Categories", icon: Tag },
    { href: "/containers", label: "Containers", icon: Boxes },
    { href: "/segments", label: "Segments", icon: Warehouse },
    { href: "/audit", label: "Audit", icon: ClipboardCheck },
    { href: "/missing", label: "Missing", icon: SearchX },
    { href: "/gallery", label: "Gallery", icon: ImageIcon },
    { href: "/search", label: "Search", icon: Search },
    { href: "/requirements", label: "Low Stock", icon: AlertCircle },
    { href: "/settings", label: "Settings", icon: Settings },
    { href: "/tips", label: "Tips", icon: Lightbulb },
    { href: "/help", label: "Help", icon: HelpCircle },
];

export function isNavActive(pathname: string, href: string) {
    return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
