import React from "react";
import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { HeaderActions, NavLinks } from "@/components/landing/header-actions";
import { Container } from "@/components/landing/ui";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-lp-line/80 bg-lp-bg/85 backdrop-blur-md supports-[backdrop-filter]:bg-lp-bg/70">
      <Container className="flex h-16 items-center justify-between gap-4">
        <Link href="/" className="flex h-11 items-center gap-2.5 rounded-md" aria-label="WorkVault home">
          <LogoMark className="h-8 w-8" />
          <span className="font-display text-xl tracking-tight text-lp-ink">WorkVault</span>
        </Link>
        <nav aria-label="Main" className="flex-1 md:flex md:justify-center">
          <NavLinks />
        </nav>
        <HeaderActions />
      </Container>
    </header>
  );
}
