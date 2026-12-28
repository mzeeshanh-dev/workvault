import type { Metadata } from "next";
import { SiteHeader } from "@/components/landing/site-header";
import { Hero } from "@/components/landing/hero";
import { ProblemSection } from "@/components/landing/problem-section";
import { HowItWorks } from "@/components/landing/how-it-works";
import { FeatureShowcase } from "@/components/landing/feature-showcase";
import { ProductTour } from "@/components/landing/product-tour";
import { OpenSource } from "@/components/landing/open-source";
import { Faq } from "@/components/landing/faq";
import { SiteFooter } from "@/components/landing/site-footer";

const TITLE = "WorkVault — The work log that remembers what you built";
const DESCRIPTION =
  "Open-source engineering memory for developers. Write rough daily notes, let AI structure them, keep project docs and documents beside them, ask your records with cited answers, and export progress reports.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { type: "website", title: TITLE, description: DESCRIPTION, siteName: "WorkVault", url: "/" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

/** The public landing page. Server-rendered; only the interactive parts are client components. */
export default function LandingPage() {
  return (
    <>
      <a href="#main" className="sr-only z-[60] rounded-md bg-lp-accent-fill px-4 py-2 text-sm font-medium text-lp-on-accent focus:not-sr-only focus:fixed focus:left-4 focus:top-3">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <Hero />
        <ProblemSection />
        <HowItWorks />
        <FeatureShowcase />
        <ProductTour />
        <OpenSource />
        <Faq />
      </main>
      <SiteFooter />
    </>
  );
}
