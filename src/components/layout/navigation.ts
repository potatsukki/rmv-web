import { Role } from '@/lib/constants';
import {
  Calendar,
  FolderKanban,
  FolderPlus,
  CreditCard,
  BarChart3,
  Settings,
  Users,
  Bell,
  Home,
  Banknote,
  CalendarOff,
  CalendarPlus,
  LifeBuoy,
  Star,
  History,
  Receipt,
  FileChartColumn,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  roles: Role[];
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const sidebarNavGroups: NavGroup[] = [
  {
    title: 'Overview',
    items: [
      { label: 'Dashboard', path: '/dashboard', icon: Home, roles: Object.values(Role) },
      { label: 'Notifications', path: '/notifications', icon: Bell, roles: Object.values(Role) },
    ],
  },
  {
    title: 'Project Management',
    items: [
      {
        label: 'Appointments',
        path: '/appointments',
        icon: Calendar,
        roles: [Role.CUSTOMER, Role.APPOINTMENT_AGENT, Role.SALES_STAFF, Role.ADMIN],
      },
      {
        label: 'Create Appointment',
        path: '/appointments/create-for-customer',
        icon: CalendarPlus,
        roles: [Role.APPOINTMENT_AGENT],
      },

      {
        label: 'Projects',
        path: '/projects',
        icon: FolderKanban,
        roles: [Role.CUSTOMER, Role.SALES_STAFF, Role.ENGINEER, Role.FABRICATION_STAFF, Role.CASHIER, Role.ADMIN],
      },
      {
        label: 'Create Project',
        path: '/projects/create',
        icon: FolderPlus,
        roles: [Role.SALES_STAFF, Role.ADMIN],
      },
    ],
  },
  {
    title: 'Financials',
    items: [
      {
        label: 'Payments',
        path: '/payments',
        icon: CreditCard,
        roles: [Role.CUSTOMER, Role.CASHIER, Role.ADMIN],
      },
      {
        label: 'Transaction History',
        path: '/transactions',
        icon: Receipt,
        roles: [Role.CASHIER, Role.ADMIN],
      },
      {
        label: 'Cash Flow',
        path: '/cash',
        icon: Banknote,
        roles: [Role.SALES_STAFF, Role.CASHIER, Role.ADMIN],
      },
    ],
  },
  {
    title: 'Administration',
    items: [
      {
        label: 'Reports',
        path: '/reports',
        icon: BarChart3,
        roles: [Role.ADMIN, Role.CASHIER],
      },
      { label: 'Revenue Report', path: '/reports/revenue', icon: FileChartColumn, roles: [Role.ADMIN, Role.CASHIER] },
      { label: 'Manage Accounts', path: '/users', icon: Users, roles: [Role.ADMIN] },
      { label: 'Slot Management', path: '/slot-management', icon: CalendarOff, roles: [Role.ADMIN, Role.APPOINTMENT_AGENT] },
      { label: 'Settings', path: '/settings', icon: Settings, roles: [Role.ADMIN] },
      { label: 'Reviews', path: '/admin/reviews', icon: Star, roles: [Role.ADMIN] },
      { label: 'Activity Log', path: '/admin/activity-logs', icon: History, roles: [Role.ADMIN] },
    ],
  },
];

// Each role's main workspace comes right after Overview: Administration for admins and
// Financials for cashiers; every other role keeps the default order.
export function getSidebarNavGroups(roles: Role[]): NavGroup[] {
  const leadingTitle = roles.includes(Role.ADMIN) ? 'Administration' : roles.includes(Role.CASHIER) ? 'Financials' : undefined;
  const leading = sidebarNavGroups.find((group) => group.title === leadingTitle);
  if (!leading) return sidebarNavGroups;

  const [overview, ...rest] = sidebarNavGroups.filter((group) => group !== leading);
  return [overview!, leading, ...rest];
}

export const mobileBottomTabItems: NavItem[] = [
  { label: 'Home', path: '/dashboard', icon: Home, roles: Object.values(Role) },
  {
    label: 'Visits',
    path: '/appointments',
    icon: Calendar,
    roles: [Role.CUSTOMER, Role.APPOINTMENT_AGENT, Role.SALES_STAFF, Role.ADMIN],
  },

  {
    label: 'Projects',
    path: '/projects',
    icon: FolderKanban,
    roles: [Role.CUSTOMER, Role.SALES_STAFF, Role.ENGINEER, Role.FABRICATION_STAFF, Role.ADMIN],
  },
  {
    label: 'Payments',
    path: '/payments',
    icon: CreditCard,
    roles: [Role.CUSTOMER, Role.CASHIER, Role.SALES_STAFF, Role.ADMIN],
  },
  {
    label: 'Cash',
    path: '/cash',
    icon: Banknote,
    roles: [Role.CASHIER],
  },
  {
    label: 'Analytics',
    path: '/reports',
    icon: BarChart3,
    roles: [Role.CASHIER],
  },
  {
    label: 'Help',
    path: '/help',
    icon: LifeBuoy,
    roles: Object.values(Role),
  },
];

export const mobileMenuItems: NavItem[] = [

  {
    label: 'Cash Management',
    path: '/cash',
    icon: Banknote,
    roles: [Role.SALES_STAFF, Role.CASHIER, Role.ADMIN],
  },
  {
    label: 'Cashier Queue',
    path: '/payments?tab=cashier-queue',
    icon: CreditCard,
    roles: [Role.CASHIER, Role.ADMIN],
  },
  {
    label: 'Reports',
    path: '/reports',
    icon: BarChart3,
    roles: [Role.ADMIN, Role.CASHIER],
  },
  { label: 'Revenue Report', path: '/reports/revenue', icon: FileChartColumn, roles: [Role.ADMIN, Role.CASHIER] },
  { label: 'Manage Accounts', path: '/users', icon: Users, roles: [Role.ADMIN] },
  { label: 'Slot Management', path: '/slot-management', icon: CalendarOff, roles: [Role.ADMIN, Role.APPOINTMENT_AGENT] },
  { label: 'Create Appointment', path: '/appointments/create-for-customer', icon: CalendarPlus, roles: [Role.APPOINTMENT_AGENT] },
  { label: 'Create Project', path: '/projects/create', icon: FolderPlus, roles: [Role.SALES_STAFF, Role.ADMIN] },
  { label: 'Settings', path: '/settings', icon: Settings, roles: [Role.ADMIN] },
  { label: 'Reviews', path: '/admin/reviews', icon: Star, roles: [Role.ADMIN] },
  { label: 'Activity Log', path: '/admin/activity-logs', icon: History, roles: [Role.ADMIN] },
  { label: 'Help Center', path: '/help', icon: LifeBuoy, roles: Object.values(Role) },
];

export function getVisibleNavigationPaths(roles: Role[]): Set<string> {
  const paths = new Set<string>();
  const allItems = [
    ...sidebarNavGroups.flatMap((group) => group.items),
    ...mobileBottomTabItems,
    ...mobileMenuItems,
  ];

  for (const item of allItems) {
    if (roles.some((role) => item.roles.includes(role))) {
      paths.add(item.path);
    }
  }

  return paths;
}
