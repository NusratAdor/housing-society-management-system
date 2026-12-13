// client/src/components/admin/GuestHouseRateCard.jsx
//
// Admin setting: the guest house rate (৳ per night) members see on the
// Guest House page. View → "Edit" → Save / Cancel. The backend validates
// (whole taka, 0–100,000) and writes an audit record with every change.

import React, { useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { BedDouble, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppContext } from "../../context/AppContext";

const MAX_RATE = 100000;

const GuestHouseRateCard = () => {
  const { axios, getToken } = useAppContext();
  const [rate, setRate] = useState(null); // null = loading / unavailable
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    axios
      .get("/api/service-requests/rates")
      .then(({ data }) => {
        if (data?.success) setRate(data.guestHouse?.amount ?? null);
      })
      .catch(() => {});
  }, [axios]);

  const startEdit = () => {
    setValue(rate === null ? "" : String(rate));
    setError("");
    setEditing(true);
  };

  const cancel = () => {
    setEditing(false);
    setError("");
  };

  const save = async (event) => {
    event.preventDefault();
    const text = value.trim();
    const amount = Number(text);
    if (!/^\d+$/.test(text) || amount > MAX_RATE) {
      setError(
        `Enter a whole number from 0 to ${MAX_RATE.toLocaleString("en-IN")}.`,
      );
      return;
    }

    setSaving(true);
    try {
      const token = await getToken();
      const { data } = await axios.put(
        "/api/admin/service-rates/guest-house",
        { amount },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (data?.success) {
        setRate(data.guestHouse.amount);
        setEditing(false);
        toast.success("Guest house rate updated");
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not update the rate");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="guest-house-rate"
      className="mb-6 rounded-xl border border-gray-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-gray-50 p-2">
            <BedDouble className="h-5 w-5 text-gray-500" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="guest-house-rate"
              className="text-sm font-semibold text-gray-900"
            >
              Guest house rate
            </h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Shown to members on the Guest House page. Billing is done by the
              office.
            </p>
          </div>
        </div>

        {!editing ? (
          <div className="flex items-center gap-3">
            <p className="text-lg font-semibold tabular-nums text-gray-900">
              {rate === null ? "—" : `৳${rate.toLocaleString("en-IN")}`}
              <span className="ml-1 text-sm font-normal text-gray-500">
                per night
              </span>
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={startEdit}
              disabled={rate === null}
              className="gap-1.5"
            >
              <Pencil className="h-3.5 w-3.5" /> Edit
            </Button>
          </div>
        ) : (
          <form
            onSubmit={save}
            noValidate
            className="flex flex-col gap-2 sm:items-end"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2">
                <label htmlFor="guest-house-rate-input" className="sr-only">
                  Rate per night in taka
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">
                    ৳
                  </span>
                  <input
                    id="guest-house-rate-input"
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    value={value}
                    onChange={(e) => {
                      setValue(e.target.value);
                      if (error) setError("");
                    }}
                    aria-invalid={Boolean(error)}
                    aria-describedby={
                      error ? "guest-house-rate-error" : undefined
                    }
                    className={`h-9 w-32 rounded-lg border bg-white pl-7 pr-3 text-sm tabular-nums outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 ${
                      error ? "border-red-400" : "border-gray-200"
                    }`}
                  />
                </div>
                <span className="text-sm text-gray-500">per night</span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={cancel}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="gap-1.5"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save
                </Button>
              </div>
            </div>
            {error && (
              <p
                id="guest-house-rate-error"
                className="text-xs font-medium text-red-600"
              >
                {error}
              </p>
            )}
          </form>
        )}
      </div>
    </section>
  );
};

export default GuestHouseRateCard;
