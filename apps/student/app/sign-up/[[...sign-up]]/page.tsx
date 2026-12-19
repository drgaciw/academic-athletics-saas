import { SignUp } from '@clerk/nextjs';

export default function StudentSignUpPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <SignUp routing="path" path="/student/sign-up" signInUrl="/student/sign-in" />
    </main>
  );
}
