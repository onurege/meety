import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/server/auth";
import { LandingPage } from "@/components/landing/landing-page";

export default async function Home() {
  const session = await getServerSession(authOptions);

  if (session) {
    redirect("/meetings");
  }

  return <LandingPage />;
}
