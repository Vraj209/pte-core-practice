import { PracticeApp } from "@/components/practice-app";
import { SignInPrompt } from "@/components/sign-in-prompt";
import { auth, currentUser } from "@/lib/auth-server";
import { questions } from "@/lib/question-bank";

export default async function Page() {
  let user;
  try {
    user = await currentUser();
  } catch {
    return <SignInPrompt error="We couldn’t verify your session. Please try again." />;
  }
  if (!auth) return <SignInPrompt error="Sign-in is temporarily unavailable." />;
  if (!user) return <SignInPrompt />;
  return <PracticeApp user={user} questions={questions} />;
}
