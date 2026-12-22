import { SignIn } from "@clerk/nextjs";

export default function SignInPage() {
  return (
    <main className="home">
      <SignIn />
    </main>
  );
}
