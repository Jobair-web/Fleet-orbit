/**
 * Demo accounts created by prisma/seed.ts. Shown on the login page as a
 * one-click fill helper and listed in README.md. Change/remove for real use.
 */
export const DEMO_ACCOUNTS = [
  { role: "ADMIN", label: "Admin", name: "Arif Rahman", email: "admin@fleetorbit.demo", password: "Admin@123" },
  { role: "DISPATCHER", label: "Dispatcher", name: "Tanvir Hasan", email: "dispatcher@fleetorbit.demo", password: "Dispatcher@123" },
  { role: "FLEET_MANAGER", label: "Fleet Manager", name: "Sharmin Akter", email: "fleet@fleetorbit.demo", password: "Fleet@123" },
  { role: "DRIVER", label: "Driver", name: "Md. Kamrul Islam", email: "driver@fleetorbit.demo", password: "Driver@123" },
  { role: "CUSTOMER", label: "Customer", name: "Nusrat Jahan", email: "customer@fleetorbit.demo", password: "Customer@123" },
] as const;
