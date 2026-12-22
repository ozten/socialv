import { clerkMiddleware } from "@clerk/nextjs/server";

// Makes the session available. Each private page and route checks access itself.
export default clerkMiddleware();

export const config = {
  matcher: ["/((?!_next|[^?]*\\.(?:css|js|png|jpg|svg|ico|woff2?)$).*)"],
};
