import { LandingHeader } from "./landing-header";
import { LandingHero } from "./landing-hero";
import { LandingTrustBar } from "./landing-trust-bar";
import { LandingHowItWorks } from "./landing-how-it-works";
import { LandingOutputs } from "./landing-outputs";
import { LandingAudiences } from "./landing-audiences";
import { LandingIntelligence } from "./landing-intelligence";
import { LandingFaq } from "./landing-faq";
import { LandingCta } from "./landing-cta";
import { LandingFooter } from "./landing-footer";

export function LandingPage() {
  return (
    <div className="min-h-screen bg-[#eef2f7]">
      <LandingHeader />
      <LandingHero />
      <LandingTrustBar />
      <LandingHowItWorks />
      <LandingOutputs />
      <LandingAudiences />
      <LandingIntelligence />
      <LandingFaq />
      <LandingCta />
      <LandingFooter />
    </div>
  );
}
