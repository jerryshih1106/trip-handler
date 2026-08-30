import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

// F8-02: URL prefix > user setting > Accept-Language > default zh-TW
export default createMiddleware(routing);

export const config = {
  matcher: ["/((?!api|_next|_vercel|.*\..*).*)"],
};
