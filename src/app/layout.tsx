import "./globals.css";
import { ClerkProvider } from "@clerk/nextjs";
export const metadata = {
  title: "Ping Panda",
  description: "A practical, transparent workflow for your team.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  const content = (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
  return process.env.AUTH_MODE === "clerk" ? (
    <ClerkProvider>{content}</ClerkProvider>
  ) : (
    content
  );
}
