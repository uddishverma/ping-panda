import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
export default process.env.AUTH_MODE === "clerk"
  ? clerkMiddleware()
  : () => NextResponse.next();
export const config = { matcher: ["/((?!_next|favicon.ico).*)"] };
