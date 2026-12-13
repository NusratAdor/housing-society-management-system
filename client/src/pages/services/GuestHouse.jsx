import React, { useState } from "react";
import { toast } from "react-hot-toast";
import { ImageIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import usePageTitle from "../../hooks/usePageTitle";
import { useAppContext } from "../../context/AppContext";
import { getDhakaDateInputValue } from "../../utils/formatDate";
import { isValidPhone } from "../../utils/phoneUtils";
import useGuestHouseRate from "../../hooks/useGuestHouseRate";
import {
  ServiceHero,
  MemberGate,
  Field,
  inputClass,
  SubmitButton,
  RequestSent,
} from "../../components/services/ServiceParts";

import guestHouse from "../../assets/guestHouse.jpg";

// ── GUEST HOUSE PHOTO ───────────────────────────────────────────────────────
// 1. Save the photo in src/assets, for example guestHouse.jpg
//    (landscape, about 1600px wide, under 300 KB).
// 2. Add this line at the top of the file:
//      import guestHouseImage from "../../assets/guestHouse.jpg";
// 3. Set:  const GUEST_HOUSE_IMAGE = guestHouseImage;
const GUEST_HOUSE_IMAGE = guestHouse;

const nextDay = (text) =>
  new Date(Date.parse(`${text}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);

const BookingForm = () => {
  const { axios, getToken, memberProfile } = useAppContext();
  const { t } = useTranslation("services");
  const today = getDhakaDateInputValue();

  const initial = {
    checkIn: "",
    checkOut: "",
    guestName: "",
    guests: "1",
    contactNumber: memberProfile.phone || "",
    purpose: "",
    note: "",
  };
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  const setField = (field, value) => {
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "checkIn" && next.checkOut && next.checkOut <= value)
        next.checkOut = "";
      return next;
    });
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  };

  const validate = () => {
    const e = {};
    if (!form.checkIn) e.checkIn = t("guestHouse.errors.checkInRequired");
    else if (form.checkIn < today) e.checkIn = t("guestHouse.errors.checkInPast");
    if (!form.checkOut) e.checkOut = t("guestHouse.errors.checkOutRequired");
    const guests = Number(form.guests);
    if (!Number.isInteger(guests) || guests < 1 || guests > 20)
      e.guests = t("guestHouse.errors.guests");
    if (form.guestName.trim().length < 2)
      e.guestName = t("guestHouse.errors.guestName");
    if (!isValidPhone(form.contactNumber))
      e.contactNumber = t("guestHouse.errors.contact");
    if (!form.purpose.trim()) e.purpose = t("guestHouse.errors.purpose");
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    if (!validate()) {
      toast.error(t("common.fixFields"));
      return;
    }
    setSubmitting(true);
    try {
      const token = await getToken();
      await axios.post(
        "/api/service-requests",
        { serviceType: "guest-house", ...form, guests: Number(form.guests) },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setSent(true);
      setForm(initial);
    } catch (error) {
      toast.error(
        error.response?.data?.message || t("common.sendFailed"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (sent) return <RequestSent onAnother={() => setSent(false)} />;

  return (
    <form
      onSubmit={submit}
      noValidate
      className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm sm:p-6"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="gh-in" label={t("guestHouse.form.checkIn")} error={errors.checkIn}>
          <input
            id="gh-in"
            type="date"
            min={today}
            placeholder="YYYY-MM-DD"
            value={form.checkIn}
            onChange={(e) => setField("checkIn", e.target.value)}
            className={inputClass(errors.checkIn)}
          />
        </Field>
        <Field id="gh-out" label={t("guestHouse.form.checkOut")} error={errors.checkOut}>
          <input
            id="gh-out"
            type="date"
            min={form.checkIn ? nextDay(form.checkIn) : today}
            placeholder="YYYY-MM-DD"
            value={form.checkOut}
            onChange={(e) => setField("checkOut", e.target.value)}
            className={inputClass(errors.checkOut)}
          />
        </Field>

        <Field id="gh-name" label={t("guestHouse.form.guestName")} error={errors.guestName}>
          <input
            id="gh-name"
            type="text"
            maxLength={100}
            value={form.guestName}
            onChange={(e) => setField("guestName", e.target.value)}
            className={inputClass(errors.guestName)}
          />
        </Field>
        <Field id="gh-guests" label={t("guestHouse.form.guests")} error={errors.guests}>
          <input
            id="gh-guests"
            type="number"
            inputMode="numeric"
            min="1"
            max="20"
            value={form.guests}
            onChange={(e) => setField("guests", e.target.value)}
            className={inputClass(errors.guests)}
          />
        </Field>

        <Field
          id="gh-phone"
          label={t("guestHouse.form.contact")}
          error={errors.contactNumber}
        >
          <input
            id="gh-phone"
            type="tel"
            placeholder="+8801712345678"
            value={form.contactNumber}
            onChange={(e) => setField("contactNumber", e.target.value)}
            className={inputClass(errors.contactNumber)}
          />
        </Field>
        <Field id="gh-purpose" label={t("guestHouse.form.purpose")} error={errors.purpose}>
          <input
            id="gh-purpose"
            type="text"
            maxLength={200}
            value={form.purpose}
            onChange={(e) => setField("purpose", e.target.value)}
            className={inputClass(errors.purpose)}
          />
        </Field>
      </div>

      <Field id="gh-note" label={t("guestHouse.form.note")} optional className="mt-4">
        <textarea
          id="gh-note"
          rows={3}
          maxLength={1000}
          value={form.note}
          onChange={(e) => setField("note", e.target.value)}
          className={`${inputClass(false)} resize-y`}
        />
      </Field>

      <SubmitButton submitting={submitting}>
        {t("guestHouse.form.submit")}
      </SubmitButton>
    </form>
  );
};

const GuestHouse = () => {
  const { t } = useTranslation("services");
  const { t: tc } = useTranslation("common");
  usePageTitle(t("guestHouse.pageTitle"));
  const guestHouseRate = useGuestHouseRate();

  return (
    <div className="w-full bg-white min-h-screen">
      <ServiceHero
        crumbs={[
          { label: tc("breadcrumb.home"), to: "/" },
          { label: t("breadcrumb.services"), to: "/our-services" },
          { label: t("breadcrumb.guestHouse") },
        ]}
        title={t("guestHouse.title")}
        highlight={t("guestHouse.highlight")}
        subtitle={t("guestHouse.subtitle")}
      />

      <div className="max-w-3xl mx-auto px-4 md:px-8 mt-10 pb-20 space-y-8">
        <div className="aspect-[16/9] overflow-hidden rounded-xl border border-gray-100 bg-gray-100">
          {GUEST_HOUSE_IMAGE ? (
            <img
              src={GUEST_HOUSE_IMAGE}
              alt={t("guestHouse.imageAlt")}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-gray-400">
              <ImageIcon className="h-8 w-8" />
              <span className="text-sm">{t("guestHouse.photoPlaceholder")}</span>
            </div>
          )}
        </div>

        <div className="inline-flex flex-wrap items-baseline gap-x-2 rounded-xl border border-gray-200 bg-gray-50 px-5 py-3">
          <span className="text-sm text-gray-600">{t("guestHouse.rate")}</span>
          {/* Set by an admin (Service Requests page). "—" until it loads. */}
          <span className="text-2xl font-bold text-gray-900 tabular-nums">
            {guestHouseRate === null ? "—" : `৳${guestHouseRate.toLocaleString("en-IN")}`}
          </span>
          <span className="text-sm text-gray-600">{t("guestHouse.perNight")}</span>
        </div>

        <section>
          <h2 className="text-lg font-semibold text-gray-900">
            {t("guestHouse.bookingTitle")}
          </h2>
          <p className="mb-4 mt-1 text-sm text-gray-500 font-outfit">
            {t("guestHouse.bookingSubtitle")}
          </p>
          <MemberGate>
            <BookingForm />
          </MemberGate>
        </section>
      </div>
    </div>
  );
};

export default GuestHouse;
