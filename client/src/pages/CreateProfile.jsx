// client/src/pages/CreateProfile.jsx

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";
import { Navigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";

import { normalizePhone, isValidPhone } from "../utils/phoneUtils";
import { useAppContext } from "../context/AppContext";
import { useTranslation } from "react-i18next";
import usePageTitle from "../hooks/usePageTitle";
import { Trash2 } from "lucide-react";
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

  // Inline validation, the usual way for forms:
  //   - a field shows its error once the user leaves it (blur),
  //   - after that the error updates while typing and disappears as soon
  //     as the value is valid,
  //   - pressing Create shows every remaining error and moves to the first.
  const [touched, setTouched] = useState(() => new Set());
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const allErrors = useMemo(() => getFormErrors(form, t), [form, t]);
  const errors = useMemo(() => {
    if (submitAttempted) return allErrors;
    return Object.fromEntries(Object.entries(allErrors).filter(([key]) => touched.has(key)));
  }, [allErrors, submitAttempted, touched]);

  const touch = useCallback((key) => {
    setTouched((previous) => (previous.has(key) ? previous : new Set(previous).add(key)));
  }, []);

  // Props shared by every input: id, blur → show error, screen-reader links.
  const fieldProps = (key) => ({
    id: fieldId(key),
    onBlur: () => touch(key),
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `${fieldId(key)}-error` : undefined,
  });

  const renderError = (name) =>
    errors[name] ? (
      <p id={`${fieldId(name)}-error`} className="mt-1 text-sm text-red-600">
        {errors[name]}
      </p>
    ) : null;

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

  // Shows every error and moves the cursor to the first wrong field.
  const validateForm = useCallback(() => {
    setSubmitAttempted(true);
    const firstKey = Object.keys(allErrors)[0];
    if (!firstKey) return true;

    const element = document.getElementById(fieldId(firstKey));
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ behavior: "smooth", block: "center" });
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

      if (!validateForm()) {
        toast.error(t("toast.fixFields"));
        return;
      }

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
    <div className="min-h-screen bg-gray-50 px-4 py-10">
      <form
        onSubmit={onSubmitHandler}
        noValidate
        className="mx-auto w-full max-w-3xl rounded-xl bg-white p-6 shadow-lg sm:p-8"
      >
        <h2 className="mb-2 text-center text-2xl font-semibold">
          {t("title")}
        </h2>

        <p className="mb-8 text-center text-sm text-gray-500">
          {t("subtitle")}
        </p>

        {/* -------------------------------------------------- */}
        {/* Personal Information */}
        {/* -------------------------------------------------- */}

        <section className="mb-8">
          <h3 className="mb-4 text-lg font-semibold text-gray-800">
            {t("sections.personal")}
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={fieldId("name")} className="mb-1 block text-sm text-gray-700">
                {t("fields.name")} <span className="text-red-500" aria-hidden="true">*</span>
              </label>

              <input
                type="text"
                {...fieldProps("name")}
                value={form.name}
                onChange={(e) => updateField("name", e.target.value)}
                required
                className={`w-full rounded-lg border px-3 py-2 outline-none ${
                  errors.name
                    ? "border-red-500"
                    : "border-gray-300 focus:border-indigo-500"
                }`}
              />

              {renderError("name")}
            </div>

            <div>
              <label htmlFor={fieldId("phone")} className="mb-1 block text-sm text-gray-700">
                {t("fields.phone")} <span className="text-red-500" aria-hidden="true">*</span>
              </label>

              <input
                type="tel"
                {...fieldProps("phone")}
                value={form.phone}
                onChange={(e) => updateField("phone", e.target.value)}
                placeholder="+8801712345678"
                required
                className={`w-full rounded-lg border px-3 py-2 outline-none ${
                  errors.phone
                    ? "border-red-500"
                    : "border-gray-300 focus:border-indigo-500"
                }`}
              />

              <p className="mt-1 text-xs text-gray-500">
                {t("fields.phoneHint")}
              </p>

              {renderError("phone")}
            </div>

            <div>
              <label htmlFor={fieldId("designation")} className="mb-1 block text-sm text-gray-700">
                {t("fields.designation")} <span className="text-red-500" aria-hidden="true">*</span>
              </label>

              <input
                type="text"
                {...fieldProps("designation")}
                value={form.designation}
                onChange={(e) => updateField("designation", e.target.value)}
                required
                className={`w-full rounded-lg border px-3 py-2 outline-none ${
                  errors.designation
                    ? "border-red-500"
                    : "border-gray-300 focus:border-indigo-500"
                }`}
              />

              {renderError("designation")}
            </div>

            <div>
              <label htmlFor={fieldId("membershipNo")} className="mb-1 block text-sm text-gray-700">
                {t("fields.membershipNo")} <span className="text-red-500" aria-hidden="true">*</span>
              </label>

              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                {...fieldProps("membershipNo")}
                value={form.membershipNo}
                onChange={(e) => updateField("membershipNo", e.target.value)}
                required
                className={`w-full rounded-lg border px-3 py-2 outline-none ${
                  errors.membershipNo
                    ? "border-red-500"
                    : "border-gray-300 focus:border-indigo-500"
                }`}
              />

              {renderError("membershipNo")}
            </div>
          </div>
        </section>

        {/* -------------------------------------------------- */}
        {/* Address */}
        {/* -------------------------------------------------- */}

        <section className="mb-8">
          <h3 className="mb-4 text-lg font-semibold text-gray-800">{t("sections.address")}</h3>

          <div className="grid grid-cols-1 gap-4">
            <div>
              <label htmlFor={fieldId("permanentAddress")} className="mb-1 block text-sm text-gray-700">
                {t("fields.permanentAddress")} <span className="text-red-500" aria-hidden="true">*</span>
              </label>

              <textarea
                {...fieldProps("permanentAddress")}
                value={form.permanentAddress}
                onChange={(e) =>
                  updateField("permanentAddress", e.target.value)
                }
                rows={3}
                required
                className={`w-full rounded-lg border px-3 py-2 outline-none ${
                  errors.permanentAddress
                    ? "border-red-500"
                    : "border-gray-300 focus:border-indigo-500"
                }`}
              />

              {renderError("permanentAddress")}
            </div>

            <div>
              <label htmlFor={fieldId("presentAddress")} className="mb-1 block text-sm text-gray-700">
                {t("fields.presentAddress")} <span className="text-red-500" aria-hidden="true">*</span>
              </label>

              <textarea
                {...fieldProps("presentAddress")}
                value={form.presentAddress}
                onChange={(e) => updateField("presentAddress", e.target.value)}
                rows={3}
                required
                className={`w-full rounded-lg border px-3 py-2 outline-none ${
                  errors.presentAddress
                    ? "border-red-500"
                    : "border-gray-300 focus:border-indigo-500"
                }`}
              />

              {renderError("presentAddress")}
            </div>
          </div>
        </section>

        {/* -------------------------------------------------- */}
        {/* Plots */}
        {/* -------------------------------------------------- */}

        <section className="mb-8">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold text-gray-800">
                {t("sections.plots")}
              </h3>

              <p className="text-sm text-gray-500">
                {t("sections.plotsHint")}
              </p>
            </div>

            <button
              type="button"
              onClick={addPlot}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              {t("plot.add")}
            </button>
          </div>

          <div className="space-y-4">
            <div className="hidden gap-2 pb-1 text-sm text-gray-700 sm:flex">
              <div className="grid flex-1 grid-cols-2 gap-2">
                <span>{t("fields.plotNo")} <span className="text-red-500" aria-hidden="true">*</span></span>
                <span>{t("fields.plotSize")} <span className="text-red-500" aria-hidden="true">*</span></span>
              </div>
              <span className="w-10 shrink-0" aria-hidden="true" />
            </div>

            <div className="space-y-2">
              {form.plots.map((plot, index) => (
                <div key={index} className="flex items-start gap-2">
                  <div className="grid flex-1 gap-2 sm:grid-cols-2">
                    <div>
                      <input
                        type="text"
                        aria-label={t("plot.numberLabel", { n: index + 1 })}
                        {...fieldProps(`plot.${index}.plotNo`)}
                        value={plot.plotNo}
                        onChange={(e) =>
                          updatePlot(index, "plotNo", e.target.value)
                        }
                        placeholder="AD-10 / AD/10 / AD 10"
                        required
                        className={`w-full rounded-lg border px-3 py-2 uppercase outline-none ${
                          errors[`plot.${index}.plotNo`]
                            ? "border-red-500"
                            : "border-gray-300 focus:border-indigo-500"
                        }`}
                      />
                      {renderError(`plot.${index}.plotNo`)}
                    </div>

                    <div>
                      <select
                        aria-label={t("plot.sizeLabel", { n: index + 1 })}
                        {...fieldProps(`plot.${index}.plotSize`)}
                        value={plot.plotSize}
                        onChange={(e) =>
                          updatePlot(index, "plotSize", e.target.value)
                        }
                        required
                        className={`w-full rounded-lg border bg-white px-3 py-2 outline-none ${
                          errors[`plot.${index}.plotSize`]
                            ? "border-red-500"
                            : "border-gray-300 focus:border-indigo-500"
                        }`}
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
                    className="flex h-[42px] w-10 shrink-0 items-center justify-center rounded-lg text-gray-400 transition hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {errors.plots && <p className="mt-2 text-sm text-red-600">{errors.plots}</p>}
        </section>

        {/* -------------------------------------------------- */}
        {/* Nominee */}
        {/* -------------------------------------------------- */}

        <section className="mb-8">
          <h3 className="mb-4 text-lg font-semibold text-gray-800">
            {t("sections.nominee")}
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={fieldId("nominee.name")} className="mb-1 block text-sm text-gray-700">
                {t("fields.nomineeName")} <span className="text-red-500" aria-hidden="true">*</span>
              </label>

              <input
                type="text"
                {...fieldProps("nominee.name")}
                value={form.nominee.name}
                onChange={(e) => updateNomineeField("name", e.target.value)}
                required
                className={`w-full rounded-lg border px-3 py-2 outline-none ${
                  errors["nominee.name"]
                    ? "border-red-500"
                    : "border-gray-300 focus:border-indigo-500"
                }`}
              />

              {renderError("nominee.name")}
            </div>

            <div>
              <label htmlFor={fieldId("nominee.phone")} className="mb-1 block text-sm text-gray-700">
                {t("fields.nomineePhone")} <span className="text-red-500" aria-hidden="true">*</span>
              </label>

              <input
                type="tel"
                {...fieldProps("nominee.phone")}
                value={form.nominee.phone}
                onChange={(e) => updateNomineeField("phone", e.target.value)}
                placeholder="+8801712345678"
                required
                className={`w-full rounded-lg border px-3 py-2 outline-none ${
                  errors["nominee.phone"]
                    ? "border-red-500"
                    : "border-gray-300 focus:border-indigo-500"
                }`}
              />

              {renderError("nominee.phone")}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor={fieldId("nominee.email")} className="mb-1 block text-sm text-gray-700">
                {t("fields.nomineeEmail")}{" "}
                <span className="text-gray-400">({t("fields.optional")})</span>
              </label>

              <input
                type="email"
                {...fieldProps("nominee.email")}
                value={form.nominee.email}
                onChange={(e) => updateNomineeField("email", e.target.value)}
                autoComplete="email"
                className={`w-full rounded-lg border px-3 py-2 outline-none ${
                  errors["nominee.email"]
                    ? "border-red-500"
                    : "border-gray-300 focus:border-indigo-500"
                }`}
              />

              {renderError("nominee.email")}
            </div>
          </div>
        </section>

        {/* -------------------------------------------------- */}
        {/* Submit */}
        {/* -------------------------------------------------- */}

        <button
          type="submit"
          disabled={loading}
          className={`w-full rounded-lg py-3 font-medium text-white transition ${
            loading
              ? "cursor-not-allowed bg-gray-400"
              : "bg-indigo-600 hover:bg-indigo-700"
          }`}
        >
          {loading ? t("actions.creating") : t("actions.create")}
        </button>
      </form>
    </div>
  );
};

export default CreateProfile;
