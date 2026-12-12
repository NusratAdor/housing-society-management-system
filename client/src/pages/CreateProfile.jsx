// client/src/pages/CreateProfile.jsx

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { Navigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";

import { normalizePhone, isValidPhone } from "../utils/phoneUtils";
import { useAppContext } from "../context/AppContext";
import { useTranslation } from "react-i18next";
import usePageTitle from "../hooks/usePageTitle";
import { AlertCircle, Loader2, Plus, Trash2 } from "lucide-react";
import StaffAccessRevokedScreen from "../components/StaffAccessRevokedScreen";
import AccountLoadErrorScreen from "../components/AccountLoadErrorScreen";
import { getApiErrorMessage } from "../utils/apiError";

const PLOT_SIZES = [13, 10, 9, 7, 6.5];

const INITIAL_FORM = {
  name: "",
  phone: "",
  designation: "",
  permanentAddress: "",
  presentAddress: "",
  membershipNo: "",
  plots: [
    {
      plotNo: "",
      plotSize: "",
    },
  ],
  nominee: {
    name: "",
    phone: "",
    email: "",
  },
};

const normalizeMembershipNo = (value) => {
  return value.trim();
};

const normalizePlotNo = (value) => {
  return value.trim().toUpperCase();
};

// Optional email: empty is fine, anything typed must look like an email.
const isValidOptionalEmail = (value) =>
  !value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

// All errors for the current form, in the order the fields appear (the
// first one is focused on submit). Keys: "name", "plot.0.plotNo",
// "nominee.email" ... The server checks the same rules again.
const getFormErrors = (form, t) => {
  const errors = {};

  if (!form.name.trim()) errors.name = t("errors.nameRequired");
  if (!form.phone.trim()) errors.phone = t("errors.phoneRequired");
  else if (!isValidPhone(form.phone)) errors.phone = t("errors.phoneInvalid");
  if (!form.designation.trim()) errors.designation = t("errors.designationRequired");

  if (!form.membershipNo.trim()) {
    errors.membershipNo = t("errors.membershipNoRequired");
  } else if (!/^\d+$/.test(form.membershipNo.trim())) {
    errors.membershipNo = t("errors.membershipNoDigits");
  }

  if (!form.permanentAddress.trim()) errors.permanentAddress = t("errors.permanentAddressRequired");
  if (!form.presentAddress.trim()) errors.presentAddress = t("errors.presentAddressRequired");

  if (!form.plots.length) errors.plots = t("errors.plotsRequired");
  form.plots.forEach((plot, index) => {
    if (!plot.plotNo.trim()) errors[`plot.${index}.plotNo`] = t("errors.plotNoRequired");
    if (!PLOT_SIZES.includes(Number(plot.plotSize))) errors[`plot.${index}.plotSize`] = t("errors.plotSizeInvalid");
  });

  if (!form.nominee.name.trim()) errors["nominee.name"] = t("errors.nomineeNameRequired");
  if (!form.nominee.phone.trim()) errors["nominee.phone"] = t("errors.nomineePhoneRequired");
  else if (!isValidPhone(form.nominee.phone)) errors["nominee.phone"] = t("errors.nomineePhoneInvalid");
  if (!isValidOptionalEmail(form.nominee.email)) errors["nominee.email"] = t("errors.nomineeEmailInvalid");

  return errors;
};

// "nominee.email" → "cp-nominee-email" (input id); the error text uses "-error".
const fieldId = (key) => `cp-${key.replace(/\./g, "-")}`;

// Current value of a field by its error key ("plot.0.plotNo" → form.plots[0].plotNo).
const valueOf = (form, key) => {
  const plot = key.match(/^plot\.(\d+)\.(\w+)$/);
  if (plot) return form.plots[Number(plot[1])]?.[plot[2]] ?? "";
  if (key.startsWith("nominee.")) return form.nominee[key.slice(8)] ?? "";
  return form[key] ?? "";
};

// Defined outside the page component: a component created inside it would
// be a new type on every render, and React would rebuild the inputs and
// lose the cursor while typing.
const Label = ({ name, children, optionalText }) => (
  <label htmlFor={fieldId(name)} className="mb-1.5 block text-sm font-medium text-slate-700">
    {children}
    {optionalText ? (
      <span className="ml-1 font-normal text-slate-400">({optionalText})</span>
    ) : (
      <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
    )}
  </label>
);

const Section = ({ title, hint, action, children }) => (
  <section className="border-t border-slate-200 pt-6 first-of-type:border-t-0 first-of-type:pt-0">
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {hint && <p className="mt-0.5 text-sm text-slate-500">{hint}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>
);

const CreateProfile = () => {
  const {
    getToken,
    navigate,
    axios,
    setMemberProfile,
    memberProfile,
    loadingProfile,
    staffProfile,
    loadingStaffProfile,
    staffAccessRevoked,
    fetchMemberProfile,
    accountLoadError,
    retryAccountLoad,
  } = useAppContext();
  const { isLoaded: authLoaded, isSignedIn } = useAuth();

  const { t } = useTranslation("registration");
  usePageTitle(t("pageTitle"));

  const [form, setForm] = useState(INITIAL_FORM);
  const [loading, setLoading] = useState(false);

  // Error timing follows common form guidance (GOV.UK Design System,
  // Shopify Polaris): "reward early, punish late".
  //   - Leaving a field you typed in shows its error if the value is wrong
  //     (e.g. a short phone number). Tabbing past an empty field does not
  //     shout "required" before the user has had a chance to fill it.
  //   - Once a field shows an error, it re-checks while typing and the
  //     error disappears as soon as the value is right.
  //   - Pressing Create shows every problem: a summary box at the top with
  //     links to each field, plus the message under each field.
  const [shownKeys, setShownKeys] = useState(() => new Set());
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [summaryKeys, setSummaryKeys] = useState([]);
  const summaryRef = useRef(null);

  const allErrors = useMemo(() => getFormErrors(form, t), [form, t]);
  const errors = useMemo(() => {
    if (submitAttempted) return allErrors;
    return Object.fromEntries(Object.entries(allErrors).filter(([key]) => shownKeys.has(key)));
  }, [allErrors, submitAttempted, shownKeys]);

  // Summary lists the problems found on the last submit that still exist.
  const summary = summaryKeys.filter((key) => allErrors[key]);

  const onFieldBlur = useCallback(
    (key, event) => {
      // Leaving the field by pressing Create: let the submit show the
      // errors. Showing one here would push the button down between
      // mouse-down and mouse-up, and the click would be lost.
      if (event?.relatedTarget?.type === "submit") return;
      if (!String(valueOf(form, key)).trim()) return;
      setShownKeys((previous) => (previous.has(key) ? previous : new Set(previous).add(key)));
    },
    [form],
  );

  // Props shared by every input: id, blur check, screen-reader links.
  const fieldProps = (key) => ({
    id: fieldId(key),
    onBlur: (event) => onFieldBlur(key, event),
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `${fieldId(key)}-error` : undefined,
  });

  const renderError = (name) =>
    errors[name] ? (
      <p id={`${fieldId(name)}-error`} className="mt-1.5 flex items-start gap-1.5 text-sm text-red-600">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{errors[name]}</span>
      </p>
    ) : null;

  // Input look shared by every field (same style as the profile page).
  const controlClass = (key, extra = "") =>
    [
      "w-full rounded-xl border bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition",
      "placeholder:text-slate-400",
      errors[key]
        ? "border-red-500 focus:border-red-500 focus:ring-4 focus:ring-red-500/10"
        : "border-slate-200 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10",
      extra,
    ].join(" ");

  const focusField = (key) => {
    const element = document.getElementById(fieldId(key));
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  /*
   * ------------------------------------------------------------
   * Redirect already-created profiles / staff
   * ------------------------------------------------------------
   *
   * This effect only depends on profile/loading state.
   * Typing into the form does NOT trigger this effect.
   */
  useEffect(() => {
    if (loadingProfile || loadingStaffProfile) return;

    if (staffProfile) {
      const destination =
        staffProfile.role === "super_admin" ? "/super-admin" : "/admin";

      navigate(destination, { replace: true });
      return;
    }

    if (memberProfile) {
      const destination =
        memberProfile.role === "admin" ? "/admin" : "/dashboard";

      navigate(destination, { replace: true });
    }
  }, [
    loadingProfile,
    loadingStaffProfile,
    staffProfile,
    memberProfile,
    navigate,
  ]);

  /*
   * ------------------------------------------------------------
   * Field update helpers
   * ------------------------------------------------------------
   */

  const updateField = useCallback((field, value) => {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  }, []);

  const updateNomineeField = useCallback((field, value) => {
    setForm((previous) => ({
      ...previous,
      nominee: {
        ...previous.nominee,
        [field]: value,
      },
    }));
  }, []);

  /*
   * ------------------------------------------------------------
   * Plot handlers
   * ------------------------------------------------------------
   */

  const updatePlot = useCallback((index, field, value) => {
    setForm((previous) => {
      const plots = [...previous.plots];

      plots[index] = {
        ...plots[index],
        [field]: field === "plotNo" ? value.toUpperCase() : value,
      };

      return {
        ...previous,
        plots,
      };
    });
  }, []);

  const addPlot = useCallback(() => {
    setForm((previous) => ({
      ...previous,
      plots: [
        ...previous.plots,
        {
          plotNo: "",
          plotSize: "",
        },
      ],
    }));
  }, []);

  const removePlot = useCallback((index) => {
    setForm((previous) => {
      if (previous.plots.length === 1) {
        return previous;
      }

      return {
        ...previous,
        plots: previous.plots.filter((_, plotIndex) => plotIndex !== index),
      };
    });
  }, []);

  /*
   * ------------------------------------------------------------
   * Validation
   * ------------------------------------------------------------
   */

  // On submit: show every error, list them in the summary at the top and
  // move focus there, so keyboard and screen-reader users hear it too.
  const validateForm = useCallback(() => {
    setSubmitAttempted(true);
    const keys = Object.keys(allErrors);
    setSummaryKeys(keys);
    if (keys.length === 0) return true;

    requestAnimationFrame(() => {
      summaryRef.current?.focus({ preventScroll: true });
      summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return false;
  }, [allErrors]);

  /*
   * ------------------------------------------------------------
   * Submit
   * ------------------------------------------------------------
   *
   * The member's own email is NOT sent from the client. The server
   * reads it from the verified Clerk session and rejects the request
   * if it is missing or unverified.
   */

  const onSubmitHandler = useCallback(
    async (event) => {
      event.preventDefault();

      if (loading) return;

      if (!validateForm()) return;

      setLoading(true);

      try {
        const token = await getToken();

        const payload = {
          name: form.name.trim(),
          phone: normalizePhone(form.phone),
          designation: form.designation.trim(),

          permanentAddress: form.permanentAddress.trim(),

          presentAddress: form.presentAddress.trim(),

          membershipNo: normalizeMembershipNo(form.membershipNo),

          plots: form.plots.map((plot) => ({
            plotNo: normalizePlotNo(plot.plotNo),
            plotSize: Number(plot.plotSize),
          })),

          nominee: {
            name: form.nominee.name.trim(),
            phone: normalizePhone(form.nominee.phone),
            email: form.nominee.email.trim().toLowerCase() || undefined,
          },
        };

        const { data } = await axios.post("/api/members", payload, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!data.success) {
          toast.error(data.message || t("toast.createFailed"));
          return;
        }

        toast.success(data.message || t("toast.created"));

        setMemberProfile(data.member);
        navigate("/dashboard");
      } catch (error) {
        toast.error(getApiErrorMessage(error, t("toast.error")));

        // FE-FIX-019: registration is not idempotent. After a timeout or a
        // lost connection the server may have created the profile anyway;
        // a 409 can mean it already exists. Re-read it: if it exists, the
        // redirect below takes the member to the dashboard instead of a
        // form that can only fail again.
        if (!error.response || error.response.status === 409) {
          fetchMemberProfile();
        }
      } finally {
        setLoading(false);
      }
    },
    [
      loading,
      validateForm,
      getToken,
      form,
      axios,
      setMemberProfile,
      navigate,
      fetchMemberProfile,
      t,
    ],
  );

  /*
   * ------------------------------------------------------------
   * Loading / redirect states
   * ------------------------------------------------------------
   */

  // FE-FIX-018: signed-out visitors cannot register (every submit would
  // fail with 401). Send them to sign in first.
  if (authLoaded && !isSignedIn) {
    return <Navigate to="/sign-in" replace />;
  }

  if (loadingProfile || loadingStaffProfile) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-gray-600 font-outfit">{t("loading")}</div>
      </div>
    );
  }

  if (staffProfile) {
    const destination =
      staffProfile.role === "super_admin" ? "/super-admin" : "/admin";

    return <Navigate to={destination} replace />;
  }

  if (memberProfile) {
    const destination =
      memberProfile.role === "admin" ? "/admin" : "/dashboard";

    return <Navigate to={destination} replace />;
  }

    if (staffAccessRevoked) return <StaffAccessRevokedScreen />;

  // FE-FIX-002: a failed /me is not "no profile" — do not offer the
  // registration form while we cannot tell.
  if (accountLoadError) {
    return <AccountLoadErrorScreen onRetry={retryAccountLoad} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-3xl">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{t("title")}</h1>
          <p className="mt-1 text-sm text-slate-500">{t("subtitle")}</p>
        </div>

        <form
          onSubmit={onSubmitHandler}
          noValidate
          className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8"
        >
          {/* Error summary: shown after Create when something is wrong. */}
          {summary.length > 0 && (
            <div
              ref={summaryRef}
              tabIndex={-1}
              role="alert"
              aria-labelledby="cp-summary-title"
              className="rounded-xl border border-red-200 bg-red-50 p-4 outline-none focus:ring-4 focus:ring-red-500/15"
            >
              <div className="flex items-start gap-3">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
                <div>
                  <h2 id="cp-summary-title" className="text-sm font-semibold text-red-800">
                    {t("errors.summaryTitle", { count: summary.length })}
                  </h2>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-red-700">
                    {summary.map((key) => (
                      <li key={key}>
                        <a
                          href={`#${fieldId(key)}`}
                          onClick={(e) => {
                            e.preventDefault();
                            focusField(key);
                          }}
                          className="underline underline-offset-2 hover:text-red-900"
                        >
                          {allErrors[key]}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          <Section title={t("sections.personal")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label name="name">{t("fields.name")}</Label>
                <input
                  type="text"
                  autoComplete="name"
                  {...fieldProps("name")}
                  value={form.name}
                  onChange={(e) => updateField("name", e.target.value)}
                  className={controlClass("name")}
                />
                {renderError("name")}
              </div>

              <div>
                <Label name="phone">{t("fields.phone")}</Label>
                <input
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  {...fieldProps("phone")}
                  value={form.phone}
                  onChange={(e) => updateField("phone", e.target.value)}
                  placeholder="01712345678"
                  className={controlClass("phone")}
                />
                {errors.phone ? renderError("phone") : (
                  <p className="mt-1.5 text-xs text-slate-500">{t("fields.phoneHint")}</p>
                )}
              </div>

              <div>
                <Label name="designation">{t("fields.designation")}</Label>
                <input
                  type="text"
                  {...fieldProps("designation")}
                  value={form.designation}
                  onChange={(e) => updateField("designation", e.target.value)}
                  className={controlClass("designation")}
                />
                {renderError("designation")}
              </div>

              <div>
                <Label name="membershipNo">{t("fields.membershipNo")}</Label>
                <input
                  type="text"
                  inputMode="numeric"
                  {...fieldProps("membershipNo")}
                  value={form.membershipNo}
                  onChange={(e) => updateField("membershipNo", e.target.value)}
                  className={controlClass("membershipNo")}
                />
                {renderError("membershipNo")}
              </div>
            </div>
          </Section>

          <Section title={t("sections.address")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label name="permanentAddress">{t("fields.permanentAddress")}</Label>
                <textarea
                  rows={3}
                  {...fieldProps("permanentAddress")}
                  value={form.permanentAddress}
                  onChange={(e) => updateField("permanentAddress", e.target.value)}
                  className={controlClass("permanentAddress", "resize-y")}
                />
                {renderError("permanentAddress")}
              </div>

              <div>
                <Label name="presentAddress">{t("fields.presentAddress")}</Label>
                <textarea
                  rows={3}
                  {...fieldProps("presentAddress")}
                  value={form.presentAddress}
                  onChange={(e) => updateField("presentAddress", e.target.value)}
                  className={controlClass("presentAddress", "resize-y")}
                />
                {renderError("presentAddress")}
              </div>
            </div>
          </Section>

          <Section
            title={t("sections.plots")}
            hint={t("sections.plotsHint")}
            action={
              <button
                type="button"
                onClick={addPlot}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t("plot.add").replace(/^\+\s*/, "")}
              </button>
            }
          >
            <div className="space-y-3">
              {form.plots.map((plot, index) => (
                <div key={index} className="flex items-start gap-2">
                  <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor={fieldId(`plot.${index}.plotNo`)} className="mb-1.5 block text-sm font-medium text-slate-700">
                        {t("fields.plotNo")}
                        <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
                      </label>
                      <input
                        type="text"
                        {...fieldProps(`plot.${index}.plotNo`)}
                        value={plot.plotNo}
                        onChange={(e) => updatePlot(index, "plotNo", e.target.value)}
                        placeholder="AD-10"
                        className={controlClass(`plot.${index}.plotNo`, "uppercase")}
                      />
                      {renderError(`plot.${index}.plotNo`)}
                    </div>

                    <div>
                      <label htmlFor={fieldId(`plot.${index}.plotSize`)} className="mb-1.5 block text-sm font-medium text-slate-700">
                        {t("fields.plotSize")}
                        <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
                      </label>
                      <select
                        {...fieldProps(`plot.${index}.plotSize`)}
                        value={plot.plotSize}
                        onChange={(e) => updatePlot(index, "plotSize", e.target.value)}
                        className={controlClass(`plot.${index}.plotSize`)}
                      >
                        <option value="">{t("plot.selectSize")}</option>
                        {PLOT_SIZES.map((size) => (
                          <option key={size} value={size}>
                            {size}
                          </option>
                        ))}
                      </select>
                      {renderError(`plot.${index}.plotSize`)}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => removePlot(index)}
                    disabled={form.plots.length === 1}
                    aria-label={t("plot.removeLabel", { n: index + 1 })}
                    title={t("plot.remove")}
                    className="mt-7 flex h-[42px] w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            {errors.plots && renderError("plots")}
          </Section>

          <Section title={t("sections.nominee")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label name="nominee.name">{t("fields.nomineeName")}</Label>
                <input
                  type="text"
                  {...fieldProps("nominee.name")}
                  value={form.nominee.name}
                  onChange={(e) => updateNomineeField("name", e.target.value)}
                  className={controlClass("nominee.name")}
                />
                {renderError("nominee.name")}
              </div>

              <div>
                <Label name="nominee.phone">{t("fields.nomineePhone")}</Label>
                <input
                  type="tel"
                  inputMode="tel"
                  {...fieldProps("nominee.phone")}
                  value={form.nominee.phone}
                  onChange={(e) => updateNomineeField("phone", e.target.value)}
                  placeholder="01712345678"
                  className={controlClass("nominee.phone")}
                />
                {renderError("nominee.phone")}
              </div>

              <div className="sm:col-span-2">
                <Label name="nominee.email" optionalText={t("fields.optional")}>{t("fields.nomineeEmail")}</Label>
                <input
                  type="email"
                  autoComplete="email"
                  {...fieldProps("nominee.email")}
                  value={form.nominee.email}
                  onChange={(e) => updateNomineeField("email", e.target.value)}
                  className={controlClass("nominee.email")}
                />
                {renderError("nominee.email")}
              </div>
            </div>
          </Section>

          <div className="border-t border-slate-200 pt-6">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {loading ? t("actions.creating") : t("actions.create")}
            </button>
            <p className="mt-3 text-center text-xs text-slate-500">
              <span className="text-red-500">*</span> {t("fields.requiredNote")}
            </p>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateProfile;
