"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import AuthStatus from "./auth-status";

export default function SiteNavigation() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const studyNavigation = pathname === "/study";
  const closeMenu = () => setOpen(false);

  return <div className={`site-navigation${studyNavigation ? " study-navigation" : ""}`}>
    {studyNavigation && <button type="button" className="menu-toggle" aria-label={open ? "Закрити меню" : "Відкрити меню"} aria-expanded={open} onClick={() => setOpen((value) => !value)}>☰</button>}
    <nav className={open ? "open" : ""}>
      <Link href="/" onClick={closeMenu}>Прогрес</Link>
      <Link href="/study" onClick={closeMenu}>Навчання</Link>
      <Link href="/sets" onClick={closeMenu}>Набори</Link>
      <Link href="/add-card" onClick={closeMenu}>Додати слово</Link>
      <AuthStatus />
    </nav>
  </div>;
}
