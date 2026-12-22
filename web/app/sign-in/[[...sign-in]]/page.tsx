import { ClerkFailed, ClerkLoading, SignIn } from "@clerk/nextjs";

export default function SignInPage() {
  return (
    <main className="home">
      {/* The form comes from Clerk's server, so say something until it arrives, or if it cannot. */}
      <ClerkLoading>
        <p>Loading sign-in…</p>
      </ClerkLoading>
      <ClerkFailed>
        <p>Sign-in could not load. Check your connection, then reload this page.</p>
      </ClerkFailed>
      <SignIn />
    </main>
  );
}
