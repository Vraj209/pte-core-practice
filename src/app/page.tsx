import { PracticeApp } from "@/components/practice-app";
import { auth, currentUser } from "@/lib/auth-server";

export default async function Page() {
  const authEnabled = Boolean(auth && process.env.DATABASE_URL);
  let user = null;
  if (authEnabled) {
    try {
      user = await currentUser();
    } catch {
      return (
        <main className="wrap site-main">
          <h1>We couldn’t verify your session</h1>
          <p>Check your connection and try again. Your saved work is still in your account.</p>
          <a className="primary" href="/">
            Try again
          </a>
        </main>
      );
    }
  }
  return <PracticeApp user={user} authEnabled={authEnabled} />;
}
