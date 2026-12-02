import { SignIn } from "@clerk/nextjs";
export default function Page() {
  return process.env.AUTH_MODE === "clerk" ? (
    <main>
      <SignIn routing="path" path="/sign-in" forceRedirectUrl="/" />
    </main>
  ) : (
    <main>
      <a href="/">Use local sign-in</a>
    </main>
  );
}
