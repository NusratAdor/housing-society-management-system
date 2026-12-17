// src/components/Hero.jsx
//
// i18n PASS — all copy now comes from the "home" namespace (hero.*).
// Before, the strings were whole English sentences used as keys in the
// default "dashboard" namespace: no JSON file contained them, and the
// subtitle's trailing "." also collided with i18next's key separator,
// so the Hero could never be translated.
//
// Heading text: "Housing Scheme" — the official name (owner decision,
// 2026-12-04), used on every page, email and PDF. It's a single string
// in home.json (hero.title).
//
// Everything else — loadingProfile-driven stagger animation, click
// handler / label logic, structure, styling, timing — UNCHANGED.

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
// Imported as a module so the production build fingerprints it (a
// hard-coded "/src/assets/..." path is not part of the built site).
import heroImage from "../assets/heroImage8.webp";
import { useNavigate } from "react-router-dom";
import { useUser, useClerk } from "@clerk/clerk-react";
import { useAppContext } from "../context/AppContext";
import { useTranslation } from "react-i18next";

import { useWorkspaceLabel } from "./WorkspaceSwitcher";
const containerVariants = {
  hidden: {},
  visible: {
    transition: { staggerChildren: 0.14, delayChildren: 0.1 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 26, filter: "blur(6px)" },
  visible: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] },
  },
};

const Hero = () => {
  const navigate = useNavigate();
  const { user } = useUser();
  const { openSignIn } = useClerk();
  const {
    loadingProfile,
    loadingStaffProfile,
    availableWorkspaces,
    isRemovedMember,
  } = useAppContext();
  const { t } = useTranslation("home");
  const workspaceLabel = useWorkspaceLabel();

  // FE-FIX-029: the heading used to stay hidden until the profile finished
  // loading — forever if Clerk's script is slow or blocked. Show it after
  // 6 s at most (same limit as the page overlay in App.jsx).
  const [waitedEnough, setWaitedEnough] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaitedEnough(true), 6000);
    return () => clearTimeout(timer);
  }, []);
  const contentReady = !loadingProfile || waitedEnough;

  const primaryWorkspace = availableWorkspaces[0] ?? null;

  const handleMainButtonClick = () => {
    if (isRemovedMember) return navigate("/contact");
    if (primaryWorkspace) return navigate(primaryWorkspace.path);
    if (!user) return openSignIn();
    return navigate("/create-profile");
  };

  const mainButtonLabel = isRemovedMember
    ? t("hero.cta.membershipRemoved")
    : primaryWorkspace
    ? availableWorkspaces.length === 1
      ? workspaceLabel(primaryWorkspace, "solo")
      : workspaceLabel(primaryWorkspace)
    : !user
    ? t("hero.cta.joinOrLogin")
    : t("hero.cta.createProfile");

  return (
    // Full screen, as in the original design (no white band under the
    // hero). The gate photo has extra plain road added at the bottom, so it
    // is tall enough for wide screens: on laptops and desktops the whole
    // gate, sign and both side pillars stay in view; only road is cropped.
    // svh = the height the phone really shows; 100vh is the fallback.
    <div className="relative h-screen supports-[height:100svh]:h-svh min-h-[520px] w-full overflow-hidden">
      {/* The photo is already colour-graded (bright, light cool tone), so no
          CSS filter. Readability comes from two soft gradients: one behind
          the transparent navbar (the gate beam behind it is light grey, so
          white menu text needs it) and one behind the title. */}
      <div
        // Anchored to the top (the sign must never be cut; extra road at the
        // bottom is what gets cropped). 52.5% keeps the GOHS pillar centred
        // when the sides are cropped (narrow screens, phones).
        className="absolute inset-0 bg-cover bg-[position:52.5%_top] bg-no-repeat"
        style={{ backgroundImage: `url(${heroImage})` }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/70 via-black/35 to-transparent"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/50 via-black/15 to-transparent"
        aria-hidden="true"
      />

      {/* Heading + subheading + CTA button — synced to the loading
          overlay via loadingProfile instead of scroll position. */}
      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate={contentReady ? "visible" : "hidden"}
        className="absolute left-1/2 -translate-x-1/2 bottom-[10%] md:bottom-[12%] z-10 w-full max-w-2xl md:max-w-3xl lg:max-w-4xl px-4 md:px-8 flex flex-col items-center text-center"
      >
        <motion.h1
          variants={itemVariants}
          className="font-outfit font-bold text-2xl sm:text-3xl md:text-4xl lg:text-[52px] lg:leading-[52px] lg:whitespace-nowrap text-white"
        >
          <span>{t("hero.title")}</span>{" "}
          <motion.span
            initial={{ color: "#FFFFFF" }}
            animate={
              contentReady ? { color: "#6EE7B7" } : { color: "#FFFFFF" }
            }
            transition={{
              duration: 0.7,
              delay: 0.6,
              type: "spring",
              stiffness: 100,
            }}
            className="text-emerald-300"
          >
            (GOHS)
          </motion.span>
        </motion.h1>

        <motion.p
          variants={itemVariants}
          className="mt-2 max-w-lg md:max-w-2xl lg:max-w-3xl mx-auto text-sm md:text-base text-white"
        >
          {t("hero.subtitle")}
        </motion.p>

        {/* CTA button — always the same brand gradient as the Navbar's
            button, regardless of which label is currently showing. */}
        <motion.button
          variants={itemVariants}
          onClick={handleMainButtonClick}
          className="
            mt-6
            flex items-center gap-2
            rounded-md px-4 py-2
            text-xs md:text-sm font-medium font-outfit
            bg-gradient-to-r from-emerald-500 to-teal-600
            hover:from-emerald-600 hover:to-teal-700
            text-white shadow-md hover:shadow-lg
            transition-all duration-300 group
          "
          type="button"
        >
          <span>{mainButtonLabel}</span>

          <motion.span
            className="flex items-center justify-center size-5 rounded-full
              bg-white/15 backdrop-blur-sm"
            whileHover={{ x: 4 }}
            transition={{ type: "spring", stiffness: 400, damping: 10 }}
          >
            <svg
              width="12"
              height="10"
              viewBox="0 0 16 13"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="text-white"
            >
              <path
                d="M1 6.5h14M9.5 1 15 6.5 9.5 12"
                stroke="currentColor"
                strokeWidth="1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </motion.span>
        </motion.button>
      </motion.div>
    </div>
  );
};

export default Hero;