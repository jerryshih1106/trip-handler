import { defineRouting } from "next-intl/routing";
import { createNavigation } from "next-intl/navigation";

/** F8-01/F8-02: zh-TW + en, path-prefixed, default zh-TW. */
export const routing = defineRouting({
  locales: ["zh-TW", "en"],
  defaultLocale: "zh-TW",
  localePrefix: "always",
});

export const { Link, redirect, usePathname, useRouter, getPathname } =
  createNavigation(routing);
